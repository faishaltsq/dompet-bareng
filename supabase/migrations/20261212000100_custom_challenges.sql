-- Custom savings challenges — dompet-bareng
--
-- Lets a workspace define its own challenge instead of only the two presets.
-- The table still stores definitions only: progress keeps being derived in the
-- app from goal contributions and transactions.
--
-- New columns (all nullable, so preset rows are untouched):
--   title     — the name the user typed (presets keep null and use app copy)
--   category  — expense category a spending challenge watches; null = every
--               category except the bills the app excludes
--   period    — 'day' | 'week' | 'month' for save_regular only
--
-- Kinds after this migration:
--   weekly_52     — unchanged.
--   no_spend      — target_count clean days inside [start_date, end_date]; the
--                   window may now span up to a year and may watch one category.
--   save_regular  — deposit unit_amount every period, target_count times, into
--                   goal_id. end_date is the day before period target_count + 1
--                   (months are anchored on the start day and clamped to the
--                   month's last day, like Postgres date + interval).
--   spend_cap     — spend at most unit_amount in category between the dates.
--
-- The two widened checks keep their original names, so replaying the
-- 20261207000100 migration afterwards finds them and never re-adds the old,
-- stricter definitions.
--
-- Replay safe: add column if not exists, drop constraint if exists + add.

alter table public.savings_challenges add column if not exists title text;
alter table public.savings_challenges add column if not exists category text;
alter table public.savings_challenges add column if not exists period text;

-- =========================================================================
-- A. Widened checks (same names as 20261207000100)
-- =========================================================================
alter table public.savings_challenges drop constraint if exists savings_challenges_kind_valid;
alter table public.savings_challenges
  add constraint savings_challenges_kind_valid
  check (kind in ('weekly_52', 'no_spend', 'save_regular', 'spend_cap'));

alter table public.savings_challenges drop constraint if exists savings_challenges_no_spend_valid;
alter table public.savings_challenges
  add constraint savings_challenges_no_spend_valid
  check (
    kind <> 'no_spend'
    or (
      goal_id is null
      and unit_amount is null
      and target_count is not null
      and target_count between 1 and 366
      and end_date - start_date <= 365
      and target_count <= end_date - start_date + 1
    )
  );

-- =========================================================================
-- B. New kinds
-- =========================================================================
alter table public.savings_challenges drop constraint if exists savings_challenges_save_regular_valid;
alter table public.savings_challenges
  add constraint savings_challenges_save_regular_valid
  check (
    kind <> 'save_regular'
    or (
      goal_id is not null
      and unit_amount is not null
      and unit_amount between 1000 and 1000000000
      and target_count is not null
      and target_count between 1 and 366
      and period is not null
      -- Listed here too: an unknown period would turn the CASE below into NULL,
      -- and a NULL check passes.
      and period in ('day', 'week', 'month')
      and end_date - start_date <= 365
      and end_date = case period
        when 'day' then start_date + (target_count - 1)
        when 'week' then start_date + (7 * target_count - 1)
        when 'month' then (start_date + make_interval(months => target_count))::date - 1
      end
    )
  );

alter table public.savings_challenges drop constraint if exists savings_challenges_spend_cap_valid;
alter table public.savings_challenges
  add constraint savings_challenges_spend_cap_valid
  check (
    kind <> 'spend_cap'
    or (
      goal_id is null
      and unit_amount is not null
      and unit_amount between 1000 and 1000000000
      and target_count is null
      and end_date - start_date <= 365
    )
  );

-- =========================================================================
-- C. Column rules shared by every kind
-- =========================================================================
alter table public.savings_challenges drop constraint if exists savings_challenges_period_valid;
alter table public.savings_challenges
  add constraint savings_challenges_period_valid
  check (
    (kind = 'save_regular') = (period is not null)
    and (period is null or period in ('day', 'week', 'month'))
  );

alter table public.savings_challenges drop constraint if exists savings_challenges_category_valid;
alter table public.savings_challenges
  add constraint savings_challenges_category_valid
  check (
    category is null
    or (
      kind in ('no_spend', 'spend_cap')
      and category = btrim(category)
      and char_length(category) between 1 and 40
    )
  );

alter table public.savings_challenges drop constraint if exists savings_challenges_title_valid;
alter table public.savings_challenges
  add constraint savings_challenges_title_valid
  check (
    title is null
    or (title = btrim(title) and char_length(title) between 1 and 40)
  );

-- The client write surface is unchanged: only ended_at is updatable, so a
-- custom definition is as immutable as a preset one.
