import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { create, act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

declare const global: { IS_REACT_ACT_ENVIRONMENT?: boolean };
global.IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = join(__dirname, '..', '..');
/** '' for a file that does not exist yet, so a missing screen fails one assertion, not the file. */
const read = (path: string) => {
  try {
    return readFileSync(join(ROOT, path), 'utf8').replace(/\r\n/g, '\n');
  } catch {
    return '';
  }
};

const h = vi.hoisted(() => ({
  createChallenge: vi.fn(),
  back: vi.fn(),
  push: vi.fn(),
  goals: [] as unknown[],
}));

// Only the templates the assertions read; every other key comes back as itself.
const copy = vi.hoisted(
  (): Record<string, string> => ({
    challengeStart: 'Mulai tantangan',
    challengeNeedGoal: 'Buat target dulu untuk tantangan ini',
    goalNew: 'Target Baru',
    challengeDaysChip: '{n} hari',
    challengeSummarySave: 'Setor {amount} × {times} = {total}, selesai {date}',
    challengeSummaryNoSpend: '{n} hari tanpa belanja dari {days} hari',
    challengeSummaryCap: 'Maks {amount} selama {days} hari (± {daily}/hari)',
  })
);

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  ActivityIndicator: 'ActivityIndicator',
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s ?? {}, absoluteFill: {} },
  Platform: { OS: 'web', select: (obj: any) => obj.web },
}));

vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
vi.mock('expo-router', () => ({ useRouter: () => ({ back: h.back, push: h.push }) }));
vi.mock('expo-status-bar', () => ({ StatusBar: 'StatusBar' }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('@/components/KeyboardAwareScrollView', () => ({
  default: (props: any) => React.createElement('ScrollView', props),
}));
vi.mock('@/components/GoalDatePicker', () => ({
  default: (props: any) => React.createElement('GoalDatePicker', props),
}));
vi.mock('@/components/ClayButton', () => ({
  default: (props: any) => React.createElement('ClayButton', props),
}));

vi.mock('@/context/LanguageContext', () => ({
  useLanguage: () => ({ language: 'id', t: (key: string) => copy[key] ?? key }),
}));
vi.mock('@/context/WorkspaceContext', () => ({
  useWorkspace: () => ({ activeWorkspace: { id: 'ws-1' }, loadingWorkspaces: false }),
}));
vi.mock('@/hooks/useGoals', () => ({
  useGoals: () => ({ goals: h.goals, loading: false }),
}));

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/challengesApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../challengesApi')>();
  return { ...actual, createChallenge: h.createChallenge };
});

import ChallengeFormScreen from '../../app/challenge-form';
import { formatChallengeDate, shiftDays } from '../challenges';
import { localToday, type Goal } from '../goals';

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

async function renderScreen() {
  let renderer: any;
  await act(async () => {
    renderer = create(React.createElement(ChallengeFormScreen));
  });
  return renderer;
}

/** A control by what a screen reader announces; the mocked ClayButton carries it as `label`. */
const findLabel = (renderer: any, label: string) =>
  renderer.root.findAll(
    (node: any) =>
      node.props?.accessibilityLabel === label || (node.type === 'ClayButton' && node.props?.label === label)
  )[0];

async function press(renderer: any, label: string) {
  const node = findLabel(renderer, label);
  expect(node, label).toBeDefined();
  await act(async () => {
    await node.props.onPress();
  });
}

async function type(renderer: any, label: string, text: string) {
  const node = findLabel(renderer, label);
  expect(node, label).toBeDefined();
  await act(async () => {
    node.props.onChangeText(text);
  });
  return findLabel(renderer, label);
}

async function save(renderer: any) {
  await press(renderer, 'Mulai tantangan');
}

const textOf = (renderer: any) => JSON.stringify(renderer.toJSON());

beforeEach(() => {
  h.createChallenge.mockReset().mockResolvedValue({ id: 'created' });
  h.back.mockReset();
  h.push.mockReset();
  h.goals = [makeGoal(), makeGoal({ id: 'goal-2', title: 'Liburan' })];
});

describe('ChallengeFormScreen', () => {
  it('creates a regular-saving challenge from what the user typed', async () => {
    const renderer = await renderScreen();
    const today = localToday();

    await type(renderer, 'challengeFieldName', '  Nabung harian ');
    const amount = await type(renderer, 'challengeFieldAmountPerDeposit', '20000');
    expect(amount.props.value).toBe('20.000');
    await press(renderer, 'Liburan');

    expect(textOf(renderer)).toContain(
      `Setor Rp 20.000 × 30 = Rp 600.000, selesai ${formatChallengeDate(shiftDays(today, 29), 'id')}`
    );

    await save(renderer);

    expect(h.createChallenge).toHaveBeenCalledWith('ws-1', {
      kind: 'save_regular',
      title: 'Nabung harian',
      goal_id: 'goal-2',
      unit_amount: 20000,
      target_count: 30,
      period: 'day',
      start_date: today,
      end_date: shiftDays(today, 29),
    });
    expect(h.back).toHaveBeenCalledTimes(1);
  });

  it('derives the end of a weekly run from the count', async () => {
    const renderer = await renderScreen();
    const today = localToday();

    await type(renderer, 'challengeFieldName', 'Nabung mingguan');
    await type(renderer, 'challengeFieldAmountPerDeposit', '50000');
    await press(renderer, 'challengePeriodWeek');
    const times = await type(renderer, 'challengeFieldTimes', '1x0');
    expect(times.props.value).toBe('10');

    await save(renderer);

    expect(h.createChallenge).toHaveBeenCalledWith(
      'ws-1',
      expect.objectContaining({
        kind: 'save_regular',
        period: 'week',
        target_count: 10,
        goal_id: 'goal-1',
        end_date: shiftDays(today, 69),
      })
    );
  });

  it('builds a spending cap on one category inside the picked window', async () => {
    const renderer = await renderScreen();
    const today = localToday();

    await press(renderer, 'challengeSpendCapTitle');
    await type(renderer, 'challengeFieldName', 'Hemat makan');
    await type(renderer, 'challengeFieldCap', '500000');
    await press(renderer, 'Makan & Minum');
    await press(renderer, '14 hari');

    expect(textOf(renderer)).toContain('Maks Rp 500.000 selama 14 hari (± Rp 35.700/hari)');

    await save(renderer);

    expect(h.createChallenge).toHaveBeenCalledWith('ws-1', {
      kind: 'spend_cap',
      title: 'Hemat makan',
      unit_amount: 500000,
      category: 'Makan & Minum',
      start_date: today,
      end_date: shiftDays(today, 13),
    });
  });

  it('moves a no-spend window with its start date', async () => {
    const renderer = await renderScreen();
    const start = shiftDays(localToday(), 3);

    await press(renderer, 'challengeNoSpendTitle');
    await type(renderer, 'challengeFieldName', 'Puasa nonton');
    await type(renderer, 'challengeFieldTargetDays', '10');
    await press(renderer, 'Hiburan');

    await press(renderer, 'challengeFieldStart');
    const picker = renderer.root.findByType('GoalDatePicker');
    expect(picker.props.visible).toBe(true);
    expect(picker.props.minDate).toBe(localToday());
    await act(async () => {
      picker.props.onSelect(start);
    });

    expect(textOf(renderer)).toContain('10 hari tanpa belanja dari 30 hari');

    await save(renderer);

    expect(h.createChallenge).toHaveBeenCalledWith('ws-1', {
      kind: 'no_spend',
      title: 'Puasa nonton',
      target_count: 10,
      category: 'Hiburan',
      start_date: start,
      end_date: shiftDays(start, 29),
    });
  });

  it('never lets the end date picker go before the start date', async () => {
    const renderer = await renderScreen();
    await press(renderer, 'challengeSpendCapTitle');
    await press(renderer, 'challengeFieldEnd');

    const picker = renderer.root.findByType('GoalDatePicker');
    expect(picker.props.visible).toBe(true);
    expect(picker.props.minDate).toBe(localToday());
    expect(picker.props.value).toBe(shiftDays(localToday(), 29));
  });

  it('shows the first problem and writes nothing', async () => {
    const renderer = await renderScreen();

    await save(renderer);

    expect(textOf(renderer)).toContain('challengeErrTitle');
    expect(h.createChallenge).not.toHaveBeenCalled();
    expect(h.back).not.toHaveBeenCalled();
  });

  it('keeps the form open with a system error when the write fails', async () => {
    h.createChallenge.mockRejectedValueOnce(new Error('network down'));
    const renderer = await renderScreen();

    await press(renderer, 'challengeSpendCapTitle');
    await type(renderer, 'challengeFieldName', 'Hemat');
    await type(renderer, 'challengeFieldCap', '300000');
    await save(renderer);

    expect(textOf(renderer)).toContain('alertSystemError');
    expect(h.back).not.toHaveBeenCalled();
  });

  it('points to the goal form when regular saving has no goal to fill', async () => {
    h.goals = [makeGoal({ is_achieved: true, achieved_at: '2026-12-01T10:00:00+07:00' })];
    const renderer = await renderScreen();

    expect(textOf(renderer)).toContain('Buat target dulu untuk tantangan ini');
    await press(renderer, 'Target Baru');
    expect(h.push).toHaveBeenCalledWith({ pathname: '/goal-form' });
  });
});

describe('challenge form wiring', () => {
  it('registers the screen as a modal on the root stack', () => {
    expect(read('app/_layout.tsx')).toMatch(
      /name="challenge-form" options=\{\{ headerShown: false, presentation: 'modal' \}\}/
    );
  });

  it('keeps the goals item lit on the desktop sidebar while the form is open', () => {
    const src = read('components/DesktopSidebar.tsx');
    expect(src).toContain("pathname.includes('goal')");
    expect(src).toContain("pathname.includes('challenge')");
  });

  it('validates through the shared form rules before writing', () => {
    const src = read('app/challenge-form.tsx');
    expect(src).toContain('resolveChallengeForm');
    expect(src.indexOf('resolveChallengeForm(')).toBeLessThan(src.indexOf('await createChallenge('));
  });
});
