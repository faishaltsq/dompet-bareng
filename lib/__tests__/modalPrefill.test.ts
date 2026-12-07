import { describe, it, expect } from 'vitest';
import { resolveModalPrefill } from '../modalPrefill';
import { EXPENSE_CATEGORIES, FALLBACK_CATEGORY } from '../transactionInput.cjs';

describe('resolveModalPrefill', () => {
  it('reads the standard route params', () => {
    const prefill = resolveModalPrefill({
      type: 'income',
      amount: '50000',
      category: 'Gaji',
      description: 'x',
    });

    expect(prefill).toEqual({
      type: 'income',
      amountInput: '50000',
      category: 'Gaji',
      description: 'x',
    });
  });

  it('still reads the legacy duplicate* param names', () => {
    const prefill = resolveModalPrefill({
      duplicateType: 'expense',
      duplicateAmount: '120000',
      duplicateCategory: 'Tagihan',
      duplicateDescription: 'Pembayaran Listrik',
    });

    expect(prefill).toEqual({
      type: 'expense',
      amountInput: '120000',
      category: 'Tagihan',
      description: 'Pembayaran Listrik',
    });
  });

  it('falls back when the category does not exist for that type', () => {
    expect(resolveModalPrefill({ type: 'expense', category: 'Patungan' }).category).toBe(
      FALLBACK_CATEGORY
    );
  });

  it('defaults an empty param set to a blank expense', () => {
    expect(resolveModalPrefill({})).toEqual({
      type: 'expense',
      amountInput: '',
      category: EXPENSE_CATEGORIES[0],
      description: '',
    });
  });

  it('takes the first element when a param arrives as an array', () => {
    const prefill = resolveModalPrefill({ amount: ['1', '2'] });

    expect(prefill.amountInput).toBe('1');
  });
});
