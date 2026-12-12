import type { OtterVariant } from '@/components/OtterMascot';
import { Colors } from '@/constants/theme';

export type Goal = {
  id: string;
  workspace_id: string;
  created_by: string | null;
  title: string;
  description: string | null;
  target_amount: number;
  current_amount: number;
  start_date: string;
  target_date: string | null; // 'YYYY-MM-DD'
  icon: string;
  color: string;
  image_path: string | null;
  is_achieved: boolean;
  achieved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type GoalStatus = 'active' | 'achieved' | 'overdue';

export type GoalPace = 'ahead' | 'on_track' | 'behind' | 'no_deadline';

export type GoalSummary = {
  status: GoalStatus;
  percent: number; // 0..100, dibulatkan
  remaining: number;
  daysLeft: number | null; // null tanpa target_date; 0 = hari ini
  expectedPercent: number | null; // persen ideal hari ini menurut garis lurus start→target
  pace: GoalPace;
  perMonthNeeded: number | null; // remaining / sisa bulan (min 1), dibulatkan ke atas ke 1000
  perDayNeeded: number | null;
};

export type GoalSpeechKey =
  | 'goalOtterAchieved'
  | 'goalOtterOverdue'
  | 'goalOtterFresh'
  | 'goalOtterSleepy'
  | 'goalOtterAhead'
  | 'goalOtterOnTrack'
  | 'goalOtterBehind'
  | 'goalOtterUrgent'
  | 'goalOtterNoDeadline';

export type GoalOtter = { variant: OtterVariant; speechKey: GoalSpeechKey };

/** One contribution as the per-member totals need it — no ids or notes. */
export type LedgerRow = {
  user_id: string | null;
  amount: number;
  kind: 'deposit' | 'withdraw';
  created_at: string;
};

export type ContributorShare = {
  userId: string | null;
  total: number;
  share: number; // 0..1 of the positive net saved
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 'YYYY-MM-DD' di zona lokal (bukan toISOString() yang UTC). */
export function localToday(now?: Date): string {
  return formatLocalDate(now ?? new Date());
}

/** Selisih hari utuh antara dua 'YYYY-MM-DD' (b - a), bebas zona waktu. */
export function daysBetween(a: string, b: string): number {
  const [aYear, aMonth, aDay] = a.split('-').map(Number);
  const [bYear, bMonth, bDay] = b.split('-').map(Number);
  const aUtc = Date.UTC(aYear, aMonth - 1, aDay);
  const bUtc = Date.UTC(bYear, bMonth - 1, bDay);
  return Math.round((bUtc - aUtc) / MS_PER_DAY);
}

/** Timestamp ISO/normal apa pun -> 'YYYY-MM-DD' lokal. */
export function toLocalDateString(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return formatLocalDate(date);
}

function roundUpToThousand(value: number): number {
  return Math.ceil(value / 1000) * 1000;
}

function computePercent(currentAmount: number, targetAmount: number): number {
  if (targetAmount <= 0) return 0; // only the form preview has no target yet
  const raw = (currentAmount / targetAmount) * 100;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

function computeExpectedPercent(startDate: string, targetDate: string, today: string): number {
  const totalDays = daysBetween(startDate, targetDate);
  if (totalDays <= 0) return 100;
  const elapsedDays = daysBetween(startDate, today);
  const raw = (elapsedDays / totalDays) * 100;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

function computePace(percent: number, expectedPercent: number | null): GoalPace {
  if (expectedPercent === null) return 'no_deadline';
  const delta = percent - expectedPercent;
  if (delta >= 10) return 'ahead';
  if (delta >= -10) return 'on_track';
  return 'behind';
}

export function computeGoalStatus(goal: Goal, today?: string): GoalSummary {
  const todayStr = today ?? localToday();

  const percent = computePercent(goal.current_amount, goal.target_amount);
  const remaining = Math.max(0, goal.target_amount - goal.current_amount);

  const status: GoalStatus = goal.is_achieved
    ? 'achieved'
    : goal.target_date != null && goal.target_date < todayStr
      ? 'overdue'
      : 'active';

  const hasDeadline = goal.target_date != null;
  const daysLeft = hasDeadline ? daysBetween(todayStr, goal.target_date as string) : null;
  const expectedPercent = hasDeadline
    ? computeExpectedPercent(goal.start_date, goal.target_date as string, todayStr)
    : null;
  const pace = computePace(percent, expectedPercent);

  const isAchieved = status === 'achieved';
  const perDayNeeded =
    hasDeadline && !isAchieved
      ? roundUpToThousand(remaining / Math.max(1, daysLeft as number))
      : null;
  const perMonthNeeded =
    hasDeadline && !isAchieved
      ? roundUpToThousand(remaining / Math.max(1, Math.ceil((daysLeft as number) / 30)))
      : null;

  return {
    status,
    percent,
    remaining,
    daysLeft,
    expectedPercent,
    pace,
    perMonthNeeded,
    perDayNeeded,
  };
}

export function pickGoalOtter(
  summary: GoalSummary,
  lastContributionDate: string | null,
  today?: string
): GoalOtter {
  const todayStr = today ?? localToday();

  if (summary.status === 'achieved') {
    return { variant: 'rich', speechKey: 'goalOtterAchieved' };
  }

  if (summary.status === 'overdue') {
    return { variant: 'crying', speechKey: 'goalOtterOverdue' };
  }

  if (summary.percent === 0 && lastContributionDate == null) {
    return { variant: 'welcome', speechKey: 'goalOtterFresh' };
  }

  if (lastContributionDate != null) {
    const lastDate = toLocalDateString(lastContributionDate);
    if (daysBetween(lastDate, todayStr) > 30) {
      return { variant: 'sleeping', speechKey: 'goalOtterSleepy' };
    }
  }

  if (summary.daysLeft !== null && summary.daysLeft <= 14 && summary.percent < 75) {
    return { variant: 'panic', speechKey: 'goalOtterUrgent' };
  }

  if (summary.pace === 'behind') {
    return { variant: 'reminder', speechKey: 'goalOtterBehind' };
  }

  if (summary.pace === 'ahead') {
    return { variant: 'happy', speechKey: 'goalOtterAhead' };
  }

  if (summary.pace === 'on_track') {
    return { variant: 'thinking', speechKey: 'goalOtterOnTrack' };
  }

  return {
    variant: summary.percent >= 60 ? 'happy' : 'thinking',
    speechKey: 'goalOtterNoDeadline',
  };
}

export function groupGoals(goals: Goal[], today?: string): Record<GoalStatus, Goal[]> {
  const todayStr = today ?? localToday();
  const grouped: Record<GoalStatus, Goal[]> = { active: [], achieved: [], overdue: [] };

  for (const goal of goals) {
    const { status } = computeGoalStatus(goal, todayStr);
    grouped[status].push(goal);
  }

  grouped.active.sort((a, b) => {
    const da = a.target_date == null ? Number.POSITIVE_INFINITY : daysBetween(todayStr, a.target_date);
    const db = b.target_date == null ? Number.POSITIVE_INFINITY : daysBetween(todayStr, b.target_date);
    if (da === db) return 0; // Infinity - Infinity is NaN, which breaks sort.
    return da - db;
  });

  grouped.achieved.sort((a, b) => {
    const ta = a.achieved_at ? new Date(a.achieved_at).getTime() : 0;
    const tb = b.achieved_at ? new Date(b.achieved_at).getTime() : 0;
    return tb - ta;
  });

  grouped.overdue.sort((a, b) => {
    const da = a.target_date ?? '';
    const db = b.target_date ?? '';
    return da < db ? -1 : da > db ? 1 : 0;
  });

  return grouped;
}

/**
 * Net saved per member (deposits minus withdrawals). Members whose net is zero
 * or negative drop out — they hold no share of the money currently saved — and
 * the shares are fractions of the positive net, sorted largest first. Ties keep
 * a stable userId order so the bar does not reshuffle between renders.
 */
export function summarizeContributorsByUser(rows: LedgerRow[]): ContributorShare[] {
  const totals = new Map<string | null, number>();

  for (const row of rows) {
    const signed = row.kind === 'withdraw' ? -row.amount : row.amount;
    totals.set(row.user_id, (totals.get(row.user_id) ?? 0) + signed);
  }

  const positive = [...totals.entries()].filter(([, total]) => total > 0);
  const positiveTotal = positive.reduce((sum, [, total]) => sum + total, 0);
  if (positiveTotal <= 0) return [];

  return positive
    .map(([userId, total]) => ({ userId, total, share: total / positiveTotal }))
    .sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return (a.userId ?? '').localeCompare(b.userId ?? '');
    });
}

/**
 * Largest deposit total inside the calendar month of `today` ('YYYY-MM-DD'),
 * by local date so a 23:30 WIB deposit stays on its own day. Withdrawals never
 * count. Returns null when nobody deposited that month.
 */
export function topSaverThisMonth(
  rows: LedgerRow[],
  today: string
): { userId: string | null; total: number } | null {
  const month = today.slice(0, 7);
  const totals = new Map<string | null, number>();

  for (const row of rows) {
    if (row.kind !== 'deposit') continue;
    if (toLocalDateString(row.created_at).slice(0, 7) !== month) continue;
    totals.set(row.user_id, (totals.get(row.user_id) ?? 0) + row.amount);
  }

  let best: { userId: string | null; total: number } | null = null;
  for (const [userId, total] of totals) {
    if (total <= 0) continue;
    const wins =
      best === null ||
      total > best.total ||
      (total === best.total && (userId ?? '').localeCompare(best.userId ?? '') < 0);
    if (wins) best = { userId, total };
  }

  return best;
}

/** The three presets offered when part of an income goes straight into a goal. */
export const SET_ASIDE_PERCENTS = [5, 10, 20] as const;

export type SetAsidePercent = (typeof SET_ASIDE_PERCENTS)[number];

/**
 * Share of an income to move into a goal, rounded DOWN to whole thousands so
 * the deposit stays a round number. Anything under Rp 1.000 becomes 0: moving
 * loose rupiah is noise, and 0 is also what disables the matching chip.
 */
export function computeSetAside(income: number, percent: SetAsidePercent): number {
  if (!Number.isFinite(income) || income <= 0) return 0;
  return Math.floor((income * percent) / 100 / 1000) * 1000;
}

/** Smallest typed set-aside worth moving; the same floor the percentage chips round to. */
export const SET_ASIDE_MIN = 1000;

/** A percentage chip, or "Lainnya" with the rupiah the user typed. */
export type SetAsideSelection =
  | { percent: SetAsidePercent }
  | { percent: 'custom'; customAmount: number };

/**
 * Rupiah that leaves an income for a goal. A typed amount is taken as is, but
 * only between Rp 1.000 and the income itself; anything else moves nothing (0),
 * which the income form treats as "fix the amount first".
 */
export function resolveSetAsideAmount(income: number, selection: SetAsideSelection | null): number {
  if (!selection || !Number.isFinite(income) || income <= 0) return 0;
  if (selection.percent !== 'custom') return computeSetAside(income, selection.percent);
  const amount = Math.floor(selection.customAmount);
  return Number.isFinite(amount) && amount >= SET_ASIDE_MIN && amount <= income ? amount : 0;
}

/**
 * Monday-first calendar grid for one month: seven columns, whole weeks only.
 * Cells outside the month are `null` so the picker renders a blank, and the
 * dates are 'YYYY-MM-DD' straight from the calendar maths (no UTC shifting).
 *
 * `monthIndex` is 0-based, like `Date#getMonth`.
 */
export function buildMonthGrid(year: number, monthIndex: number): (string | null)[] {
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  // getUTCDay(): 0 = Sunday; Monday-first means Sunday becomes the last column.
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const leadingBlanks = (firstWeekday + 6) % 7;

  const cells: (string | null)[] = [];
  for (let i = 0; i < leadingBlanks; i++) cells.push(null);

  const month = pad2(monthIndex + 1);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(`${year}-${month}-${pad2(day)}`);
  }

  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** A goal deadline preset: whole months after the start, see `addMonthsClamped`. */
export function durationPresetToDate(start: string, months: 3 | 6 | 12): string {
  return addMonthsClamped(start, months);
}

/**
 * Adds whole months to a 'YYYY-MM-DD' date, clamping to the last day of the
 * target month (31 Jan + 1 month = 28/29 Feb) instead of overflowing into March.
 * Always counted from `start`, so 31 Jan + 2 months is 31 Mar, not 28 Mar —
 * the same answer as Postgres `date + interval 'n months'`.
 */
export function addMonthsClamped(start: string, months: number): string {
  const [year, month, day] = start.split('-').map(Number);
  const targetMonthIndex = month - 1 + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;

  const daysInTargetMonth = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);

  return `${targetYear}-${pad2(normalizedMonth + 1)}-${pad2(clampedDay)}`;
}

/** Six swatches sampled from the clay palette, so a goal tile always has contrast. */
export const GOAL_COLOR_SWATCHES = [
  Colors.primary,
  Colors.savings,
  Colors.accentBlue,
  Colors.accentTeal,
  Colors.accentPurple,
  Colors.accentOrange,
];

/** Everything the create/edit form holds; the amount stays a formatted string while typing. */
export type GoalFormState = {
  title: string;
  description: string;
  targetAmount: string; // '10.000.000' (input format), parsed on save
  startDate: string; // 'YYYY-MM-DD'
  targetDate: string | null; // null = no deadline
  color: string;
  icon: string;
  imagePath: string | null;
};

function formatAmountInput(value: number): string {
  const clean = String(Math.trunc(value));
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Initial form state: the goal's own values when editing, otherwise today with
 * no deadline and the first swatch. `today` is passed in so the default never
 * depends on the clock inside a test.
 */
export function buildGoalFormInitial(goal: Goal | undefined, today: string): GoalFormState {
  if (!goal) {
    return {
      title: '',
      description: '',
      targetAmount: '',
      startDate: today,
      targetDate: null,
      color: GOAL_COLOR_SWATCHES[0],
      icon: 'flag-outline',
      imagePath: null,
    };
  }

  return {
    title: goal.title,
    description: goal.description ?? '',
    targetAmount: formatAmountInput(goal.target_amount),
    startDate: goal.start_date,
    targetDate: goal.target_date,
    color: goal.color || GOAL_COLOR_SWATCHES[0],
    icon: goal.icon || 'flag-outline',
    imagePath: goal.image_path,
  };
}

