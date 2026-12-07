/**
 * Save an income and, in the same tap, move part of it into a savings goal.
 *
 * The two rows live in different tables and the client cannot open a real SQL
 * transaction, so the order matters: the goal deposit only runs once the
 * transaction has actually been written. That gives three honest outcomes —
 * nothing saved, income saved but the set-aside failed, or both saved — and the
 * caller decides which alert (if any) the user sees.
 */

export type SetAsideDeps = {
  /** Resolves true when the income row was written. */
  addTransaction: () => Promise<boolean>;
  /** Resolves when the goal deposit was written; any rejection means it failed. */
  addContribution: () => Promise<unknown>;
};

export type SetAsideResult = 'saved' | 'saved_without_set_aside' | 'failed';

export async function saveIncomeWithSetAside(deps: SetAsideDeps): Promise<SetAsideResult> {
  let transactionSaved = false;
  try {
    transactionSaved = await deps.addTransaction();
  } catch {
    return 'failed';
  }

  // Insufficient balance or a rejected insert: never move money into the goal
  // on top of an income that does not exist.
  if (!transactionSaved) return 'failed';

  try {
    await deps.addContribution();
  } catch {
    return 'saved_without_set_aside';
  }

  return 'saved';
}
