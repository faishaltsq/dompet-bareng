/**
 * Supabase data layer for savings goals.
 *
 * Derived columns (`current_amount`, `is_achieved`, `achieved_at`) belong to the
 * database: a trigger recomputes them from `savings_goal_contributions`, so this
 * module never sends them and never does a read-modify-write on a balance.
 * Postgres returns `numeric` as a string, so every row is normalized to numbers
 * at this boundary and the rest of the app only sees `Goal`.
 */

import { supabase } from './supabase';
import { removeGoalImage } from './goalImages';
import { toLocalDateString, type Goal, type LedgerRow } from './goals';

export type { LedgerRow } from './goals';

/** Explicit column list — `*` would leak future columns and break numeric typing. */
export const GOAL_COLUMNS =
  'id, workspace_id, created_by, title, description, target_amount, current_amount, ' +
  'start_date, target_date, icon, color, image_path, is_achieved, achieved_at, ' +
  'created_at, updated_at';

export const CONTRIBUTION_COLUMNS = 'id, goal_id, user_id, amount, kind, note, created_at';

/** Page size for the contribution history. */
export const CONTRIBUTION_PAGE_SIZE = 100;

/**
 * The history page above is for display only; per-member totals and streak
 * progress need every row, so they read a dedicated ledger with a much higher
 * cap instead of summing a truncated page.
 */
export const CONTRIBUTION_LEDGER_LIMIT = 1000;

export const CONTRIBUTION_LEDGER_COLUMNS = 'user_id, amount, kind, created_at';

/**
 * How many of a workspace's newest contributions the "last deposit per goal"
 * lookup scans. One query covers every goal on the Goals tab; a goal whose only
 * deposits are older than the window simply reports no date (the otter then
 * falls back to the percent-based moods).
 */
export const LAST_CONTRIBUTION_SCAN_LIMIT = 500;

export type GoalInput = {
  title: string;
  description?: string | null;
  target_amount: number;
  start_date: string;
  target_date: string | null;
  color?: string;
  icon?: string;
};

export type GoalContribution = {
  id: string;
  goal_id: string;
  user_id: string | null;
  amount: number;
  kind: 'deposit' | 'withdraw';
  note: string | null;
  created_at: string;
};

/** numeric(15,2) ceiling for target_amount. */
export const GOAL_TARGET_MAX = 1_000_000_000_000;
export const GOAL_TITLE_MAX = 60;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** DB row -> Goal. Coerces numeric strings and fills optional columns. */
function toGoal(row: Record<string, any>): Goal {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    created_by: row.created_by ?? null,
    title: String(row.title ?? ''),
    description: row.description ?? null,
    target_amount: toNumber(row.target_amount),
    current_amount: toNumber(row.current_amount),
    start_date: String(row.start_date ?? '').slice(0, 10),
    target_date: row.target_date == null ? null : String(row.target_date).slice(0, 10),
    icon: String(row.icon ?? 'flag-outline'),
    color: String(row.color ?? '#9E6747'),
    image_path: row.image_path ?? null,
    is_achieved: Boolean(row.is_achieved),
    achieved_at: row.achieved_at ?? null,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

/** DB row -> GoalContribution. */
function toContribution(row: Record<string, any>): GoalContribution {
  return {
    id: String(row.id),
    goal_id: String(row.goal_id),
    user_id: row.user_id ?? null,
    amount: toNumber(row.amount),
    kind: row.kind === 'withdraw' ? 'withdraw' : 'deposit',
    note: row.note ?? null,
    created_at: String(row.created_at ?? ''),
  };
}

export function validateGoalInput(input: GoalInput): { ok: true } | { ok: false; errorKey: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length === 0 || title.length > GOAL_TITLE_MAX) {
    return { ok: false, errorKey: 'goalErrTitle' };
  }

  const amount = input.target_amount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > GOAL_TARGET_MAX) {
    return { ok: false, errorKey: 'goalErrAmount' };
  }

  const start = input.start_date;
  if (typeof start !== 'string' || !DATE_RE.test(start)) {
    return { ok: false, errorKey: 'goalErrDates' };
  }

  if (input.target_date != null) {
    if (typeof input.target_date !== 'string' || !DATE_RE.test(input.target_date)) {
      return { ok: false, errorKey: 'goalErrDates' };
    }
    if (input.target_date < start) {
      return { ok: false, errorKey: 'goalErrDates' };
    }
  }

  return { ok: true };
}

/** Column payload for a goal write: only client-owned fields, never derived ones. */
function toWritableColumns(input: Partial<GoalInput>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};

  if (input.title !== undefined) payload.title = input.title.trim();
  if (input.description !== undefined) payload.description = input.description;
  if (input.target_amount !== undefined) payload.target_amount = input.target_amount;
  if (input.start_date !== undefined) payload.start_date = input.start_date;
  if (input.target_date !== undefined) payload.target_date = input.target_date;
  if (input.color !== undefined) payload.color = input.color;
  if (input.icon !== undefined) payload.icon = input.icon;

  return payload;
}

export async function listGoals(workspaceId: string): Promise<Goal[]> {
  const { data, error } = await supabase
    .from('savings_goals')
    .select(GOAL_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []).map((row: Record<string, any>) => toGoal(row));
}

export async function getGoal(goalId: string): Promise<Goal | null> {
  const { data, error } = await supabase
    .from('savings_goals')
    .select(GOAL_COLUMNS)
    .eq('id', goalId)
    .maybeSingle();

  if (error) throw error;
  return data ? toGoal(data as Record<string, any>) : null;
}

export async function createGoal(workspaceId: string, input: GoalInput): Promise<Goal> {
  const { data: auth } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from('savings_goals')
    .insert({
      workspace_id: workspaceId,
      created_by: auth?.user?.id ?? null,
      ...toWritableColumns(input),
    })
    .select(GOAL_COLUMNS)
    .single();

  if (error) throw error;
  return toGoal(data as Record<string, any>);
}

export async function updateGoal(
  goalId: string,
  patch: Partial<GoalInput> & { image_path?: string | null }
): Promise<Goal> {
  const payload = toWritableColumns(patch);
  if (patch.image_path !== undefined) payload.image_path = patch.image_path;

  const { data, error } = await supabase
    .from('savings_goals')
    .update(payload)
    .eq('id', goalId)
    .select(GOAL_COLUMNS)
    .single();

  if (error) throw error;
  return toGoal(data as Record<string, any>);
}

/** Deletes the picture first (best effort), then the row. */
export async function deleteGoal(goal: Goal): Promise<void> {
  await removeGoalImage(goal.image_path);

  const { error } = await supabase.from('savings_goals').delete().eq('id', goal.id);
  if (error) throw error;
}

/**
 * Adds a deposit or withdrawal and returns the goal as the trigger recomputed it.
 * The database rejects a withdrawal larger than the balance; that specific
 * failure is mapped onto the i18n key the UI already has.
 */
export async function addContribution(
  goalId: string,
  amount: number,
  kind: 'deposit' | 'withdraw',
  note?: string
): Promise<Goal> {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    throw new Error('Contribution amount must be greater than zero');
  }

  const { error } = await supabase.from('savings_goal_contributions').insert({
    goal_id: goalId,
    amount,
    kind,
    note: note ?? null,
  });

  if (error) {
    if (String(error.message ?? '').toLowerCase().includes('withdraw exceeds goal balance')) {
      throw new Error('goalErrWithdrawTooMuch');
    }
    throw error;
  }

  const goal = await getGoal(goalId);
  if (!goal) throw new Error('Goal not found after contribution');
  return goal;
}

export async function listContributions(goalId: string): Promise<GoalContribution[]> {
  const { data, error } = await supabase
    .from('savings_goal_contributions')
    .select(CONTRIBUTION_COLUMNS)
    .eq('goal_id', goalId)
    .order('created_at', { ascending: false })
    .limit(CONTRIBUTION_PAGE_SIZE);

  if (error) throw error;
  return (data ?? []).map((row: Record<string, any>) => toContribution(row));
}

export async function deleteContribution(id: string): Promise<void> {
  const { error } = await supabase.from('savings_goal_contributions').delete().eq('id', id);
  if (error) throw error;
}

/**
 * Every contribution of one goal as a lightweight ledger, oldest first.
 *
 * Deliberately separate from `listContributions`: that one is a display page
 * (100 rows, newest first), while per-member totals must see the whole ledger.
 * `sinceDate` is a local 'YYYY-MM-DD' and is sent as-is, i.e. it bounds from the
 * start of that day.
 */
export async function listContributionLedger(
  goalId: string,
  sinceDate?: string
): Promise<LedgerRow[]> {
  let query = supabase
    .from('savings_goal_contributions')
    .select(CONTRIBUTION_LEDGER_COLUMNS)
    .eq('goal_id', goalId);

  if (sinceDate) query = query.gte('created_at', sinceDate);

  const { data, error } = await query
    .order('created_at', { ascending: true })
    .limit(CONTRIBUTION_LEDGER_LIMIT);

  if (error) throw error;

  return ((data ?? []) as Array<Record<string, any>>).map((row) => ({
    user_id: row.user_id ?? null,
    amount: toNumber(row.amount),
    kind: row.kind === 'withdraw' ? 'withdraw' : 'deposit',
    created_at: String(row.created_at ?? ''),
  }));
}

/**
 * Local dates ('YYYY-MM-DD') of every deposit in the workspace since `sinceDate`.
 *
 * The weekly streak only needs days, not rows, so this reads one column at the
 * ledger cap and converts each timestamp to its local day — a 23:30 WIB deposit
 * belongs to that day, not to the previous UTC one. Newest first, so a truncated
 * scan drops the oldest weeks instead of the streak that is still running.
 */
export async function listDepositDates(workspaceId: string, sinceDate: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('savings_goal_contributions')
    .select('created_at')
    .eq('workspace_id', workspaceId)
    .eq('kind', 'deposit')
    .gte('created_at', sinceDate)
    .order('created_at', { ascending: false })
    .limit(CONTRIBUTION_LEDGER_LIMIT);

  if (error) throw error;

  return ((data ?? []) as Array<Record<string, any>>).map((row) =>
    toLocalDateString(String(row.created_at ?? ''))
  );
}

/**
 * Newest contribution timestamp per goal, for the whole workspace, in one query.
 *
 * Rows arrive newest first, so the first row seen for a goal_id is its latest
 * contribution. Returned keys are goal ids, values are the raw ISO timestamps —
 * the otter rules parse them into a local date themselves.
 */
export async function listLastContributionDates(workspaceId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from('savings_goal_contributions')
    .select('goal_id, created_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(LAST_CONTRIBUTION_SCAN_LIMIT);

  if (error) throw error;

  const newest: Record<string, string> = {};
  for (const row of (data ?? []) as Array<Record<string, any>>) {
    const goalId = row.goal_id == null ? '' : String(row.goal_id);
    if (!goalId || goalId in newest) continue;
    newest[goalId] = String(row.created_at ?? '');
  }
  return newest;
}
