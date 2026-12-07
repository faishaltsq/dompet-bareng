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
  CHALLENGE_COLUMNS,
  CHALLENGE_LIST_LIMIT,
  CHALLENGE_SCAN_LIMIT,
  createChallenge,
  deleteChallenge,
  endChallenge,
  listChallenges,
  listExpenseDates,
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
        'start_date, end_date, ended_at, created_at'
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
    expect(h.calls).toContainEqual({ table: 'transactions', method: 'limit', args: [CHALLENGE_SCAN_LIMIT] });
    expect(CHALLENGE_SCAN_LIMIT).toBe(1000);

    expect(dates).toEqual(['2026-12-02', '2026-12-05']);
  });

  it('builds the exclusion list from the shared constant', () => {
    expect(NO_SPEND_EXCLUDED_CATEGORIES).toEqual(['Tagihan']);
  });

  it('surfaces a query error', async () => {
    queue('transactions', { data: null, error: { message: 'permission denied' } });

    await expect(listExpenseDates(ws, '2026-12-01', '2026-12-31')).rejects.toThrow(/permission denied/);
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

  it('rejects a no-spend target outside 1..31', () => {
    expect(validateChallengeInput({ ...noSpend, target_count: 0 })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
    expect(validateChallengeInput({ ...noSpend, target_count: 32 })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
    expect(validateChallengeInput({ ...noSpend, target_count: null })).toEqual({
      ok: false,
      errorKey: 'challengeErrTargetRange',
    });
  });

  it('rejects a no-spend window longer than 30 days', () => {
    expect(validateChallengeInput({ ...noSpend, end_date: '2027-01-20' })).toEqual({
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
});
