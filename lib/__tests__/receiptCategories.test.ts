import { describe, it, expect } from 'vitest';
import { receiptCategoryOptions, receiptCategorySelection } from '../receiptCategories';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../transactionInput.cjs';

describe('receipt category choices', () => {
  it('offers exactly the categories the app stores', () => {
    expect(receiptCategoryOptions('expense')).toEqual(EXPENSE_CATEGORIES);
    expect(receiptCategoryOptions('income')).toEqual(INCOME_CATEGORIES);
  });

  it('keeps a scanned category only when it is real', () => {
    expect(receiptCategorySelection('expense', 'Tagihan')).toBe('Tagihan');
    expect(receiptCategorySelection('expense', 'Makanan')).toBe(EXPENSE_CATEGORIES[0]);
    expect(receiptCategorySelection('expense', undefined)).toBe(EXPENSE_CATEGORIES[0]);
    expect(receiptCategorySelection('income', 'Bonus')).toBe('Bonus');
    expect(receiptCategorySelection('income', 'Tagihan')).toBe(INCOME_CATEGORIES[0]);
  });
});
