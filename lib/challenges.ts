import type { OtterVariant } from '@/components/OtterMascot';
import { daysBetween } from '@/lib/goals';

export type ChallengeKind = 'weekly_52' | 'no_spend';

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

export type NoSpendStatus = 'on_track' | 'done' | 'failed';

export type NoSpendProgress = {
  cleanDays: number;
  target: number;
  todayClean: boolean | null;
  daysLeft: number;
  status: NoSpendStatus;
  days: Array<{ date: string; state: NoSpendDayState }>;
};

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
function shiftDays(date: string, days: number): string {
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

  const daysLeft = today > end ? 0 : Math.max(0, daysBetween(today, end) + 1);
  const status: NoSpendStatus =
    cleanDays >= target ? 'done' : cleanDays + daysLeft < target ? 'failed' : 'on_track';

  return {
    cleanDays,
    target,
    todayClean: todayInRange ? !spentDays.has(today) : null,
    daysLeft,
    status,
    days,
  };
}

/** Tantangan masih berjalan: belum dihentikan dan belum lewat end_date. */
export function isChallengeActive(challenge: Challenge, today: string): boolean {
  return challenge.ended_at == null && today <= challenge.end_date;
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
