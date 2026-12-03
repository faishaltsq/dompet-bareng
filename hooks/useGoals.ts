/**
 * Savings goal list for one workspace, kept fresh by a realtime subscription.
 *
 * Both tables are in the `supabase_realtime` publication: a contribution insert
 * updates `savings_goals` through the recompute trigger, and the goal row's own
 * UPDATE event is what this channel sees. Refreshing on each event keeps the
 * derived totals authoritative instead of patching state locally.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { listGoals, listLastContributionDates } from '../lib/goalsApi';
import type { Goal } from '../lib/goals';

export type UseGoalsResult = {
  goals: Goal[];
  lastContributionByGoal: Record<string, string>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

/**
 * One realtime channel per workspace topic, shared by every mounted `useGoals`.
 *
 * `supabase.channel(topic)` hands back the EXISTING channel, and realtime-js
 * throws `cannot add postgres_changes callbacks after subscribe()` on a second
 * `.on()` — so the Goals tab, the detail screen and the form must not each bind
 * their own listener. The first subscriber creates the channel and its single
 * binding; the last one to unmount removes it.
 */
type GoalChannel = {
  channel: ReturnType<typeof supabase.channel>;
  /** Refresh callbacks of every hook instance currently mounted on this topic. */
  listeners: Set<() => void>;
};

const GOAL_CHANNELS = new Map<string, GoalChannel>();

function subscribeGoalChannel(topic: string, workspaceId: string, listener: () => void): void {
  const existing = GOAL_CHANNELS.get(topic);
  if (existing) {
    existing.listeners.add(listener);
    return;
  }

  const entry: GoalChannel = {
    listeners: new Set([listener]),
    channel: null as unknown as GoalChannel['channel'],
  };

  entry.channel = supabase
    .channel(topic)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'savings_goals', filter: `workspace_id=eq.${workspaceId}` },
      () => {
        for (const notify of entry.listeners) notify();
      }
    )
    .subscribe();

  GOAL_CHANNELS.set(topic, entry);
}

function unsubscribeGoalChannel(topic: string, listener: () => void): void {
  const entry = GOAL_CHANNELS.get(topic);
  if (!entry) return;

  entry.listeners.delete(listener);
  if (entry.listeners.size > 0) return;

  GOAL_CHANNELS.delete(topic);
  void supabase.removeChannel(entry.channel);
}

export function useGoals(workspaceId: string | undefined): UseGoalsResult {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [lastContributionByGoal, setLastContributionByGoal] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<boolean>(Boolean(workspaceId));
  const [error, setError] = useState<string | null>(null);

  // Responses for a previous workspace must not overwrite the current list.
  const tagRef = useRef<string | undefined>(workspaceId);
  tagRef.current = workspaceId;

  const refresh = useCallback(async (): Promise<void> => {
    const target = workspaceId;
    if (!target) {
      setGoals([]);
      setLastContributionByGoal({});
      setLoading(false);
      setError(null);
      return;
    }

    try {
      // A failing date lookup must not blank the list: the goals are the content,
      // the dates only refine the otter mood, so that failure degrades to {}.
      const [rows, lastDates] = await Promise.all([
        listGoals(target),
        listLastContributionDates(target).catch(() => ({}) as Record<string, string>),
      ]);
      if (tagRef.current !== target) return;
      setGoals(rows);
      setLastContributionByGoal(lastDates);
      setError(null);
    } catch (failure) {
      if (tagRef.current !== target) return;
      setError(failure instanceof Error ? failure.message : 'goalErrLoad');
    } finally {
      if (tagRef.current === target) setLoading(false);
    }
  }, [workspaceId]);

  // The shared channel outlives a single render, so it calls through this ref
  // instead of capturing one refresh closure per subscriber.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!workspaceId) {
      setGoals([]);
      setLastContributionByGoal({});
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    void refresh();

    // The Goals tab, the detail screen and the form all mount this hook for the
    // same workspace: they share one channel and one binding (see above).
    const topic = `goals:${workspaceId}`;
    const listener = () => {
      void refreshRef.current();
    };
    subscribeGoalChannel(topic, workspaceId, listener);

    return () => {
      unsubscribeGoalChannel(topic, listener);
    };
  }, [workspaceId, refresh]);

  return { goals, lastContributionByGoal, loading, error, refresh };
}
