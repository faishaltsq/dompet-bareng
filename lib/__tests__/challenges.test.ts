import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHALLENGE_KINDS,
  CHALLENGE_PERIODS,
  CHALLENGE_RESULT_DAYS,
  NO_SPEND_EXCLUDED_CATEGORIES,
  WEEKLY_52_TOTAL_UNITS,
  challengeTitleKey,
  computeNoSpend,
  computeSaveRegular,
  computeSavingStreak,
  computeSpendCap,
  formatChallengeDate,
  computeWeekly52,
  isChallengeActive,
  isChallengeVisible,
  periodStartDate,
  pickStreakOtter,
  saveRegularEndDate,
  shiftDays,
  weekStart,
  type Challenge,
} from '@/lib/challenges';
import { addMonthsClamped, durationPresetToDate, toLocalDateString } from '@/lib/goals';

function makeChallenge(partial: Partial<Challenge> = {}): Challenge {
  return {
    id: 'challenge-1',
    workspace_id: 'ws-1',
    created_by: 'user-1',
    kind: 'weekly_52',
    goal_id: 'goal-1',
    unit_amount: 10000,
    target_count: null,
    start_date: '2026-12-07',
    end_date: '2027-12-05',
    ended_at: null,
    created_at: '2026-12-07T10:00:00Z',
    title: null,
    category: null,
    period: null,
    ...partial,
  };
}

function expenseDatesEveryDay(from: string, to: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const last = new Date(`${to}T00:00:00Z`);
  while (cursor.getTime() <= last.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

describe('weekStart', () => {
  it('returns the same Monday for a Monday', () => {
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
  });

  it('returns the previous Monday for a Sunday', () => {
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
  });

  it('crosses the year boundary', () => {
    expect(weekStart('2027-01-01')).toBe('2026-12-28');
  });
});

describe('computeSavingStreak', () => {
  it('counts three consecutive weeks ending in the current week', () => {
    const streak = computeSavingStreak(
      ['2026-12-08', '2026-12-01', '2026-11-24'],
      '2026-12-09'
    );
    expect(streak.current).toBe(3);
    expect(streak.best).toBe(3);
    expect(streak.thisWeekDone).toBe(true);
    expect(streak.state).toBe('active');
  });

  it('is at risk when this week is empty but last week is filled', () => {
    const streak = computeSavingStreak(['2026-12-01', '2026-11-24'], '2026-12-09');
    expect(streak.current).toBe(2);
    expect(streak.best).toBe(2);
    expect(streak.thisWeekDone).toBe(false);
    expect(streak.state).toBe('at_risk');
  });

  it('is broken when this week and last week are both empty', () => {
    const streak = computeSavingStreak(['2026-11-17'], '2026-12-09');
    expect(streak.current).toBe(0);
    expect(streak.best).toBe(1);
    expect(streak.thisWeekDone).toBe(false);
    expect(streak.state).toBe('broken');
  });

  it('is none without any deposit', () => {
    const streak = computeSavingStreak([], '2026-12-09');
    expect(streak).toEqual({
      current: 0,
      best: 0,
      thisWeekDone: false,
      state: 'none',
      lastWeeks: [false, false, false, false, false, false, false, false],
    });
  });

  it('counts several deposits in the same week once', () => {
    const streak = computeSavingStreak(
      ['2026-12-08', '2026-12-10', '2026-12-01', '2026-12-03'],
      '2026-12-09'
    );
    expect(streak.current).toBe(2);
  });

  it('reports the last eight weeks, oldest first', () => {
    const streak = computeSavingStreak(
      ['2026-12-08', '2026-12-01', '2026-11-24'],
      '2026-12-09'
    );
    expect(streak.lastWeeks).toHaveLength(8);
    expect(streak.lastWeeks).toEqual([false, false, false, false, false, true, true, true]);
  });

  it('keeps the best run even after the streak breaks', () => {
    const streak = computeSavingStreak(
      ['2026-11-17', '2026-11-10', '2026-11-03', '2026-10-27', '2026-10-13'],
      '2026-12-09'
    );
    expect(streak.best).toBe(4);
    expect(streak.current).toBe(0);
    expect(streak.state).toBe('broken');
  });
});

describe('computeSavingStreak across the Sunday UTC boundary', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('puts a Sunday 23:30 WIB deposit in that week, not the next one', () => {
    vi.stubEnv('TZ', 'Asia/Jakarta');
    const createdAt = '2026-12-13T16:30:00Z'; // Sunday 23:30 WIB
    const localDate = toLocalDateString(createdAt);
    expect(localDate).toBe('2026-12-13');
    expect(weekStart(localDate)).toBe('2026-12-07');

    const streak = computeSavingStreak([localDate], '2026-12-13');
    expect(streak.thisWeekDone).toBe(true);
    expect(streak.state).toBe('active');
    expect(streak.current).toBe(1);
  });

  it('reads the local calendar day, not the UTC slice, near local midnight', () => {
    vi.stubEnv('TZ', 'Asia/Jakarta');
    const createdAt = '2026-12-13T20:00:00Z'; // Monday 03:00 WIB
    expect(createdAt.slice(0, 10)).toBe('2026-12-13'); // UTC still Sunday
    expect(toLocalDateString(createdAt)).toBe('2026-12-14');
    expect(weekStart(toLocalDateString(createdAt))).toBe('2026-12-14');
  });
});

describe('computeWeekly52', () => {
  it('exposes the 52-week unit total', () => {
    expect(WEEKLY_52_TOTAL_UNITS).toBe(1378);
  });

  it('is on track when savings cover the completed weeks', () => {
    const result = computeWeekly52(makeChallenge(), 30000, '2026-12-20');
    expect(result.weekNumber).toBe(2);
    expect(result.completedWeeks).toBe(2);
    expect(result.amountThisWeek).toBe(20000);
    expect(result.amountToCatchUp).toBe(0);
    expect(result.status).toBe('on_track');
    expect(result.grandTotal).toBe(13780000);
  });

  it('is behind when savings only cover week one', () => {
    const result = computeWeekly52(makeChallenge(), 10000, '2026-12-20');
    expect(result.completedWeeks).toBe(1);
    expect(result.status).toBe('behind');
    expect(result.amountToCatchUp).toBe(20000);
  });

  it('is done once the whole ladder is saved', () => {
    const result = computeWeekly52(makeChallenge(), 13780000, '2026-12-20');
    expect(result.completedWeeks).toBe(52);
    expect(result.status).toBe('done');
    expect(result.grandTotal).toBe(13780000);
  });
});

describe('computeNoSpend', () => {
  const challenge = makeChallenge({
    kind: 'no_spend',
    goal_id: null,
    unit_amount: null,
    target_count: 8,
    start_date: '2026-12-01',
    end_date: '2026-12-31',
  });

  it('counts only finished days and never today', () => {
    const result = computeNoSpend(
      challenge,
      ['2026-12-02', '2026-12-05', '2026-12-07'],
      '2026-12-07'
    );
    expect(result.cleanDays).toBe(4);
    expect(result.target).toBe(8);
    expect(result.todayClean).toBe(false);
    expect(result.daysLeft).toBe(25);
    expect(result.status).toBe('on_track');

    expect(result.days).toHaveLength(31);
    expect(result.days[0]).toEqual({ date: '2026-12-01', state: 'clean' });
    expect(result.days.find((day) => day.date === '2026-12-07')?.state).toBe('today');
    expect(result.days.filter((day) => day.state === 'clean' || day.state === 'spent')).not.toContainEqual(
      expect.objectContaining({ date: '2026-12-07' })
    );
    expect(result.days[result.days.length - 1]).toEqual({ date: '2026-12-31', state: 'future' });
  });

  it('fails when the remaining days cannot reach the target', () => {
    const result = computeNoSpend(challenge, expenseDatesEveryDay('2026-12-05', '2026-12-28'), '2026-12-29');
    expect(result.cleanDays).toBe(4);
    expect(result.daysLeft).toBe(3);
    expect(result.status).toBe('failed');
  });

  it('is done when clean days reach the target', () => {
    const result = computeNoSpend(challenge, [], '2026-12-12');
    expect(result.cleanDays).toBeGreaterThanOrEqual(8);
    expect(result.status).toBe('done');
  });

  it('reports todayClean as null outside the challenge range', () => {
    const result = computeNoSpend(challenge, [], '2027-01-02');
    expect(result.todayClean).toBeNull();
    expect(result.daysLeft).toBe(0);
  });

  it('excludes bill categories', () => {
    expect(NO_SPEND_EXCLUDED_CATEGORIES).toEqual(['Tagihan']);
  });
});

describe('isChallengeActive', () => {
  it('is active until the end date when not ended', () => {
    expect(isChallengeActive(makeChallenge(), '2026-12-31')).toBe(true);
    expect(isChallengeActive(makeChallenge(), '2027-12-05')).toBe(true);
  });

  it('is inactive after the end date or once ended', () => {
    expect(isChallengeActive(makeChallenge(), '2027-12-06')).toBe(false);
    expect(isChallengeActive(makeChallenge({ ended_at: '2026-12-20T00:00:00Z' }), '2026-12-20')).toBe(false);
  });
});

describe('pickStreakOtter', () => {
  it('welcomes when there is no streak yet', () => {
    expect(pickStreakOtter(computeSavingStreak([], '2026-12-09'))).toEqual({
      variant: 'welcome',
      speechKey: 'streakOtterNone',
    });
  });

  it('is happy for a young active streak', () => {
    expect(pickStreakOtter(computeSavingStreak(['2026-12-08'], '2026-12-09'))).toEqual({
      variant: 'happy',
      speechKey: 'streakOtterActive',
    });
  });

  it('is rich once the active streak reaches four weeks', () => {
    expect(
      pickStreakOtter(
        computeSavingStreak(
          ['2026-12-08', '2026-12-01', '2026-11-24', '2026-11-17'],
          '2026-12-09'
        )
      )
    ).toEqual({ variant: 'rich', speechKey: 'streakOtterHot' });
  });

  it('reminds when the streak is at risk', () => {
    expect(pickStreakOtter(computeSavingStreak(['2026-12-01'], '2026-12-09'))).toEqual({
      variant: 'reminder',
      speechKey: 'streakOtterAtRisk',
    });
  });

  it('cries when the streak is broken', () => {
    expect(pickStreakOtter(computeSavingStreak(['2026-11-17'], '2026-12-09'))).toEqual({
      variant: 'crying',
      speechKey: 'streakOtterBroken',
    });
  });
});

describe('challenge kinds and periods', () => {
  it('lists every kind the table accepts and the three saving periods', () => {
    expect(CHALLENGE_KINDS).toEqual(['weekly_52', 'no_spend', 'save_regular', 'spend_cap']);
    expect(CHALLENGE_PERIODS).toEqual(['day', 'week', 'month']);
  });

  it('maps each kind to its own title copy', () => {
    expect(challengeTitleKey('weekly_52')).toBe('challengeWeekly52Title');
    expect(challengeTitleKey('no_spend')).toBe('challengeNoSpendTitle');
    expect(challengeTitleKey('save_regular')).toBe('challengeSaveRegularTitle');
    expect(challengeTitleKey('spend_cap')).toBe('challengeSpendCapTitle');
  });
});

describe('addMonthsClamped', () => {
  it('anchors on the start day and clamps to the end of a shorter month', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2027-01-31', 2)).toBe('2027-03-31');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2026-11-30', 3)).toBe('2027-02-28');
    expect(addMonthsClamped('2026-12-14', 0)).toBe('2026-12-14');
  });

  it('is what the goal duration presets use', () => {
    expect(durationPresetToDate('2026-01-31', 3)).toBe(addMonthsClamped('2026-01-31', 3));
  });
});

describe('saveRegularEndDate', () => {
  // The same dates appear in supabase/tests/goals/custom_challenges.sql, so the
  // client and the table's end-date check can never drift apart unnoticed.
  it('ends the day before the period that would follow the last deposit', () => {
    expect(saveRegularEndDate('2026-12-14', 'day', 30)).toBe('2027-01-12');
    expect(saveRegularEndDate('2026-12-14', 'week', 10)).toBe('2027-02-21');
    expect(saveRegularEndDate('2027-01-31', 'month', 1)).toBe('2027-02-27');
    expect(saveRegularEndDate('2027-01-31', 'month', 3)).toBe('2027-04-29');
    expect(saveRegularEndDate('2026-12-14', 'week', 4)).toBe('2027-01-10');
  });

  it('is the start date itself for a single daily deposit', () => {
    expect(saveRegularEndDate('2026-12-14', 'day', 1)).toBe('2026-12-14');
  });

  it('starts every period from the anchor day', () => {
    expect(periodStartDate('2027-01-31', 'month', 1)).toBe('2027-02-28');
    expect(periodStartDate('2027-01-31', 'month', 2)).toBe('2027-03-31');
    expect(periodStartDate('2026-12-14', 'week', 2)).toBe('2026-12-28');
    expect(periodStartDate('2026-12-14', 'day', 0)).toBe('2026-12-14');
    expect(shiftDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('computeSaveRegular', () => {
  const daily = makeChallenge({
    kind: 'save_regular',
    title: 'Nabung harian',
    unit_amount: 20000,
    target_count: 30,
    period: 'day',
    start_date: '2026-12-14',
    end_date: '2027-01-12',
  });

  it('is on track when the deposits cover every day so far', () => {
    const result = computeSaveRegular(daily, 100000, '2026-12-18');
    expect(result).toEqual({
      periodNumber: 5,
      totalPeriods: 30,
      completedPeriods: 5,
      amountPerPeriod: 20000,
      amountToCatchUp: 0,
      savedSoFar: 100000,
      grandTotal: 600000,
      status: 'on_track',
    });
  });

  it('is behind and asks for the missing days', () => {
    const result = computeSaveRegular(daily, 60000, '2026-12-18');
    expect(result.status).toBe('behind');
    expect(result.completedPeriods).toBe(3);
    expect(result.amountToCatchUp).toBe(40000);
  });

  it('is done once the whole run is saved, even before the end date', () => {
    const result = computeSaveRegular(daily, 600000, '2026-12-20');
    expect(result.status).toBe('done');
    expect(result.completedPeriods).toBe(30);
  });

  it('waits for a start date in the future', () => {
    const result = computeSaveRegular(daily, 0, '2026-12-13');
    expect(result.status).toBe('upcoming');
    expect(result.periodNumber).toBe(0);
    expect(result.amountToCatchUp).toBe(0);
  });

  it('fails once the end date has passed without the full amount', () => {
    const result = computeSaveRegular(daily, 300000, '2027-01-13');
    expect(result.status).toBe('failed');
    expect(result.periodNumber).toBe(30);
  });

  it('never counts a net withdrawal as negative savings', () => {
    expect(computeSaveRegular(daily, -50000, '2026-12-18').savedSoFar).toBe(0);
  });

  it('counts weeks from the start day, not from Monday', () => {
    const weekly = makeChallenge({
      kind: 'save_regular',
      unit_amount: 100000,
      target_count: 10,
      period: 'week',
      start_date: '2026-12-14',
      end_date: '2027-02-21',
    });
    expect(computeSaveRegular(weekly, 0, '2026-12-27').periodNumber).toBe(2);
    expect(computeSaveRegular(weekly, 0, '2026-12-28').periodNumber).toBe(3);
  });

  it('opens a monthly period on the clamped day of a short month', () => {
    const monthly = makeChallenge({
      kind: 'save_regular',
      unit_amount: 500000,
      target_count: 3,
      period: 'month',
      start_date: '2027-01-31',
      end_date: '2027-04-29',
    });
    expect(computeSaveRegular(monthly, 500000, '2027-02-27').periodNumber).toBe(1);
    const secondMonth = computeSaveRegular(monthly, 500000, '2027-02-28');
    expect(secondMonth.periodNumber).toBe(2);
    expect(secondMonth.status).toBe('behind');
    expect(secondMonth.amountToCatchUp).toBe(500000);
  });
});

describe('computeSpendCap', () => {
  const cap = makeChallenge({
    kind: 'spend_cap',
    title: 'Hemat makan',
    goal_id: null,
    unit_amount: 500000,
    category: 'Makan & Minum',
    start_date: '2026-12-14',
    end_date: '2027-01-12',
  });

  it('reports what is left and a daily allowance rounded down to hundreds', () => {
    expect(computeSpendCap(cap, 200000, '2026-12-23')).toEqual({
      cap: 500000,
      spent: 200000,
      remaining: 300000,
      daysLeft: 21,
      dailyAllowance: 14200,
      usedRatio: 0.4,
      status: 'on_track',
    });
  });

  it('fails as soon as the cap is crossed, before the end date', () => {
    const result = computeSpendCap(cap, 500001, '2026-12-20');
    expect(result.status).toBe('failed');
    expect(result.remaining).toBe(0);
  });

  it('is still on track at exactly the cap', () => {
    const result = computeSpendCap(cap, 500000, '2026-12-20');
    expect(result.status).toBe('on_track');
    expect(result.dailyAllowance).toBe(0);
  });

  it('is done once the window closes under the cap', () => {
    const result = computeSpendCap(cap, 450000, '2027-01-13');
    expect(result.status).toBe('done');
    expect(result.daysLeft).toBe(0);
    expect(result.dailyAllowance).toBe(0);
  });

  it('counts the whole window before it starts', () => {
    const result = computeSpendCap(cap, 0, '2026-12-10');
    expect(result.status).toBe('upcoming');
    expect(result.daysLeft).toBe(30);
  });
});

describe('computeNoSpend for a challenge that has not started', () => {
  it('waits, and counts the days left from the start date', () => {
    const later = makeChallenge({
      kind: 'no_spend',
      goal_id: null,
      unit_amount: null,
      target_count: 10,
      start_date: '2027-01-01',
      end_date: '2027-01-31',
    });
    const result = computeNoSpend(later, [], '2026-12-20');
    expect(result.status).toBe('upcoming');
    expect(result.cleanDays).toBe(0);
    expect(result.daysLeft).toBe(31);
    expect(result.todayClean).toBeNull();
    expect(result.days.every((day) => day.state === 'future')).toBe(true);
  });
});

describe('isChallengeVisible', () => {
  it('shows a live challenge and a finished one for a week', () => {
    expect(CHALLENGE_RESULT_DAYS).toBe(7);
    expect(isChallengeVisible(makeChallenge(), '2026-12-20')).toBe(true);
    expect(isChallengeVisible(makeChallenge({ end_date: '2026-12-13' }), '2026-12-20')).toBe(true);
    expect(isChallengeVisible(makeChallenge({ end_date: '2026-12-12' }), '2026-12-20')).toBe(false);
  });

  it('hides a challenge the user stopped', () => {
    expect(isChallengeVisible(makeChallenge({ ended_at: '2026-12-19T09:00:00Z' }), '2026-12-20')).toBe(false);
  });
});

describe('formatChallengeDate', () => {
  it('prints a short local date in the app language', () => {
    expect(formatChallengeDate('2026-12-14', 'id')).toBe('14 Des 2026');
    expect(formatChallengeDate('2027-08-01', 'id')).toBe('1 Agu 2027');
    expect(formatChallengeDate('2027-08-01', 'en')).toBe('1 Aug 2027');
  });

  it('returns anything that is not a date as it came', () => {
    expect(formatChallengeDate('', 'id')).toBe('');
    expect(formatChallengeDate('2026-13-01', 'id')).toBe('2026-13-01');
  });
});
