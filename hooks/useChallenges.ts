/**
 * Challenges of one workspace plus everything they are derived from: the weekly
 * saving streak and the progress of every challenge still on screen (52-week
 * ladder, no-spend calendar, regular saving, spending cap).
 *
 * Deliberately no realtime channel here: the screens refetch on focus and the
 * caller passes a `goalsVersion` that changes whenever a goal does, which is how
 * a brand-new deposit reaches this hook. One channel fewer to leak per screen.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeNoSpend,
  computeSaveRegular,
  computeSavingStreak,
  computeSpendCap,
  computeWeekly52,
  isChallengeVisible,
  type Challenge,
  type NoSpendProgress,
  type SaveRegularProgress,
  type SavingStreak,
  type SpendCapProgress,
  type Weekly52Progress,
} from '../lib/challenges';
import { listChallenges, listExpenseDates, sumExpenses } from '../lib/challengesApi';
import { listDepositDates, listContributionLedger } from '../lib/goalsApi';
import { localToday, toLocalDateString, type LedgerRow } from '../lib/goals';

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

/** Ledger rows whose local day falls inside the challenge, ends included. */
function rowsWithin(rows: LedgerRow[], start: string, end: string): LedgerRow[] {
  return rows.filter((row) => {
    const day = toLocalDateString(row.created_at);
    return day >= start && day <= end;
  });
}

type GoalChallenge = Challenge & { goal_id: string };

const hasGoal = (challenge: Challenge): challenge is GoalChallenge => challenge.goal_id != null;

export type UseChallengesResult = {
  challenges: Challenge[];
  streak: SavingStreak;
  weekly52ById: Record<string, Weekly52Progress>;
  noSpendById: Record<string, NoSpendProgress>;
  saveRegularById: Record<string, SaveRegularProgress>;
  spendCapById: Record<string, SpendCapProgress>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};

export function useChallenges(workspaceId?: string, goalsVersion?: string): UseChallengesResult {
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [streak, setStreak] = useState<SavingStreak>(() => computeSavingStreak([], localToday()));
  const [weekly52ById, setWeekly52ById] = useState<Record<string, Weekly52Progress>>({});
  const [noSpendById, setNoSpendById] = useState<Record<string, NoSpendProgress>>({});
  const [saveRegularById, setSaveRegularById] = useState<Record<string, SaveRegularProgress>>({});
  const [spendCapById, setSpendCapById] = useState<Record<string, SpendCapProgress>>({});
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

    const clearProgress = () => {
      setWeekly52ById({});
      setNoSpendById({});
      setSaveRegularById({});
      setSpendCapById({});
    };

    if (!target) {
      setChallenges([]);
      setStreak(computeSavingStreak([], localToday()));
      clearProgress();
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

      // Running challenges and the ones that ran out this week: a result card
      // needs its numbers too. A challenge the user stopped is never re-read.
      const visible = rows.filter((challenge) => isChallengeVisible(challenge, today));
      const weekly = visible.filter(
        (challenge): challenge is GoalChallenge => challenge.kind === 'weekly_52' && hasGoal(challenge)
      );
      const saving = visible.filter(
        (challenge): challenge is GoalChallenge => challenge.kind === 'save_regular' && hasGoal(challenge)
      );
      const noSpend = visible.filter((challenge) => challenge.kind === 'no_spend');
      const caps = visible.filter((challenge) => challenge.kind === 'spend_cap');

      // The list and the streak don't depend on the progress queries, so they
      // land first: a failing ledger must dim the progress, not blank the tab.
      setChallenges(rows);
      setStreak(computeSavingStreak(depositDates, today));
      clearProgress();

      // One round of parallel queries, one per challenge on screen.
      const [weeklyLedgers, savingLedgers, expenseDates, spentTotals] = await Promise.all([
        Promise.all(
          weekly.map((challenge) => listContributionLedger(challenge.goal_id, challenge.start_date))
        ),
        // From the day before: the server compares a bare date as UTC midnight,
        // which is 07:00 WIB, so an early-morning deposit on day one would be lost.
        // The rows are then cut to the challenge's own local days.
        Promise.all(
          saving.map((challenge) =>
            listContributionLedger(challenge.goal_id, shiftLocalDate(challenge.start_date, -1))
          )
        ),
        Promise.all(
          noSpend.map((challenge) =>
            listExpenseDates(target, challenge.start_date, challenge.end_date, challenge.category)
          )
        ),
        Promise.all(
          caps.map((challenge) =>
            sumExpenses(target, challenge.start_date, challenge.end_date, challenge.category)
          )
        ),
      ]);
      if (!isCurrent()) return;

      const weeklyProgress: Record<string, Weekly52Progress> = {};
      weekly.forEach((challenge, index) => {
        weeklyProgress[challenge.id] = computeWeekly52(challenge, netSaved(weeklyLedgers[index]), today);
      });

      const savingProgress: Record<string, SaveRegularProgress> = {};
      saving.forEach((challenge, index) => {
        const inRange = rowsWithin(savingLedgers[index], challenge.start_date, challenge.end_date);
        savingProgress[challenge.id] = computeSaveRegular(challenge, netSaved(inRange), today);
      });

      const noSpendProgress: Record<string, NoSpendProgress> = {};
      noSpend.forEach((challenge, index) => {
        noSpendProgress[challenge.id] = computeNoSpend(challenge, expenseDates[index], today);
      });

      const capProgress: Record<string, SpendCapProgress> = {};
      caps.forEach((challenge, index) => {
        capProgress[challenge.id] = computeSpendCap(challenge, spentTotals[index], today);
      });

      setWeekly52ById(weeklyProgress);
      setSaveRegularById(savingProgress);
      setNoSpendById(noSpendProgress);
      setSpendCapById(capProgress);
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

  return {
    challenges,
    streak,
    weekly52ById,
    noSpendById,
    saveRegularById,
    spendCapById,
    loading,
    error,
    refresh,
  };
}
