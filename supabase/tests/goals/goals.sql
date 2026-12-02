-- Savings goals v2 database proofs — dompet-bareng
--
-- Self-contained: builds the pre-migration shapes the migration touches
-- (auth/storage shims, membership helpers, the two savings tables exactly as
-- 20261030000300 created them), seeds fixtures, applies the migration, then
-- asserts trigger / constraint / grant / storage-policy behaviour.
--
-- Everything runs inside one transaction and ends in rollback, so no row is
-- left behind. Synthetic UUIDs only — never point this at a real project.
--
-- Usage (from the repository root):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -qAt -f supabase/tests/goals/goals.sql
--
-- Storage HTTP enforcement (signed URLs, bucket MIME/size rejection at the API
-- layer) is not proven here; this file proves SQL, RLS and trigger behaviour.

begin;

-- =========================================================================
-- 0. Baseline: bare PostgreSQL 17 shaped like Supabase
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

-- Supabase Storage shape (subset the policies under test touch).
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
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select string_to_array(name, '/')
$$;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
grant select on storage.objects to anon;
grant select on storage.buckets to anon, authenticated;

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

create function public.is_workspace_member(ws_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = ws_id and user_id = auth.uid()
  )
$$;
create function public.user_workspace_ids(uid uuid) returns setof uuid
language sql stable security definer set search_path = pg_catalog, public as $$
  select workspace_id from public.workspace_members where user_id = uid and uid = auth.uid()
$$;
create function public.user_admin_workspace_ids(uid uuid) returns setof uuid
language sql stable security definer set search_path = pg_catalog, public as $$
  select workspace_id from public.workspace_members
  where user_id = uid and uid = auth.uid() and role = 'admin'
$$;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
create policy ws_select on public.workspaces for select
  using (created_by = auth.uid() or public.is_workspace_member(id));
create policy wm_select on public.workspace_members for select
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));

-- The two savings tables, reproduced exactly as 20261030000300 left them.
create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces(id) on delete cascade not null,
  created_by uuid references auth.users(id) on delete set null,
  title text not null,
  target_amount numeric(15,2) not null check (target_amount > 0),
  current_amount numeric(15,2) default 0.00 not null check (current_amount >= 0),
  target_date date,
  icon text default 'flag' not null,
  color text default '#9E6747' not null,
  is_achieved boolean default false not null,
  created_at timestamptz default now() not null,
  updated_at timestamptz default now() not null
);
create table public.savings_goal_contributions (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid references public.savings_goals(id) on delete cascade not null,
  workspace_id uuid references public.workspaces(id) on delete cascade not null,
  user_id uuid references auth.users(id) on delete set null,
  amount numeric(15,2) not null check (amount > 0),
  note text,
  created_at timestamptz default now() not null
);
alter table public.savings_goals enable row level security;
alter table public.savings_goal_contributions enable row level security;
create policy sg_select on public.savings_goals for select
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));
create policy sg_insert on public.savings_goals for insert
  with check (workspace_id in (select public.user_workspace_ids(auth.uid())));
create policy sg_update on public.savings_goals for update
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));
create policy sg_delete on public.savings_goals for delete
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));
create policy sgc_select on public.savings_goal_contributions for select
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));
create policy sgc_insert on public.savings_goal_contributions for insert
  with check (workspace_id in (select public.user_workspace_ids(auth.uid())));
create policy sgc_update on public.savings_goal_contributions for update
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));
create policy sgc_delete on public.savings_goal_contributions for delete
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));

-- Supabase's default grants for public tables.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;

-- Publication exists on every Supabase project.
create publication supabase_realtime;

-- =========================================================================
-- Assertion helpers
-- =========================================================================
create function public.test_assert(ok boolean, message text) returns void
language plpgsql as $$
begin
  if ok is distinct from true then
    raise exception 'GOALS_ASSERT: %', message;
  end if;
end $$;

create function public.test_assert_count(actual bigint, expected bigint, message text)
returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'GOALS_ASSERT: % (expected %, got %)', message, expected, actual;
  end if;
end $$;

create function public.test_reject(statement text, expected_state text, expected_message text)
returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate <> expected_state then
      raise exception 'GOALS_ASSERT: expected SQLSTATE % but got % (%)', expected_state, sqlstate, sqlerrm;
    end if;
    if expected_message is not null and sqlerrm not like expected_message then
      raise exception 'GOALS_ASSERT: expected message like "%" but got "%"', expected_message, sqlerrm;
    end if;
    return;
  end;
  raise exception 'GOALS_ASSERT: expected SQLSTATE % but the statement succeeded', expected_state;
end $$;

-- =========================================================================
-- 1. Fixtures (inserted as the owner, before the migration runs)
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

-- Legacy goal with a hand-maintained balance and no contribution rows: the
-- backfill must turn it into one opening deposit.
insert into public.savings_goals (id, workspace_id, created_by, title, target_amount, current_amount, target_date)
values (
  '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002', 'Legacy goal', 1000000, 750000, null
);

insert into public.savings_goals (id, workspace_id, created_by, title, target_amount) values
  ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000004', 'Laptop', 500000),
  ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000004', 'Withdraw probe', 100000),
  ('40000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000002',
   '20000000-0000-4000-8000-000000000005', 'Foreign goal', 200000);

-- =========================================================================
-- 2. Pre-migration control
--    Proves the starting state so the denials below are real changes.
-- =========================================================================
select public.test_assert_count(
  (select count(*) from public.savings_goal_contributions where goal_id = '40000000-0000-4000-8000-000000000001'),
  0,
  'baseline: legacy goal has no contribution rows'
);
select public.test_assert(
  (select current_amount = 750000 from public.savings_goals where id = '40000000-0000-4000-8000-000000000001'),
  'baseline: legacy goal carries a hand-maintained balance'
);
select public.test_assert(
  has_table_privilege('authenticated', 'public.savings_goals', 'UPDATE'),
  'baseline: authenticated holds the table-level UPDATE grant'
);
select public.test_assert(
  not exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'savings_goals' and column_name = 'start_date'),
  'baseline: start_date does not exist yet'
);

-- =========================================================================
-- 3. Apply the migration (twice — the second apply proves replay safety)
-- =========================================================================
\i supabase/migrations/20261202000100_savings_goals_v2.sql

-- =========================================================================
-- 4. Backfill
-- =========================================================================
select public.test_assert_count(
  (select count(*) from public.savings_goal_contributions where goal_id = '40000000-0000-4000-8000-000000000001'),
  1,
  'backfill inserted exactly one opening deposit'
);
select public.test_assert(
  (select c.amount = 750000 and c.kind = 'deposit' and c.note = 'saldo awal'
          and c.workspace_id = '10000000-0000-4000-8000-000000000001'
          and c.user_id = '20000000-0000-4000-8000-000000000002'
     from public.savings_goal_contributions c
    where c.goal_id = '40000000-0000-4000-8000-000000000001'),
  'opening deposit mirrors the legacy balance, its workspace and its author'
);
select public.test_assert(
  (select current_amount = 750000 from public.savings_goals where id = '40000000-0000-4000-8000-000000000001'),
  'backfill recompute preserved the legacy balance'
);
select public.test_assert_count(
  (select count(*) from public.savings_goal_contributions where note = 'saldo awal'),
  1,
  'no opening deposit for goals that were already empty'
);

-- =========================================================================
-- 5. Column surface
-- =========================================================================
select public.test_assert(
  not exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'savings_goals'
                and column_name in ('description','start_date','image_path','achieved_at')
                and is_nullable = 'NO' and column_name <> 'start_date'),
  'description / image_path / achieved_at are nullable'
);
select public.test_assert(
  (select is_nullable = 'NO' and column_default is not null
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_goals' and column_name = 'start_date'),
  'start_date is not null with a default'
);
select public.test_assert(
  (select is_nullable = 'NO' and column_default = '''deposit''::text'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'savings_goal_contributions' and column_name = 'kind'),
  'contribution kind defaults to deposit'
);

-- =========================================================================
-- 6. Deposits: two members, sum, not read-modify-write
-- =========================================================================
set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);
insert into public.savings_goal_contributions (goal_id, workspace_id, amount)
values ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 100000);

select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002"}', true);
insert into public.savings_goal_contributions (goal_id, workspace_id, amount)
values ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 250000);

select public.test_assert(
  (select current_amount = 350000 from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'two deposits from two members sum to 350000'
);
select public.test_assert(
  (select is_achieved = false and achieved_at is null
     from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'goal below target is not achieved'
);
select public.test_assert(
  (select user_id = '20000000-0000-4000-8000-000000000002'
     from public.savings_goal_contributions
    where goal_id = '40000000-0000-4000-8000-000000000002' and amount = 250000),
  'the author is taken from the JWT, not from the client'
);

-- A member of workspace B (and A) cannot smuggle a row into A: the trigger
-- rewrites workspace_id from the goal before the policy is evaluated.
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);
insert into public.savings_goal_contributions (goal_id, workspace_id, amount)
values ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', 50000);
select public.test_assert(
  (select workspace_id = '10000000-0000-4000-8000-000000000001'
     from public.savings_goal_contributions
    where goal_id = '40000000-0000-4000-8000-000000000003'),
  'before-insert trigger overrides a spoofed workspace_id with the goal workspace'
);

-- =========================================================================
-- 7. Reaching the target, achieved_at set once, and withdraw reverting it
-- =========================================================================
insert into public.savings_goal_contributions (goal_id, workspace_id, amount)
values ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 170000);

select public.test_assert(
  (select current_amount = 520000 and is_achieved = true and achieved_at is not null
     from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'crossing the target marks the goal achieved and stamps achieved_at'
);

-- Remember the stamp, deposit again, and prove it did not move.
create temp table achieved_at_marker on commit drop as
select achieved_at from public.savings_goals where id = '40000000-0000-4000-8000-000000000002';

insert into public.savings_goal_contributions (goal_id, workspace_id, amount)
values ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 1000);

select public.test_assert(
  (select g.achieved_at = m.achieved_at
     from public.savings_goals g, achieved_at_marker m
    where g.id = '40000000-0000-4000-8000-000000000002'),
  'a further deposit leaves achieved_at untouched'
);

insert into public.savings_goal_contributions (goal_id, workspace_id, amount, kind)
values ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 100000, 'withdraw');

select public.test_assert(
  (select current_amount = 421000 and is_achieved = false and achieved_at is null
     from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'withdrawing below the target reverts achieved and clears achieved_at'
);

-- =========================================================================
-- 8. Withdraw guards
-- =========================================================================
select public.test_reject(
  $s$insert into public.savings_goal_contributions (goal_id, workspace_id, amount, kind)
     values ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 60000, 'withdraw')$s$,
  'P0001',
  '%withdraw exceeds goal balance%'
);
select public.test_assert(
  (select current_amount = 50000 from public.savings_goals where id = '40000000-0000-4000-8000-000000000003'),
  'a rejected withdraw leaves the balance untouched'
);

-- Withdrawing exactly the balance is allowed and floors at zero.
insert into public.savings_goal_contributions (goal_id, workspace_id, amount, kind)
values ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 50000, 'withdraw');
select public.test_assert(
  (select current_amount = 0 from public.savings_goals where id = '40000000-0000-4000-8000-000000000003'),
  'withdrawing the whole balance is allowed'
);

select public.test_reject(
  $s$insert into public.savings_goal_contributions (goal_id, workspace_id, amount, kind)
     values ('40000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 1000, 'transfer')$s$,
  '23514',
  null
);

-- =========================================================================
-- 9. Derived columns are not client-writable
-- =========================================================================
select public.test_assert(
  not has_table_privilege('authenticated', 'public.savings_goals', 'UPDATE'),
  'authenticated lost the table-level UPDATE grant'
);
select public.test_assert(
  has_column_privilege('authenticated', 'public.savings_goals', 'title', 'UPDATE'),
  'authenticated kept UPDATE on the form columns'
);
select public.test_assert(
  not has_column_privilege('authenticated', 'public.savings_goals', 'current_amount', 'UPDATE'),
  'current_amount is not client-writable'
);
select public.test_assert(
  not has_column_privilege('authenticated', 'public.savings_goals', 'is_achieved', 'UPDATE'),
  'is_achieved is not client-writable'
);
select public.test_assert(
  not has_column_privilege('authenticated', 'public.savings_goals', 'achieved_at', 'UPDATE'),
  'achieved_at is not client-writable'
);

select public.test_reject(
  $s$update public.savings_goals set current_amount = 1 where id = '40000000-0000-4000-8000-000000000002'$s$,
  '42501',
  null
);
select public.test_reject(
  $s$update public.savings_goals set is_achieved = true where id = '40000000-0000-4000-8000-000000000002'$s$,
  '42501',
  null
);

-- Positive control: the editable columns still update.
update public.savings_goals set title = 'Laptop baru' where id = '40000000-0000-4000-8000-000000000002';
select public.test_assert(
  (select title = 'Laptop baru' from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'a permitted column can still be updated'
);

-- Contributions are immutable: sgc_update is gone.
select public.test_assert_count(
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'savings_goal_contributions' and policyname = 'sgc_update'),
  0,
  'sgc_update policy is dropped'
);

-- =========================================================================
-- 10. Changing target_amount recomputes without recursing
-- =========================================================================
update public.savings_goals set target_amount = 400000 where id = '40000000-0000-4000-8000-000000000002';
select public.test_assert(
  (select is_achieved = true and achieved_at is not null
     from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'lowering the target below the saved total flips the goal to achieved'
);

update public.savings_goals set target_amount = 900000 where id = '40000000-0000-4000-8000-000000000002';
select public.test_assert(
  (select is_achieved = false and achieved_at is null
     from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'raising the target above the saved total reopens the goal'
);

-- A title-only update must not disturb the derived columns.
update public.savings_goals set title = 'Laptop impian' where id = '40000000-0000-4000-8000-000000000002';
select public.test_assert(
  (select current_amount = 421000 from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'a title-only update leaves current_amount alone'
);

-- =========================================================================
-- 11. Constraints
-- =========================================================================
select public.test_reject(
  $s$insert into public.savings_goals (workspace_id, title, target_amount, start_date, target_date)
     values ('10000000-0000-4000-8000-000000000001', 'Bad dates', 100000, '2026-05-01', '2026-04-01')$s$,
  '23514',
  null
);
select public.test_reject(
  $s$insert into public.savings_goals (workspace_id, title, target_amount)
     values ('10000000-0000-4000-8000-000000000001', 'Too big', 1000000000001)$s$,
  '23514',
  null
);
select public.test_reject(
  $s$update public.savings_goals
        set start_date = '2026-06-01', target_date = '2026-05-01'
      where id = '40000000-0000-4000-8000-000000000002'$s$,
  '23514',
  null
);
select public.test_reject(
  $s$update public.savings_goals
        set image_path = '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000003.jpg'
      where id = '40000000-0000-4000-8000-000000000002'$s$,
  '23514',
  null
);
select public.test_reject(
  $s$update public.savings_goals
        set image_path = '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000002.gif'
      where id = '40000000-0000-4000-8000-000000000002'$s$,
  '23514',
  null
);
update public.savings_goals
   set image_path = '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000002.webp'
 where id = '40000000-0000-4000-8000-000000000002';
select public.test_assert(
  (select image_path is not null from public.savings_goals where id = '40000000-0000-4000-8000-000000000002'),
  'a row-consistent image path is accepted'
);
select public.test_assert_count(
  (select count(*) from pg_constraint
    where conrelid = 'public.savings_goals'::regclass
      and conname in ('savings_goals_dates_ordered','savings_goals_target_max','savings_goals_image_path_matches_row')),
  3,
  'all three goal constraints exist'
);

-- =========================================================================
-- 12. Isolation: outsiders read nothing, write nothing
-- =========================================================================
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000006"}', true);
select public.test_assert_count(
  (select count(*) from public.savings_goals where workspace_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'an outsider cannot select goals of workspace A'
);
select public.test_assert_count(
  (select count(*) from public.savings_goal_contributions where workspace_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'an outsider cannot select contributions of workspace A'
);
select public.test_reject(
  $s$insert into public.savings_goal_contributions (goal_id, workspace_id, amount)
     values ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 1000)$s$,
  '42501',
  null
);

-- A member of workspace B is a stranger to workspace A.
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000005"}', true);
select public.test_assert_count(
  (select count(*) from public.savings_goals where workspace_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'a member of another workspace cannot select workspace A goals'
);
select public.test_assert_count(
  (select count(*) from public.savings_goals where workspace_id = '10000000-0000-4000-8000-000000000002'),
  1,
  'a member still sees its own workspace goal'
);

-- =========================================================================
-- 13. Storage: goal-images bucket, policies and path shape
-- =========================================================================
reset role;

select public.test_assert(
  (select not public from storage.buckets where id = 'goal-images'),
  'goal-images is private'
);
select public.test_assert(
  (select file_size_limit = 2097152 from storage.buckets where id = 'goal-images'),
  'goal-images enforces the 2 MiB limit'
);
select public.test_assert(
  (select allowed_mime_types @> array['image/jpeg','image/png','image/webp']
     and array_length(allowed_mime_types, 1) = 3
   from storage.buckets where id = 'goal-images'),
  'goal-images allows only the three permitted MIME types'
);
select public.test_assert_count(
  (select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname like 'goal_images_%'),
  4,
  'all four goal-images storage policies exist'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004"}', true);

insert into storage.objects (bucket_id, name, owner, owner_id)
values (
  'goal-images',
  '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000002.jpg',
  auth.uid(), auth.uid()::text
);
select public.test_assert_count(
  (select count(*) from storage.objects where bucket_id = 'goal-images'),
  1,
  'a member uploads and reads back its goal image'
);

-- Upsert of the same path is permitted (one image per goal).
update storage.objects
   set owner = auth.uid()
 where bucket_id = 'goal-images'
   and name = '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000002.jpg';
select public.test_assert_count(
  (select count(*) from storage.objects where bucket_id = 'goal-images'),
  1,
  're-uploading the same path replaces the single image'
);

select public.test_reject(
  $s$insert into storage.objects (bucket_id, name, owner_id)
     values ('goal-images',
     '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000002/extra.jpg',
     '20000000-0000-4000-8000-000000000004')$s$,
  '42501',
  null
);
select public.test_reject(
  $s$insert into storage.objects (bucket_id, name, owner_id)
     values ('goal-images',
     '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000002.gif',
     '20000000-0000-4000-8000-000000000004')$s$,
  '42501',
  null
);

select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000006"}', true);
select public.test_assert_count(
  (select count(*) from storage.objects where bucket_id = 'goal-images'),
  0,
  'an outsider cannot read goal images'
);
select public.test_reject(
  $s$insert into storage.objects (bucket_id, name, owner_id)
     values ('goal-images',
     '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000003.jpg',
     '20000000-0000-4000-8000-000000000006')$s$,
  '42501',
  null
);

select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000005"}', true);
select public.test_reject(
  $s$insert into storage.objects (bucket_id, name, owner_id)
     values ('goal-images',
     '10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000003.jpg',
     '20000000-0000-4000-8000-000000000005')$s$,
  '42501',
  null
);

-- =========================================================================
-- 14. Realtime membership
-- =========================================================================
reset role;

select public.test_assert_count(
  (select count(*) from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename in ('savings_goals','savings_goal_contributions')),
  2,
  'both savings tables are in the realtime publication'
);

-- =========================================================================
-- 15. Replay: a second apply changes nothing observable
-- =========================================================================
select count(*) as goals_before_replay, sum(current_amount) as total_before_replay
  from public.savings_goals \gset
select count(*) as contribs_before_replay
  from public.savings_goal_contributions \gset

\i supabase/migrations/20261202000100_savings_goals_v2.sql

select public.test_assert(
  (select count(*) = :goals_before_replay and sum(current_amount) = :total_before_replay
     from public.savings_goals),
  'replay leaves goals untouched'
);
select public.test_assert(
  (select count(*) = :contribs_before_replay from public.savings_goal_contributions),
  'replay inserts no duplicate opening deposit'
);
select public.test_assert_count(
  (select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname like 'goal_images_%'),
  4,
  'replay leaves exactly four goal-images policies'
);
select public.test_assert_count(
  (select count(*) from pg_trigger
    where tgrelid = 'public.savings_goal_contributions'::regclass
      and not tgisinternal
      and tgname in ('savings_goal_contributions_recompute','savings_goal_contributions_prepare')),
  2,
  'replay leaves exactly the two contribution triggers'
);
select public.test_assert_count(
  (select count(*) from pg_trigger
    where tgrelid = 'public.savings_goals'::regclass
      and not tgisinternal and tgname = 'savings_goals_target_recompute'),
  1,
  'replay leaves exactly one goal trigger'
);

-- =========================================================================
-- 16. Cascade delete still cleans contributions
-- =========================================================================
delete from public.savings_goals where id = '40000000-0000-4000-8000-000000000003';
select public.test_assert_count(
  (select count(*) from public.savings_goal_contributions where goal_id = '40000000-0000-4000-8000-000000000003'),
  0,
  'deleting a goal removes its contributions'
);

rollback;
