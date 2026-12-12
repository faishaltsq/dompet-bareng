/**
 * Supabase data layer for savings challenges.
 *
 * Only the definition of a challenge is stored: the streak and the progress of
 * every kind are derived from the contribution ledger and from `transactions`,
 * so nothing here writes a counter. Postgres returns `numeric` as a string, so
 * every row is normalised to numbers at this boundary, like `goalsApi`.
 */

import { supabase } from './supabase';
import {
  NO_SPEND_EXCLUDED_CATEGORIES,
  isChallengeKind,
  isChallengePeriod,
  saveRegularEndDate,
  type Challenge,
  type ChallengeKind,
  type ChallengePeriod,
} from './challenges';
import { daysBetween } from './goals';
import { EXPENSE_CATEGORIES } from './transactionInput.cjs';

/** Explicit column list — `*` would leak future columns and break numeric typing. */
export const CHALLENGE_COLUMNS =
  'id, workspace_id, created_by, kind, goal_id, unit_amount, target_count, ' +
  'start_date, end_date, ended_at, created_at, title, category, period';

/** Newest 50 is more than a workspace ever shows; finished ones age out first. */
export const CHALLENGE_LIST_LIMIT = 50;

/** Rows per page of an expense scan (PostgREST's default row cap). */
export const CHALLENGE_SCAN_LIMIT = 1000;

/** A year of a busy shared wallet fits many times over; the cap only stops a runaway loop. */
export const CHALLENGE_SCAN_MAX_PAGES = 20;

/** Same ranges as `savings_challenges_weekly_52_valid`. */
export const CHALLENGE_UNIT_MIN = 1000;
export const CHALLENGE_UNIT_MAX = 10_000_000;

/** Same ranges as `savings_challenges_save_regular_valid` / `_spend_cap_valid` / `_no_spend_valid`. */
export const CHALLENGE_TARGET_MIN = 1;
export const CHALLENGE_AMOUNT_MIN = 1000;
export const CHALLENGE_AMOUNT_MAX = 1_000_000_000;
export const CHALLENGE_LONG_TARGET_MAX = 366;
export const CHALLENGE_LONG_SPAN_DAYS = 365;

/** Same rule as `savings_challenges_title_valid`. */
export const CHALLENGE_TITLE_MAX = 40;

export type ChallengeInput = {
  kind: ChallengeKind;
  goal_id?: string | null;
  unit_amount?: number | null;
  target_count?: number | null;
  start_date: string;
  /** Ignored for `save_regular`: the end follows from the start, the period and the count. */
  end_date: string;
  title?: string | null;
  category?: string | null;
  period?: ChallengePeriod | null;
};

type Validation = { ok: true } | { ok: false; errorKey: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const fail = (errorKey: string): Validation => ({ ok: false, errorKey });

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toNullableInt(value: unknown): number | null {
  const parsed = toNullableNumber(value);
  return parsed == null ? null : Math.round(parsed);
}

function toNullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

/** A name worth storing: trimmed, or null when nothing is left. */
function cleanTitle(title: string | null | undefined): string | null {
  const trimmed = title?.trim();
  return trimmed ? trimmed : null;
}

function inRange(value: number | null | undefined, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isWholeInRange(value: number | null | undefined, min: number, max: number): value is number {
  return inRange(value, min, max) && Number.isInteger(value);
}

/** PostgREST `in` list: `("Tagihan")`, with quotes escaped so a category can't break out. */
function postgrestInList(values: readonly string[]): string {
  const quoted = values.map(
    (value) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  );
  return `(${quoted.join(',')})`;
}

/** DB row -> Challenge, or null for a kind this build does not know how to draw. */
function toChallenge(row: Record<string, any>): Challenge | null {
  if (!isChallengeKind(row.kind)) return null;

  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    created_by: row.created_by ?? null,
    kind: row.kind,
    goal_id: row.goal_id == null ? null : String(row.goal_id),
    unit_amount: toNullableNumber(row.unit_amount),
    target_count: toNullableInt(row.target_count),
    start_date: String(row.start_date ?? '').slice(0, 10),
    end_date: String(row.end_date ?? '').slice(0, 10),
    ended_at: row.ended_at ?? null,
    created_at: String(row.created_at ?? ''),
    title: toNullableText(row.title),
    category: toNullableText(row.category),
    period: isChallengePeriod(row.period) ? row.period : null,
  };
}

/**
 * Mirrors the table's checks so a screen can show a key instead of an insert
 * error, one key per user-editable field, the same way `validateGoalInput` maps
 * a field to `goalErr*`. Fields a kind does not use are not checked here:
 * `toWritableColumns` drops them before the write.
 */
export function validateChallengeInput(input: ChallengeInput): Validation {
  const dated =
    DATE_RE.test(input.start_date) &&
    DATE_RE.test(input.end_date) &&
    input.end_date >= input.start_date;

  if (!dated) return fail('challengeErrRangeTooLong');

  const span = daysBetween(input.start_date, input.end_date);

  if (input.kind === 'weekly_52') {
    if (!input.goal_id) return fail('challengeErrGoalRequired');
    if (!inRange(input.unit_amount, CHALLENGE_UNIT_MIN, CHALLENGE_UNIT_MAX)) {
      return fail('challengeErrUnitRange');
    }
    if (input.target_count != null) return fail('challengeErrTargetRange');
    return { ok: true };
  }

  // Every other kind can carry a typed name.
  if (input.title != null) {
    const length = input.title.trim().length;
    if (length < 1 || length > CHALLENGE_TITLE_MAX) return fail('challengeErrTitle');
  }

  if (input.kind === 'no_spend' || input.kind === 'spend_cap') {
    if (input.category != null && !EXPENSE_CATEGORIES.includes(input.category)) {
      return fail('challengeErrCategory');
    }
  }

  if (input.kind === 'no_spend') {
    const target = input.target_count;
    if (!isWholeInRange(target, CHALLENGE_TARGET_MIN, CHALLENGE_LONG_TARGET_MAX)) {
      return fail('challengeErrTargetRange');
    }
    if (span > CHALLENGE_LONG_SPAN_DAYS) return fail('challengeErrRangeTooLong');
    // A target longer than the window can never be reached.
    if (target > span + 1) return fail('challengeErrTargetRange');
    return { ok: true };
  }

  if (input.kind === 'save_regular') {
    if (!input.goal_id) return fail('challengeErrGoalRequired');
    if (!inRange(input.unit_amount, CHALLENGE_AMOUNT_MIN, CHALLENGE_AMOUNT_MAX)) {
      return fail('challengeErrAmountRange');
    }
    const count = input.target_count;
    if (
      !isChallengePeriod(input.period) ||
      !isWholeInRange(count, 1, CHALLENGE_LONG_TARGET_MAX)
    ) {
      return fail('challengeErrCountRange');
    }
    const end = saveRegularEndDate(input.start_date, input.period, count);
    if (daysBetween(input.start_date, end) > CHALLENGE_LONG_SPAN_DAYS) {
      return fail('challengeErrCountRange');
    }
    return { ok: true };
  }

  if (input.kind === 'spend_cap') {
    if (!inRange(input.unit_amount, CHALLENGE_AMOUNT_MIN, CHALLENGE_AMOUNT_MAX)) {
      return fail('challengeErrAmountRange');
    }
    if (input.target_count != null) return fail('challengeErrTargetRange');
    if (span > CHALLENGE_LONG_SPAN_DAYS) return fail('challengeErrRangeTooLong');
    return { ok: true };
  }

  // Unreachable from the screens; keep the guard so a stale value can't be
  // written as a kind the table would reject.
  return fail('challengeErrTargetRange');
}

/**
 * Column payload built per kind, so the XORs of the table's checks can never be
 * violated by a stray field the caller passed along. Preset payloads are exactly
 * what the first release wrote.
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

  const title = cleanTitle(input.title);

  if (input.kind === 'save_regular') {
    const period = input.period ?? 'day';
    const count = input.target_count ?? 1;
    return {
      kind: 'save_regular',
      title,
      goal_id: input.goal_id ?? null,
      unit_amount: input.unit_amount ?? null,
      target_count: input.target_count ?? null,
      period: input.period ?? null,
      start_date: input.start_date,
      end_date: saveRegularEndDate(input.start_date, period, count),
    };
  }

  if (input.kind === 'spend_cap') {
    return {
      kind: 'spend_cap',
      title,
      goal_id: null,
      unit_amount: input.unit_amount ?? null,
      target_count: null,
      category: input.category ?? null,
      start_date: input.start_date,
      end_date: input.end_date,
    };
  }

  return {
    kind: 'no_spend',
    ...(title ? { title } : {}),
    goal_id: null,
    unit_amount: null,
    target_count: input.target_count ?? null,
    ...(input.category ? { category: input.category } : {}),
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
  return ((data ?? []) as Array<Record<string, any>>)
    .map((row) => toChallenge(row))
    .filter((challenge): challenge is Challenge => challenge !== null);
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
  const created = toChallenge(data as Record<string, any>);
  if (!created) throw new Error('challengeErrTargetRange');
  return created;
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

type ScanPage = PromiseLike<{ data: unknown[] | null; error: unknown }>;

/**
 * Reads every page of a scan: a year-long window of a shared wallet can hold
 * more expenses than one response returns, and a missing page would turn
 * spending days into clean ones and understate a cap.
 */
async function scanAllPages(
  fetchPage: (from: number, to: number) => ScanPage
): Promise<Array<Record<string, any>>> {
  const rows: Array<Record<string, any>> = [];
  for (let page = 0; page < CHALLENGE_SCAN_MAX_PAGES; page++) {
    const from = page * CHALLENGE_SCAN_LIMIT;
    const { data, error } = await fetchPage(from, from + CHALLENGE_SCAN_LIMIT - 1);
    if (error) throw error;
    const batch = (data ?? []) as Array<Record<string, any>>;
    rows.push(...batch);
    if (batch.length < CHALLENGE_SCAN_LIMIT) break;
  }
  return rows;
}

/**
 * Expenses of a workspace inside [start, end]: one category when given,
 * otherwise everything except the bills that never break a challenge. Ordered
 * newest first with the id as a tiebreaker, so pages never overlap or skip.
 */
function expenseScan(
  columns: string,
  workspaceId: string,
  start: string,
  end: string,
  category: string | null | undefined,
  from: number,
  to: number
): ScanPage {
  const base = supabase
    .from('transactions')
    .select(columns)
    .eq('workspace_id', workspaceId)
    .eq('type', 'expense')
    .gte('transaction_date', start)
    .lte('transaction_date', end);

  const filtered = category
    ? base.eq('category', category)
    : base.not('category', 'in', postgrestInList(NO_SPEND_EXCLUDED_CATEGORIES));

  return filtered
    .order('transaction_date', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to) as unknown as ScanPage;
}

/** Distinct local dates that had a counted expense inside [start, end]. */
export async function listExpenseDates(
  workspaceId: string,
  start: string,
  end: string,
  category?: string | null
): Promise<string[]> {
  const rows = await scanAllPages((from, to) =>
    expenseScan('transaction_date', workspaceId, start, end, category, from, to)
  );

  const dates = new Set<string>();
  for (const row of rows) {
    const date = String(row.transaction_date ?? '').slice(0, 10);
    if (date) dates.add(date);
  }
  return [...dates];
}

/** Total of the counted expenses inside [start, end], for a spending cap. */
export async function sumExpenses(
  workspaceId: string,
  start: string,
  end: string,
  category?: string | null
): Promise<number> {
  const rows = await scanAllPages((from, to) =>
    expenseScan('amount', workspaceId, start, end, category, from, to)
  );

  let total = 0;
  for (const row of rows) {
    const amount = toNullableNumber(row.amount);
    if (amount != null) total += amount;
  }
  return total;
}
