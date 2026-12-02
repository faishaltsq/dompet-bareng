import type { OtterVariant } from '@/components/OtterMascot';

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
function daysBetween(a: string, b: string): number {
  const [aYear, aMonth, aDay] = a.split('-').map(Number);
  const [bYear, bMonth, bDay] = b.split('-').map(Number);
  const aUtc = Date.UTC(aYear, aMonth - 1, aDay);
  const bUtc = Date.UTC(bYear, bMonth - 1, bDay);
  return Math.round((bUtc - aUtc) / MS_PER_DAY);
}

/** Timestamp ISO/normal apa pun -> 'YYYY-MM-DD' lokal. */
function toLocalDateString(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return formatLocalDate(date);
}

function roundUpToThousand(value: number): number {
  return Math.ceil(value / 1000) * 1000;
}

function computePercent(currentAmount: number, targetAmount: number): number {
  if (targetAmount <= 0) return 100;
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
