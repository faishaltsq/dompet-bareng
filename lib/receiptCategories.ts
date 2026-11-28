/**
 * Category choices for the scanned-receipt review sheet. The scan model answers with its own
 * wording ("Makanan", "Transport", "Bisnis"), and a free-text field used to save that verbatim:
 * such a row never matches a budget, report or filter, so the sheet only offers real categories.
 */
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './transactionInput.cjs';

export type CategoryType = 'expense' | 'income';

export function receiptCategoryOptions(type: CategoryType = 'expense'): readonly string[] {
  return type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

/** The scanned/received category if this type really has it, else the type's first category. */
export function receiptCategorySelection(type: CategoryType = 'expense', raw?: string): string {
  const options = receiptCategoryOptions(type);
  return raw && options.includes(raw) ? raw : options[0];
}
