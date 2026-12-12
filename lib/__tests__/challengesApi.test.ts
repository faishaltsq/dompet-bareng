import { beforeEach, describe, expect, it, vi } from 'vitest';

const ws = '10000000-0000-4000-8000-000000000001';
const user = '20000000-0000-4000-8000-000000000002';
const goalId = '30000000-0000-4000-8000-000000000003';
const challengeId = '50000000-0000-4000-8000-000000000005';

type Reply = { data: unknown; error: { message: string } | null };
type Call = { table: string; method: string; args: unknown[] };

// Only the Supabase transport is faked: the assertions are about the exact query
// shape (explicit columns, filters, limits) and the normalisation at the boundary.
const h = vi.hoisted(() => ({
  calls: [] as Call[],
  queues: {} as Record<string, Reply[]>,
  getUser: vi.fn(),
}));

vi.mock('../supabase', () => {
  const build = (table: string) => {
    let reply: Reply | null = null;
    const resolveReply = (): Reply => {
      if (reply) return reply;
      const queue = h.queues[table];
      reply = queue && queue.length ? queue.shift()! : { data: [], error: null };
      return reply;
    };
    const record = (method: string, args: unknown[]) => {
      h.calls.push({ table, method, args });
    };
    const builder: any = {};
    for (const method of [
      'select',
      'insert',
      'update',
      'delete',
      'eq',
      'neq',
      'gte',
      'lte',
      'not',
      'order',
      'limit',
      'range',
    ]) {
      builder[method] = (...args: unknown[]) => {
        record(method, args);
        return builder;
      };
    }
    builder.single = () => {
      record('single', []);
      return Promise.resolve(resolveReply());
    };
    builder.maybeSingle = () => {
      record('maybeSingle', []);
      return Promise.resolve(resolveReply());
    };
    builder.then = (ok: any, bad: any) => Promise.resolve(resolveReply()).then(ok, bad);
    builder.catch = (bad: any) => Promise.resolve(resolveReply()).catch(bad);
    builder.finally = (fn: any) => Promise.resolve(resolveReply()).finally(fn);
    return builder;
  };

  return {
    supabase: {
      from: (table: string) => build(table),
      auth: { getUser: h.getUser },
    },
  };
});

import {
  CHALLENGE_AMOUNT_MAX,
  CHALLENGE_AMOUNT_MIN,
  CHALLENGE_COLUMNS,
  CHALLENGE_LIST_LIMIT,
  CHALLENGE_SCAN_LIMIT,
  CHALLENGE_SCAN_MAX_PAGES,
  CHALLENGE_TITLE_MAX,
  createChallenge,
  deleteChallenge,
  endChallenge,
  listChallenges,
  listExpenseDates,
  sumExpenses,
  validateChallengeInput,
  type ChallengeInput,
} from '../challengesApi';
import { CONTRIBUTION_LEDGER_LIMIT, listDepositDates } from '../goalsApi';
import { NO_SPEND_EXCLUDED_CATEGORIES } from '../challenges';

function row(partial: Record<string, unknown> = {}) {
  return {
    id: challengeId,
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

function queue(table: string, ...replies: Array<{ data: unknown; error?: { message: string } | null }>) {
  h.queues[table] = (h.queues[table] ?? []).concat(
    replies.map((reply) => ({ data: reply.data, error: reply.error ?? null }))
  );
}

function callsOf(method: string) {
  return h.calls.filter((call) => call.method === method);
}

function insertedPayload() {
  return callsOf('insert')[0].args[0] as Record<string, unknown>;
}

beforeEach(() => {
  h.calls.length = 0;
  h.queues = {};
  h.getUser.mockReset();
  h.getUser.mockResolvedValue({ data: { user: { id: user } } });
});

describe('CHALLENGE_COLUMNS', () => {
  it('lists every column explicitly, never a wildcard', () => {
    expect(CHALLENGE_COLUMNS).toBe(
      'id, workspace_id, created_by, kind, goal_id, unit_amount, target_count, ' +
        'start_date, end_date, ended_at, created_at, title, category, period'
    );
    expect(CHALLENGE_COLUMNS).not.toContain('*');
  });
});

describe('listChallenges', () => {
  it('reads the newest 50 challenges of the workspace and normalises numerics', async () => {
    queue('savings_challenges', {
      data: [
        row({ unit_amount: '10000.00', target_count: null }),
        row({ id: 'c-2', kind: 'no_spend', goal_id: null, unit_amount: null, target_count: '8' }),
      ],
    });

    const challenges = await listChallenges(ws);

    expect(callsOf('select')[0].args).toEqual([CHALLENGE_COLUMNS]);
    expect(h.calls).toContainEqual({ table: 'savings_challenges', method: 'eq', args: ['workspace_id', ws] });
    expect(h.calls).toContainEqual({
      table: 'savings_challenges',
      method: 'order',
      args: ['start_date', { ascending: false }],
    });
    expect(h.calls).toContainEqual({
      table: 'savings_challenges',
      method: 'limit',
      args: [CHALLENGE_LIST_LIMIT],
    });
    expect(CHALLENGE_LIST_LIMIT).toBe(50);

    expect(challenges[0].unit_amount).toBe(10000);
    expect(challenges[0].target_count).toBeNull();
    expect(challenges[1].target_count).toBe(8);
    expect(challenges[1].unit_amount).toBeNull();
  });

  it('surfaces a query error instead of returning an empty list', async () => {
    queue('savings_challenges', { data: null, error: { message: 'permission denied' } });

    await expect(listChallenges(ws)).rejects.toThrow(/permission denied/);
  });

  it('keeps the custom columns and drops a kind this app does not know yet', async () => {
    queue('savings_challenges', {
      data: [
        row({
          id: 'c-save',
          kind: 'save_regular',
          title: 'Nabung harian',
          unit_amount: '20000.00',
          target_count: '30',
          period: 'day',
          start_date: '2026-12-14',
          end_date: '2027-01-12',
        }),
        row({
          id: 'c-cap',
          kind: 'spend_cap',
          title: 'Hemat makan',
          goal_id: null,
          unit_amount: '500000.00',
          category: 'Makan & Minum',
          period: 'fortnight',
        }),
        row({ id: 'c-future', kind: 'round_up' }),
      ],
    });

    const challenges = await listChallenges(ws);

    expect(challenges.map((challenge) => challenge.id)).toEqual(['c-save', 'c-cap']);
    expect(challenges[0]).toMatchObject({
      kind: 'save_regular',
      title: 'Nabung harian',
      unit_amount: 20000,
      target_count: 30,
      period: 'day',
      category: null,
    });
    expect(challenges[1]).toMatchObject({
      kind: 'spend_cap',
      title: 'Hemat makan',
      unit_amount: 500000,
      category: 'Makan & Minum',
      period: null,
    });
  });
});

describe('createChallenge', () => {
  it('writes a 52-week challenge with the auth user and no target count', async () => {
    queue('savings_challenges', { data: row({ unit_amount: '25000.00' }) });

    const created = await createChallenge(ws, {
      kind: 'weekly_52',
      goal_id: goalId,
      unit_amount: 25000,
      start_date: '2026-12-07',
      end_date: '2027-12-04',
    });

    expect(insertedPayload()).toEqual({
      workspace_id: ws,
      created_by: user,
      kind: 'weekly_52',
      goal_id: goalId,
      unit_amount: 25000,
      target_count: null,
      start_date: '2026-12-07',
      end_date: '2027-12-04',
    });
    expect(created.unit_amount).toBe(25000);
  });

  it('never leaks weekly-52 fields into a no-spend challenge', async () => {
    queue('savings_challenges', {
      data: row({ kind: 'no_spend', goal_id: null, unit_amount: null, target_count: 8 }),
    });

    await createChallenge(ws, {
      kind: 'no_spend',
      goal_id: goalId,
      unit_amount: 25000,
      target_count: 8,
      start_date: '2026-12-07',
      end_date: '2026-12-31',
    });

    expect(insertedPayload()).toEqual({
      workspace_id: ws,
      created_by: user,
      kind: 'no_spend',
      goal_id: null,
      unit_amount: null,
      target_count: 8,
      start_date: '2026-12-07',
      end_date: '2026-12-31',
    });
  });
});

describe('createChallenge for custom kinds', () => {
  it('derives the save_regular end date from the period and trims the title', async () => {
    queue('savings_challenges', {
      data: row({ kind: 'save_regular', title: 'Nabung bulanan', period: 'month', target_count: 3 }),
    });

    await createChallenge(ws, {
      kind: 'save_regular',
      title: '  Nabung bulanan  ',
      goal_id: goalId,
      unit_amount: 500000,
      target_count: 3,
      period: 'month',
      category: 'Hiburan',
      start_date: '2027-01-31',
      end_date: '2099-01-01',
    });

    expect(insertedPayload()).toEqual({
      workspace_id: ws,
      created_by: user,
      kind: 'save_regular',
      title: 'Nabung bulanan',
      goal_id: goalId,
      unit_amount: 500000,
      target_count: 3,
      period: 'month',
      start_date: '2027-01-31',
      end_date: '2027-04-29',
    });
  });

  it('writes a spending cap without a goal, a count or a period', async () => {
    queue('savings_challenges', {
      data: row({ kind: 'spend_cap', goal_id: null, title: 'Hemat makan', category: 'Makan & Minum' }),
    });

    await createChallenge(ws, {
      kind: 'spend_cap',
      title: 'Hemat makan',
      goal_id: goalId,
      unit_amount: 500000,
      target_count: 4,
      period: 'day',
      category: 'Makan & Minum',
      start_date: '2026-12-14',
      end_date: '2027-01-12',
    });

    expect(insertedPayload()).toEqual({
      workspace_id: ws,
      created_by: user,
      kind: 'spend_cap',
      title: 'Hemat makan',
      goal_id: null,
      unit_amount: 500000,
      target_count: null,
      category: 'Makan & Minum',
      start_date: '2026-12-14',
      end_date: '2027-01-12',
    });
  });

  it('adds the name and the category to a custom no-spend challenge only when given', async () => {
    queue('savings_challenges', {
      data: row({ kind: 'no_spend', goal_id: null, unit_amount: null, target_count: 100 }),
    });

    await createChallenge(ws, {
      kind: 'no_spend',
      title: '100 hari tanpa nonton',
      target_count: 100,
      category: 'Hiburan',
      period: 'week',
      start_date: '2026-12-14',
      end_date: '2027-03-23',
    });

    expect(insertedPayload()).toEqual({
      workspace_id: ws,
      created_by: user,
      kind: 'no_spend',
      title: '100 hari tanpa nonton',
      goal_id: null,
      unit_amount: null,
      target_count: 100,
      category: 'Hiburan',
      start_date: '2026-12-14',
      end_date: '2027-03-23',
    });
  });
});

describe('endChallenge / deleteChallenge', () => {
  it('stamps ended_at and touches only that row', async () => {
    await endChallenge(challengeId);

    expect(callsOf('update')[0].args).toEqual([{ ended_at: expect.any(String) }]);
    const stamped = callsOf('update')[0].args[0] as { ended_at: string };
    expect(stamped.ended_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(h.calls).toContainEqual({ table: 'savings_challenges', method: 'eq', args: ['id', challengeId] });
  });

  it('deletes only that row', async () => {
    await deleteChallenge(challengeId);

    expect(callsOf('delete')).toHaveLength(1);
    expect(h.calls).toContainEqual({ table: 'savings_challenges', method: 'eq', args: ['id', challengeId] });
  });

  it('throws when the update fails', async () => {
    queue('savings_challenges', { data: null, error: { message: 'permission denied' } });

    await expect(endChallenge(challengeId)).rejects.toThrow(/permission denied/);
  });
});

describe('listExpenseDates', () => {
  it('reads distinct expense dates, skipping the bill categories', async () => {
    queue('transactions', {
      data: [
        { transaction_date: '2026-12-02' },
        { transaction_date: '2026-12-02' },
        { transaction_date: '2026-12-05' },
      ],
    });

    const dates = await listExpenseDates(ws, '2026-12-01', '2026-12-31');

    expect(callsOf('select')[0].args).toEqual(['transaction_date']);
    expect(h.calls).toContainEqual({ table: 'transactions', method: 'eq', args: ['workspace_id', ws] });
    expect(h.calls).toContainEqual({ table: 'transactions', method: 'eq', args: ['type', 'expense'] });
    expect(h.calls).toContainEqual({
      table: 'transactions',
      method: 'gte',
      args: ['transaction_date', '2026-12-01'],
    });
    expect(h.calls).toContainEqual({
      table: 'transactions',
      method: 'lte',
      args: ['transaction_date', '2026-12-31'],
    });
    expect(h.calls).toContainEqual({
      table: 'transactions',
      method: 'not',
      args: ['category', 'in', '("Tagihan")'],
    });
    expect(h.calls).toContainEqual({
      table: 'transactions',
      method: 'order',
      args: ['transaction_date', { ascending: false }],
    });
    expect(h.calls).toContainEqual({ table: 'transactions', method: 'order', args: ['id', { ascending: true }] });
    expect(h.calls).toContainEqual({ table: 'transactions', method: 'range', args: [0, CHALLENGE_SCAN_LIMIT - 1] });
    expect(CHALLENGE_SCAN_LIMIT).toBe(1000);

    expect(dates).toEqual(['2026-12-02', '2026-12-05']);
  });

  it('watches one category instead of excluding the bills when given', async () => {
    queue('transactions', { data: [{ transaction_date: '2026-12-20' }] });

    const dates = await listExpenseDates(ws, '2026-12-14', '2027-03-23', 'Hiburan');

    expect(h.calls).toContainEqual({ table: 'transactions', method: 'eq', args: ['category', 'Hiburan'] });
    expect(callsOf('not')).toHaveLength(0);
    expect(dates).toEqual(['2026-12-20']);
  });

  it('keeps reading pages until one comes back short', async () => {
    const fullPage = Array.from({ length: CHALLENGE_SCAN_LIMIT }, (_, index) => ({
      transaction_date: index < 500 ? '2026-12-20' : '2026-12-19',
    }));
    queue('transactions', { data: fullPage }, { data: [{ transaction_date: '2026-01-02' }] });

    const dates = await listExpenseDates(ws, '2026-01-01', '2026-12-31');

    expect(callsOf('range').map((call) => call.args)).toEqual([
      [0, CHALLENGE_SCAN_LIMIT - 1],
      [CHALLENGE_SCAN_LIMIT, 2 * CHALLENGE_SCAN_LIMIT - 1],
    ]);
    expect(dates).toEqual(['2026-12-20', '2026-12-19', '2026-01-02']);
  });

  it('stops after the page cap instead of looping forever', async () => {
    const fullPage = Array.from({ length: CHALLENGE_SCAN_LIMIT }, () => ({ transaction_date: '2026-12-20' }));
    queue('transactions', ...Array.from({ length: CHALLENGE_SCAN_MAX_PAGES + 3 }, () => ({ data: fullPage })));

    await listExpenseDates(ws, '2026-01-01', '2026-12-31');

    expect(callsOf('range')).toHaveLength(CHALLENGE_SCAN_MAX_PAGES);
  });

  it('builds the exclusion list from the shared constant', () => {
    expect(NO_SPEND_EXCLUDED_CATEGORIES).toEqual(['Tagihan']);
  });

  it('surfaces a query error', async () => {
    queue('transactions', { data: null, error: { message: 'permission denied' } });

    await expect(listExpenseDates(ws, '2026-12-01', '2026-12-31')).rejects.toThrow(/permission denied/);
  });
});

describe('sumExpenses', () => {
  it('adds up every expense of the window, page by page, as numbers', async () => {
    const fullPage = Array.from({ length: CHALLENGE_SCAN_LIMIT }, () => ({ amount: '1000.00' }));
    queue('transactions', { data: fullPage }, { data: [{ amount: '150000.00' }, { amount: 2500 }] });

    const total = await sumExpenses(ws, '2026-12-14', '2027-01-12', 'Makan & Minum');

    expect(callsOf('select')[0].args).toEqual(['amount']);
    expect(h.calls).toContainEqual({ table: 'transactions', method: 'eq', args: ['type', 'expense'] });
    expect(h.calls).toContainEqual({ table: 'transactions', method: 'eq', args: ['category', 'Makan & Minum'] });
    expect(h.calls).toContainEqual({
      table: 'transactions',
      method: 'gte',
      args: ['transaction_date', '2026-12-14'],
    });
    expect(h.calls).toContainEqual({
      table: 'transactions',
      method: 'lte',
      args: ['transaction_date', '2027-01-12'],
    });
    expect(total).toBe(CHALLENGE_SCAN_LIMIT * 1000 + 152500);
  });

  it('excludes the bills when no category is given', async () => {
    queue('transactions', { data: [{ amount: '40000.00' }] });

    expect(await sumExpenses(ws, '2026-12-14', '2027-01-12')).toBe(40000);
    expect(h.calls).toContainEqual({
      table: 'transactions',
      method: 'not',
      args: ['category', 'in', '("Tagihan")'],
    });
  });

  it('surfaces a query error', async () => {
    queue('transactions', { data: null, error: { message: 'permission denied' } });

    await expect(sumExpenses(ws, '2026-12-14', '2027-01-12')).rejects.toThrow(/permission denied/);
  });
});

describe('listDepositDates', () => {
  it('reads the workspace deposits since a date and keeps their local day', async () => {
    queue('savings_goal_contributions', {
      data: [
        { created_at: '2026-12-08T23:30:00+07:00' },
        { created_at: '2026-12-01T10:00:00+07:00' },
      ],
    });

    const dates = await listDepositDates(ws, '2026-06-21');

    expect(callsOf('select')[0].args).toEqual(['created_at']);
    expect(h.calls).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'eq',
      args: ['workspace_id', ws],
    });
    expect(h.calls).toContainEqual({ table: 'savings_goal_contributions', method: 'eq', args: ['kind', 'deposit'] });
    expect(h.calls).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'gte',
      args: ['created_at', '2026-06-21'],
    });
    expect(h.calls).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'limit',
      args: [CONTRIBUTION_LEDGER_LIMIT],
    });
    expect(CONTRIBUTION_LEDGER_LIMIT).toBe(1000);

    // 23:30 WIB stays on its own day: the UTC instant is the previous afternoon.
    expect(dates).toEqual(['2026-12-08', '2026-12-01']);
  });
});

describe('validateChallengeInput', () => {
  const weekly52: ChallengeInput = {
    kind: 'weekly_52',
    goal_id: goalId,
    unit_amount: 10000,
    start_date: '2026-12-07',
    end_date: '2027-12-04',
  };

  const noSpend: ChallengeInput = {
    kind: 'no_spend',
    target_count: 8,
    start_date: '2026-12-07',
    end_date: '2026-12-31',
  };

  it('accepts both valid shapes', () => {
    expect(validateChallengeInput(weekly52)).toEqual({ ok: true });
    expect(validateChallengeInput(noSpend)).toEqual({ ok: true });
  });

  it('requires a goal for a 52-week challenge', () => {
    expect(validateChallengeInput({ ...weekly52, goal_id: null })).toEqual({
      ok: false,
      errorKey: 'challengeErrGoalRequired',
    });
  });

  it('rejects a unit outside 1.000..10.000.000', () => {
    expect(validateChallengeInput({ ...weekly52, unit_amount: 500 })).toEqual({
      ok: false,
      errorKey: 'challengeErrUnitRange',
    });
    expect(validateChallengeInput({ ...weekly52, unit_amount: 10_000_001 })).toEqual({
      ok: false,
      errorKey: 'challengeErrUnitRange',
    });
    expect(validateChallengeInput({ ...weekly52, unit_amount: null })).toEqual({
      ok: false,
      errorKey: 'challengeErrUnitRange',
    });
  });

  it('rejects a 52-week challenge carrying a target count', () => {
    expect(validateChallengeInput({ ...weekly52, target_count: 8 })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
  });

  it('rejects a no-spend target outside 1..366 or longer than its window', () => {
    expect(validateChallengeInput({ ...noSpend, target_count: 0 })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
    expect(validateChallengeInput({ ...noSpend, target_count: 367 })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
    expect(validateChallengeInput({ ...noSpend, target_count: null })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
    // 7..31 Dec is 25 days: a 26-day target can never be reached.
    expect(validateChallengeInput({ ...noSpend, target_count: 26 })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
    expect(validateChallengeInput({ ...noSpend, target_count: 25 })).toEqual({ ok: true });
  });

  it('accepts a no-spend window up to a year and rejects a longer one', () => {
    expect(validateChallengeInput({ ...noSpend, end_date: '2027-01-20' })).toEqual({ ok: true });
    expect(validateChallengeInput({ ...noSpend, end_date: '2027-12-07' })).toEqual({ ok: true });
    expect(validateChallengeInput({ ...noSpend, end_date: '2027-12-08' })).toEqual({
      ok: false,
      errorKey: 'challengeErrRangeTooLong',
    });
  });

  it('rejects an end date before the start date', () => {
    expect(validateChallengeInput({ ...noSpend, end_date: '2026-12-06' })).toEqual({
      ok: false,
      errorKey: 'challengeErrRangeTooLong',
    });
    expect(validateChallengeInput({ ...weekly52, end_date: '2026-12-06' })).toEqual({
      ok: false,
      errorKey: 'challengeErrRangeTooLong',
    });
  });

  it('rejects a kind the table does not accept', () => {
    const bogus = { ...weekly52, kind: 'monthly' } as unknown as ChallengeInput;

    expect(validateChallengeInput(bogus)).toEqual({ ok: false, errorKey: 'challengeErrTargetRange' });
  });

  const saveRegular: ChallengeInput = {
    kind: 'save_regular',
    title: 'Nabung harian',
    goal_id: goalId,
    unit_amount: 20000,
    target_count: 30,
    period: 'day',
    start_date: '2026-12-14',
    end_date: '2027-01-12',
  };

  const spendCap: ChallengeInput = {
    kind: 'spend_cap',
    title: 'Hemat makan',
    unit_amount: 500000,
    category: 'Makan & Minum',
    start_date: '2026-12-14',
    end_date: '2027-01-12',
  };

  it('accepts both custom kinds', () => {
    expect(validateChallengeInput(saveRegular)).toEqual({ ok: true });
    expect(validateChallengeInput(spendCap)).toEqual({ ok: true });
    expect(validateChallengeInput({ ...spendCap, category: null })).toEqual({ ok: true });
  });

  it('wants a trimmed name of 1..40 characters when one is given', () => {
    expect(CHALLENGE_TITLE_MAX).toBe(40);
    const bad = { ok: false, errorKey: 'challengeErrTitle' };
    expect(validateChallengeInput({ ...spendCap, title: '   ' })).toEqual(bad);
    expect(validateChallengeInput({ ...spendCap, title: 'a'.repeat(41) })).toEqual(bad);
    expect(validateChallengeInput({ ...spendCap, title: '  Hemat  ' })).toEqual({ ok: true });
    expect(validateChallengeInput({ ...noSpend, title: '' })).toEqual(bad);
  });

  it('only accepts an expense category the app knows', () => {
    const bad = { ok: false, errorKey: 'challengeErrCategory' };
    expect(validateChallengeInput({ ...spendCap, category: 'Gaji' })).toEqual(bad);
    expect(validateChallengeInput({ ...noSpend, category: 'Kopi' })).toEqual(bad);
    expect(validateChallengeInput({ ...noSpend, category: 'Hiburan' })).toEqual({ ok: true });
  });

  it('requires a goal, a known period and an amount in range for regular saving', () => {
    expect(CHALLENGE_AMOUNT_MIN).toBe(1000);
    expect(CHALLENGE_AMOUNT_MAX).toBe(1_000_000_000);
    expect(validateChallengeInput({ ...saveRegular, goal_id: null })).toEqual({
      ok: false,
      errorKey: 'challengeErrGoalRequired',
    });
    for (const unit of [999, 1_000_000_001, null]) {
      expect(validateChallengeInput({ ...saveRegular, unit_amount: unit })).toEqual({
        ok: false,
        errorKey: 'challengeErrAmountRange',
      });
    }
    const badPeriod = { ...saveRegular, period: 'year' } as unknown as ChallengeInput;
    expect(validateChallengeInput(badPeriod)).toEqual({ ok: false, errorKey: 'challengeErrCountRange' });
  });

  it('keeps a regular-saving run inside one year', () => {
    const bad = { ok: false, errorKey: 'challengeErrCountRange' };
    for (const count of [0, 367, 1.5, null]) {
      expect(validateChallengeInput({ ...saveRegular, target_count: count })).toEqual(bad);
    }
    expect(validateChallengeInput({ ...saveRegular, target_count: 366, end_date: '2027-12-14' })).toEqual({
      ok: true,
    });
    expect(validateChallengeInput({ ...saveRegular, period: 'week', target_count: 52, end_date: '2027-12-12' })).toEqual({
      ok: true,
    });
    expect(validateChallengeInput({ ...saveRegular, period: 'week', target_count: 53, end_date: '2027-12-19' })).toEqual(
      bad
    );
    expect(validateChallengeInput({ ...saveRegular, period: 'month', target_count: 12, end_date: '2027-12-13' })).toEqual({
      ok: true,
    });
    expect(validateChallengeInput({ ...saveRegular, period: 'month', target_count: 13, end_date: '2028-01-13' })).toEqual(
      bad
    );
  });

  it('caps a spending challenge between Rp 1.000 and Rp 1 miliar over at most a year', () => {
    for (const cap of [999, 1_000_000_001, null]) {
      expect(validateChallengeInput({ ...spendCap, unit_amount: cap })).toEqual({
        ok: false,
        errorKey: 'challengeErrAmountRange',
      });
    }
    expect(validateChallengeInput({ ...spendCap, end_date: '2027-12-15' })).toEqual({
      ok: false,
      errorKey: 'challengeErrRangeTooLong',
    });
    expect(validateChallengeInput({ ...spendCap, target_count: 3 })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
  });
});
