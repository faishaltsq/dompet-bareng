/**
 * Challenges of one workspace plus everything they are derived from: the weekly
 * saving streak, the 52-week progress per challenge and the no-spend calendar.
 *
 * Deliberately no realtime channel here: the screens refetch on focus and the
 * caller passes a `goalsVersion` that changes whenever a goal does, which is how
 * a brand-new deposit reaches this hook. One channel fewer to leak per screen.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeNoSpend,
  computeSavingStreak,
  computeWeekly52,
  isChallengeActive,
  type Challenge,
  type NoSpendProgress,
  type SavingStreak,
  type Weekly52Progress,
} from '../lib/challenges';
import { listChallenges, listExpenseDates } from '../lib/challengesApi';
import { listDepositDates, listContributionLedger } from '../lib/goalsApi';
import { localToday, type LedgerRow } from '../lib/goals';

/** The streak card shows eight weeks; the record needs enough history to be a record. */
export const STREAK_WINDOW_WEEKS = 26;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Shift a local 'YYYY-MM-DD' by whole days through UTC, so the machine zone can't skew it. */
function shiftLocalDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * MS_PER_DAY);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** Deposits minus withdrawals; the challenge progress counts net money. */
function netSaved(rows: LedgerRow[]): number {
  let net = 0;
  for (const row of rows) net += row.kind === 'withdraw' ? -row.amount : row.amount;
  return net;
}

export type UseChallengesResult = {
  challenges: Challenge[];
  streak: SavingStreak;
  weekly52ById: Record<string, Weekly52Progress>;
  noSpendById: Record<string, NoSpendProgress>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

export function useChallenges(workspaceId?: string, goalsVersion?: string): UseChallengesResult {
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [streak, setStreak] = useState<SavingStreak>(() => computeSavingStreak([], localToday()));
  const [weekly52ById, setWeekly52ById] = useState<Record<string, Weekly52Progress>>({});
  const [noSpendById, setNoSpendById] = useState<Record<string, NoSpendProgress>>({});
  const [loading, setLoading] = useState<boolean>(Boolean(workspaceId));
  const [error, setError] = useState<string | null>(null);

  // A late answer from a previous workspace (or from a refresh a newer refresh
  // already superseded) must never overwrite the current state.
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const target = workspaceId;
    const requestId = ++requestIdRef.current;
    const isCurrent = () => mountedRef.current && requestIdRef.current === requestId;

    if (!target) {
      setChallenges([]);
      setStreak(computeSavingStreak([], localToday()));
      setWeekly52ById({});
      setNoSpendById({});
      setLoading(false);
      setError(null);
      return;
    }

    try {
      const today = localToday();
      const [rows, depositDates] = await Promise.all([
        listChallenges(target),
        listDepositDates(target, shiftLocalDate(today, -7 * STREAK_WINDOW_WEEKS)),
      ]);
      if (!isCurrent()) return;

      const active = rows.filter((challenge) => isChallengeActive(challenge, today));
      const weekly = active.filter(
        (challenge): challenge is Challenge & { goal_id: string } =>
          challenge.kind === 'weekly_52' && challenge.goal_id != null
      );
      const noSpend = active.filter((challenge) => challenge.kind === 'no_spend');

      // The list and the streak don't depend on the progress queries, so they
      // land first: a failing ledger must dim the progress, not blank the tab.
      setChallenges(rows);
      setStreak(computeSavingStreak(depositDates, today));
      setWeekly52ById({});
      setNoSpendById({});

      // Only what the active challenges need, in one round of parallel queries:
      // a finished challenge is never re-read just to be drawn greyed out.
      const [ledgers, expenseDates] = await Promise.all([
        Promise.all(
          weekly.map((challenge) =>
            listContributionLedger(challenge.goal_id, challenge.start_date)
          )
        ),
        Promise.all(
          noSpend.map((challenge) =>
            listExpenseDates(target, challenge.start_date, challenge.end_date)
          )
        ),
      ]);
      if (!isCurrent()) return;

      const weeklyProgress: Record<string, Weekly52Progress> = {};
      weekly.forEach((challenge, index) => {
        weeklyProgress[challenge.id] = computeWeekly52(challenge, netSaved(ledgers[index]), today);
      });

      const noSpendProgress: Record<string, NoSpendProgress> = {};
      noSpend.forEach((challenge, index) => {
        noSpendProgress[challenge.id] = computeNoSpend(challenge, expenseDates[index], today);
      });

      setWeekly52ById(weeklyProgress);
      setNoSpendById(noSpendProgress);
      setError(null);
    } catch (failure) {
      if (!isCurrent()) return;
      setError(failure instanceof Error ? failure.message : 'challengeErrLoad');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    setLoading(Boolean(workspaceId));
    void refresh();
  }, [workspaceId, goalsVersion, refresh]);

  return { challenges, streak, weekly52ById, noSpendById, loading, error, refresh };
}
