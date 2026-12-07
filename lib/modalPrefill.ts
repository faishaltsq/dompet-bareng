/**
 * Initial values for the add-transaction modal. The modal opens from the tab bar (no params),
 * from "Bayar tagihan" and from "Settle up". Those two used to send duplicateType/duplicateAmount/
 * duplicateCategory/duplicateDescription while the modal only read type/amount/category/description,
 * so the form opened blank with no category chip selected. One resolver keeps both spellings working
 * and guarantees the selected category exists for the chosen type.
 */
import { EXPENSE_CATEGORIES, FALLBACK_CATEGORY, INCOME_CATEGORIES } from './transactionInput.cjs';

export type ModalPrefill = {
  type: 'expense' | 'income';
  amountInput: string;
  category: string;
  description: string;
};

type RouteParam = string | string[] | undefined;

function firstValue(value: RouteParam): string | undefined {
  if (Array.isArray(value)) return typeof value[0] === 'string' ? value[0] : undefined;
  return typeof value === 'string' ? value : undefined;
}

/** Reads the first param name that actually carries a string (standard name wins over legacy). */
function readParam(params: Record<string, RouteParam>, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = firstValue(params[name]);
    if (value !== undefined) return value;
  }
  return undefined;
}

export function resolveModalPrefill(
  params: Record<string, string | string[] | undefined>
): ModalPrefill {
  const type = readParam(params, 'type', 'duplicateType') === 'income' ? 'income' : 'expense';
  const categories = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const rawCategory = readParam(params, 'category', 'duplicateCategory');
  const trimmedCategory = rawCategory?.trim() ?? '';
  // A category sent for the other type (e.g. settle-up's 'Patungan') would leave every chip
  // unselected, so an unknown value becomes the shared fallback instead.
  const category = trimmedCategory
    ? categories.includes(trimmedCategory)
      ? trimmedCategory
      : FALLBACK_CATEGORY
    : categories[0];

  return {
    type,
    amountInput: readParam(params, 'amount', 'duplicateAmount') ?? '',
    category,
    description: readParam(params, 'description', 'duplicateDescription') ?? '',
  };
}
