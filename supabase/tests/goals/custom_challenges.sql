-- Custom savings challenges database proofs — dompet-bareng
--
-- Self-contained like challenges.sql: builds the Supabase-shaped baseline,
-- seeds fixtures, applies 20261030000300 -> 20261202000100 -> 20261207000100
-- -> 20261212000100, then asserts the widened and new checks, RLS, the
-- immutable write surface, the goal cascade and replay safety (including a
-- replay of the older challenges migration on top of the new one).
--
-- Everything runs inside one transaction and ends in rollback, so no row is
-- left behind. Synthetic UUIDs only — never point this at a real project.
--
-- Usage (from the repository root):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -qAt -f supabase/tests/goals/custom_challenges.sql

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
    raise exception 'CUSTOM_CHALLENGES_ASSERT: %', message;
  end if;
end $$;

create function public.test_assert_count(actual bigint, expected bigint, message text)
returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'CUSTOM_CHALLENGES_ASSERT: % (expected %, got %)', message, expected, actual;
  end if;
end $$;

create function public.test_reject(statement text, expected_state text, expected_message text)
returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate <> expected_state then
      raise exception 'CUSTOM_CHALLENGES_ASSERT: expected SQLSTATE % but got % (%)', expected_state, sqlstate, sqlerrm;
    end if;
    if expected_message is not null and sqlerrm not like expected_message then
      raise exception 'CUSTOM_CHALLENGES_ASSERT: expected message like "%" but got "%"', expected_message, sqlerrm;
    end if;
    return;
  end;
  raise exception 'CUSTOM_CHALLENGES_ASSERT: expected SQLSTATE % but the statement succeeded', expected_state;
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
-- 3. Apply the v2 migration, the challenges migration and the custom one
-- =========================================================================
\i supabase/migrations/20261202000100_savings_goals_v2.sql
\i supabase/migrations/20261207000100_savings_challenges.sql
\i supabase/migrations/20261212000100_custom_challenges.sql

-- =========================================================================
-- 4. Column surface, checks and grants
-- =========================================================================
select public.test_assert_count(
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_challenges'
      and column_name in ('title', 'category', 'period')
      and is_nullable = 'YES' and data_type = 'text'),
  3,
  'title, category and period are nullable text columns'
);
select public.test_assert_count(
  (select count(*) from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass and contype = 'c'),
  9,
  'four original checks plus five custom checks'
);
select public.test_assert_count(
  (select count(*) from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass
      and conname in ('savings_challenges_save_regular_valid',
                      'savings_challenges_spend_cap_valid',
                      'savings_challenges_period_valid',
                      'savings_challenges_category_valid',
                      'savings_challenges_title_valid')),
  5,
  'all five custom checks exist under their names'
);
select public.test_assert(
  not has_column_privilege('authenticated', 'public.savings_challenges', 'title', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.savings_challenges', 'category', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.savings_challenges', 'period', 'UPDATE'),
  'the new columns are not client-writable after insert'
);
select public.test_assert(
  has_column_privilege('authenticated', 'public.savings_challenges', 'ended_at', 'UPDATE'),
  'ended_at stays client-writable'
);

-- =========================================================================
-- 5. Member of workspace A: valid inserts for every kind
-- =========================================================================
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);

-- Presets still insert exactly as the shipped app writes them.
insert into public.savings_challenges
  (id, workspace_id, kind, goal_id, unit_amount, start_date, end_date)
values
  ('51000000-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000000001', 'weekly_52',
   '40000000-0000-4000-8000-000000000001', 10000, '2026-12-07', '2027-12-05');
insert into public.savings_challenges
  (id, workspace_id, kind, target_count, start_date, end_date)
values
  ('51000000-0000-4000-8000-000000000002',
   '10000000-0000-4000-8000-000000000001', 'no_spend', 8, '2026-12-01', '2026-12-31');

-- save_regular: daily (30 × → +29 days), weekly (10 × → +69 days) and monthly
-- from the 31st (1 × → 2027-02-28 minus one day).
insert into public.savings_challenges
  (id, workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
values
  ('51000000-0000-4000-8000-000000000003',
   '10000000-0000-4000-8000-000000000001', 'save_regular', 'Nabung harian',
   '40000000-0000-4000-8000-000000000001', 20000, 30, 'day', '2026-12-14', '2027-01-12'),
  ('51000000-0000-4000-8000-000000000004',
   '10000000-0000-4000-8000-000000000001', 'save_regular', 'Nabung mingguan',
   '40000000-0000-4000-8000-000000000001', 100000, 10, 'week', '2026-12-14', '2027-02-21'),
  ('51000000-0000-4000-8000-000000000005',
   '10000000-0000-4000-8000-000000000001', 'save_regular', 'Nabung bulanan',
   '40000000-0000-4000-8000-000000000001', 500000, 1, 'month', '2027-01-31', '2027-02-27'),
  ('51000000-0000-4000-8000-000000000006',
   '10000000-0000-4000-8000-000000000001', 'save_regular', 'Tiga bulan',
   '40000000-0000-4000-8000-000000000001', 500000, 3, 'month', '2027-01-31', '2027-04-29');

-- spend_cap with one category, and a 100-day no_spend watching one category.
insert into public.savings_challenges
  (id, workspace_id, kind, title, unit_amount, category, start_date, end_date)
values
  ('51000000-0000-4000-8000-000000000007',
   '10000000-0000-4000-8000-000000000001', 'spend_cap', 'Hemat makan',
   500000, 'Makan & Minum', '2026-12-14', '2027-01-12');
insert into public.savings_challenges
  (id, workspace_id, kind, title, target_count, category, start_date, end_date)
values
  ('51000000-0000-4000-8000-000000000008',
   '10000000-0000-4000-8000-000000000001', 'no_spend', '100 hari tanpa nonton',
   100, 'Hiburan', '2026-12-14', '2027-03-23');

select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where workspace_id = '10000000-0000-4000-8000-000000000001'),
  8,
  'a member can create presets and every custom kind'
);
select public.test_assert(
  (select created_by = '20000000-0000-4000-8000-000000000004'
     from public.savings_challenges
    where id = '51000000-0000-4000-8000-000000000003'),
  'a custom challenge takes created_by from the JWT'
);

-- =========================================================================
-- 6. Check constraints reject malformed custom definitions (23514)
-- =========================================================================
-- save_regular: goal, period, unit, count, end date and span
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             20000, 30, 'day', '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 20000, 30, '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 20000, 1, 'year', '2026-12-14', '2027-12-13')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 500, 30, 'day', '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 1000000001, 30, 'day', '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 20000, 0, 'day', '2026-12-14', '2026-12-13')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 20000, 30, 'day', '2026-12-14', '2027-01-13')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 500000, 1, 'month', '2027-01-31', '2027-02-28')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000001', 20000, 53, 'week', '2026-12-14', '2027-12-19')$s$,
  '23514', null);

-- spend_cap: no goal, no target, cap range, span
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', 'x',
             '40000000-0000-4000-8000-000000000001', 500000, '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', 'x',
             500000, 5, '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', 'x',
             500, '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', 'x',
             500000, '2026-12-14', '2028-01-20')$s$,
  '23514', null);

-- no_spend: target must fit the window, window at most a year
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'no_spend', 10,
             '2026-12-14', '2026-12-18')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, target_count, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'no_spend', 10,
             '2026-12-14', '2028-01-20')$s$,
  '23514', null);

-- column rules: period only on save_regular, category only on spending kinds,
-- trimmed 1..40-character title and category, known kind
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, goal_id, unit_amount, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'weekly_52',
             '40000000-0000-4000-8000-000000000001', 10000, 'day', '2026-12-07', '2027-12-05')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, goal_id, unit_amount, category, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'weekly_52',
             '40000000-0000-4000-8000-000000000001', 10000, 'Hiburan', '2026-12-07', '2027-12-05')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'no_spend', 8, 'day',
             '2026-12-01', '2026-12-31')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', '   ',
             500000, '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', ' Hemat ',
             500000, '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', repeat('a', 41),
             500000, '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, unit_amount, category, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'spend_cap', 'x',
             500000, '', '2026-12-14', '2027-01-12')$s$,
  '23514', null);
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, unit_amount, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'monthly', 10000,
             '2026-12-07', '2027-12-05')$s$,
  '23514', null);

-- =========================================================================
-- 7. RLS: a save_regular goal must live in the challenge's workspace
-- =========================================================================
select public.test_reject(
  $s$insert into public.savings_challenges
       (workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
     values ('10000000-0000-4000-8000-000000000001', 'save_regular', 'x',
             '40000000-0000-4000-8000-000000000010', 20000, 30, 'day', '2026-12-14', '2027-01-12')$s$,
  '42501', null);

select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000006"}', true);
select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where workspace_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'an outsider cannot read custom challenges'
);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);

-- =========================================================================
-- 8. Update surface: a custom definition is immutable, ending it is not
-- =========================================================================
select public.test_reject(
  $s$update public.savings_challenges
        set title = 'Ganti nama'
      where id = '51000000-0000-4000-8000-000000000003'$s$,
  '42501', null);
select public.test_reject(
  $s$update public.savings_challenges
        set category = 'Belanja'
      where id = '51000000-0000-4000-8000-000000000007'$s$,
  '42501', null);
update public.savings_challenges
   set ended_at = now()
 where id = '51000000-0000-4000-8000-000000000007';
select public.test_assert(
  (select ended_at is not null from public.savings_challenges
    where id = '51000000-0000-4000-8000-000000000007'),
  'a member can stop a custom challenge'
);

-- =========================================================================
-- 9. Deleting a goal cascades to its save_regular challenge
-- =========================================================================
insert into public.savings_challenges
  (id, workspace_id, kind, title, goal_id, unit_amount, target_count, period, start_date, end_date)
values
  ('51000000-0000-4000-8000-000000000009',
   '10000000-0000-4000-8000-000000000001', 'save_regular', 'Trip mingguan',
   '40000000-0000-4000-8000-000000000002', 50000, 4, 'week', '2026-12-14', '2027-01-10');
delete from public.savings_goals where id = '40000000-0000-4000-8000-000000000002';
select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where id = '51000000-0000-4000-8000-000000000009'),
  0,
  'deleting a goal removes its save_regular challenge'
);

-- =========================================================================
-- 10. Replay: the custom migration twice, then the older challenges migration
-- =========================================================================
reset role;

select count(*) as challenges_before_replay
  from public.savings_challenges \gset

\i supabase/migrations/20261212000100_custom_challenges.sql
\i supabase/migrations/20261207000100_savings_challenges.sql

select public.test_assert(
  (select count(*) = :challenges_before_replay from public.savings_challenges),
  'replays leave challenge rows untouched'
);
select public.test_assert_count(
  (select count(*) from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass and contype = 'c'),
  9,
  'replays leave exactly nine challenge checks'
);
select public.test_assert_count(
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'savings_challenges'
      and policyname like 'sch\_%'),
  4,
  'replays leave exactly four challenge policies'
);
select public.test_assert(
  has_column_privilege('authenticated', 'public.savings_challenges', 'ended_at', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.savings_challenges', 'title', 'UPDATE'),
  'replays keep ended_at as the only client-writable column'
);

-- The older migration must not have brought its stricter checks back.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);
insert into public.savings_challenges
  (workspace_id, kind, title, unit_amount, category, start_date, end_date)
values
  ('10000000-0000-4000-8000-000000000001', 'spend_cap', 'Setelah replay',
   250000, 'Belanja', '2026-12-14', '2027-06-30');
insert into public.savings_challenges
  (workspace_id, kind, target_count, start_date, end_date)
values
  ('10000000-0000-4000-8000-000000000001', 'no_spend', 40, '2026-12-14', '2027-02-28');
reset role;

select public.test_assert_count(
  (select count(*) from public.savings_challenges
    where title = 'Setelah replay' or (kind = 'no_spend' and target_count = 40)),
  2,
  'custom kinds and long no-spend windows still insert after replaying the older migration'
);

rollback;
