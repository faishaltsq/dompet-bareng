/**
 * State and rules of the custom-challenge form, kept out of the screen so every
 * number the user types can be checked without rendering anything.
 *
 * The form holds what the user typed (formatted rupiah, digit strings) and only
 * turns it into a `ChallengeInput` on save, through the same validation the
 * presets use, so the screen can never write something the table rejects.
 */

import { saveRegularEndDate, shiftDays, type ChallengePeriod } from './challenges';
import { validateChallengeInput, type ChallengeInput } from './challengesApi';
import { daysBetween } from './goals';
import { parseCurrencyInput } from './utils';

/** The rules a user can build; a custom no-spend challenge is stored as `no_spend`. */
export type ChallengeFormRule = 'save_regular' | 'no_spend' | 'spend_cap';

export const CHALLENGE_FORM_RULES: readonly ChallengeFormRule[] = [
  'save_regular',
  'no_spend',
  'spend_cap',
];

/** Window lengths offered as one-tap end dates, in days. */
export const CHALLENGE_WINDOW_PRESETS = [7, 14, 30] as const;

const DEFAULT_WINDOW_DAYS = 30;

export type ChallengeFormState = {
  title: string;
  rule: ChallengeFormRule;
  /** Rupiah per deposit, as typed ('20.000'). */
  saveAmount: string;
  period: ChallengePeriod;
  /** How many deposits, as typed. */
  saveTimes: string;
  goalId: string | null;
  /** Clean days to reach, as typed. */
  noSpendDays: string;
  /** Spending cap, as typed ('500.000'). */
  capAmount: string;
  /** Watched expense category; null = everything except the bills. */
  category: string | null;
  startDate: string;
  /** Last day of a spending rule's window; a regular-saving run derives its own. */
  endDate: string;
};

export type ChallengeFormPreview =
  | { rule: 'save_regular'; amount: number; times: number; total: number; endDate: string }
  | { rule: 'no_spend'; targetDays: number; windowDays: number }
  | { rule: 'spend_cap'; cap: number; windowDays: number; dailyAllowance: number };

export type ChallengeFormResult = { ok: true; input: ChallengeInput } | { ok: false; errorKey: string };

/** Last day of a window of `days` days that starts on `startDate`. */
export function windowEndForDays(startDate: string, days: number): string {
  return shiftDays(startDate, Math.max(1, days) - 1);
}

export function buildChallengeFormInitial(today: string): ChallengeFormState {
  return {
    title: '',
    rule: 'save_regular',
    saveAmount: '',
    period: 'day',
    saveTimes: '30',
    goalId: null,
    noSpendDays: '7',
    capAmount: '',
    category: null,
    startDate: today,
    endDate: windowEndForDays(today, DEFAULT_WINDOW_DAYS),
  };
}

/** The challenge's last day as it would be saved. */
export function challengeFormEndDate(state: ChallengeFormState): string {
  if (state.rule !== 'save_regular') return state.endDate;
  const times = parseCurrencyInput(state.saveTimes);
  return times >= 1 ? saveRegularEndDate(state.startDate, state.period, times) : state.startDate;
}

/** A new start date moves the whole window, so its length survives the change. */
export function shiftChallengeStart(state: ChallengeFormState, startDate: string): ChallengeFormState {
  const length = Math.max(0, daysBetween(state.startDate, state.endDate));
  return { ...state, startDate, endDate: shiftDays(startDate, length) };
}

function windowDays(state: ChallengeFormState): number {
  return Math.max(0, daysBetween(state.startDate, state.endDate) + 1);
}

/** Figures for the summary line under the form; nothing here is validated. */
export function previewChallengeForm(state: ChallengeFormState): ChallengeFormPreview {
  if (state.rule === 'save_regular') {
    const amount = parseCurrencyInput(state.saveAmount);
    const times = parseCurrencyInput(state.saveTimes);
    return {
      rule: 'save_regular',
      amount,
      times,
      total: amount * times,
      endDate: challengeFormEndDate(state),
    };
  }

  if (state.rule === 'no_spend') {
    return {
      rule: 'no_spend',
      targetDays: parseCurrencyInput(state.noSpendDays),
      windowDays: windowDays(state),
    };
  }

  const cap = parseCurrencyInput(state.capAmount);
  const days = windowDays(state);
  return {
    rule: 'spend_cap',
    cap,
    windowDays: days,
    dailyAllowance: days > 0 ? Math.floor(cap / days / 100) * 100 : 0,
  };
}

/**
 * Turns the typed form into the challenge to write, or the error key of the
 * first field that needs attention. A goal that stopped being active while the
 * form was open falls back to the first active one, like the preset sheet.
 */
export function resolveChallengeForm(
  state: ChallengeFormState,
  activeGoalIds: readonly string[]
): ChallengeFormResult {
  const title = state.title.trim();
  if (!title) return { ok: false, errorKey: 'challengeErrTitle' };

  let input: ChallengeInput;

  if (state.rule === 'save_regular') {
    const goalId =
      state.goalId && activeGoalIds.includes(state.goalId) ? state.goalId : activeGoalIds[0] ?? null;
    if (!goalId) return { ok: false, errorKey: 'challengeErrGoalRequired' };

    input = {
      kind: 'save_regular',
      title,
      goal_id: goalId,
      unit_amount: parseCurrencyInput(state.saveAmount),
      target_count: parseCurrencyInput(state.saveTimes),
      period: state.period,
      start_date: state.startDate,
      end_date: challengeFormEndDate(state),
    };
  } else if (state.rule === 'no_spend') {
    input = {
      kind: 'no_spend',
      title,
      target_count: parseCurrencyInput(state.noSpendDays),
      category: state.category,
      start_date: state.startDate,
      end_date: state.endDate,
    };
  } else {
    input = {
      kind: 'spend_cap',
      title,
      unit_amount: parseCurrencyInput(state.capAmount),
      category: state.category,
      start_date: state.startDate,
      end_date: state.endDate,
    };
  }

  const check = validateChallengeInput(input);
  return check.ok ? { ok: true, input } : check;
}
