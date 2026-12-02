-- Savings goals v2 — dompet-bareng
--
-- The savings_goals / savings_goal_contributions tables already exist
-- (20261030000300) and are unused by the UI. This migration turns them into a
-- working feature without changing the envelope model: a contribution is a row
-- in savings_goal_contributions, and the goal's current_amount / is_achieved /
-- achieved_at are derived by the database from the SUM of those rows. Clients
-- never write the derived columns, so two members saving at the same time
-- cannot lose a deposit through read-modify-write.
--
-- Adds: description / start_date / image_path / achieved_at, contribution kind
-- (deposit | withdraw), guarded constraints, recompute + prepare triggers, a
-- private goal-images bucket with membership-scoped storage policies, and
-- realtime membership for both tables.
--
-- Replay safe: guarded column/constraint creation, drop policy if exists +
-- create policy pairs, drop trigger if exists + create trigger, bucket created
-- only when absent. An existing goal-images bucket with unexpected settings
-- raises instead of silently exposing new images.

-- =========================================================================
-- A. New columns
-- =========================================================================
alter table public.savings_goals
  add column if not exists description text;

alter table public.savings_goals
  add column if not exists start_date date not null default current_date;

alter table public.savings_goals
  add column if not exists image_path text;

alter table public.savings_goals
  add column if not exists achieved_at timestamptz;

alter table public.savings_goal_contributions
  add column if not exists kind text not null default 'deposit';

-- Legacy rows were inserted by hand before any UI existed, so a past
-- target_date can now sit beside a start_date of "today". Clamp the start so
-- the ordering check below can be installed without losing the row.
update public.savings_goals
   set start_date = target_date
 where target_date is not null
   and start_date > target_date;

-- =========================================================================
-- B. Constraints
--    Casts run only inside the branch whose regex already matched, so a
--    malformed path raises a check violation instead of an invalid-uuid error.
-- =========================================================================
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_goal_contributions'::regclass
      and conname = 'savings_goal_contributions_kind_valid'
  ) then
    alter table public.savings_goal_contributions
      add constraint savings_goal_contributions_kind_valid
      check (kind in ('deposit', 'withdraw'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_goals'::regclass
      and conname = 'savings_goals_dates_ordered'
  ) then
    alter table public.savings_goals
      add constraint savings_goals_dates_ordered
      check (target_date is null or target_date >= start_date);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_goals'::regclass
      and conname = 'savings_goals_target_max'
  ) then
    alter table public.savings_goals
      add constraint savings_goals_target_max
      check (target_amount <= 1000000000000);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.savings_goals'::regclass
      and conname = 'savings_goals_image_path_matches_row'
  ) then
    alter table public.savings_goals
      add constraint savings_goals_image_path_matches_row check (
        case
          when image_path is null then true
          when image_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$' then false
          else
            split_part(image_path, '/', 1)::uuid = workspace_id
            -- The second segment carries the extension, so strip it before the cast.
            and left(split_part(image_path, '/', 2), 36)::uuid = id
        end
      );
  end if;
end $$;

-- =========================================================================
-- C. Recompute function
--    Locks the goal row before summing. Under READ COMMITTED the lock makes a
--    concurrent recompute wait until the other contribution commits, so its
--    own SUM sees both rows instead of overwriting the total with a partial
--    one. SECURITY DEFINER (owner bypasses RLS) lets the trigger and the
--    backfill write derived columns after they are revoked from clients.
-- =========================================================================
create or replace function public.recompute_savings_goal(p_goal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric(15,2);
begin
  if p_goal_id is null then
    return;
  end if;

  perform 1
    from public.savings_goals
   where id = p_goal_id
     for update;

  if not found then
    -- The goal was deleted (cascade also removed its contributions).
    return;
  end if;

  select coalesce(sum(case kind when 'deposit' then amount else -amount end), 0)
    into v_total
    from public.savings_goal_contributions
   where goal_id = p_goal_id;

  update public.savings_goals
     set current_amount = greatest(v_total, 0),
         is_achieved = v_total >= target_amount,
         achieved_at = case
           when v_total >= target_amount then coalesce(achieved_at, now())
           else null
         end,
         updated_at = now()
   where id = p_goal_id;
end $$;

revoke all on function public.recompute_savings_goal(uuid) from public, anon, authenticated;

-- =========================================================================
-- D. Triggers
--    Contributions drive the total. The goal-side trigger exists because
--    lowering the target can flip is_achieved without a new contribution; it
--    fires only when target_amount actually changes, so the recompute UPDATE
--    (which never touches target_amount) cannot recurse.
-- =========================================================================
create or replace function public.savings_goal_contribution_recompute()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.recompute_savings_goal(coalesce(new.goal_id, old.goal_id));
  return null;
end $$;

revoke all on function public.savings_goal_contribution_recompute() from public, anon, authenticated;

drop trigger if exists savings_goal_contributions_recompute on public.savings_goal_contributions;
create trigger savings_goal_contributions_recompute
  after insert or update or delete on public.savings_goal_contributions
  for each row execute function public.savings_goal_contribution_recompute();

create or replace function public.savings_goal_target_recompute()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.recompute_savings_goal(new.id);
  return null;
end $$;

revoke all on function public.savings_goal_target_recompute() from public, anon, authenticated;

drop trigger if exists savings_goals_target_recompute on public.savings_goals;
create trigger savings_goals_target_recompute
  after update of target_amount on public.savings_goals
  for each row
  when (old.target_amount is distinct from new.target_amount)
  execute function public.savings_goal_target_recompute();

-- =========================================================================
-- E. Contribution insert guard
--    The workspace is taken from the goal, never from the client, and the
--    author is the authenticated user. coalesce(auth.uid(), new.user_id) keeps
--    the migration's own backfill insert working: auth.uid() is null there, so
--    the explicitly supplied created_by is preserved.
-- =========================================================================
create or replace function public.savings_goal_contribution_prepare()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_goal_workspace uuid;
  v_balance numeric(15,2);
begin
  select g.workspace_id
    into v_goal_workspace
    from public.savings_goals g
   where g.id = new.goal_id
     for update;

  if not found then
    raise exception 'savings goal % not found', new.goal_id;
  end if;

  new.workspace_id := v_goal_workspace;
  new.user_id := coalesce(auth.uid(), new.user_id);

  if new.kind = 'withdraw' then
    select coalesce(sum(case kind when 'deposit' then amount else -amount end), 0)
      into v_balance
      from public.savings_goal_contributions
     where goal_id = new.goal_id;

    if v_balance - new.amount < 0 then
      raise exception 'withdraw exceeds goal balance';
    end if;
  end if;

  return new;
end $$;

revoke all on function public.savings_goal_contribution_prepare() from public, anon, authenticated;

drop trigger if exists savings_goal_contributions_prepare on public.savings_goal_contributions;
create trigger savings_goal_contributions_prepare
  before insert on public.savings_goal_contributions
  for each row execute function public.savings_goal_contribution_prepare();

-- =========================================================================
-- F. Client write surface
--    Derived columns belong to the database. The table-level UPDATE grant is
--    revoked first: a column-level REVOKE is a no-op while the table-level
--    grant is still held. The granted columns are exactly what the goal form
--    edits. Contributions are immutable — a correction is a delete plus a new
--    deposit — so their UPDATE policy is removed.
-- =========================================================================
revoke update on public.savings_goals from anon, authenticated;
revoke update (current_amount, is_achieved, achieved_at) on public.savings_goals from anon, authenticated;
grant update (title, description, target_amount, start_date, target_date, icon, color, image_path)
  on public.savings_goals to authenticated;

drop policy if exists sgc_update on public.savings_goal_contributions;

-- =========================================================================
-- G. Backfill
--    A goal that predates contributions but already showed a balance gets one
--    opening deposit, then every goal is recomputed from its rows.
-- =========================================================================
insert into public.savings_goal_contributions (goal_id, workspace_id, user_id, amount, note, kind)
select g.id, g.workspace_id, g.created_by, g.current_amount, 'saldo awal', 'deposit'
  from public.savings_goals g
 where g.current_amount > 0
   and not exists (
     select 1
       from public.savings_goal_contributions c
      where c.goal_id = g.id
   );

select public.recompute_savings_goal(id) from public.savings_goals;

-- =========================================================================
-- H. Private bucket goal-images
--    Path shape: <workspace uuid>/<goal uuid>.<ext>
-- =========================================================================
do $$
declare is_public boolean;
begin
  select b.public into is_public
  from storage.buckets b where b.id = 'goal-images';

  if found then
    if is_public then
      raise exception 'Bucket goal-images already exists as PUBLIC; refusing to continue';
    end if;
  else
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'goal-images', 'goal-images', false, 2097152,
      array['image/jpeg', 'image/png', 'image/webp']
    );
  end if;
end $$;

drop policy if exists goal_images_member_select on storage.objects;
create policy goal_images_member_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'goal-images'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    -- Cast only after the shape matched, so names in other buckets never hit ::uuid.
    and case
      when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        then split_part(name, '/', 1)::uuid in (select public.user_workspace_ids(auth.uid()))
      else false
    end
  );

drop policy if exists goal_images_member_insert on storage.objects;
create policy goal_images_member_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'goal-images'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    -- Cast only after the shape matched, so names in other buckets never hit ::uuid.
    and case
      when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        then split_part(name, '/', 1)::uuid in (select public.user_workspace_ids(auth.uid()))
      else false
    end
  );

-- Re-uploading replaces the single image per goal (upsert: true on the client).
drop policy if exists goal_images_member_update on storage.objects;
create policy goal_images_member_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'goal-images'
    -- Cast only after the shape matched, so names in other buckets never hit ::uuid.
    and case
      when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        then split_part(name, '/', 1)::uuid in (select public.user_workspace_ids(auth.uid()))
      else false
    end
  )
  with check (
    bucket_id = 'goal-images'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    -- Cast only after the shape matched, so names in other buckets never hit ::uuid.
    and case
      when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        then split_part(name, '/', 1)::uuid in (select public.user_workspace_ids(auth.uid()))
      else false
    end
  );

drop policy if exists goal_images_member_delete on storage.objects;
create policy goal_images_member_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'goal-images'
    -- Cast only after the shape matched, so names in other buckets never hit ::uuid.
    and case
      when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/'
        then split_part(name, '/', 1)::uuid in (select public.user_workspace_ids(auth.uid()))
      else false
    end
  );

-- =========================================================================
-- I. Realtime
-- =========================================================================
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'savings_goals') then
      alter publication supabase_realtime add table public.savings_goals;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'savings_goal_contributions') then
      alter publication supabase_realtime add table public.savings_goal_contributions;
    end if;
  end if;
end $$;

-- =========================================================================
-- J. Supporting index
--    Every contribution insert/delete sums by goal_id inside the trigger; the
--    foreign key alone does not index it.
-- =========================================================================
create index if not exists savings_goal_contributions_goal_id_idx
  on public.savings_goal_contributions (goal_id);
