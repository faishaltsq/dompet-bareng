import { describe, expect, it, vi } from 'vitest';

// The form validates through the data layer's rules; the transport itself is never used.
vi.mock('../supabase', () => ({ supabase: {} }));

import {
  CHALLENGE_FORM_RULES,
  CHALLENGE_WINDOW_PRESETS,
  buildChallengeFormInitial,
  challengeFormEndDate,
  previewChallengeForm,
  resolveChallengeForm,
  shiftChallengeStart,
  windowEndForDays,
  type ChallengeFormState,
} from '../challengeForm';

const TODAY = '2026-12-14';

function form(partial: Partial<ChallengeFormState> = {}): ChallengeFormState {
  return { ...buildChallengeFormInitial(TODAY), title: 'Tantangan', ...partial };
}

describe('buildChallengeFormInitial', () => {
  it('starts today with a 30-day window, daily saving and every category', () => {
    expect(buildChallengeFormInitial(TODAY)).toEqual({
      title: '',
      rule: 'save_regular',
      saveAmount: '',
      period: 'day',
      saveTimes: '30',
      goalId: null,
      noSpendDays: '7',
      capAmount: '',
      category: null,
      startDate: TODAY,
      endDate: '2027-01-12',
    });
  });

  it('offers the three rules and the window presets in order', () => {
    expect(CHALLENGE_FORM_RULES).toEqual(['save_regular', 'no_spend', 'spend_cap']);
    expect(CHALLENGE_WINDOW_PRESETS).toEqual([7, 14, 30]);
    expect(windowEndForDays(TODAY, 7)).toBe('2026-12-20');
  });
});

describe('challengeFormEndDate', () => {
  it('derives the end of a regular-saving run from the period and the count', () => {
    expect(challengeFormEndDate(form({ saveTimes: '30' }))).toBe('2027-01-12');
    expect(
      challengeFormEndDate(form({ period: 'month', saveTimes: '3', startDate: '2027-01-31' }))
    ).toBe('2027-04-29');
  });

  it('falls back to the start date while the count is still empty', () => {
    expect(challengeFormEndDate(form({ saveTimes: '' }))).toBe(TODAY);
  });

  it('uses the picked end date for the spending rules', () => {
    expect(challengeFormEndDate(form({ rule: 'spend_cap', endDate: '2026-12-31' }))).toBe('2026-12-31');
    expect(challengeFormEndDate(form({ rule: 'no_spend', endDate: '2026-12-20' }))).toBe('2026-12-20');
  });
});

describe('shiftChallengeStart', () => {
  it('moves the window with the start date and keeps its length', () => {
    const moved = shiftChallengeStart(form({ endDate: '2026-12-20' }), '2027-01-01');
    expect(moved.startDate).toBe('2027-01-01');
    expect(moved.endDate).toBe('2027-01-07');
  });
});

describe('resolveChallengeForm', () => {
  const goals = ['goal-1', 'goal-2'];

  it('asks for a name before anything else', () => {
    expect(resolveChallengeForm(form({ title: '   ' }), goals)).toEqual({
      ok: false,
      errorKey: 'challengeErrTitle',
    });
  });

  it('builds a regular-saving challenge into the chosen goal', () => {
    const result = resolveChallengeForm(
      form({ title: '  Nabung harian ', saveAmount: '20.000', saveTimes: '30', goalId: 'goal-2' }),
      goals
    );
    expect(result).toEqual({
      ok: true,
      input: {
        kind: 'save_regular',
        title: 'Nabung harian',
        goal_id: 'goal-2',
        unit_amount: 20000,
        target_count: 30,
        period: 'day',
        start_date: TODAY,
        end_date: '2027-01-12',
      },
    });
  });

  it('falls back to the first active goal when the picked one is gone', () => {
    const result = resolveChallengeForm(
      form({ saveAmount: '20.000', goalId: 'goal-archived' }),
      goals
    );
    expect(result.ok && result.input.goal_id).toBe('goal-1');
  });

  it('needs an active goal for regular saving', () => {
    expect(resolveChallengeForm(form({ saveAmount: '20.000' }), [])).toEqual({
      ok: false,
      errorKey: 'challengeErrGoalRequired',
    });
  });

  it('reports the field the table would reject', () => {
    expect(resolveChallengeForm(form({ saveAmount: '500' }), goals)).toEqual({
      ok: false,
      errorKey: 'challengeErrAmountRange',
    });
    expect(resolveChallengeForm(form({ saveAmount: '20.000', saveTimes: '0' }), goals)).toEqual({
      ok: false,
      errorKey: 'challengeErrCountRange',
    });
    expect(
      resolveChallengeForm(form({ saveAmount: '20.000', period: 'week', saveTimes: '60' }), goals)
    ).toEqual({ ok: false, errorKey: 'challengeErrCountRange' });
  });

  it('builds a no-spend challenge on one category inside the picked window', () => {
    const result = resolveChallengeForm(
      form({
        rule: 'no_spend',
        title: 'Puasa nonton',
        noSpendDays: '10',
        category: 'Hiburan',
        endDate: '2026-12-31',
      }),
      goals
    );
    expect(result).toEqual({
      ok: true,
      input: {
        kind: 'no_spend',
        title: 'Puasa nonton',
        target_count: 10,
        category: 'Hiburan',
        start_date: TODAY,
        end_date: '2026-12-31',
      },
    });
  });

  it('rejects a no-spend target longer than its window', () => {
    expect(
      resolveChallengeForm(form({ rule: 'no_spend', noSpendDays: '10', endDate: '2026-12-20' }), goals)
    ).toEqual({ ok: false, errorKey: 'challengeErrTargetRange' });
  });

  it('builds a spending cap over every category but the bills', () => {
    const result = resolveChallengeForm(
      form({ rule: 'spend_cap', title: 'Hemat', capAmount: '500.000', endDate: '2027-01-12' }),
      goals
    );
    expect(result).toEqual({
      ok: true,
      input: {
        kind: 'spend_cap',
        title: 'Hemat',
        unit_amount: 500000,
        category: null,
        start_date: TODAY,
        end_date: '2027-01-12',
      },
    });
  });

  it('wants a cap before saving a spending challenge', () => {
    expect(resolveChallengeForm(form({ rule: 'spend_cap', capAmount: '' }), goals)).toEqual({
      ok: false,
      errorKey: 'challengeErrAmountRange',
    });
  });
});

describe('previewChallengeForm', () => {
  it('spells out the regular-saving total and its last day', () => {
    expect(previewChallengeForm(form({ saveAmount: '20.000', saveTimes: '30' }))).toEqual({
      rule: 'save_regular',
      amount: 20000,
      times: 30,
      total: 600000,
      endDate: '2027-01-12',
    });
  });

  it('counts the no-spend window in days', () => {
    expect(
      previewChallengeForm(form({ rule: 'no_spend', noSpendDays: '10', endDate: '2026-12-31' }))
    ).toEqual({ rule: 'no_spend', targetDays: 10, windowDays: 18 });
  });

  it('turns a cap into a daily allowance rounded down to hundreds', () => {
    expect(
      previewChallengeForm(form({ rule: 'spend_cap', capAmount: '500.000', endDate: '2027-01-12' }))
    ).toEqual({ rule: 'spend_cap', cap: 500000, windowDays: 30, dailyAllowance: 16600 });
  });
});
