/**
 * Supabase loaders for Otter. The workspace context keeps only the newest pages of
 * transactions; questions about older periods read exactly the range they need.
 */
import { supabase } from '@/lib/supabase';
import { nextDay, type OtterBill, type OtterBudget, type OtterGoal, type OtterTx } from '@/lib/otterQuery';

// The context already reads 500-row pages, so this page size is known to be served whole.
const PAGE = 500;

export async function fetchTransactionsInRange(
  workspaceId: string,
  start: string,
  end: string,
  maxRows = 5000,
): Promise<{ rows: OtterTx[]; complete: boolean }> {
  const rows: OtterTx[] = [];
  for (let from = 0; from < maxRows; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('type, amount, category, description, transaction_date, created_at, profiles(display_name, email)')
      .eq('workspace_id', workspaceId)
      .gte('transaction_date', start)
      .lt('transaction_date', nextDay(end))
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data ?? []).map((t: any) => ({
      type: t.type,
      amount: Number(t.amount) || 0,
      category: t.category,
      description: t.description,
      transaction_date: String(t.transaction_date).slice(0, 10),
      created_at: t.created_at,
      user_display_name: t.profiles?.display_name ?? null,
      user_email: t.profiles?.email ?? null,
    })) as OtterTx[];
    rows.push(...page);
    if (page.length < PAGE) return { rows, complete: true };
  }
  return { rows, complete: false };
}

export type OtterExtras = { bills: OtterBill[]; goals: OtterGoal[]; budgets: OtterBudget[] };

/** Recurring bills, open savings goals and this month's budgets. Each part fails soft to []. */
export async function fetchOtterExtras(workspaceId: string, now: Date = new Date()): Promise<OtterExtras> {
  const [bills, goals, budgets] = await Promise.all([
    supabase
      .from('recurring_bills')
      .select('title, amount, category, next_due_date, is_active')
      .eq('workspace_id', workspaceId)
      .eq('is_active', true),
    supabase
      .from('savings_goals')
      .select('title, target_amount, current_amount, start_date, target_date, is_achieved')
      .eq('workspace_id', workspaceId)
      .eq('is_achieved', false),
    supabase
      .from('workspace_budgets')
      .select('category, amount, month, year')
      .eq('workspace_id', workspaceId)
      .eq('year', now.getFullYear())
      .eq('month', now.getMonth()),
  ]);
  return {
    bills: bills.error ? [] : ((bills.data ?? []) as OtterBill[]),
    goals: goals.error ? [] : ((goals.data ?? []) as OtterGoal[]),
    budgets: budgets.error ? [] : ((budgets.data ?? []) as OtterBudget[]),
  };
}
