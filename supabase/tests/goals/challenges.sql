-- Savings challenges database proofs — dompet-bareng
--
-- Self-contained: builds the pre-migration shapes the new migration touches
-- (auth/storage shims, membership helpers, workspaces, and the savings tables
-- exactly as 20261030000300 creates them), seeds fixtures, applies
-- 20261030000300 -> 20261202000100 -> 20261207000100, then asserts
-- constraint / RLS / grant / cascade behaviour.
--
-- Everything runs inside one transaction and ends in rollback, so no row is
-- left behind. Synthetic UUIDs only — never point this at a real project.
--
-- Usage (from the repository root):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -qAt -f supabase/tests/goals/challenges.sql

begin;

-- =========================================================================
-- 0. Baseline: bare PostgreSQL shaped like Supabase
-- =========================================================================
create extension if not exists pgcrypto;

create schema auth;
create role anon nologin;
create role authenticated nologin;

create table auth.users (
  id uuid primary key,
  email text,
  is_anonymous boolean not null default false,
  raw_app_meta_data jsonb not null default '{}'
);
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant usage on schema public, auth to anon, authenticated;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;

-- Supabase Storage shape (the v2 migration creates the goal-images bucket and
-- its policies; this test does not exercise storage itself).
create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets (id),
  name text not null,
  owner uuid,
  owner_id text,
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  image_url text,
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);
create table public.workspace_members (
  workspace_id uuid references public.workspaces on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create function public.user_workspace_ids(uid uuid) returns setof uuid
language sql stable security definer set search_path = pg_catalog, public as $$
  select workspace_id from public.workspace_members where user_id = uid and uid = auth.uid()
$$;

-- Supabase's default grants for new public tables; RLS still restricts rows.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;

-- Publication exists on every Supabase project.
create publication supabase_realtime;

-- =========================================================================
-- Assertion helpers
-- =========================================================================
create function public.test_assert(ok boolean, message text) returns void
language plpgsql as $$
begin
  if ok is distinct from true then
    raise exception 'CHALLENGES_ASSERT: %', message;
  end if;
end $$;

create function public.test_assert_count(actual bigint, expected bigint, message text)
returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'CHALLENGES_ASSERT: % (expected %, got %)', message, expected, actual;
  end if;
end $$;

create function public.test_reject(statement text, expected_state text, expected_message text)
returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate <> expected_state then
      raise exception 'CHALLENGES_ASSERT: expected SQLSTATE % but got % (%)', expected_state, sqlstate, sqlerrm;
    end if;
    if expected_message is not null and sqlerrm not like expected_message then
      raise exception 'CHALLENGES_ASSERT: expected message like "%" but got "%"', expected_message, sqlerrm;
    end if;
    return;
  end;
  raise exception 'CHALLENGES_ASSERT: expected SQLSTATE % but the statement succeeded', expected_state;
end $$;

-- =========================================================================
-- 1. Savings tables, exactly as 20261030000300 left them
-- =========================================================================
\i supabase/migrations/20261030000300_savings_goals.sql

-- =========================================================================
-- 2. Fixtures (inserted as the owner, before the v2 migration runs)
--    workspace A 10000000-…-000000000001  members …0002 (admin), …0004
--    workspace B 10000000-…-000000000002  member  …0005 (admin)
--    outsider    …0006
-- =========================================================================
insert into auth.users (id, email) values
  ('20000000-0000-4000-8000-000000000002', 'admin@fixture.invalid'),
  ('20000000-0000-4000-8000-000000000004', 'member-a@fixture.invalid'),
  ('20000000-0000-4000-8000-000000000005', 'member-b@fixture.invalid'),
  ('20000000-0000-4000-8000-000000000006', 'outsider@fixture.invalid');

insert into public.workspaces (id, name, created_by) values
  ('10000000-0000-4000-8000-000000000001', 'Wallet A', '20000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000002', 'Wallet B', '20000000-0000-4000-8000-000000000005');

insert into public.workspace_members (workspace_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'admin'),
  ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000004', 'member'),
  ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000005', 'admin');

insert into public.savings_goals (id, workspace_id, created_by, title, target_amount) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000002', 'Laptop', 500000),
  ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000004', 'Trip', 300000),
  ('40000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000002',
   '20000000-0000-4000-8000-000000000005', 'Foreign goal', 200000);

-- =========================================================================
-- 3. Apply the v2 migration, then the new challenges migration
-- =========================================================================
\i supabase/migrations/20261202000100_savings_goals_v2.sql
\i supabase/migrations/20261207000100_savings_challenges.sql

-- =========================================================================
-- 4. Column surface and defaults
-- =========================================================================
select public.test_assert(
  to_regclass('public.savings_challenges') is not null,
  'savings_challenges table exists'
);
select public.test_assert(
  (select column_default like 'gen_random_uuid%'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_challenges' and column_name = 'id'),
  'id defaults to gen_random_uuid()'
);
select public.test_assert(
  (select is_nullable = 'NO'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_challenges' and column_name = 'workspace_id'),
  'workspace_id is not null'
);
select public.test_assert(
  (select column_default like '%auth.uid%'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_challenges' and column_name = 'created_by'),
  'created_by defaults to the authenticated user'
);
select public.test_assert(
  (select is_nullable = 'NO' and column_default is not null
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_challenges' and column_name = 'start_date'),
  'start_date is not null with a default'
);
select public.test_assert(
  (select is_nullable = 'NO'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_challenges' and column_name = 'end_date'),
  'end_date is not null'
);
select public.test_assert(
  (select is_nullable = 'NO'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_challenges' and column_name = 'kind'),
  'kind is not null'
);

-- =========================================================================
-- 5. Constraints, RLS and grants
-- =========================================================================
select public.test_assert_count(
  (select count(*) from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass
      and conname in ('savings_challenges_kind_valid',
                      'savings_challenges_dates_ordered',
                      'savings_challenges_weekly_52_valid',
                      'savings_challenges_no_spend_valid')),
  4,
  'all four challenge checks exist'
);
select public.test_assert_count(
  (select count(*) from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass
      and contype = 'f' and confdeltype = 'c'),
  2,
  'workspace_id and goal_id cascade on delete'
);
select public.test_assert(
  (select relrowsecurity from pg_class where oid = 'public.savings_challenges'::regclass),
  'RLS is enabled'
);
select public.test_assert_count(
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'savings_challenges'
      and policyname in ('sch_select', 'sch_insert', 'sch_update', 'sch_delete')),
  4,
  'all four challenge policies exist'
);
select public.test_assert(
  to_regclass('public.savings_challenges_workspace_start_idx') is not null,
  'the workspace/start_date index exists'
);
select public.test_assert(
  has_table_privilege('authenticated', 'public.savings_challenges', 'SELECT')
  and has_table_privilege('authenticated', 'public.savings_challenges', 'INSERT')
  and has_table_privilege('authenticated', 'public.savings_challenges', 'DELETE'),
  'authenticated keeps select / insert / delete'
);
select public.test_assert(
  not has_table_privilege('authenticated', 'public.savings_challenges', 'UPDATE'),
  'authenticated lost the table-level UPDATE grant'
);
select public.test_assert(
  has_column_privilege('authenticated', 'public.savings_challenges', 'ended_at', 'UPDATE'),
  'ended_at is client-writable'
);
select public.test_assert(
  not has_column_privilege('authenticated', 'public.savings_challenges', 'unit_amount', 'UPDATE'),
  'unit_amount is not client-writable'
);
select public.test_assert(
  exists (select 1 from pg_publication_tables
           where pubname = 'supabase_realtime' and schemaname = 'public'
             and tablename = 'savings_challenges'),
  'savings_challenges is in the realtime publication'
);

-- =========================================================================
-- 6. Member of workspace A: valid inserts
-- =========================================================================
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);

insert into public.savings_challenges
  (id, workspace_id, kind, goal_id, unit_amount, start_date, end_date)
values
  ('50000000-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000000001', 'weekly_52',
   '40000000-0000-4000-8000-000000000001', 10000, '2026-12-07', '2027-12-05');

select public.test_assert(
  (select created_by = '20000000-0000-4000-8000-000000000004'
     from public.savings_challenges
    where id = '50000000-0000-4000-8000-000000000001'),
  'created_by is taken from the JWT, not from the client'
);

insert into public.savings_challenges
  (id, workspace_id, kind, target_count, start_date, end_date)
values
  ('50000000-0000-4000-8000-000000000002',
   '10000000-0000-4000-8000-000000000001', 'no_spend', 8, '2026-12-01', '2026-12-31');

select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where workspace_id = '10000000-0000-4000-8000-000000000001'),
  2,
  'a member can create both challenge kinds in its workspace'
);

-- =========================================================================
-- 7. Check constraints reject malformed definitions
-- =========================================================================
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'weekly_52', 10000,
             '2026-12-07', '2027-12-05')$s$,
  '23514',
  null
);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, goal_id, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'weekly_52',
             '40000000-0000-4000-8000-000000000001', 500,
             '2026-12-07', '2027-12-05')$s$,
  '23514',
  null
);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, goal_id, unit_amount, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'weekly_52',
             '40000000-0000-4000-8000-000000000001', 10000, 4,
             '2026-12-07', '2027-12-05')$s$,
  '23514',
  null
);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, goal_id, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'no_spend',
             '40000000-0000-4000-8000-000000000001', 8,
             '2026-12-01', '2026-12-31')$s$,
  '23514',
  null
);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'no_spend', 0,
             '2026-12-01', '2026-12-31')$s$,
  '23514',
  null
);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'no_spend', 8,
             '2026-12-01', '2027-01-15')$s$,
  '23514',
  null
);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'monthly', 10000,
             '2026-12-07', '2027-12-05')$s$,
  '23514',
  null
);

-- =========================================================================
-- 8. Update surface: ended_at only
-- =========================================================================
update public.savings_challenges
   set ended_at = now()
 where id = '50000000-0000-4000-8000-000000000002';
select public.test_assert(
  (select ended_at is not null from public.savings_challenges
    where id = '50000000-0000-4000-8000-000000000002'),
  'a member can end a challenge'
);

select public.test_reject(
  $s$update public.savings_challenges
        set unit_amount = 20000
      where id = '50000000-0000-4000-8000-000000000001'$s$,
  '42501',
  null
);

-- =========================================================================
-- 9. Isolation: outsiders and foreign members read nothing, write nothing
-- =========================================================================
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000006"}', true);
select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where workspace_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'an outsider cannot select workspace A challenges'
);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, goal_id, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'weekly_52',
             '40000000-0000-4000-8000-000000000001', 10000,
             '2026-12-07', '2027-12-05')$s$,
  '42501',
  null
);

select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000005"}', true);
select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where workspace_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'a member of another workspace cannot select workspace A challenges'
);

-- A challenge may not point at a goal that lives in a different workspace.
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, goal_id, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000002', 'weekly_52',
             '40000000-0000-4000-8000-000000000001', 10000,
             '2026-12-07', '2027-12-05')$s$,
  '42501',
  null
);

-- =========================================================================
-- 10. Deleting a goal cascades to its weekly-52 challenge
-- =========================================================================
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);

insert into public.savings_challenges
  (id, workspace_id, kind, goal_id, unit_amount, start_date, end_date)
values
  ('50000000-0000-4000-8000-000000000003',
   '10000000-0000-4000-8000-000000000001', 'weekly_52',
   '40000000-0000-4000-8000-000000000002', 10000, '2026-12-07', '2027-12-05');
select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where goal_id = '40000000-0000-4000-8000-000000000002'),
  1,
  'the weekly-52 challenge is attached to its goal'
);

delete from public.savings_goals where id = '40000000-0000-4000-8000-000000000002';
select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where goal_id = '40000000-0000-4000-8000-000000000002'),
  0,
  'deleting a goal removes its weekly-52 challenge'
);

-- =========================================================================
-- 11. Replay: a second apply changes nothing observable
-- =========================================================================
reset role;

select count(*) as challenges_before_replay
  from public.savings_challenges \gset

\i supabase/migrations/20261207000100_savings_challenges.sql

select public.test_assert(
  (select count(*) = :challenges_before_replay from public.savings_challenges),
  'replay leaves challenge rows untouched'
);
select public.test_assert_count(
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'savings_challenges'
      and policyname like 'sch\_%'),
  4,
  'replay leaves exactly four challenge policies'
);
select public.test_assert_count(
  (select count(*) from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass and contype = 'c'),
  4,
  'replay leaves exactly four challenge checks'
);
select public.test_assert(
  exists (select 1 from pg_publication_tables
           where pubname = 'supabase_realtime' and schemaname = 'public'
             and tablename = 'savings_challenges'),
  'replay leaves the table in the realtime publication'
);

rollback;
