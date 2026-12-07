/**
 * Supabase data layer for savings challenges.
 *
 * Only the definition of a challenge is stored: the streak and the progress of
 * both kinds are derived from the contribution ledger and from `transactions`,
 * so nothing here writes a counter. Postgres returns `numeric` as a string, so
 * every row is normalised to numbers at this boundary, like `goalsApi`.
 */

import { supabase } from './supabase';
import {
  NO_SPEND_EXCLUDED_CATEGORIES,
  type Challenge,
  type ChallengeKind,
} from './challenges';
import { daysBetween } from './goals';

/** Explicit column list — `*` would leak future columns and break numeric typing. */
export const CHALLENGE_COLUMNS =
  'id, workspace_id, created_by, kind, goal_id, unit_amount, target_count, ' +
  'start_date, end_date, ended_at, created_at';

/** Newest 50 is more than a workspace ever shows; finished ones age out first. */
export const CHALLENGE_LIST_LIMIT = 50;

/** Row cap for the no-spend scan; one row per expense day. */
export const CHALLENGE_SCAN_LIMIT = 1000;

/** Same ranges as `savings_challenges_weekly_52_valid` / `_no_spend_valid`. */
export const CHALLENGE_UNIT_MIN = 1000;
export const CHALLENGE_UNIT_MAX = 10_000_000;
export const CHALLENGE_TARGET_MIN = 1;
export const CHALLENGE_TARGET_MAX = 31;
export const CHALLENGE_MAX_SPAN_DAYS = 30;

export type ChallengeInput = {
  kind: ChallengeKind;
  goal_id?: string | null;
  unit_amount?: number | null;
  target_count?: number | null;
  start_date: string;
  end_date: string;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toNullableInt(value: unknown): number | null {
  const parsed = toNullableNumber(value);
  return parsed == null ? null : Math.round(parsed);
}

/** PostgREST `in` list: `("Tagihan")`, with quotes escaped so a category can't break out. */
function postgrestInList(values: readonly string[]): string {
  const quoted = values.map(
    (value) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  );
  return `(${quoted.join(',')})`;
}

/** DB row -> Challenge. */
function toChallenge(row: Record<string, any>): Challenge {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    created_by: row.created_by ?? null,
    kind: row.kind === 'no_spend' ? 'no_spend' : 'weekly_52',
    goal_id: row.goal_id == null ? null : String(row.goal_id),
    unit_amount: toNullableNumber(row.unit_amount),
    target_count: toNullableInt(row.target_count),
    start_date: String(row.start_date ?? '').slice(0, 10),
    end_date: String(row.end_date ?? '').slice(0, 10),
    ended_at: row.ended_at ?? null,
    created_at: String(row.created_at ?? ''),
  };
}

/**
 * Mirrors the table's checks so the sheet can show a key instead of an insert
 * error. The four keys are one per user-editable field, the same way
 * `validateGoalInput` maps a field to `goalErr*`.
 */
export function validateChallengeInput(
  input: ChallengeInput
): { ok: true } | { ok: false; errorKey: string } {
  const dated =
    DATE_RE.test(input.start_date) &&
    DATE_RE.test(input.end_date) &&
    input.end_date >= input.start_date;

  if (!dated) return { ok: false, errorKey: 'challengeErrRangeTooLong' };

  if (input.kind === 'weekly_52') {
    if (!input.goal_id) return { ok: false, errorKey: 'challengeErrGoalRequired' };

    const unit = input.unit_amount;
    if (
      typeof unit !== 'number' ||
      !Number.isFinite(unit) ||
      unit < CHALLENGE_UNIT_MIN ||
      unit > CHALLENGE_UNIT_MAX
    ) {
      return { ok: false, errorKey: 'challengeErrUnitRange' };
    }

    if (input.target_count != null) return { ok: false, errorKey: 'challengeErrTargetRange' };
    return { ok: true };
  }

  if (input.kind === 'no_spend') {
    const target = input.target_count;
    if (
      typeof target !== 'number' ||
      !Number.isInteger(target) ||
      target < CHALLENGE_TARGET_MIN ||
      target > CHALLENGE_TARGET_MAX
    ) {
      return { ok: false, errorKey: 'challengeErrTargetRange' };
    }

    if (daysBetween(input.start_date, input.end_date) > CHALLENGE_MAX_SPAN_DAYS) {
      return { ok: false, errorKey: 'challengeErrRangeTooLong' };
    }
    return { ok: true };
  }

  // Unreachable from the sheet (two chips); keep the guard so a stale row can't
  // be written as a third kind the table would reject.
  return { ok: false, errorKey: 'challengeErrTargetRange' };
}

/**
 * Column payload built per kind, so the XOR of the table's checks can never be
 * violated by a stray field the caller passed along.
 */
function toWritableColumns(input: ChallengeInput): Record<string, unknown> {
  if (input.kind === 'weekly_52') {
    return {
      kind: 'weekly_52',
      goal_id: input.goal_id ?? null,
      unit_amount: input.unit_amount ?? null,
      target_count: null,
      start_date: input.start_date,
      end_date: input.end_date,
    };
  }

  return {
    kind: 'no_spend',
    goal_id: null,
    unit_amount: null,
    target_count: input.target_count ?? null,
    start_date: input.start_date,
    end_date: input.end_date,
  };
}

export async function listChallenges(workspaceId: string): Promise<Challenge[]> {
  const { data, error } = await supabase
    .from('savings_challenges')
    .select(CHALLENGE_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('start_date', { ascending: false })
    .limit(CHALLENGE_LIST_LIMIT);

  if (error) throw error;
  return ((data ?? []) as Array<Record<string, any>>).map((row) => toChallenge(row));
}

export async function createChallenge(workspaceId: string, input: ChallengeInput): Promise<Challenge> {
  const { data: auth } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from('savings_challenges')
    .insert({
      workspace_id: workspaceId,
      created_by: auth?.user?.id ?? null,
      ...toWritableColumns(input),
    })
    .select(CHALLENGE_COLUMNS)
    .single();

  if (error) throw error;
  return toChallenge(data as Record<string, any>);
}

/** Stopping is the only update the table grants: it stamps `ended_at` and keeps the row. */
export async function endChallenge(id: string): Promise<void> {
  const { error } = await supabase
    .from('savings_challenges')
    .update({ ended_at: new Date().toISOString() })
    .eq('id', id);

  if (error) throw error;
}

export async function deleteChallenge(id: string): Promise<void> {
  const { error } = await supabase.from('savings_challenges').delete().eq('id', id);
  if (error) throw error;
}

/**
 * Distinct local dates that had an expense inside [start, end], skipping the
 * categories that don't break a no-spend day. Rows come newest first so a
 * truncated scan keeps the days closest to today.
 */
export async function listExpenseDates(
  workspaceId: string,
  start: string,
  end: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from('transactions')
    .select('transaction_date')
    .eq('workspace_id', workspaceId)
    .eq('type', 'expense')
    .gte('transaction_date', start)
    .lte('transaction_date', end)
    .not('category', 'in', postgrestInList(NO_SPEND_EXCLUDED_CATEGORIES))
    .order('transaction_date', { ascending: false })
    .limit(CHALLENGE_SCAN_LIMIT);

  if (error) throw error;

  const dates = new Set<string>();
  for (const row of (data ?? []) as Array<Record<string, any>>) {
    const date = String(row.transaction_date ?? '').slice(0, 10);
    if (date) dates.add(date);
  }
  return [...dates];
}
