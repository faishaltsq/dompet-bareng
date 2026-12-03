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
import { listGoals } from '../lib/goalsApi';
import type { Goal } from '../lib/goals';

export type UseGoalsResult = {
  goals: Goal[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

export function useGoals(workspaceId: string | undefined): UseGoalsResult {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(workspaceId));
  const [error, setError] = useState<string | null>(null);

  // Responses for a previous workspace must not overwrite the current list.
  const tagRef = useRef<string | undefined>(workspaceId);
  tagRef.current = workspaceId;

  const refresh = useCallback(async (): Promise<void> => {
    const target = workspaceId;
    if (!target) {
      setGoals([]);
      setLoading(false);
      setError(null);
      return;
    }

    try {
      const rows = await listGoals(target);
      if (tagRef.current !== target) return;
      setGoals(rows);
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
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    void refresh();

    const channel = supabase
      .channel(`goals:${workspaceId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'savings_goals', filter: `workspace_id=eq.${workspaceId}` },
        () => {
          void refresh();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [workspaceId, refresh]);

  return { goals, loading, error, refresh };
}
