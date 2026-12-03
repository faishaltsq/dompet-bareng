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
 * Live subscriber count per realtime topic. `supabase.channel(topic)` returns an
 * existing channel for a repeated topic, so several mounted screens share one
 * subscription and only the last unmount may remove it.
 */
const GOAL_CHANNEL_SUBSCRIBERS = new Map<string, number>();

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

    // `supabase.channel(topic)` returns the EXISTING channel for the same topic, so
    // the Goals tab, the detail screen and the form all attach to one channel. One
    // screen unmounting must not tear the subscription out from under the others:
    // every other hook instance holds a subscription ref for this exact channel.
    const topic = `goals:${workspaceId}`;
    const channel = supabase
      .channel(topic)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'savings_goals', filter: `workspace_id=eq.${workspaceId}` },
        () => {
          void refresh();
        }
      )
      .subscribe();

    GOAL_CHANNEL_SUBSCRIBERS.set(topic, (GOAL_CHANNEL_SUBSCRIBERS.get(topic) ?? 0) + 1);

    return () => {
      const remaining = (GOAL_CHANNEL_SUBSCRIBERS.get(topic) ?? 1) - 1;
      if (remaining > 0) {
        GOAL_CHANNEL_SUBSCRIBERS.set(topic, remaining);
        return;
      }
      GOAL_CHANNEL_SUBSCRIBERS.delete(topic);
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, refresh]);

  return { goals, lastContributionByGoal, loading, error, refresh };
}
