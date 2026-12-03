import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import renderer, { act } from 'react-test-renderer';
import FinancialHeroCard from '../../components/FinancialHeroCard';
import SavingsGoalCard from '../../components/SavingsGoalCard';
import { computeGoalStatus, localToday, pickGoalOtter, type Goal } from '../goals';

function makeGoal(partial: Partial<Goal>): Goal {
  return {
    id: 'goal-1',
    workspace_id: 'ws-1',
    created_by: 'user-1',
    title: 'Dana Darurat',
    description: null,
    target_amount: 10000000,
    current_amount: 3000000,
    start_date: '2026-01-01',
    target_date: '2026-12-31',
    icon: 'flag-outline',
    color: '#FF8A65',
    image_path: null,
    is_achieved: false,
    achieved_at: null,
    created_at: '2026-01-01T00:00:00+07:00',
    updated_at: '2026-01-01T00:00:00+07:00',
    ...partial,
  };
}

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  TouchableOpacity: 'TouchableOpacity',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s ?? {} },
}));

vi.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

vi.mock('@/components/OtterMascot', () => ({
  default: 'OtterMascot',
  MASCOT_SOURCES: {},
  SIZE_MAP: {},
}));

vi.mock('@/components/Animated', () => ({
  AnimatedFinanceAmount: ({ value }: { value: number }) => `Rp ${value}`,
  AnimatedProgressBar: () => 'ProgressBar',
  FadeSlideIn: ({ children }: { children: React.ReactNode }) => children,
}));

const noopProps = {
  onAddGoal: () => {},
  onOpenGoal: () => {},
  onContribute: () => {},
  onSeeAll: () => {},
};

declare const global: { IS_REACT_ACT_ENVIRONMENT?: boolean };
global.IS_REACT_ACT_ENVIRONMENT = true;

/** React 19's test renderer only flushes a tree inside act(). */
function render(element: React.ReactElement) {
  let tree: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree!;
}

/** The mascot is mocked as the string 'OtterMascot', so match it by host type. */
function findOtters(tree: renderer.ReactTestRenderer) {
  return tree.root.findAll((node: any) => node.type === 'OtterMascot');
}

describe('FinancialHeroCard and SavingsGoalCard components', () => {
  it('renders FinancialHeroCard with freeToSpend and goals reserve', () => {
    const tree = render(
      React.createElement(FinancialHeroCard, {
        totalBalance: 10000000,
        reservedInGoals: 4000000,
        freeToSpend: 6000000,
        isOverallocated: false,
        walletName: 'Keluarga Bahagia',
        role: 'admin',
      })
    ).toJSON();

    expect(tree).toBeDefined();
  });

  it('renders SavingsGoalCard with active goals list', () => {
    const sampleGoals: Goal[] = [
      makeGoal({
        id: 'g-1',
        title: 'Dana Darurat',
        target_amount: 10000000,
        current_amount: 5000000,
        is_achieved: false,
      }),
    ];

    const tree = render(
      React.createElement(SavingsGoalCard, {
        goals: sampleGoals,
        ...noopProps,
      })
    ).toJSON();

    expect(tree).not.toBeNull();
    expect(JSON.stringify(tree)).toContain('Dana Darurat');
  });

  it('keeps the card visible with a New Goal CTA and the welcome otter when there is no active goal', () => {
    const rendered = render(
      React.createElement(SavingsGoalCard, {
        goals: [],
        ...noopProps,
      })
    );

    const json = JSON.stringify(rendered.toJSON());
    expect(rendered.toJSON()).not.toBeNull();
    expect(json).toContain('Target Baru');
    expect(rendered.root.findAll((node: any) => node.type === 'OtterMascot')[0].props.variant).toBe('welcome');
  });

  it('shows the CTA instead of vanishing when every goal is already achieved', () => {
    const achieved = [makeGoal({ is_achieved: true, current_amount: 10000000 })];

    const rendered = render(
      React.createElement(SavingsGoalCard, {
        goals: achieved,
        ...noopProps,
      })
    );

    expect(rendered.toJSON()).not.toBeNull();
    expect(JSON.stringify(rendered.toJSON())).toContain('Target Baru');
  });

  it('gives every goal item a small otter picked by pickGoalOtter', () => {
    const goals = [
      makeGoal({ id: 'g-1', title: 'Dana Darurat', current_amount: 5000000 }),
      makeGoal({
        id: 'g-2',
        title: 'Liburan',
        current_amount: 2000000,
        target_date: '2026-12-20',
      }),
    ];

    const rendered = render(
      React.createElement(SavingsGoalCard, {
        goals,
        ...noopProps,
      })
    );

    const otters = findOtters(rendered);
    expect(otters).toHaveLength(goals.length);

    goals.forEach((goal, index) => {
      const expected = pickGoalOtter(computeGoalStatus(goal), null);
      expect(otters[index].props.variant).toBe(expected.variant);
      expect(otters[index].props.size).toBe('sm');
    });
  });

  it('calls onSeeAll from the See all link', () => {
    const onSeeAll = vi.fn();
    const rendered = render(
      React.createElement(SavingsGoalCard, {
        goals: [makeGoal({})],
        ...noopProps,
        onSeeAll,
      })
    );

    const link = rendered.root.findAll(
      (node: any) => node.props?.accessibilityLabel === 'Lihat semua'
    )[0];
    expect(link).toBeDefined();

    act(() => {
      link.props.onPress();
    });

    expect(onSeeAll).toHaveBeenCalledTimes(1);
  });

  it('shows the sleepy otter when a goal last got money 40 days ago', () => {
    const today = localToday();
    const fortyDaysAgo = new Date();
    fortyDaysAgo.setDate(fortyDaysAgo.getDate() - 40);
    const lastContributionDate = localToday(fortyDaysAgo);

    // A far deadline keeps this case about the deposit date, not about the clock.
    const goal = makeGoal({ id: 'g-sleepy', title: 'Liburan', current_amount: 2000000, target_date: '2035-12-31' });

    const rendered = render(
      React.createElement(SavingsGoalCard, {
        goals: [goal],
        ...noopProps,
        lastContributionByGoal: { [goal.id]: lastContributionDate },
      })
    );

    const otter = findOtters(rendered)[0];
    expect(otter.props.variant).toBe('sleeping');
    // The date really is the reason: without it the same goal is not sleepy.
    expect(pickGoalOtter(computeGoalStatus(goal, today), null, today).variant).not.toBe('sleeping');
  });
});
