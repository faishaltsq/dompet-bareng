import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NO_SPEND_EXCLUDED_CATEGORIES,
  WEEKLY_52_TOTAL_UNITS,
  computeNoSpend,
  computeSavingStreak,
  computeWeekly52,
  isChallengeActive,
  pickStreakOtter,
  weekStart,
  type Challenge,
} from '@/lib/challenges';
import { toLocalDateString } from '@/lib/goals';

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
