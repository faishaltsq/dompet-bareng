import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookProbe } from '../../test/inviteRenderHarness';

const ws = '10000000-0000-4000-8000-000000000001';
const user = '20000000-0000-4000-8000-000000000002';
const goalId = '30000000-0000-4000-8000-000000000003';
const contributionId = '40000000-0000-4000-8000-000000000004';

type Reply = { data: unknown; error: { message: string } | null };
type Call = { table: string; method: string; args: unknown[] };

// Only the Supabase transport is mocked: the point of these tests is the exact
// query shape (explicit columns, no derived writes) and the error mapping.
const h = vi.hoisted(() => ({
  calls: [] as Call[],
  queues: {} as Record<string, Reply[]>,
  getUser: vi.fn(),
  channelFn: vi.fn(),
  removeChannelFn: vi.fn(),
  removeError: null as { message: string } | null,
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
    for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'gte', 'order', 'limit', 'range']) {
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
      storage: {
        from: (bucket: string) => ({
          remove: (...args: unknown[]) => {
            h.calls.push({ table: `storage:${bucket}`, method: 'remove', args });
            return Promise.resolve({ data: null, error: h.removeError });
          },
        }),
      },
      channel: (name: string) => h.channelFn(name),
      removeChannel: (channel: unknown) => h.removeChannelFn(channel),
    },
  };
});

import {
  CONTRIBUTION_LEDGER_LIMIT,
  GOAL_COLUMNS,
  LAST_CONTRIBUTION_SCAN_LIMIT,
  addContribution,
  createGoal,
  deleteContribution,
  deleteGoal,
  getGoal,
  listContributionLedger,
  listContributions,
  listGoals,
  listLastContributionDates,
  updateGoal,
  validateGoalInput,
  type GoalInput,
} from '../goalsApi';
import { useGoals } from '../../hooks/useGoals';

function row(partial: Record<string, unknown> = {}) {
  return {
    id: goalId,
    workspace_id: ws,
    created_by: user,
    title: 'Dana Darurat',
    description: null,
    target_amount: 10000000,
    current_amount: 3000000,
    start_date: '2026-01-01',
    target_date: '2026-12-31',
    icon: 'flag-outline',
    color: '#9E6747',
    image_path: null,
    is_achieved: false,
    achieved_at: null,
    created_at: '2026-01-01T00:00:00+07:00',
    updated_at: '2026-01-01T00:00:00+07:00',
    ...partial,
  };
}

function queue(table: string, ...replies: Array<{ data: unknown; error?: { message: string } | null }>) {
  h.queues[table] = (h.queues[table] ?? []).concat(
    replies.map((reply) => ({ data: reply.data, error: reply.error ?? null }))
  );
}

function callsFor(method: string, table = 'savings_goals'): Call[] {
  return h.calls.filter((call) => call.table === table && call.method === method);
}

const validInput: GoalInput = {
  title: 'Dana Darurat',
  target_amount: 10000000,
  start_date: '2026-01-01',
  target_date: '2026-12-31',
};

beforeEach(() => {
  h.calls.length = 0;
  h.queues = {};
  h.removeError = null;
  h.getUser.mockReset();
  h.getUser.mockResolvedValue({ data: { user: { id: user } }, error: null });
  h.channelFn.mockReset();
  h.channelFn.mockImplementation(() => {
    const channel: any = {
      on: vi.fn(() => channel),
      subscribe: vi.fn(() => channel),
    };
    return channel;
  });
  h.removeChannelFn.mockReset();
  h.removeChannelFn.mockResolvedValue('ok');
});

describe('GOAL_COLUMNS', () => {
  it('selects every goal column explicitly, never a wildcard', () => {
    expect(GOAL_COLUMNS).toBe(
      'id, workspace_id, created_by, title, description, target_amount, current_amount, ' +
        'start_date, target_date, icon, color, image_path, is_achieved, achieved_at, ' +
        'created_at, updated_at'
    );
    expect(GOAL_COLUMNS).not.toContain('*');
  });
});

describe('validateGoalInput', () => {
  it('accepts a valid goal', () => {
    expect(validateGoalInput(validInput)).toEqual({ ok: true });
  });

  it('accepts a goal without a deadline', () => {
    expect(validateGoalInput({ ...validInput, target_date: null })).toEqual({ ok: true });
  });

  it('accepts a 60-character title but rejects 61 after trimming', () => {
    expect(validateGoalInput({ ...validInput, title: 'a'.repeat(60) })).toEqual({ ok: true });
    expect(validateGoalInput({ ...validInput, title: `  ${'a'.repeat(61)}  ` })).toEqual({
      ok: false,
      errorKey: 'goalErrTitle',
    });
  });

  it('rejects a blank title', () => {
    expect(validateGoalInput({ ...validInput, title: '   ' })).toEqual({ ok: false, errorKey: 'goalErrTitle' });
  });

  it('rejects a non-positive target amount', () => {
    expect(validateGoalInput({ ...validInput, target_amount: 0 })).toEqual({
      ok: false,
      errorKey: 'goalErrAmount',
    });
    expect(validateGoalInput({ ...validInput, target_amount: -1 })).toEqual({
      ok: false,
      errorKey: 'goalErrAmount',
    });
  });

  it('allows the numeric(15,2) ceiling of 1e12 and rejects anything above it', () => {
    expect(validateGoalInput({ ...validInput, target_amount: 1_000_000_000_000 })).toEqual({ ok: true });
    expect(validateGoalInput({ ...validInput, target_amount: 1_000_000_000_001 })).toEqual({
      ok: false,
      errorKey: 'goalErrAmount',
    });
  });

  it('rejects a target date before the start date but allows the same day', () => {
    expect(validateGoalInput({ ...validInput, start_date: '2026-05-10', target_date: '2026-05-09' })).toEqual({
      ok: false,
      errorKey: 'goalErrDates',
    });
    expect(validateGoalInput({ ...validInput, start_date: '2026-05-10', target_date: '2026-05-10' })).toEqual({
      ok: true,
    });
  });
});

describe('listGoals', () => {
  it('queries one workspace with explicit columns and numeric amounts', async () => {
    queue('savings_goals', {
      data: [row({ target_amount: '5000000.00', current_amount: '1200000.50' })],
    });

    const goals = await listGoals(ws);

    expect(callsFor('select')[0].args[0]).toBe(GOAL_COLUMNS);
    expect(callsFor('eq')).toContainEqual({ table: 'savings_goals', method: 'eq', args: ['workspace_id', ws] });
    expect(goals).toHaveLength(1);
    expect(goals[0].target_amount).toBe(5000000);
    expect(goals[0].current_amount).toBe(1200000.5);
    expect(typeof goals[0].target_amount).toBe('number');
    expect(typeof goals[0].current_amount).toBe('number');
  });
});

describe('getGoal', () => {
  it('normalizes a numeric string and returns null when the row is missing', async () => {
    queue('savings_goals', { data: row({ target_amount: '5000000.00' }) }, { data: null });

    const goal = await getGoal(goalId);
    expect(goal?.target_amount).toBe(5000000);
    expect(callsFor('eq')).toContainEqual({ table: 'savings_goals', method: 'eq', args: ['id', goalId] });

    expect(await getGoal(goalId)).toBeNull();
  });
});

describe('createGoal', () => {
  it('stamps created_by from the session and never writes derived columns', async () => {
    queue('savings_goals', { data: row({ id: goalId }) });

    const created = await createGoal(ws, validInput);

    const payload = callsFor('insert')[0].args[0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      workspace_id: ws,
      created_by: user,
      title: 'Dana Darurat',
      target_amount: 10000000,
      start_date: '2026-01-01',
      target_date: '2026-12-31',
    });
    for (const forbidden of ['current_amount', 'is_achieved', 'achieved_at']) {
      expect(payload).not.toHaveProperty(forbidden);
    }
    expect(callsFor('select')[0].args[0]).toBe(GOAL_COLUMNS);
    expect(created.id).toBe(goalId);
  });

  it('stores a null created_by when the session has no user', async () => {
    h.getUser.mockResolvedValue({ data: { user: null }, error: null });
    queue('savings_goals', { data: row() });

    await createGoal(ws, validInput);

    expect((callsFor('insert')[0].args[0] as Record<string, unknown>).created_by).toBeNull();
  });
});

describe('updateGoal', () => {
  it('writes only the patched fields plus image_path', async () => {
    queue('savings_goals', { data: row({ title: 'Liburan', image_path: `${ws}/${goalId}.png` }) });

    await updateGoal(goalId, { title: 'Liburan', image_path: `${ws}/${goalId}.png` });

    const payload = callsFor('update')[0].args[0] as Record<string, unknown>;
    expect(payload).toEqual({ title: 'Liburan', image_path: `${ws}/${goalId}.png` });
    for (const forbidden of ['current_amount', 'is_achieved', 'achieved_at']) {
      expect(payload).not.toHaveProperty(forbidden);
    }
    expect(callsFor('eq')).toContainEqual({ table: 'savings_goals', method: 'eq', args: ['id', goalId] });
  });
});

describe('deleteGoal', () => {
  it('removes the image before deleting the row', async () => {
    const path = `${ws}/${goalId}.jpg`;
    queue('savings_goals', { data: null });

    await deleteGoal(row({ image_path: path }) as any);

    const removeIndex = h.calls.findIndex((call) => call.table === 'storage:goal-images' && call.method === 'remove');
    const deleteIndex = h.calls.findIndex((call) => call.table === 'savings_goals' && call.method === 'delete');
    expect(removeIndex).toBeGreaterThanOrEqual(0);
    expect(deleteIndex).toBeGreaterThan(removeIndex);
    expect(h.calls[removeIndex].args[0]).toEqual([path]);
    expect(callsFor('eq')).toContainEqual({ table: 'savings_goals', method: 'eq', args: ['id', goalId] });
  });

  it('still deletes the row when the image removal fails', async () => {
    h.removeError = { message: 'storage unavailable' };
    queue('savings_goals', { data: null });

    await expect(deleteGoal(row({ image_path: `${ws}/${goalId}.jpg` }) as any)).resolves.toBeUndefined();

    expect(callsFor('delete')).toHaveLength(1);
  });

  it('skips storage entirely for a goal without an image', async () => {
    queue('savings_goals', { data: null });

    await deleteGoal(row({ image_path: null }) as any);

    expect(h.calls.some((call) => call.table === 'storage:goal-images')).toBe(false);
  });
});

describe('addContribution', () => {
  it('rejects a non-positive amount without touching Supabase', async () => {
    await expect(addContribution(goalId, 0, 'deposit')).rejects.toThrow();
    await expect(addContribution(goalId, -5000, 'withdraw')).rejects.toThrow();

    expect(h.calls).toHaveLength(0);
  });

  it('inserts the contribution and returns the recomputed goal', async () => {
    queue('savings_goal_contributions', { data: null });
    queue('savings_goals', { data: row({ current_amount: '3250000.00' }) });

    const updated = await addContribution(goalId, 250000, 'deposit', 'gajian');

    const payload = callsFor('insert', 'savings_goal_contributions')[0].args[0] as Record<string, unknown>;
    expect(payload).toEqual({ goal_id: goalId, amount: 250000, kind: 'deposit', note: 'gajian' });
    expect(updated.current_amount).toBe(3250000);
    expect(callsFor('maybeSingle')).toHaveLength(1);
  });

  it('maps the trigger balance guard onto the i18n key', async () => {
    queue('savings_goal_contributions', {
      data: null,
      error: { message: 'withdraw exceeds goal balance' },
    });

    await expect(addContribution(goalId, 9000000, 'withdraw')).rejects.toThrow('goalErrWithdrawTooMuch');
  });

  it('surfaces any other database error unchanged', async () => {
    queue('savings_goal_contributions', { data: null, error: { message: 'permission denied' } });

    await expect(addContribution(goalId, 1000, 'deposit')).rejects.toThrow(/permission denied/);
  });
});

describe('listContributions', () => {
  it('selects the member id, newest first, capped at 100 rows', async () => {
    queue('savings_goal_contributions', {
      data: [
        {
          id: contributionId,
          goal_id: goalId,
          user_id: user,
          amount: '75000.00',
          kind: 'deposit',
          note: null,
          created_at: '2026-12-02T10:00:00+07:00',
        },
      ],
    });

    const contributions = await listContributions(goalId);

    expect(callsFor('select', 'savings_goal_contributions')[0].args[0]).toContain('user_id');
    expect(callsFor('eq', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'eq',
      args: ['goal_id', goalId],
    });
    expect(callsFor('order', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'order',
      args: ['created_at', { ascending: false }],
    });
    expect(callsFor('limit', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'limit',
      args: [100],
    });
    expect(contributions).toHaveLength(1);
    expect(contributions[0].amount).toBe(75000);
    expect(typeof contributions[0].amount).toBe('number');
    expect(contributions[0].kind).toBe('deposit');
  });
});

describe('listContributionLedger', () => {
  it('selects the ledger columns, oldest first, capped at 1000 rows', async () => {
    queue('savings_goal_contributions', {
      data: [
        {
          user_id: user,
          amount: '150000.00',
          kind: 'deposit',
          created_at: '2026-01-05T09:00:00+07:00',
        },
        {
          user_id: null,
          amount: 25000,
          kind: 'withdraw',
          created_at: '2026-01-06T09:00:00+07:00',
        },
      ],
    });

    const rows = await listContributionLedger(goalId);

    expect(callsFor('select', 'savings_goal_contributions')[0].args[0]).toBe(
      'user_id, amount, kind, created_at'
    );
    expect(callsFor('eq', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'eq',
      args: ['goal_id', goalId],
    });
    expect(callsFor('order', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'order',
      args: ['created_at', { ascending: true }],
    });
    expect(callsFor('limit', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'limit',
      args: [CONTRIBUTION_LEDGER_LIMIT],
    });
    expect(callsFor('gte', 'savings_goal_contributions')).toEqual([]);
    expect(CONTRIBUTION_LEDGER_LIMIT).toBe(1000);
    expect(rows).toEqual([
      {
        user_id: user,
        amount: 150000,
        kind: 'deposit',
        created_at: '2026-01-05T09:00:00+07:00',
      },
      {
        user_id: null,
        amount: 25000,
        kind: 'withdraw',
        created_at: '2026-01-06T09:00:00+07:00',
      },
    ]);
    expect(typeof rows[0].amount).toBe('number');
  });

  it('applies a created_at lower bound only when a since date is given', async () => {
    queue('savings_goal_contributions', { data: [] });
    queue('savings_goal_contributions', { data: [] });

    await listContributionLedger(goalId);
    await listContributionLedger(goalId, '2026-01-05');

    const gteCalls = callsFor('gte', 'savings_goal_contributions');
    expect(gteCalls).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'gte',
      args: ['created_at', '2026-01-05'],
    });
    expect(gteCalls).toHaveLength(1);
  });

  it('surfaces a query error so the screen can degrade to the history-only view', async () => {
    queue('savings_goal_contributions', { data: null, error: { message: 'permission denied' } });

    await expect(listContributionLedger(goalId)).rejects.toThrow(/permission denied/);
  });
});

describe('deleteContribution', () => {
  it('deletes exactly the requested contribution', async () => {
    queue('savings_goal_contributions', { data: null });

    await deleteContribution(contributionId);

    expect(callsFor('eq', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'eq',
      args: ['id', contributionId],
    });
  });
});

describe('listLastContributionDates', () => {
  it('scans the workspace newest-first and keeps the first date per goal', async () => {
    queue('savings_goal_contributions', {
      data: [
        { goal_id: goalId, created_at: '2026-12-03T10:00:00+07:00' },
        { goal_id: goalId, created_at: '2026-12-01T10:00:00+07:00' },
        { goal_id: '50000000-0000-4000-8000-000000000005', created_at: '2026-11-20T09:00:00+07:00' },
        { goal_id: null, created_at: '2026-11-19T09:00:00+07:00' },
      ],
    });

    const dates = await listLastContributionDates(ws);

    expect(dates).toEqual({
      [goalId]: '2026-12-03T10:00:00+07:00',
      '50000000-0000-4000-8000-000000000005': '2026-11-20T09:00:00+07:00',
    });
    expect(callsFor('select', 'savings_goal_contributions')[0].args[0]).toBe('goal_id, created_at');
    expect(callsFor('eq', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'eq',
      args: ['workspace_id', ws],
    });
    expect(callsFor('order', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'order',
      args: ['created_at', { ascending: false }],
    });
    expect(callsFor('limit', 'savings_goal_contributions')).toContainEqual({
      table: 'savings_goal_contributions',
      method: 'limit',
      args: [LAST_CONTRIBUTION_SCAN_LIMIT],
    });
  });

  it('returns an empty record when the workspace has no contributions', async () => {
    queue('savings_goal_contributions', { data: [] });

    await expect(listLastContributionDates(ws)).resolves.toEqual({});
  });

  it('surfaces a query error so the hook can decide to degrade', async () => {
    queue('savings_goal_contributions', { data: null, error: { message: 'permission denied' } });

    await expect(listLastContributionDates(ws)).rejects.toThrow(/permission denied/);
  });
});

describe('useGoals', () => {
  it('loads the workspace goals and removes the realtime channel on unmount', async () => {
    queue('savings_goals', { data: [row({ title: 'Liburan', target_amount: '5000000.00' })] });
    queue('savings_goal_contributions', { data: [] });

    const probe = await renderHookProbe(() => useGoals(ws));
    await act(async () => {
      await Promise.resolve();
    });

    expect(h.channelFn).toHaveBeenCalledWith(`goals:${ws}`);
    const channel = h.channelFn.mock.results[0].value;
    expect(channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'savings_goals', filter: `workspace_id=eq.${ws}` },
      expect.any(Function)
    );
    expect(probe.read().goals.map((goal) => goal.title)).toEqual(['Liburan']);
    expect(probe.read().loading).toBe(false);
    expect(probe.read().error).toBeNull();

    await probe.unmount();
    expect(h.removeChannelFn).toHaveBeenCalledWith(channel);
  });

  it('refetches when the realtime channel reports a goal change', async () => {
    queue('savings_goals', { data: [row({ title: 'Liburan' })] });
    queue('savings_goal_contributions', { data: [] });

    const probe = await renderHookProbe(() => useGoals(ws));
    await act(async () => {
      await Promise.resolve();
    });
    expect(probe.read().goals.map((goal) => goal.title)).toEqual(['Liburan']);

    queue('savings_goals', { data: [row({ title: 'Liburan', current_amount: '6000000.00' })] });
    queue('savings_goal_contributions', {
      data: [{ goal_id: goalId, created_at: '2026-12-03T10:00:00+07:00' }],
    });
    const channel = h.channelFn.mock.results[0].value;
    const onChange = channel.on.mock.calls[0][2] as () => void;
    await act(async () => {
      onChange();
    });

    expect(probe.read().goals[0].current_amount).toBe(6000000);
    expect(probe.read().lastContributionByGoal).toEqual({
      [goalId]: '2026-12-03T10:00:00+07:00',
    });
    await probe.unmount();
  });

  it('shares one realtime channel between screens on the same workspace', async () => {
    queue('savings_goals', { data: [row()] });
    queue('savings_goal_contributions', { data: [] });

    const tab = await renderHookProbe(() => useGoals(ws));
    await act(async () => {
      await Promise.resolve();
    });

    // Pushing the detail screen mounts a second useGoals on the same topic.
    queue('savings_goals', { data: [row()] });
    queue('savings_goal_contributions', { data: [] });
    const detail = await renderHookProbe(() => useGoals(ws));
    await act(async () => {
      await Promise.resolve();
    });

    // One channel and ONE postgres binding: realtime-js throws on a second .on()
    // once the channel has joined.
    expect(h.channelFn).toHaveBeenCalledTimes(1);
    const channel = h.channelFn.mock.results[0].value;
    expect(channel.on).toHaveBeenCalledTimes(1);

    // The single listener fans out, so every mounted screen refetches.
    queue('savings_goals', { data: [row({ current_amount: '4000000.00' })] });
    queue('savings_goal_contributions', { data: [] });
    queue('savings_goals', { data: [row({ current_amount: '4000000.00' })] });
    queue('savings_goal_contributions', { data: [] });
    const onChange = channel.on.mock.calls[0][2] as () => void;
    await act(async () => {
      onChange();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(tab.read().goals[0].current_amount).toBe(4000000);
    expect(detail.read().goals[0].current_amount).toBe(4000000);

    // Going back from the detail screen must not tear the tab's subscription down.
    await detail.unmount();
    expect(h.removeChannelFn).not.toHaveBeenCalled();

    await tab.unmount();
    expect(h.removeChannelFn).toHaveBeenCalledWith(channel);
  });

  it('still lists the goals when the last-contribution lookup fails', async () => {
    queue('savings_goals', { data: [row({ title: 'Liburan' })] });
    queue('savings_goal_contributions', { data: null, error: { message: 'permission denied' } });

    const probe = await renderHookProbe(() => useGoals(ws));
    await act(async () => {
      await Promise.resolve();
    });

    expect(probe.read().goals.map((goal) => goal.title)).toEqual(['Liburan']);
    expect(probe.read().lastContributionByGoal).toEqual({});
    expect(probe.read().error).toBeNull();
    await probe.unmount();
  });

  it('clears state and opens no channel when there is no workspace', async () => {
    const probe = await renderHookProbe(() => useGoals(undefined));
    await act(async () => {
      await Promise.resolve();
    });

    expect(probe.read()).toEqual({
      goals: [],
      lastContributionByGoal: {},
      loading: false,
      error: null,
      refresh: expect.any(Function),
    });
    expect(h.channelFn).not.toHaveBeenCalled();
    await probe.unmount();
  });
});
