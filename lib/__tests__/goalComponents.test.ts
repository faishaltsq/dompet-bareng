import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { create, act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import GoalOtterHero from '../../components/GoalOtterHero';
import GoalListItem from '../../components/GoalListItem';
import ContributeSheet from '../../components/ContributeSheet';
import GoalCelebration from '../../components/GoalCelebration';
import GoalContributors from '../../components/GoalContributors';
import SetAsidePicker from '../../components/SetAsidePicker';
import {
  computeGoalStatus,
  pickGoalOtter,
  localToday,
  type Goal,
  type LedgerRow,
} from '../goals';

declare const global: { IS_REACT_ACT_ENVIRONMENT?: boolean };
global.IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const harness = vi.hoisted(() => ({
  addContribution: vi.fn(),
  resolveGoalImageUrl: vi.fn(),
}));

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  Modal: 'Modal',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s ?? {}, absoluteFill: {} },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios },
}));

vi.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

vi.mock('expo-router', () => ({
  useIsFocused: () => true,
}));

vi.mock('@/components/OtterMascot', () => ({
  default: 'OtterMascot',
  MASCOT_SOURCES: {},
  SIZE_MAP: {},
}));

vi.mock('@/components/Animated', () => ({
  AnimatedProgressBar: (props: any) => React.createElement('AnimatedProgressBar', props),
}));

vi.mock('@/components/ClayButton', () => ({
  default: (props: any) => React.createElement('ClayButton', props),
}));

vi.mock('@/components/SwipeableModal', () => ({
  default: ({ visible, children }: { visible: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('SwipeableModal', null, children) : null,
}));

vi.mock('@/context/LanguageContext', () => ({
  useLanguage: () => ({
    t: (key: string) => {
      const templates: Record<string, string> = {
        goalOtterBehind: 'Agak ketinggalan nih, butuh {amount}/bulan',
        goalPerMonth: '{amount}/bulan lagi',
        goalDaysLeft: '{n} hari lagi',
        goalContributorsTitle: 'Siapa yang nabung',
        goalTopSaver: '{name} top penabung bulan ini',
        setAsideTitle: 'Sisihkan ke target',
        setAsideNone: 'Tidak',
        setAsideHint: '{amount} masuk ke {goal}',
        setAsideOther: 'Lainnya',
        setAsideCustomLabel: 'Nominal yang disisihkan',
        setAsideCustomInvalid: 'Nominal sisihkan harus antara Rp 1.000 dan jumlah pemasukan.',
      };
      return templates[key] ?? key;
    },
    language: 'id',
  }),
}));

vi.mock('@/lib/goalImages', () => ({
  resolveGoalImageUrl: harness.resolveGoalImageUrl,
}));

vi.mock('@/lib/goalsApi', () => ({
  addContribution: harness.addContribution,
  GOAL_TARGET_MAX: 1_000_000_000_000,
}));

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function makeGoal(partial: Partial<Goal> = {}): Goal {
  return {
    id: 'goal-1',
    workspace_id: 'ws-1',
    created_by: 'user-1',
    title: 'Dana Darurat',
    description: null,
    target_amount: 10000000,
    current_amount: 0,
    start_date: '2026-01-01',
    target_date: null,
    icon: 'flag-outline',
    color: '#9E6747',
    image_path: null,
    is_achieved: false,
    achieved_at: null,
    created_at: '2026-01-01T00:00:00+07:00',
    updated_at: '2026-01-01T00:00:00+07:00',
    ...partial,
  };
}

beforeEach(() => {
  harness.addContribution.mockReset();
  harness.resolveGoalImageUrl.mockReset();
  harness.resolveGoalImageUrl.mockResolvedValue(null);
});

describe('GoalOtterHero', () => {
  it('renders OtterMascot with the variant pickGoalOtter chooses', async () => {
    const overdue = makeGoal({ target_date: addDays(localToday(), -5) });
    const summary = computeGoalStatus(overdue);
    const expected = pickGoalOtter(summary, null);

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalOtterHero, { goal: overdue, lastContributionDate: null }));
    });

    const otter = renderer.root.findByType('OtterMascot');
    expect(otter.props.variant).toBe(expected.variant);
    expect(otter.props.variant).toBe('crying');
    expect(JSON.stringify(renderer.toJSON())).toContain('goalOtterOverdue');
  });

  it('shows the per-month line for an active goal, with the amount filled in', async () => {
    const today = localToday();
    const goal = makeGoal({
      start_date: addDays(today, -300),
      target_date: addDays(today, 300),
      current_amount: 1000000,
    });

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalOtterHero, { goal, lastContributionDate: addDays(today, -1) }));
    });

    // 9jt remaining over ceil(300/30)=10 months -> 900.000/bulan
    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Rp 900.000/bulan lagi');
    expect(json).toContain('Agak ketinggalan nih, butuh Rp 900.000/bulan');
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('reminder');
  });

  it('hides the per-month line once the deadline passed or the goal is achieved', async () => {
    const overdue = makeGoal({ target_date: addDays(localToday(), -3), current_amount: 2000000 });
    let overdueRenderer: any;
    await act(async () => {
      overdueRenderer = create(React.createElement(GoalOtterHero, { goal: overdue, lastContributionDate: null }));
    });
    expect(JSON.stringify(overdueRenderer.toJSON())).not.toContain('/bulan lagi');

    const achieved = makeGoal({ current_amount: 10500000, is_achieved: true, achieved_at: '2026-12-01T10:00:00+07:00' });
    let achievedRenderer: any;
    await act(async () => {
      achievedRenderer = create(React.createElement(GoalOtterHero, { goal: achieved, lastContributionDate: null }));
    });
    const achievedJson = JSON.stringify(achievedRenderer.toJSON());
    expect(achievedJson).not.toContain('/bulan lagi');
    expect(achievedJson).toContain('goalOtterAchieved');
    expect(achievedRenderer.root.findByType('OtterMascot').props.variant).toBe('rich');
  });
});

describe('GoalListItem', () => {
  it('shows the overdue badge and a crying otter for an overdue goal', async () => {
    const goal = makeGoal({ target_date: addDays(localToday(), -10), current_amount: 1000000 });

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalListItem, { goal, onPress: vi.fn() }));
    });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('goalsOverdue');
    expect(json).not.toContain('goalsAchieved');
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('crying');
  });

  it('falls back to the goal colour and icon when there is no picture', async () => {
    const goal = makeGoal({ icon: 'airplane-outline', color: '#426B94' });

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalListItem, { goal, onPress: vi.fn() }));
    });

    const icon = renderer.root.findByType('Ionicons');
    expect(icon.props.name).toBe('airplane-outline');
    expect(harness.resolveGoalImageUrl).not.toHaveBeenCalled();

    const pressTarget = renderer.root.findAll(
      (node: any) => node.props?.accessibilityRole === 'button' && typeof node.props?.onPress === 'function'
    )[0];
    expect(JSON.stringify(renderer.toJSON())).toContain('goalsActive');
    expect(pressTarget).toBeDefined();
  });

  it('renders the signed image when the goal has one', async () => {
    const goal = makeGoal({ image_path: 'ws-1/goal-1.jpg' });
    harness.resolveGoalImageUrl.mockResolvedValue('https://signed.invalid/goal');

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalListItem, { goal, onPress: vi.fn() }));
    });

    expect(harness.resolveGoalImageUrl).toHaveBeenCalledWith('ws-1/goal-1.jpg');
    const image = renderer.root.findByType('Image');
    expect(image.props.source).toEqual({ uri: 'https://signed.invalid/goal' });
  });
});

describe('ContributeSheet', () => {
  async function renderSheet(goal: Goal, onDone = vi.fn(), onClose = vi.fn()) {
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(ContributeSheet, { visible: true, goal, onClose, onDone })
      );
    });
    return { renderer, onDone, onClose };
  }

  function findWithdrawToggle(renderer: any) {
    return renderer.root.findAll((node: any) => node.props?.accessibilityLabel === 'goalWithdraw')[0];
  }

  function findAmountInput(renderer: any) {
    return renderer.root.findAll((node: any) => node.props?.placeholder === '0')[0];
  }

  it('disables the submit button when a withdrawal exceeds the goal balance', async () => {
    const goal = makeGoal({ current_amount: 100000, target_amount: 1000000, is_achieved: false });
    const { renderer } = await renderSheet(goal);

    expect(renderer.root.findByType('ClayButton').props.disabled).toBe(true);

    await act(async () => {
      findWithdrawToggle(renderer).props.onPress();
    });
    await act(async () => {
      findAmountInput(renderer).props.onChangeText('150000');
    });

    expect(renderer.root.findByType('ClayButton').props.disabled).toBe(true);

    await act(async () => {
      findAmountInput(renderer).props.onChangeText('50000');
    });
    expect(renderer.root.findByType('ClayButton').props.disabled).toBe(false);
  });

  it('reports a crossed target and the updated goal when a deposit reaches the target', async () => {
    const goal = makeGoal({ current_amount: 950000, target_amount: 1000000, is_achieved: false });
    const updated = makeGoal({
      current_amount: 1000000,
      is_achieved: true,
      achieved_at: '2026-12-03T10:00:00+07:00',
    });
    harness.addContribution.mockResolvedValue(updated);

    const { renderer, onDone, onClose } = await renderSheet(goal);

    await act(async () => {
      findAmountInput(renderer).props.onChangeText('50000');
    });
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    expect(harness.addContribution).toHaveBeenCalledWith(goal.id, 50000, 'deposit', undefined);
    expect(onDone).toHaveBeenCalledWith(updated, true);
    expect(onClose).toHaveBeenCalled();
  });

  it('does not flag a crossed target when the goal was already achieved', async () => {
    const goal = makeGoal({ current_amount: 1000000, target_amount: 1000000, is_achieved: true });
    harness.addContribution.mockResolvedValue(goal);

    const { renderer, onDone } = await renderSheet(goal);

    await act(async () => {
      findAmountInput(renderer).props.onChangeText('25000');
    });
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    expect(onDone).toHaveBeenCalledWith(goal, false);
  });

  it('shows i18n-key errors through t() and generic failures through the shared error copy', async () => {
    const goal = makeGoal({ current_amount: 500000 });
    const { renderer } = await renderSheet(goal);
    harness.addContribution.mockRejectedValueOnce(new Error('goalErrWithdrawTooMuch'));

    await act(async () => {
      findAmountInput(renderer).props.onChangeText('100000');
    });
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain('goalErrWithdrawTooMuch');

    harness.addContribution.mockRejectedValueOnce(new Error('network down'));
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain('alertSystemError');
  });
});

describe('GoalCelebration', () => {
  it('renders the rich otter, the achievement speech and the CTA', async () => {
    const goal = makeGoal({ current_amount: 10000000, is_achieved: true });

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalCelebration, { visible: true, goal, onClose: vi.fn() }));
    });

    const otter = renderer.root.findByType('OtterMascot');
    expect(otter.props.variant).toBe('rich');
    expect(otter.props.size).toBe('xl');
    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('goalCelebrateCta');
    expect(json).toContain('goalOtterAchieved');
  });

  it('renders nothing while hidden', async () => {
    const goal = makeGoal({ is_achieved: true });

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalCelebration, { visible: false, goal, onClose: vi.fn() }));
    });

    expect(renderer.toJSON()).toBeNull();
  });

  it('keeps the confetti budget finite and skips it under reduced motion', () => {
    const src = read('components/GoalCelebration.tsx');

    expect(src).not.toMatch(/withRepeat\(/);
    expect(src).toContain('useReducedMotion');
    expect(src).toContain('!shouldReduceMotion &&');

    const duration = Number(src.match(/CONFETTI_DURATION\s*=\s*(\d+)/)?.[1]);
    const stagger = Number(src.match(/CONFETTI_STAGGER\s*=\s*(\d+)/)?.[1]);
    const pieces = Number(src.match(/CONFETTI_PIECES\s*=\s*Array\.from\(\s*\{\s*length:\s*(\d+)/)?.[1]);

    expect(Number.isFinite(duration)).toBe(true);
    expect(Number.isFinite(stagger)).toBe(true);
    expect(Number.isFinite(pieces)).toBe(true);
    expect(duration + stagger * (pieces - 1)).toBeLessThanOrEqual(1500);
  });
});

describe('GoalContributors', () => {
  const members = {
    'user-a': { display_name: 'Ani', email: 'ani@example.com' },
    'user-b': { display_name: null, email: 'budi@example.com' },
  };

  function ledgerRow(
    user_id: string | null,
    amount: number,
    kind: 'deposit' | 'withdraw' = 'deposit'
  ): LedgerRow {
    return { user_id, amount, kind, created_at: `${localToday()}T10:00:00` };
  }

  it('renders one row per member with the net total, share and monthly top saver', async () => {
    const rows: LedgerRow[] = [
      ledgerRow('user-a', 300000),
      ledgerRow('user-a', 100000, 'withdraw'),
      ledgerRow('user-b', 200000),
    ];

    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(GoalContributors, { rows, members, color: '#9F502C' })
      );
    });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Siapa yang nabung');
    expect(json).toContain('Ani');
    expect(json).toContain('budi@example.com');
    expect(json).toContain('Rp 200.000');
    expect(json).toContain('50%');
    expect(json).toContain('Ani top penabung bulan ini');
  });

  it('renders nothing when no member has a positive contribution', async () => {
    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(GoalContributors, { rows: [], members, color: '#9F502C' }));
    });

    expect(renderer.toJSON()).toBeNull();
  });
});

describe('SetAsidePicker', () => {
  function findChip(renderer: any, label: string) {
    return renderer.root.findAll((node: any) => node.props?.accessibilityLabel === label)[0];
  }

  it('renders nothing when there is no active goal to save into', async () => {
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(SetAsidePicker, {
          income: 5_000_000,
          goals: [makeGoal({ is_achieved: true, achieved_at: '2026-12-01T10:00:00+07:00' })],
          value: null,
          onChange: vi.fn(),
        })
      );
    });

    expect(renderer.toJSON()).toBeNull();
  });

  it('picks the first active goal as soon as a percentage is chosen', async () => {
    const onChange = vi.fn();
    const goals = [
      makeGoal({ id: 'goal-1', title: 'Dana Darurat' }),
      makeGoal({ id: 'goal-2', title: 'Liburan' }),
    ];

    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(SetAsidePicker, { income: 5_000_000, goals, value: null, onChange })
      );
    });

    await act(async () => {
      findChip(renderer, '10%').props.onPress();
    });

    expect(onChange).toHaveBeenCalledWith({ goalId: 'goal-1', percent: 10 });
  });

  it('switches the goal while keeping the chosen percentage', async () => {
    const onChange = vi.fn();
    const goals = [
      makeGoal({ id: 'goal-1', title: 'Dana Darurat' }),
      makeGoal({ id: 'goal-2', title: 'Liburan' }),
    ];

    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(SetAsidePicker, {
          income: 5_000_000,
          goals,
          value: { goalId: 'goal-1', percent: 10 },
          onChange,
        })
      );
    });

    await act(async () => {
      findChip(renderer, 'goalChip-goal-2').props.onPress();
    });

    expect(onChange).toHaveBeenCalledWith({ goalId: 'goal-2', percent: 10 });
  });

  it('spells out the amount that will land in the selected goal', async () => {
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(SetAsidePicker, {
          income: 5_000_000,
          goals: [makeGoal({ id: 'goal-1', title: 'Dana Darurat' })],
          value: { goalId: 'goal-1', percent: 10 },
          onChange: vi.fn(),
        })
      );
    });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Sisihkan ke target');
    expect(json).toContain('Rp 500.000 masuk ke Dana Darurat');
  });

  it('disables a percentage whose share rounds down to zero', async () => {
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(SetAsidePicker, {
          income: 9_000,
          goals: [makeGoal({ id: 'goal-1' })],
          value: null,
          onChange: vi.fn(),
        })
      );
    });

    expect(findChip(renderer, '10%').props.disabled).toBe(true);
    expect(findChip(renderer, '5%').props.disabled).toBe(true);
    expect(findChip(renderer, '20%').props.disabled).toBe(false);
    expect(findChip(renderer, 'Tidak').props.disabled).toBeFalsy();
  });

  const twoGoals = () => [
    makeGoal({ id: 'goal-1', title: 'Dana Darurat' }),
    makeGoal({ id: 'goal-2', title: 'Liburan' }),
  ];

  async function renderPicker(props: Partial<React.ComponentProps<typeof SetAsidePicker>>) {
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(SetAsidePicker, {
          income: 5_000_000,
          goals: twoGoals(),
          value: null,
          onChange: vi.fn(),
          ...props,
        })
      );
    });
    return renderer;
  }

  it('offers a typed amount next to the percentages', async () => {
    const onChange = vi.fn();
    const renderer = await renderPicker({ onChange });

    await act(async () => {
      findChip(renderer, 'Lainnya').props.onPress();
    });

    expect(onChange).toHaveBeenCalledWith({ goalId: 'goal-1', percent: 'custom', customAmount: 0 });
  });

  it('reports the typed amount as a number and says where it lands', async () => {
    const onChange = vi.fn();
    const renderer = await renderPicker({
      onChange,
      value: { goalId: 'goal-1', percent: 'custom', customAmount: 250_000 },
    });

    const input = findChip(renderer, 'Nominal yang disisihkan');
    expect(input.props.value).toBe('250.000');
    expect(JSON.stringify(renderer.toJSON())).toContain('Rp 250.000 masuk ke Dana Darurat');

    await act(async () => {
      input.props.onChangeText('300.0000');
    });
    expect(onChange).toHaveBeenCalledWith({ goalId: 'goal-1', percent: 'custom', customAmount: 3_000_000 });
  });

  it('keeps the typed amount when the goal changes', async () => {
    const onChange = vi.fn();
    const renderer = await renderPicker({
      onChange,
      value: { goalId: 'goal-1', percent: 'custom', customAmount: 250_000 },
    });

    await act(async () => {
      findChip(renderer, 'goalChip-goal-2').props.onPress();
    });
    expect(onChange).toHaveBeenCalledWith({ goalId: 'goal-2', percent: 'custom', customAmount: 250_000 });
  });

  it('warns instead of promising a deposit when the typed amount is over the income', async () => {
    const renderer = await renderPicker({
      value: { goalId: 'goal-1', percent: 'custom', customAmount: 6_000_000 },
    });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Nominal sisihkan harus antara Rp 1.000 dan jumlah pemasukan.');
    expect(json).not.toContain('masuk ke');
  });
});

describe('income modal set-aside', () => {
  const modal = read('app/modal.tsx');

  it('moves the resolved amount, typed or percentage, into the goal', () => {
    expect(modal).toContain('resolveSetAsideAmount(num, setAside)');
    expect(modal).not.toContain('computeSetAside(num');
  });

  it('stops before saving anything when a typed amount is out of range', () => {
    const guard = modal.indexOf("t('setAsideCustomInvalid')");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(modal.indexOf('setSubmitting(true)'));
  });
});

describe('goal copy', () => {
  const src = read('context/LanguageContext.tsx');
  const idBlock = src.slice(src.indexOf('  id: {'), src.indexOf('  en: {'));
  const enBlock = src.slice(src.indexOf('  en: {'), src.indexOf('export type TranslationKey'));

  const GOAL_KEYS = [
    'tabGoals',
    'goalsActive',
    'goalsAchieved',
    'goalsOverdue',
    'goalNew',
    'goalDeposit',
    'goalWithdraw',
    'goalPerMonth',
    'goalDaysLeft',
    'goalOtterAchieved',
    'goalOtterOverdue',
    'goalOtterFresh',
    'goalOtterSleepy',
    'goalOtterUrgent',
    'goalOtterBehind',
    'goalOtterAhead',
    'goalOtterOnTrack',
    'goalOtterNoDeadline',
    'goalErrTitle',
    'goalErrAmount',
    'goalErrDates',
    'goalErrWithdrawTooMuch',
    'goalImageFailed',
    'goalEmptyActive',
    'goalEmptyAchieved',
    'goalEmptyOverdue',
    'goalCelebrateCta',
    'goalNotePlaceholder',
    'goalContributorsTitle',
    'goalTopSaver',
    'setAsideTitle',
    'setAsideNone',
    'setAsideHint',
    'setAsideNote',
    'setAsideFailed',
    'setAsideOther',
    'setAsideCustomLabel',
    'setAsideCustomInvalid',
  ];

  it('defines every goal copy key in both languages', () => {
    const missing: string[] = [];
    for (const key of GOAL_KEYS) {
      if (!new RegExp(`^\\s{4}${key}:`, 'm').test(idBlock)) missing.push(`id:${key}`);
      if (!new RegExp(`^\\s{4}${key}:`, 'm').test(enBlock)) missing.push(`en:${key}`);
    }
    expect(missing).toEqual([]);
  });

  it('keeps the exact copy from the plan', () => {
    expect(src).toContain("goalPerMonth: '{amount}/bulan lagi'");
    expect(src).toContain("goalPerMonth: '{amount}/month to go'");
    expect(src).toContain("goalDaysLeft: '{n} hari lagi'");
    expect(src).toContain("goalDaysLeft: '{n} days left'");
    expect(src).toContain("goalOtterBehind: 'Agak ketinggalan nih, butuh {amount}/bulan'");
    expect(src).toContain("goalOtterBehind: 'A bit behind — you need {amount}/month'");
    expect(src).toContain("goalErrWithdrawTooMuch: 'Saldo goal tidak cukup untuk ditarik'");
    expect(src).toContain("goalErrWithdrawTooMuch: 'Not enough saved in this goal to withdraw'");
    expect(src).toContain("goalCelebrateCta: 'Mantap!'");
    expect(src).toContain("goalCelebrateCta: 'Awesome!'");
    expect(src).toContain("goalNotePlaceholder: 'Catatan (opsional)'");
    expect(src).toContain("goalNotePlaceholder: 'Note (optional)'");
    expect(src).toContain("setAsideTitle: 'Sisihkan ke target'");
    expect(src).toContain("setAsideTitle: 'Set aside for a goal'");
    expect(src).toContain("setAsideHint: '{amount} masuk ke {goal}'");
    expect(src).toContain("setAsideHint: '{amount} goes to {goal}'");
    expect(src).toContain("setAsideNote: 'Disisihkan dari {category}'");
    expect(src).toContain(
      "setAsideFailed: 'Pemasukan tersimpan, tapi gagal menyisihkan ke target. Coba setor manual.'"
    );
    expect(src).toContain('goalOtterAchieved:');
    expect(src).toContain('goalOtterAchieved');
  });
});
