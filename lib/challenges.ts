import type { OtterVariant } from '@/components/OtterMascot';
import { addMonthsClamped, daysBetween } from '@/lib/goals';

/**
 * The two presets plus the two kinds a user builds in the custom form. A custom
 * no-spend challenge reuses `no_spend` with a title and, optionally, a category.
 */
export type ChallengeKind = 'weekly_52' | 'no_spend' | 'save_regular' | 'spend_cap';

export const CHALLENGE_KINDS: readonly ChallengeKind[] = [
  'weekly_52',
  'no_spend',
  'save_regular',
  'spend_cap',
];

/** How often a `save_regular` challenge asks for a deposit. */
export type ChallengePeriod = 'day' | 'week' | 'month';

export const CHALLENGE_PERIODS: readonly ChallengePeriod[] = ['day', 'week', 'month'];

export function isChallengeKind(value: unknown): value is ChallengeKind {
  return CHALLENGE_KINDS.includes(value as ChallengeKind);
}

export function isChallengePeriod(value: unknown): value is ChallengePeriod {
  return CHALLENGE_PERIODS.includes(value as ChallengePeriod);
}

export type Challenge = {
  id: string;
  workspace_id: string;
  created_by: string | null;
  kind: ChallengeKind;
  goal_id: string | null;
  unit_amount: number | null;
  target_count: number | null;
  start_date: string;
  end_date: string;
  ended_at: string | null;
  created_at: string;
  /** The name typed in the custom form; presets keep null and use the kind's copy. */
  title: string | null;
  /** Expense category a spending challenge watches; null = all but the excluded bills. */
  category: string | null;
  /** Deposit rhythm of a `save_regular` challenge; null for every other kind. */
  period: ChallengePeriod | null;
};

export type StreakState = 'none' | 'active' | 'at_risk' | 'broken';

export type SavingStreak = {
  current: number;
  best: number;
  thisWeekDone: boolean;
  state: StreakState;
  lastWeeks: boolean[];
};

export type Weekly52Status = 'on_track' | 'behind' | 'done';

export type Weekly52Progress = {
  weekNumber: number;
  completedWeeks: number;
  amountThisWeek: number;
  amountToCatchUp: number;
  status: Weekly52Status;
  grandTotal: number;
};

export type NoSpendDayState = 'clean' | 'spent' | 'today' | 'future';

export type NoSpendStatus = 'upcoming' | 'on_track' | 'done' | 'failed';

export type NoSpendProgress = {
  cleanDays: number;
  target: number;
  todayClean: boolean | null;
  daysLeft: number;
  status: NoSpendStatus;
  days: Array<{ date: string; state: NoSpendDayState }>;
};

export type SaveRegularStatus = 'upcoming' | 'on_track' | 'behind' | 'done' | 'failed';

export type SaveRegularProgress = {
  /** Periods opened so far (1-based), 0 before the start date, capped at the total. */
  periodNumber: number;
  totalPeriods: number;
  /** Whole periods the net savings cover. */
  completedPeriods: number;
  amountPerPeriod: number;
  /** What it takes to cover every period opened so far. */
  amountToCatchUp: number;
  savedSoFar: number;
  grandTotal: number;
  status: SaveRegularStatus;
};

export type SpendCapStatus = 'upcoming' | 'on_track' | 'done' | 'failed';

export type SpendCapProgress = {
  cap: number;
  spent: number;
  remaining: number;
  /** Days still to come, today included; counted from the start date before it. */
  daysLeft: number;
  /** What is left spread over the days left, rounded down to hundreds. */
  dailyAllowance: number;
  usedRatio: number;
  status: SpendCapStatus;
};

export type ChallengeTitleKey =
  | 'challengeWeekly52Title'
  | 'challengeNoSpendTitle'
  | 'challengeSaveRegularTitle'
  | 'challengeSpendCapTitle';

export type StreakSpeechKey =
  | 'streakOtterNone'
  | 'streakOtterHot'
  | 'streakOtterActive'
  | 'streakOtterAtRisk'
  | 'streakOtterBroken';

export type StreakOtter = { variant: OtterVariant; speechKey: StreakSpeechKey };

/** 1 + 2 + … + 52 — jumlah unit setoran sepanjang tantangan 52 minggu. */
export const WEEKLY_52_TOTAL_UNITS = 1378;

/** Kategori yang tidak membuat tantangan "hari tanpa jajan" gagal. */
export const NO_SPEND_EXCLUDED_CATEGORIES = ['Tagihan'];

/** A challenge that ran out (by date, not stopped) stays on screen this many days to show its result. */
export const CHALLENGE_RESULT_DAYS = 7;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKS_IN_CHALLENGE = 52;
const STREAK_WEEKS_SHOWN = 8;
const WEEKDAY_OFFSET_FROM_MONDAY = 6; // Senin = 0 … Minggu = 6

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function parseDate(date: string): [number, number, number] {
  const [year, month, day] = date.split('-').map(Number);
  return [year, month, day];
}

/** Geser 'YYYY-MM-DD' n hari lewat UTC, jadi bebas zona waktu mesin. */
export function shiftDays(date: string, days: number): string {
  const [year, month, day] = parseDate(date);
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * MS_PER_DAY);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** Senin dari minggu yang memuat `date` ('YYYY-MM-DD'). */
export function weekStart(date: string): string {
  const [year, month, day] = parseDate(date);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0 = Minggu
  return shiftDays(date, -((weekday + WEEKDAY_OFFSET_FROM_MONDAY) % 7));
}

function longestWeekRun(weeks: Set<string>): number {
  let best = 0;
  for (const week of weeks) {
    if (weeks.has(shiftDays(week, -7))) continue; // bukan awal rentetan
    let length = 1;
    while (weeks.has(shiftDays(week, 7 * length))) length++;
    if (length > best) best = length;
  }
  return best;
}

/**
 * Streak mingguan dari tanggal setoran lokal. Satu minggu terisi bila ada
 * minimal satu setoran di minggu itu (Senin–Minggu).
 */
export function computeSavingStreak(depositDates: string[], today: string): SavingStreak {
  const weeks = new Set(depositDates.map(weekStart));
  const thisWeek = weekStart(today);
  const lastWeek = shiftDays(thisWeek, -7);
  const thisWeekDone = weeks.has(thisWeek);
  const lastWeeks = Array.from({ length: STREAK_WEEKS_SHOWN }, (_, index) =>
    weeks.has(shiftDays(thisWeek, -7 * (STREAK_WEEKS_SHOWN - 1 - index)))
  );

  if (weeks.size === 0) {
    return { current: 0, best: 0, thisWeekDone: false, state: 'none', lastWeeks };
  }

  let current = 0;
  let cursor = thisWeekDone ? thisWeek : lastWeek;
  while (weeks.has(cursor)) {
    current++;
    cursor = shiftDays(cursor, -7);
  }

  const state: StreakState = thisWeekDone ? 'active' : weeks.has(lastWeek) ? 'at_risk' : 'broken';

  return { current, best: longestWeekRun(weeks), thisWeekDone, state, lastWeeks };
}

function unitTotal(unit: number, weeks: number): number {
  return (unit * (weeks * (weeks + 1))) / 2;
}

/** Progres tantangan 52 minggu: minggu ke-n menabung n × unit. */
export function computeWeekly52(
  challenge: Challenge,
  netSavedSinceStart: number,
  today: string
): Weekly52Progress {
  const unit = Math.max(0, challenge.unit_amount ?? 0);
  const net = Math.max(0, netSavedSinceStart);
  const elapsedDays = Math.max(0, daysBetween(challenge.start_date, today));
  const weekNumber = Math.min(WEEKS_IN_CHALLENGE, Math.floor(elapsedDays / 7) + 1);

  let completedWeeks = 0;
  if (unit > 0) {
    while (
      completedWeeks < WEEKS_IN_CHALLENGE &&
      unitTotal(unit, completedWeeks + 1) <= net
    ) {
      completedWeeks++;
    }
  }

  const status: Weekly52Status =
    completedWeeks === WEEKS_IN_CHALLENGE
      ? 'done'
      : completedWeeks >= weekNumber
        ? 'on_track'
        : 'behind';

  return {
    weekNumber,
    completedWeeks,
    amountThisWeek: unit * weekNumber,
    amountToCatchUp: Math.max(0, unitTotal(unit, weekNumber) - net),
    status,
    grandTotal: unit * WEEKLY_52_TOTAL_UNITS,
  };
}

/**
 * Progres tantangan "hari tanpa jajan". Hari ini belum dihitung bersih atau
 * gagal sebelum harinya lewat; ia hanya ditandai `today`.
 */
export function computeNoSpend(
  challenge: Challenge,
  expenseDates: string[],
  today: string
): NoSpendProgress {
  const { start_date: start, end_date: end } = challenge;
  const target = Math.max(0, challenge.target_count ?? 0);
  const spentDays = new Set(expenseDates);
  const todayInRange = today >= start && today <= end;

  const days: NoSpendProgress['days'] = [];
  let cleanDays = 0;
  for (let date = start; date <= end; date = shiftDays(date, 1)) {
    let state: NoSpendDayState;
    if (date === today) {
      state = 'today';
    } else if (date > today) {
      state = 'future';
    } else {
      state = spentDays.has(date) ? 'spent' : 'clean';
      if (state === 'clean') cleanDays++;
    }
    days.push({ date, state });
  }

  const daysLeft = daysLeftInWindow(start, end, today);
  const status: NoSpendStatus =
    today < start
      ? 'upcoming'
      : cleanDays >= target
        ? 'done'
        : cleanDays + daysLeft < target
          ? 'failed'
          : 'on_track';

  return {
    cleanDays,
    target,
    todayClean: todayInRange ? !spentDays.has(today) : null,
    daysLeft,
    status,
    days,
  };
}

/**
 * Days of [start, end] still to come, today included. Before the start the whole
 * window is ahead, so the count starts at the start date — never at today, which
 * would hand a future challenge days it does not have.
 */
function daysLeftInWindow(start: string, end: string, today: string): number {
  if (today > end) return 0;
  const from = today < start ? start : today;
  return Math.max(0, daysBetween(from, end) + 1);
}

/** First day of period `index` (0-based) of a `save_regular` run. Months stay anchored on the start day. */
export function periodStartDate(start: string, period: ChallengePeriod, index: number): string {
  if (period === 'month') return addMonthsClamped(start, index);
  return shiftDays(start, period === 'week' ? 7 * index : index);
}

/**
 * Last day of a `save_regular` run: the day before the period that would follow
 * the last deposit. Mirrors the CASE in `savings_challenges_save_regular_valid`.
 */
export function saveRegularEndDate(start: string, period: ChallengePeriod, count: number): string {
  return shiftDays(periodStartDate(start, period, count), -1);
}

/**
 * Progress of "deposit the same amount every period". Every period opened so far
 * (the current one included) asks for its unit, the same way the 52-week ladder
 * asks for the current week. Net savings count, so a withdrawal is given back.
 */
export function computeSaveRegular(
  challenge: Challenge,
  netSavedInRange: number,
  today: string
): SaveRegularProgress {
  const unit = Math.max(0, challenge.unit_amount ?? 0);
  const totalPeriods = Math.max(0, challenge.target_count ?? 0);
  const period = challenge.period ?? 'day';
  const savedSoFar = Math.max(0, netSavedInRange);

  let periodNumber = 0;
  while (
    periodNumber < totalPeriods &&
    periodStartDate(challenge.start_date, period, periodNumber) <= today
  ) {
    periodNumber++;
  }

  const grandTotal = unit * totalPeriods;
  const completedPeriods = unit > 0 ? Math.min(totalPeriods, Math.floor(savedSoFar / unit)) : 0;
  const expectedSoFar = unit * periodNumber;

  const status: SaveRegularStatus =
    grandTotal > 0 && savedSoFar >= grandTotal
      ? 'done'
      : today < challenge.start_date
        ? 'upcoming'
        : today > challenge.end_date
          ? 'failed'
          : savedSoFar < expectedSoFar
            ? 'behind'
            : 'on_track';

  return {
    periodNumber,
    totalPeriods,
    completedPeriods,
    amountPerPeriod: unit,
    amountToCatchUp: Math.max(0, expectedSoFar - savedSoFar),
    savedSoFar,
    grandTotal,
    status,
  };
}

/**
 * Progress of "spend at most the cap between the dates". Crossing the cap fails
 * the challenge at once; staying under it only succeeds once the window closes.
 */
export function computeSpendCap(
  challenge: Challenge,
  spentInRange: number,
  today: string
): SpendCapProgress {
  const cap = Math.max(0, challenge.unit_amount ?? 0);
  const spent = Math.max(0, spentInRange);
  const remaining = Math.max(0, cap - spent);
  const daysLeft = daysLeftInWindow(challenge.start_date, challenge.end_date, today);

  const status: SpendCapStatus =
    spent > cap
      ? 'failed'
      : today < challenge.start_date
        ? 'upcoming'
        : today > challenge.end_date
          ? 'done'
          : 'on_track';

  return {
    cap,
    spent,
    remaining,
    daysLeft,
    dailyAllowance: daysLeft > 0 ? Math.floor(remaining / daysLeft / 100) * 100 : 0,
    usedRatio: cap > 0 ? spent / cap : 0,
    status,
  };
}

/** Tantangan masih berjalan: belum dihentikan dan belum lewat end_date. */
export function isChallengeActive(challenge: Challenge, today: string): boolean {
  return challenge.ended_at == null && today <= challenge.end_date;
}

/**
 * On screen: still running, or ran out by date within the last week so its result
 * is seen once. A challenge the user stopped disappears straight away.
 */
export function isChallengeVisible(challenge: Challenge, today: string): boolean {
  if (challenge.ended_at != null) return false;
  return (
    today <= challenge.end_date ||
    daysBetween(challenge.end_date, today) <= CHALLENGE_RESULT_DAYS
  );
}

const TITLE_KEYS: Record<ChallengeKind, ChallengeTitleKey> = {
  weekly_52: 'challengeWeekly52Title',
  no_spend: 'challengeNoSpendTitle',
  save_regular: 'challengeSaveRegularTitle',
  spend_cap: 'challengeSpendCapTitle',
};

/** Copy key for a challenge without a typed name (every preset). */
export function challengeTitleKey(kind: ChallengeKind): ChallengeTitleKey {
  return TITLE_KEYS[kind];
}

const MONTHS_SHORT_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTHS_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * '2026-12-14' -> '14 Des 2026' (id) / '14 Dec 2026' (en). Read straight from the
 * string, never through `Date`, so no zone can move the day.
 */
export function formatChallengeDate(date: string, language: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const month = (language === 'en' ? MONTHS_SHORT_EN : MONTHS_SHORT_ID)[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : date;
}

/** Otter + copy untuk kartu streak; streak ≥ 4 minggu tampil "panas". */
export function pickStreakOtter(streak: Pick<SavingStreak, 'state' | 'current'>): StreakOtter {
  if (streak.state === 'none') {
    return { variant: 'welcome', speechKey: 'streakOtterNone' };
  }
  if (streak.state === 'active') {
    return streak.current >= 4
      ? { variant: 'rich', speechKey: 'streakOtterHot' }
      : { variant: 'happy', speechKey: 'streakOtterActive' };
  }
  if (streak.state === 'at_risk') {
    return { variant: 'reminder', speechKey: 'streakOtterAtRisk' };
  }
  return { variant: 'crying', speechKey: 'streakOtterBroken' };
}
