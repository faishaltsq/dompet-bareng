import { describe, it, expect } from 'vitest';
import {
  computeGoalStatus,
  pickGoalOtter,
  groupGoals,
  localToday,
  summarizeContributorsByUser,
  topSaverThisMonth,
  toLocalDateString,
  computeSetAside,
  resolveSetAsideAmount,
  SET_ASIDE_MIN,
  SET_ASIDE_PERCENTS,
  type Goal,
  type GoalSummary,
  type LedgerRow,
} from '@/lib/goals';

function makeGoal(partial: Partial<Goal>): Goal {
  return {
    id: 'goal-1',
    workspace_id: 'ws-1',
    created_by: 'user-1',
    title: 'Dana Darurat',
    description: null,
    target_amount: 10000000,
    current_amount: 3000000,
    start_date: '2026-01-01',
    target_date: '2026-12-31',
    icon: 'flag-outline',
    color: '#FF8A65',
    image_path: null,
    is_achieved: false,
    achieved_at: null,
    created_at: '2026-01-01T00:00:00+07:00',
    updated_at: '2026-01-01T00:00:00+07:00',
    ...partial,
  };
}

function makeSummary(partial: Partial<GoalSummary>): GoalSummary {
  return {
    status: 'active',
    percent: 30,
    remaining: 7000000,
    daysLeft: 182,
    expectedPercent: 50,
    pace: 'behind',
    perMonthNeeded: 1000000,
    perDayNeeded: 39000,
    ...partial,
  };
}

describe('computeGoalStatus', () => {
  it('computes percent, expected percent, pace, and monthly need for a goal behind schedule', () => {
    const goal = makeGoal({
      target_amount: 10000000,
      current_amount: 3000000,
      start_date: '2026-01-01',
      target_date: '2026-12-31',
    });

    const summary = computeGoalStatus(goal, '2026-07-02');

    expect(summary.percent).toBe(30);
    expect(summary.expectedPercent).toBe(50);
    expect(summary.pace).toBe('behind');
    expect(summary.daysLeft).toBe(182);
    expect(summary.remaining).toBe(7000000);
    // 7jt remaining over ceil(182 / 30) = 7 months
    expect(summary.perMonthNeeded).toBe(1000000);
  });

  it('rounds the monthly need up to the nearest 1000 over remaining days', () => {
    // 180 days left = 6 months; 1.166.666,67 -> 1.167.000
    const goal = makeGoal({
      target_amount: 10000000,
      current_amount: 3000000,
      start_date: '2026-01-01',
      target_date: '2026-12-29',
    });

    const summary = computeGoalStatus(goal, '2026-07-02');

    expect(summary.daysLeft).toBe(180);
    expect(summary.perMonthNeeded).toBe(1167000);
  });

  it('keeps a goal whose target date is today active with zero days left', () => {
    const goal = makeGoal({ start_date: '2026-01-01', target_date: '2026-07-02' });

    const summary = computeGoalStatus(goal, '2026-07-02');

    expect(summary.status).toBe('active');
    expect(summary.daysLeft).toBe(0);
  });

  it('marks a goal overdue once the target date has passed', () => {
    const goal = makeGoal({ start_date: '2026-01-01', target_date: '2026-07-01' });

    const summary = computeGoalStatus(goal, '2026-07-02');

    expect(summary.status).toBe('overdue');
    expect(summary.daysLeft).toBe(-1);
  });

  it('never marks a goal without a target date overdue and reports no deadline', () => {
    const goal = makeGoal({ target_date: null, start_date: '2020-01-01' });

    const summary = computeGoalStatus(goal, '2026-07-02');

    expect(summary.pace).toBe('no_deadline');
    expect(summary.daysLeft).toBeNull();
    expect(summary.expectedPercent).toBeNull();
    expect(summary.perMonthNeeded).toBeNull();
    expect(summary.perDayNeeded).toBeNull();
    expect(summary.status).toBe('active');
  });

  it('caps an over-achieved goal at 100 percent with achieved status', () => {
    const goal = makeGoal({
      target_amount: 5000000,
      current_amount: 5200000,
      is_achieved: true,
      achieved_at: '2026-07-01T10:00:00+07:00',
    });

    const summary = computeGoalStatus(goal, '2026-07-02');

    expect(summary.percent).toBe(100);
    expect(summary.status).toBe('achieved');
    expect(summary.remaining).toBe(0);
    expect(summary.perMonthNeeded).toBeNull();
    expect(summary.perDayNeeded).toBeNull();
  });

  it('reports expectedPercent 100 when start and target date are the same day', () => {
    const goal = makeGoal({ start_date: '2026-07-02', target_date: '2026-07-02' });

    const summary = computeGoalStatus(goal, '2026-07-02');

    expect(summary.expectedPercent).toBe(100);
    expect(summary.status).toBe('active');
    expect(summary.daysLeft).toBe(0);
  });
});

describe('pickGoalOtter', () => {
  it('picks rich / achieved for an achieved goal', () => {
    const result = pickGoalOtter(makeSummary({ status: 'achieved', percent: 100 }), null, '2026-07-02');

    expect(result).toEqual({ variant: 'rich', speechKey: 'goalOtterAchieved' });
  });

  it('picks crying / overdue for an overdue goal', () => {
    const result = pickGoalOtter(makeSummary({ status: 'overdue' }), null, '2026-07-02');

    expect(result).toEqual({ variant: 'crying', speechKey: 'goalOtterOverdue' });
  });

  it('lets overdue win over the sleeping rule', () => {
    const result = pickGoalOtter(
      makeSummary({ status: 'overdue' }),
      '2026-05-01T09:00:00+07:00',
      '2026-07-02'
    );

    expect(result.variant).toBe('crying');
  });

  it('picks welcome / fresh for a goal with zero percent and no deposit yet', () => {
    const result = pickGoalOtter(makeSummary({ percent: 0, status: 'active' }), null, '2026-07-02');

    expect(result).toEqual({ variant: 'welcome', speechKey: 'goalOtterFresh' });
  });

  it('picks sleeping / sleepy when the last deposit was more than 30 days ago', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 40, status: 'active' }),
      '2026-05-01T09:00:00+07:00',
      '2026-07-02'
    );

    expect(result).toEqual({ variant: 'sleeping', speechKey: 'goalOtterSleepy' });
  });

  it('does not sleep when the last deposit was within 30 days', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 40, status: 'active' }),
      '2026-06-20T09:00:00+07:00',
      '2026-07-02'
    );

    expect(result.variant).not.toBe('sleeping');
  });

  it('picks panic / urgent when 14 days or fewer remain and progress is under 75 percent', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 60, status: 'active', daysLeft: 10, pace: 'behind' }),
      null,
      '2026-07-02'
    );

    expect(result).toEqual({ variant: 'panic', speechKey: 'goalOtterUrgent' });
  });

  it('picks reminder / behind for a behind-pace goal', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 30, status: 'active', daysLeft: 182, pace: 'behind' }),
      null,
      '2026-07-02'
    );

    expect(result).toEqual({ variant: 'reminder', speechKey: 'goalOtterBehind' });
  });

  it('picks happy / ahead for an ahead-pace goal', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 70, status: 'active', daysLeft: 182, pace: 'ahead' }),
      null,
      '2026-07-02'
    );

    expect(result).toEqual({ variant: 'happy', speechKey: 'goalOtterAhead' });
  });

  it('picks thinking / on_track for an on-track goal', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 50, status: 'active', daysLeft: 182, pace: 'on_track' }),
      null,
      '2026-07-02'
    );

    expect(result).toEqual({ variant: 'thinking', speechKey: 'goalOtterOnTrack' });
  });

  it('picks happy / no deadline at 60 percent or more without a target date', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 60, status: 'active', daysLeft: null, pace: 'no_deadline' }),
      null,
      '2026-07-02'
    );

    expect(result).toEqual({ variant: 'happy', speechKey: 'goalOtterNoDeadline' });
  });

  it('picks thinking / no deadline below 60 percent without a target date', () => {
    const result = pickGoalOtter(
      makeSummary({ percent: 59, status: 'active', daysLeft: null, pace: 'no_deadline' }),
      null,
      '2026-07-02'
    );

    expect(result).toEqual({ variant: 'thinking', speechKey: 'goalOtterNoDeadline' });
  });
});

describe('groupGoals', () => {
  it('sorts active by days left, achieved by achieved_at desc, overdue by target date asc', () => {
    const goals: Goal[] = [
      makeGoal({ id: 'active-far', target_date: '2026-12-31' }),
      makeGoal({ id: 'active-near', target_date: '2026-07-20' }),
      makeGoal({ id: 'active-none', target_date: null }),
      makeGoal({
        id: 'achieved-old',
        is_achieved: true,
        achieved_at: '2026-01-10T10:00:00+07:00',
      }),
      makeGoal({
        id: 'achieved-new',
        is_achieved: true,
        achieved_at: '2026-06-10T10:00:00+07:00',
      }),
      makeGoal({ id: 'overdue-late', target_date: '2026-07-01' }),
      makeGoal({ id: 'overdue-early', target_date: '2026-05-01' }),
    ];

    const grouped = groupGoals(goals, '2026-07-02');

    expect(grouped.active.map((g) => g.id)).toEqual(['active-near', 'active-far', 'active-none']);
    expect(grouped.achieved.map((g) => g.id)).toEqual(['achieved-new', 'achieved-old']);
    expect(grouped.overdue.map((g) => g.id)).toEqual(['overdue-early', 'overdue-late']);
  });

  it('returns empty arrays when there are no goals', () => {
    const grouped = groupGoals([], '2026-07-02');

    expect(grouped.active).toEqual([]);
    expect(grouped.achieved).toEqual([]);
    expect(grouped.overdue).toEqual([]);
  });
});

describe('localToday', () => {
  it('formats a local date as YYYY-MM-DD without shifting a day', () => {
    expect(localToday(new Date(2026, 11, 2, 23, 30))).toBe('2026-12-02');
  });

  it('pads single-digit months and days', () => {
    expect(localToday(new Date(2026, 0, 5, 8, 5))).toBe('2026-01-05');
  });
});

describe('groupGoals — goals without a deadline', () => {
  it('keeps no-deadline goals after dated ones in a stable order', () => {
    const goals = [
      makeGoal({ id: 'n1', target_date: null }),
      makeGoal({ id: 'd1', target_date: '2026-09-01' }),
      makeGoal({ id: 'n2', target_date: null }),
    ];
    const ids = groupGoals(goals, '2026-07-02').active.map((g) => g.id);
    expect(ids).toEqual(['d1', 'n1', 'n2']);
  });
});

function ledgerRow(partial: Partial<LedgerRow> = {}): LedgerRow {
  return {
    user_id: 'user-a',
    amount: 100000,
    kind: 'deposit',
    created_at: '2026-12-02T10:00:00+07:00',
    ...partial,
  };
}

describe('toLocalDateString', () => {
  it('formats a timestamp as its local YYYY-MM-DD date', () => {
    expect(toLocalDateString('2026-01-05T12:00:00+07:00')).toBe('2026-01-05');
  });
});

describe('summarizeContributorsByUser', () => {
  it('nets withdrawals per member and shares the positive total', () => {
    const rows: LedgerRow[] = [
      ledgerRow({ user_id: 'user-a', amount: 300000, kind: 'deposit' }),
      ledgerRow({ user_id: 'user-a', amount: 100000, kind: 'withdraw' }),
      ledgerRow({ user_id: 'user-b', amount: 200000, kind: 'deposit' }),
    ];

    expect(summarizeContributorsByUser(rows)).toEqual([
      { userId: 'user-a', total: 200000, share: 0.5 },
      { userId: 'user-b', total: 200000, share: 0.5 },
    ]);
  });

  it('sorts members with the largest net savings first', () => {
    const rows: LedgerRow[] = [
      ledgerRow({ user_id: 'user-a', amount: 100000 }),
      ledgerRow({ user_id: 'user-c', amount: 300000 }),
    ];

    const summary = summarizeContributorsByUser(rows);

    expect(summary.map((entry) => entry.userId)).toEqual(['user-c', 'user-a']);
    expect(summary[0].share).toBeCloseTo(0.75);
    expect(summary[1].share).toBeCloseTo(0.25);
  });

  it('drops members whose net saving is zero or negative', () => {
    const rows: LedgerRow[] = [
      ledgerRow({ user_id: 'user-a', amount: 100000, kind: 'deposit' }),
      ledgerRow({ user_id: 'user-a', amount: 100000, kind: 'withdraw' }),
      ledgerRow({ user_id: 'user-b', amount: 50000, kind: 'withdraw' }),
      ledgerRow({ user_id: 'user-c', amount: 200000, kind: 'deposit' }),
    ];

    expect(summarizeContributorsByUser(rows)).toEqual([{ userId: 'user-c', total: 200000, share: 1 }]);
  });

  it('returns an empty list when there are no rows', () => {
    expect(summarizeContributorsByUser([])).toEqual([]);
  });
});

describe('topSaverThisMonth', () => {
  it('counts only deposits dated inside the local calendar month of today', () => {
    const rows: LedgerRow[] = [
      ledgerRow({ user_id: 'user-b', amount: 500000, created_at: '2026-11-30T23:30:00+07:00' }),
      ledgerRow({ user_id: 'user-a', amount: 125000, created_at: '2026-12-01T00:10:00+07:00' }),
      ledgerRow({
        user_id: 'user-a',
        amount: 900000,
        kind: 'withdraw',
        created_at: '2026-12-02T09:00:00+07:00',
      }),
    ];

    expect(topSaverThisMonth(rows, '2026-12-07')).toEqual({ userId: 'user-a', total: 125000 });
  });

  it('picks the member with the largest deposit total that month', () => {
    const rows: LedgerRow[] = [
      ledgerRow({ user_id: 'user-a', amount: 100000, created_at: '2026-12-02T10:00:00+07:00' }),
      ledgerRow({ user_id: 'user-b', amount: 300000, created_at: '2026-12-03T10:00:00+07:00' }),
    ];

    expect(topSaverThisMonth(rows, '2026-12-07')).toEqual({ userId: 'user-b', total: 300000 });
  });

  it('returns null when no deposit falls in that month', () => {
    const lastMonth = [ledgerRow({ amount: 500000, created_at: '2026-11-10T10:00:00+07:00' })];

    expect(topSaverThisMonth(lastMonth, '2026-12-07')).toBeNull();
    expect(topSaverThisMonth([], '2026-12-07')).toBeNull();
  });
});

describe('computeSetAside', () => {
  it('offers only the three percentage presets', () => {
    expect(SET_ASIDE_PERCENTS).toEqual([5, 10, 20]);
  });

  it('takes the chosen percentage of the income, floored to whole thousands', () => {
    expect(computeSetAside(5_000_000, 10)).toBe(500_000);
    // 5% of 1.234.567 = 61.728,35 -> 61.000
    expect(computeSetAside(1_234_567, 5)).toBe(61_000);
  });

  it('returns zero when the share would be under a thousand rupiah', () => {
    // 10% of 9.000 = 900 -> nothing worth moving
    expect(computeSetAside(9_000, 10)).toBe(0);
  });

  it('treats an empty or invalid income as zero', () => {
    expect(computeSetAside(0, 20)).toBe(0);
    expect(computeSetAside(Number.NaN, 20)).toBe(0);
  });
});

describe('resolveSetAsideAmount', () => {
  it('moves nothing without a choice or an income', () => {
    expect(resolveSetAsideAmount(5_000_000, null)).toBe(0);
    expect(resolveSetAsideAmount(0, { percent: 'custom', customAmount: 50_000 })).toBe(0);
    expect(resolveSetAsideAmount(Number.NaN, { percent: 10 })).toBe(0);
  });

  it('rounds a percentage chip exactly like computeSetAside', () => {
    expect(resolveSetAsideAmount(1_234_567, { percent: 5 })).toBe(61_000);
  });

  it('takes a typed amount as is, from Rp 1.000 up to the whole income', () => {
    expect(SET_ASIDE_MIN).toBe(1000);
    expect(resolveSetAsideAmount(5_000_000, { percent: 'custom', customAmount: 250_000 })).toBe(250_000);
    expect(resolveSetAsideAmount(5_000_000, { percent: 'custom', customAmount: 1_000 })).toBe(1_000);
    expect(resolveSetAsideAmount(5_000_000, { percent: 'custom', customAmount: 5_000_000 })).toBe(5_000_000);
  });

  it('refuses a typed amount under Rp 1.000 or above the income', () => {
    expect(resolveSetAsideAmount(5_000_000, { percent: 'custom', customAmount: 999 })).toBe(0);
    expect(resolveSetAsideAmount(5_000_000, { percent: 'custom', customAmount: 5_000_001 })).toBe(0);
    expect(resolveSetAsideAmount(5_000_000, { percent: 'custom', customAmount: Number.NaN })).toBe(0);
  });
});
