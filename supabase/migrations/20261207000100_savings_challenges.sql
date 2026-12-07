-- Savings challenges — dompet-bareng
--
-- Stores the definition of a savings challenge only. Streak progress and
-- challenge progress are derived in the app from goal contributions and
-- transactions, so this table never tracks progress.
--
-- Two kinds:
--   weekly_52  — pick a goal and a unit amount; week n asks for n × unit.
--   no_spend   — spend nothing for target_count days inside a <= 31-day window
--                (regular bills are excluded by the app, not by this table).
--
-- Replay safe: create table if not exists, guarded constraints, drop policy
-- if exists + create policy pairs, index if not exists, guarded realtime
-- membership.

create table if not exists public.savings_challenges (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  kind text not null,
  goal_id uuid references public.savings_goals(id) on delete cascade,
  unit_amount numeric(15,2),
  target_count integer,
  start_date date not null default current_date,
  end_date date not null,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.savings_challenges enable row level security;

-- =========================================================================
-- A. Constraints
-- =========================================================================
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass
      and conname = 'savings_challenges_kind_valid'
  ) then
    alter table public.savings_challenges
      add constraint savings_challenges_kind_valid
      check (kind in ('weekly_52', 'no_spend'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass
      and conname = 'savings_challenges_dates_ordered'
  ) then
    alter table public.savings_challenges
      add constraint savings_challenges_dates_ordered
      check (end_date >= start_date);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass
      and conname = 'savings_challenges_weekly_52_valid'
  ) then
    alter table public.savings_challenges
      add constraint savings_challenges_weekly_52_valid
      check (
        kind <> 'weekly_52'
        or (
          goal_id is not null
          and unit_amount is not null
          and unit_amount between 1000 and 10000000
          and target_count is null
        )
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_challenges'::regclass
      and conname = 'savings_challenges_no_spend_valid'
  ) then
    alter table public.savings_challenges
      add constraint savings_challenges_no_spend_valid
      check (
        kind <> 'no_spend'
        or (
          goal_id is null
          and unit_amount is null
          and target_count is not null
          and target_count between 1 and 31
          and end_date - start_date <= 30
        )
      );
  end if;
end $$;

-- =========================================================================
-- B. Policies: workspace members only, and a weekly-52 goal must live in
--    the same workspace as the challenge.
-- =========================================================================
drop policy if exists sch_select on public.savings_challenges;
create policy sch_select on public.savings_challenges
  for select to authenticated
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));

drop policy if exists sch_insert on public.savings_challenges;
create policy sch_insert on public.savings_challenges
  for insert to authenticated
  with check (
    workspace_id in (select public.user_workspace_ids(auth.uid()))
    and (
      goal_id is null
      or exists (
        select 1
          from public.savings_goals g
         where g.id = savings_challenges.goal_id
           and g.workspace_id = savings_challenges.workspace_id
      )
    )
  );

drop policy if exists sch_update on public.savings_challenges;
create policy sch_update on public.savings_challenges
  for update to authenticated
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));

drop policy if exists sch_delete on public.savings_challenges;
create policy sch_delete on public.savings_challenges
  for delete to authenticated
  using (workspace_id in (select public.user_workspace_ids(auth.uid())));

-- =========================================================================
-- C. Client write surface
--    Ending a challenge is the only client-driven change; the definition is
--    immutable once created (stop it and start a new one instead).
-- =========================================================================
revoke update on public.savings_challenges from authenticated;
grant update (ended_at) on public.savings_challenges to authenticated;

-- =========================================================================
-- D. Supporting index: the Goals tab lists by workspace, newest first.
-- =========================================================================
create index if not exists savings_challenges_workspace_start_idx
  on public.savings_challenges (workspace_id, start_date desc);

-- =========================================================================
-- E. Realtime
-- =========================================================================
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'savings_challenges') then
      alter publication supabase_realtime add table public.savings_challenges;
    end if;
  end if;
end $$;
