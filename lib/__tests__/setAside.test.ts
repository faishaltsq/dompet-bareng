import { describe, it, expect, vi } from 'vitest';
import { saveIncomeWithSetAside } from '@/lib/setAside';

function makeDeps(overrides: Partial<{ addTransaction: () => Promise<boolean>; addContribution: () => Promise<unknown> }> = {}) {
  return {
    addTransaction: vi.fn().mockResolvedValue(true),
    addContribution: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('saveIncomeWithSetAside', () => {
  it('saves the transaction and the goal deposit, reporting saved', async () => {
    const deps = makeDeps();

    await expect(saveIncomeWithSetAside(deps)).resolves.toBe('saved');
    expect(deps.addTransaction).toHaveBeenCalledTimes(1);
    expect(deps.addContribution).toHaveBeenCalledTimes(1);
  });

  it('never touches the goal when the transaction reports a failure', async () => {
    const deps = makeDeps({ addTransaction: vi.fn().mockResolvedValue(false) });

    await expect(saveIncomeWithSetAside(deps)).resolves.toBe('failed');
    expect(deps.addTransaction).toHaveBeenCalledTimes(1);
    expect(deps.addContribution).not.toHaveBeenCalled();
  });

  it('never touches the goal when the transaction throws', async () => {
    const deps = makeDeps({ addTransaction: vi.fn().mockRejectedValue(new Error('network down')) });

    await expect(saveIncomeWithSetAside(deps)).resolves.toBe('failed');
    expect(deps.addContribution).not.toHaveBeenCalled();
  });

  it('keeps the saved income when the goal deposit throws', async () => {
    const deps = makeDeps({ addContribution: vi.fn().mockRejectedValue(new Error('goal down')) });

    await expect(saveIncomeWithSetAside(deps)).resolves.toBe('saved_without_set_aside');
    expect(deps.addTransaction).toHaveBeenCalledTimes(1);
    expect(deps.addContribution).toHaveBeenCalledTimes(1);
  });
});
