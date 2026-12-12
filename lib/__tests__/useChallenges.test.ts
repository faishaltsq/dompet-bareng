import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookProbe } from '../../test/inviteRenderHarness';

const ws = '10000000-0000-4000-8000-000000000001';
const user = '20000000-0000-4000-8000-000000000002';
const goalId = '30000000-0000-4000-8000-000000000003';
const weeklyId = '50000000-0000-4000-8000-000000000005';
const noSpendId = '60000000-0000-4000-8000-000000000006';
const saveId = '70000000-0000-4000-8000-000000000007';
const capId = '80000000-0000-4000-8000-000000000008';

// Today is a Sunday in the week that started Monday 2026-12-14. Fixed here so
// the 26-week window and the week maths never depend on the clock.
const TODAY = '2026-12-20';
const STREAK_WINDOW_START = '2026-06-21';

const h = vi.hoisted(() => ({
  listChallenges: vi.fn(),
  listDepositDates: vi.fn(),
  listContributionLedger: vi.fn(),
  listExpenseDates: vi.fn(),
  sumExpenses: vi.fn(),
}));

vi.mock('../challengesApi', () => ({
  listChallenges: h.listChallenges,
  listExpenseDates: h.listExpenseDates,
  sumExpenses: h.sumExpenses,
}));

vi.mock('../goalsApi', () => ({
  listDepositDates: h.listDepositDates,
  listContributionLedger: h.listContributionLedger,
}));

vi.mock('../goals', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../goals')>();
  return { ...actual, localToday: () => '2026-12-20' };
});

import { useChallenges } from '../../hooks/useChallenges';
import type { Challenge } from '../challenges';

function challengeRow(partial: Partial<Challenge> = {}): Challenge {
  return {
    id: weeklyId,
    workspace_id: ws,
    created_by: user,
    kind: 'weekly_52',
    goal_id: goalId,
    unit_amount: 10000,
    target_count: null,
    start_date: '2026-12-07',
    end_date: '2027-12-04',
    ended_at: null,
    created_at: '2026-12-07T10:00:00+07:00',
    title: null,
    category: null,
    period: null,
    ...partial,
  };
}

function ledgerRow(amount: number, kind: 'deposit' | 'withdraw') {
  return { user_id: user, amount, kind, created_at: `2026-12-15T10:00:00+07:00` };
}

/** The hook awaits two dependent phases; give every microtask a chance to run. */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

beforeEach(() => {
  h.listChallenges.mockReset().mockResolvedValue([]);
  h.listDepositDates.mockReset().mockResolvedValue([]);
  h.listContributionLedger.mockReset().mockResolvedValue([]);
  h.listExpenseDates.mockReset().mockResolvedValue([]);
  h.sumExpenses.mockReset().mockResolvedValue(0);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('useChallenges', () => {
  it('computes the streak and the 52-week progress from the ledger net', async () => {
    expect(TODAY).toBe('2026-12-20'); // Sunday of the 2026-12-14 week
    h.listChallenges.mockResolvedValue([challengeRow()]);
    h.listDepositDates.mockResolvedValue(['2026-12-15']);
    h.listContributionLedger.mockResolvedValue([
      ledgerRow(20000, 'deposit'),
      ledgerRow(20000, 'deposit'),
      ledgerRow(10000, 'withdraw'),
    ]);

    const probe = await renderHookProbe(() => useChallenges(ws, 'v1'));
    await settle();

    // The streak window starts 26 weeks (182 days) before today, from the local
    // day — never from a UTC timestamp.
    expect(h.listDepositDates).toHaveBeenCalledWith(ws, STREAK_WINDOW_START);
    expect(h.listContributionLedger).toHaveBeenCalledWith(goalId, '2026-12-07');

    const state = probe.read();
    expect(state.challenges).toHaveLength(1);
    expect(state.streak.current).toBe(1);
    expect(state.streak.state).toBe('active');
    expect(state.weekly52ById[weeklyId].completedWeeks).toBe(2);
    expect(state.weekly52ById[weeklyId].amountThisWeek).toBe(20000);
    expect(state.weekly52ById[weeklyId].status).toBe('on_track');
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();

    await probe.unmount();
  });

  it('counts clean days for an active no-spend challenge', async () => {
    h.listChallenges.mockResolvedValue([
      challengeRow({
        id: noSpendId,
        kind: 'no_spend',
        goal_id: null,
        unit_amount: null,
        target_count: 8,
        start_date: '2026-12-07',
        end_date: '2026-12-31',
      }),
    ]);
    h.listExpenseDates.mockResolvedValue(['2026-12-10']);

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    expect(h.listExpenseDates).toHaveBeenCalledWith(ws, '2026-12-07', '2026-12-31', null);
    expect(h.listContributionLedger).not.toHaveBeenCalled();

    const progress = probe.read().noSpendById[noSpendId];
    expect(progress.cleanDays).toBe(12); // 7 Dec..19 Dec minus the 10 Dec spend
    expect(progress.status).toBe('done');
    expect(progress.daysLeft).toBe(12); // today plus 20..31 Dec
    await probe.unmount();
  });

  it('never fetches a ledger for a challenge the user already ended', async () => {
    h.listChallenges.mockResolvedValue([challengeRow({ ended_at: '2026-12-10T09:00:00+07:00' })]);

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    expect(h.listContributionLedger).not.toHaveBeenCalled();
    expect(probe.read().weekly52ById).toEqual({});
    expect(probe.read().challenges).toHaveLength(1);
    await probe.unmount();
  });

  it('reports a load failure without throwing and stops loading', async () => {
    h.listChallenges.mockRejectedValue(new Error('network down'));

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    expect(probe.read().error).toBe('network down');
    expect(probe.read().challenges).toEqual([]);
    expect(probe.read().weekly52ById).toEqual({});
    expect(probe.read().noSpendById).toEqual({});
    expect(probe.read().loading).toBe(false);
    await probe.unmount();
  });

  it('surfaces a progress query failure but keeps the list', async () => {
    h.listChallenges.mockResolvedValue([challengeRow()]);
    h.listContributionLedger.mockRejectedValue(new Error('ledger down'));

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    expect(probe.read().error).toBe('ledger down');
    expect(probe.read().challenges).toHaveLength(1);
    expect(probe.read().weekly52ById).toEqual({});
    await probe.unmount();
  });

  it('refetches when the goals version changes', async () => {
    const probe = await renderHookProbe(() => useChallenges(ws, 'v1'));
    await settle();
    expect(h.listChallenges).toHaveBeenCalledTimes(1);

    await probe.rerender(() => useChallenges(ws, 'v2'));
    await settle();
    expect(h.listChallenges).toHaveBeenCalledTimes(2);

    await probe.unmount();
  });

  it('clears state and calls nothing without a workspace', async () => {
    const probe = await renderHookProbe(() => useChallenges(undefined));
    await settle();

    expect(probe.read()).toEqual({
      challenges: [],
      streak: { current: 0, best: 0, thisWeekDone: false, state: 'none', lastWeeks: Array(8).fill(false) },
      weekly52ById: {},
      noSpendById: {},
      saveRegularById: {},
      spendCapById: {},
      loading: false,
      error: null,
      refresh: expect.any(Function),
    });
    expect(h.listChallenges).not.toHaveBeenCalled();
    expect(h.listDepositDates).not.toHaveBeenCalled();
    await probe.unmount();
  });

  it('counts a regular-saving run on local days, from its first day to its last', async () => {
    vi.stubEnv('TZ', 'Asia/Jakarta');
    h.listChallenges.mockResolvedValue([
      challengeRow({
        id: saveId,
        kind: 'save_regular',
        title: 'Nabung harian',
        unit_amount: 20000,
        target_count: 30,
        period: 'day',
        start_date: '2026-12-14',
        end_date: '2027-01-12',
      }),
    ]);
    h.listContributionLedger.mockResolvedValue([
      { user_id: user, amount: 50000, kind: 'deposit', created_at: '2026-12-13T14:00:00Z' }, // 21:00 WIB, the day before
      { user_id: user, amount: 20000, kind: 'deposit', created_at: '2026-12-13T23:30:00Z' }, // 06:30 WIB on day one
      { user_id: user, amount: 100000, kind: 'deposit', created_at: '2026-12-18T05:00:00Z' },
      { user_id: user, amount: 20000, kind: 'withdraw', created_at: '2026-12-19T05:00:00Z' },
    ]);

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    // A day early: the UTC instant of an early-morning WIB deposit is the previous date.
    expect(h.listContributionLedger).toHaveBeenCalledWith(goalId, '2026-12-13');

    const progress = probe.read().saveRegularById[saveId];
    expect(progress.savedSoFar).toBe(100000);
    expect(progress.periodNumber).toBe(7); // 14..20 Dec
    expect(progress.status).toBe('behind');
    expect(progress.amountToCatchUp).toBe(40000);
    await probe.unmount();
  });

  it('shows the result of a run that ended this week and ignores deposits after its last day', async () => {
    vi.stubEnv('TZ', 'Asia/Jakarta');
    h.listChallenges.mockResolvedValue([
      challengeRow({
        id: saveId,
        kind: 'save_regular',
        title: 'Sepuluh hari',
        unit_amount: 20000,
        target_count: 10,
        period: 'day',
        start_date: '2026-12-06',
        end_date: '2026-12-15',
      }),
    ]);
    h.listContributionLedger.mockResolvedValue([
      { user_id: user, amount: 100000, kind: 'deposit', created_at: '2026-12-10T05:00:00Z' },
      { user_id: user, amount: 100000, kind: 'deposit', created_at: '2026-12-18T05:00:00Z' },
    ]);

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    const progress = probe.read().saveRegularById[saveId];
    expect(progress.savedSoFar).toBe(100000);
    expect(progress.status).toBe('failed');
    await probe.unmount();
  });

  it('sums the watched category for a spending cap', async () => {
    h.listChallenges.mockResolvedValue([
      challengeRow({
        id: capId,
        kind: 'spend_cap',
        title: 'Hemat makan',
        goal_id: null,
        unit_amount: 500000,
        category: 'Makan & Minum',
        start_date: '2026-12-14',
        end_date: '2027-01-12',
      }),
    ]);
    h.sumExpenses.mockResolvedValue(200000);

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    expect(h.sumExpenses).toHaveBeenCalledWith(ws, '2026-12-14', '2027-01-12', 'Makan & Minum');
    expect(h.listContributionLedger).not.toHaveBeenCalled();

    const progress = probe.read().spendCapById[capId];
    expect(progress.remaining).toBe(300000);
    expect(progress.daysLeft).toBe(24); // 20 Dec .. 12 Jan
    expect(progress.status).toBe('on_track');
    await probe.unmount();
  });

  it('passes the watched category to a custom no-spend scan', async () => {
    h.listChallenges.mockResolvedValue([
      challengeRow({
        id: noSpendId,
        kind: 'no_spend',
        title: 'Puasa nonton',
        goal_id: null,
        unit_amount: null,
        target_count: 10,
        category: 'Hiburan',
        start_date: '2026-12-14',
        end_date: '2027-01-12',
      }),
    ]);

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    expect(h.listExpenseDates).toHaveBeenCalledWith(ws, '2026-12-14', '2027-01-12', 'Hiburan');
    expect(probe.read().noSpendById[noSpendId].cleanDays).toBe(6); // 14..19 Dec
    await probe.unmount();
  });

  it('keeps the newest response when an older refresh lands last', async () => {
    let releaseFirst: (rows: Challenge[]) => void = () => {};
    const firstResponse = new Promise<Challenge[]>((resolve) => {
      releaseFirst = resolve;
    });
    h.listChallenges
      .mockReturnValueOnce(firstResponse)
      .mockResolvedValueOnce([challengeRow({ id: 'newer' })]);

    const probe = await renderHookProbe(() => useChallenges(ws));
    await settle();

    await act(async () => {
      await probe.read().refresh();
    });
    expect(probe.read().challenges.map((row) => row.id)).toEqual(['newer']);

    // The first load was still in flight; its late answer must not win.
    releaseFirst([challengeRow({ id: 'older' })]);
    await settle();

    expect(probe.read().challenges.map((row) => row.id)).toEqual(['newer']);
    await probe.unmount();
  });
});
