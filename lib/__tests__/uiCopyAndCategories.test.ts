import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, normalizeCategory } from '../transactionInput.cjs';

/**
 * The quick-record path used to ask the model for legacy category names (Makanan, Transport,
 * Bisnis) and save them verbatim: those rows never matched a category budget, report or filter.
 */
const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('parsed transaction categories', () => {
  it('accepts every category the app really has', () => {
    for (const c of EXPENSE_CATEGORIES) expect(normalizeCategory(c, 'expense')).toBe(c);
    for (const c of INCOME_CATEGORIES) expect(normalizeCategory(c, 'income')).toBe(c);
  });

  it('falls back to Lainnya instead of storing an unknown category', () => {
    expect(normalizeCategory('Makanan', 'expense')).toBe('Lainnya');
    expect(normalizeCategory('Transport', 'expense')).toBe('Lainnya');
    expect(normalizeCategory('Bisnis', 'expense')).toBe('Lainnya');
  });

  it('the parser prompt asks only for real categories', () => {
    const src = read('lib/gemini.ts');
    const prompt = src.slice(src.indexOf('Kamu adalah parser transaksi'), src.indexOf('Balas HANYA dengan JSON valid'));
    expect(prompt).toContain("${categoriesFor('expense').join(', ')}");
    expect(prompt).not.toMatch(/Makanan, Transport/);
    expect(prompt).toMatch(/category: WAJIB persis salah satu/);
  });

  it('maps legacy model wording onto real categories before saving', () => {
    const src = read('lib/gemini.ts');
    expect(src).toContain('LEGACY_CATEGORY_MAP');
    expect(src).toContain('const category = mapParsedCategory(');
    expect(src).not.toMatch(/category = 'Makanan'/);
  });

  it('a scanned receipt can only be confirmed with a real category', () => {
    const src = read('components/ReceiptReviewModal.tsx');
    expect(src).not.toContain("'Makanan & Minuman'");
    expect(src).toContain('categoryOptions.map');
    expect(src).toContain('accessibilityState={{ selected: active }}');
  });
});

describe('budget gauge consistency', () => {
  it('Beranda compares only budgeted categories against the budget, unclamped', () => {
    const src = read('app/(tabs)/index.tsx');
    expect(src).toContain('const budgetedExpense = useMemo(');
    expect(src).toMatch(/Math\.round\(\(budgetedExpense \/ totalBudget\) \* 100\)/);
    expect(src).not.toMatch(/Math\.min\(Math\.round\(\(currentMonthExpense \/ totalBudget\)/);
    // The bar itself still caps at 100, but the label shows the real percentage.
    expect(src).toContain('progress={Math.min(heroGaugeValue, 100)}');
    expect(src).toContain('progress={Math.min(budgetProgressPercent, 100)}');
  });
});

describe('translated UI copy', () => {
  const files = [
    'app/(tabs)/index.tsx', 'app/(tabs)/statistics.tsx', 'app/(tabs)/two.tsx',
    'app/transaction/[id].tsx', 'app/(auth)/login.tsx',
    'components/ReceiptReviewModal.tsx', 'components/FinancialHeroCard.tsx',
    'components/SavingsGoalCard.tsx', 'components/SplitSettlementCard.tsx', 'components/UpcomingBillsCard.tsx',
  ];

  it('does not ship Indonesian copy straight in JSX', () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const m of read(file).matchAll(/>\s*([A-Z][a-z]+(?: [a-z][^<>{}\n]{3,60}))\s*</g)) {
        const text = m[1].trim();
        // Proper nouns and the brand stay as they are.
        if (/^(Dompet Bareng|DompetBareng|Otter Finansial|Export CSV|Finansial Keluarga)/.test(text)) continue;
        offenders.push(`${file}: ${text}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('both languages define the same keys', () => {
    const src = read('context/LanguageContext.tsx');
    const ids = src.slice(src.indexOf('  id: {'), src.indexOf('  en: {'));
    const en = src.slice(src.indexOf('  en: {'), src.indexOf('export type TranslationKey'));
    const keys = (block: string) => new Set([...block.matchAll(/^\s{4}(\w+):/gm)].map(m => m[1]));
    const idKeys = keys(ids);
    const missing = [...idKeys].filter(k => !new RegExp(`^\\s{4}${k}:`, 'm').test(en));
    expect(missing).toEqual([]);
  });
});
