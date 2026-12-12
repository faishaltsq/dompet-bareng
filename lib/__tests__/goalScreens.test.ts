import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { create, act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

declare const global: { IS_REACT_ACT_ENVIRONMENT?: boolean };
global.IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = join(__dirname, '..', '..');
/** Returns '' for a file that does not exist yet, so a missing screen fails one assertion, not the file. */
const read = (path: string) => {
  try {
    return readFileSync(join(ROOT, path), 'utf8').replace(/\r\n/g, '\n');
  } catch {
    return '';
  }
};

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  ScrollView: 'ScrollView',
  Modal: 'Modal',
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s ?? {} },
  Platform: { OS: 'ios', select: (obj: any) => obj.ios },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));

// The real package resolves its icon sets lazily through Metro; a fake keeps the
// picker test on the picker instead of the font loader.
vi.mock('@expo/vector-icons', () => ({
  Ionicons: (props: any) => React.createElement('Ionicons', props),
}));

// Forwards the sheet props, so a test can check how a picker sizes its sheet.
vi.mock('@/components/SwipeableModal', () => ({
  default: ({
    visible,
    children,
    ...sheetProps
  }: {
    visible: boolean;
    children?: React.ReactNode;
    [prop: string]: unknown;
  }) => (visible ? React.createElement('SwipeableModal', sheetProps, children) : null),
}));

// `t` returns the key so a missing month-name lookup cannot be mistaken for a real label.
vi.mock('@/context/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'id' }),
}));

import GoalDatePicker from '../../components/GoalDatePicker';
import {
  GOAL_COLOR_SWATCHES,
  buildGoalFormInitial,
  buildMonthGrid,
  computeGoalStatus,
  durationPresetToDate,
  type Goal,
} from '../goals';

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
    color: '#9F502C',
    image_path: null,
    is_achieved: false,
    achieved_at: null,
    created_at: '2026-01-01T00:00:00+07:00',
    updated_at: '2026-01-01T00:00:00+07:00',
    ...partial,
  };
}

describe('buildMonthGrid', () => {
  it('starts the week on Monday and pads December 2026 with one leading blank', () => {
    // 1 Dec 2026 is a Tuesday, so Monday-first leaves exactly one empty cell.
    const cells = buildMonthGrid(2026, 11);

    expect(cells[0]).toBeNull();
    expect(cells[1]).toBe('2026-12-01');
    expect(cells[2]).toBe('2026-12-02');
    expect(cells).toHaveLength(35);
    expect(cells.length % 7).toBe(0);
    expect(cells.slice(32)).toEqual([null, null, null]);
  });

  it('needs no leading blank when the month starts on a Monday', () => {
    // 1 June 2026 is a Monday.
    const cells = buildMonthGrid(2026, 5);

    expect(cells[0]).toBe('2026-06-01');
    expect(cells.findIndex(cell => cell === null)).toBe(30);
    expect(cells).toHaveLength(35);
  });

  it('pads a Sunday-start month with six blanks and keeps every week complete', () => {
    // 1 Feb 2026 is a Sunday: Monday-first puts it in the last column.
    const cells = buildMonthGrid(2026, 1);

    expect(cells.slice(0, 6)).toEqual([null, null, null, null, null, null]);
    expect(cells[6]).toBe('2026-02-01');
    expect(cells).toHaveLength(35);
    expect(cells.length % 7).toBe(0);
  });

  it('formats single-digit days with a leading zero', () => {
    expect(buildMonthGrid(2026, 0)).toContain('2026-01-05');
  });
});

describe('durationPresetToDate', () => {
  it('clamps to the last day of a shorter target month', () => {
    expect(durationPresetToDate('2026-01-31', 3)).toBe('2026-04-30');
    expect(durationPresetToDate('2026-01-31', 6)).toBe('2026-07-31');
  });

  it('keeps the day of month when it exists', () => {
    expect(durationPresetToDate('2026-01-15', 6)).toBe('2026-07-15');
    expect(durationPresetToDate('2026-03-10', 12)).toBe('2027-03-10');
  });

  it('rolls over into the next year and clamps a leap-day start', () => {
    expect(durationPresetToDate('2026-11-30', 3)).toBe('2027-02-28');
    expect(durationPresetToDate('2028-02-29', 12)).toBe('2029-02-28');
  });
});

describe('buildGoalFormInitial', () => {
  it('defaults to today, no deadline, and the first swatch for a new goal', () => {
    const state = buildGoalFormInitial(undefined, '2026-12-03');

    expect(state.title).toBe('');
    expect(state.description).toBe('');
    expect(state.targetAmount).toBe('');
    expect(state.startDate).toBe('2026-12-03');
    expect(state.targetDate).toBeNull();
    expect(state.color).toBe(GOAL_COLOR_SWATCHES[0]);
    expect(state.icon).toBe('flag-outline');
    expect(state.imagePath).toBeNull();
  });

  it('fills every field from an existing goal, formatting the amount for the input', () => {
    const state = buildGoalFormInitial(
      makeGoal({
        title: 'Liburan Bali',
        description: 'Tiket dan hotel',
        target_amount: 7500000,
        start_date: '2026-02-01',
        target_date: '2026-08-01',
        color: GOAL_COLOR_SWATCHES[2],
        icon: 'airplane-outline',
        image_path: 'ws-1/goal-1.jpg',
      }),
      '2026-12-03'
    );

    expect(state).toEqual({
      title: 'Liburan Bali',
      description: 'Tiket dan hotel',
      targetAmount: '7.500.000',
      startDate: '2026-02-01',
      targetDate: '2026-08-01',
      color: GOAL_COLOR_SWATCHES[2],
      icon: 'airplane-outline',
      imagePath: 'ws-1/goal-1.jpg',
    });
  });

  it('offers six distinct swatches taken from the clay palette', () => {
    expect(GOAL_COLOR_SWATCHES).toHaveLength(6);
    expect(new Set(GOAL_COLOR_SWATCHES).size).toBe(6);
    for (const color of GOAL_COLOR_SWATCHES) expect(color).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
});

describe('GoalDatePicker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function renderPicker(props: Partial<React.ComponentProps<typeof GoalDatePicker>> = {}) {
    const onSelect = props.onSelect ?? vi.fn();
    const onClose = props.onClose ?? vi.fn();
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(GoalDatePicker, {
          visible: true,
          value: '2026-12-20',
          onClose,
          onSelect,
          ...props,
          // keep the spies identity even when the caller passed its own props
        })
      );
    });
    return { renderer, onSelect, onClose };
  }

  it('opens on the month of the selected value and reports the tapped day', async () => {
    const { renderer, onSelect } = await renderPicker();

    // Host Text children serialize as ["Desember", " ", 2026], so assert the label only.
    expect(JSON.stringify(renderer.toJSON())).toContain('Desember');
    expect(renderer.root.findAll((node: any) => node.props?.testID === '2026-11-05')).toHaveLength(0);

    const cell = renderer.root.findAll((node: any) => node.props?.testID === '2026-12-05')[0];
    expect(cell).toBeDefined();

    await act(async () => {
      cell.props.onPress();
    });

    expect(onSelect).toHaveBeenCalledWith('2026-12-05');
  });

  it('disables every day before minDate and never selects one', async () => {
    const { renderer, onSelect } = await renderPicker({ minDate: '2026-12-10' });

    const before = renderer.root.findAll((node: any) => node.props?.testID === '2026-12-04')[0];
    expect(before.props.disabled).toBe(true);

    await act(async () => {
      before.props.onPress?.();
    });
    expect(onSelect).not.toHaveBeenCalled();

    const onMin = renderer.root.findAll((node: any) => node.props?.testID === '2026-12-10')[0];
    expect(onMin.props.disabled).toBe(false);
    await act(async () => {
      onMin.props.onPress();
    });
    expect(onSelect).toHaveBeenCalledWith('2026-12-10');
  });

  it('moves to the previous and next month from the header arrows', async () => {
    const { renderer } = await renderPicker();

    const prev = renderer.root.findAll((node: any) => node.props?.testID === 'goal-picker-prev')[0];
    const next = renderer.root.findAll((node: any) => node.props?.testID === 'goal-picker-next')[0];

    await act(async () => {
      prev.props.onPress();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain('November');
    expect(renderer.root.findAll((node: any) => node.props?.testID === '2026-11-05').length).toBeGreaterThan(0);

    await act(async () => {
      next.props.onPress();
    });
    await act(async () => {
      next.props.onPress();
    });
    expect(JSON.stringify(renderer.toJSON())).toContain('Januari');
  });

  it('renders nothing while hidden', async () => {
    const onClose = vi.fn();
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(GoalDatePicker, { visible: false, value: null, onSelect: vi.fn(), onClose })
      );
    });

    expect(renderer.toJSON()).toBeNull();
  });

  it('keeps its sheet narrow on a wide web window so every week of the month fits', async () => {
    const { renderer } = await renderPicker();

    // A day cell is a seventh of the sheet wide and almost as tall. Uncapped, a 1900px web
    // window made each one ~254px tall, so most of the month fell outside the 520px sheet.
    const sheet = renderer.root.findByType('SwipeableModal' as any);
    expect(sheet.props.style).toMatchObject({ width: '100%', maxWidth: 460, alignSelf: 'center' });
  });
});

describe('form preview matches the saved goal contract', () => {
  it('feeding the form state back as a goal reproduces the per-month figure', () => {
    const state = buildGoalFormInitial(undefined, '2026-07-02');
    const preview: Goal = {
      ...makeGoal(),
      title: state.title || 'preview',
      target_amount: 12000000,
      current_amount: 3000000,
      start_date: state.startDate,
      target_date: '2026-12-29',
      color: state.color,
    };

    // The form shows this number under the otter; 180 days left = 6 months.
    expect(computeGoalStatus(preview, '2026-07-02').perMonthNeeded).toBe(1500000);
  });
});

describe('Goals tab screen', () => {
  const src = read('app/(tabs)/goals.tsx');

  it('reads goals through the hook, groups them, and refreshes on focus and pull', () => {
    expect(src).toContain('useGoals');
    expect(src).toContain('groupGoals');
    expect(src).toContain('GoalListItem');
    expect(src).toContain('useFocusEffect');
    expect(src).toContain('refreshControl');
  });

  it('shows the locked total, the segment counts and the new-goal entry point', () => {
    expect(src).toContain('computeEnvelopeBalance');
    expect(src).toContain('reservedInGoals');
    expect(src).toContain("t('lockedInGoals')");
    // Segments are labelled through the copy map, so assert the keys themselves.
    expect(src).toContain("'goalsActive'");
    expect(src).toContain("'goalsAchieved'");
    expect(src).toContain("'goalsOverdue'");
    expect(src).toContain('goalEmptyActive');
    expect(src).toContain('goalEmptyAchieved');
    expect(src).toContain('goalEmptyOverdue');
    expect(src).toContain("t('goalNew')");
    expect(src).toContain("pathname: '/goal-form'");
  });

  it('waits for the workspace list before claiming there are no goals', () => {
    // Same cold-start guard as the home screen: on web the workspace id arrives
    // one render late, and the empty state would otherwise flash first.
    expect(src).toContain('loadingWorkspaces');
    expect(src).toMatch(/loading \|\| loadingWorkspaces/);
  });

  it('opens the detail route with the goal id and hands over the last deposit date', () => {
    expect(src).toContain("pathname: '/goal/[id]'");
    expect(src).toMatch(/params:\s*\{\s*id:\s*goal\.id\s*\}/);
    expect(src).toContain('lastContributionByGoal');
  });
});

describe('Goal detail screen', () => {
  const src = read('app/goal/[id].tsx');

  it('composes the goal components and the contribution history', () => {
    expect(src).toContain('GoalOtterHero');
    expect(src).toContain('ContributeSheet');
    expect(src).toContain('GoalCelebration');
    expect(src).toContain('listContributions');
    expect(src).toContain('crossedTarget');
    expect(src).toContain("t('goalHistory')");
  });

  it('deletes a goal only after a confirm that explains the money is freed', () => {
    expect(src).toContain('deleteGoal');
    expect(src).toContain("t('goalDeleteConfirm')");
    // The dialog moved to lib/confirm so the Goals tab can reuse it; it must stay
    // destructive on native and still be wired into this screen.
    expect(src).toContain("from '@/lib/confirm'");
    expect(read('lib/confirm.ts')).toContain("style: 'destructive'");
    expect(src).toContain("t('goalDeleteContribution')");
    expect(src).toContain('deleteContribution');
    expect(src).toContain('onLongPress');
  });

  it('resolves member names from workspace_members + profiles with a role fallback', () => {
    expect(src).toContain("from('workspace_members')");
    expect(src).toContain('profiles(display_name, email)');
    expect(src).toContain("t('roleMember')");
  });

  it('surfaces failures on web as well, where Alert.alert is a no-op', () => {
    // The shared helper shows the app's own panel on web and the system alert on phones.
    expect(src).toContain("from '@/lib/appAlert'");
    expect(src).not.toContain('const showAlert =');
  });

  it('refreshes on focus and edits through the form route', () => {
    expect(src).toContain('useFocusEffect');
    expect(src).toContain("pathname: '/goal-form'");
    expect(src).toContain('id: goal.id');
  });

  it('waits for the workspace before declaring a deep-linked goal missing', () => {
    // On a cold start the workspace id is undefined for a beat; useGoals then
    // reports loading:false, so the screen must consult loadingWorkspaces too or
    // a valid deep link flashes "not found".
    expect(src).toContain('loadingWorkspaces');
    expect(src).toMatch(/goalsLoading \|\| loadingWorkspaces/);
  });
});

describe('Goal form screen', () => {
  const src = read('app/goal-form.tsx');

  it('validates, creates, updates and uploads the picture through the data layer', () => {
    expect(src).toContain('validateGoalInput');
    expect(src).toContain('createGoal');
    expect(src).toContain('updateGoal');
    expect(src).toContain('uploadGoalImage');
    expect(src).toContain('inspectReceiptImage');
    expect(src).toContain('goalImageFailed');
  });

  it('uses the shared form helpers and the small goal date picker', () => {
    expect(src).toContain('buildGoalFormInitial');
    expect(src).toContain('durationPresetToDate');
    expect(src).toContain('GoalDatePicker');
    expect(src).toContain('localToday');
  });

  it('asks for gallery permission on native only and picks base64 at quality 0.7', () => {
    expect(src).toContain('expo-image-picker');
    expect(src).toMatch(/Platform\.OS !== 'web'[\s\S]{0,120}requestMediaLibraryPermissionsAsync/);
    expect(src).toContain('base64: true');
    expect(src).toContain('quality: 0.7');
  });

  it('shows the per-month preview and the no-deadline toggle', () => {
    expect(src).toContain('GoalOtterHero');
    expect(src).toContain('perMonthNeeded');
    expect(src).toContain("t('goalPerMonth')");
    expect(src).toContain("t('goalNoDeadline')");
  });

  it('blocks the edit form until the goal is hydrated, so Save cannot create a duplicate', () => {
    // Saving before `existing` resolves would call createGoal on an edit deep link.
    expect(src).toMatch(/goalId && \(goalsLoading \|\| loadingWorkspaces\)/);
  });
});

describe('route registration', () => {
  it('adds the Goals tab between statistics and two', () => {
    const src = read('app/(tabs)/_layout.tsx');
    expect(src).toContain('name="goals"');
    expect(src).toContain("t('tabGoals')");
    expect(src).toContain('flag-outline');
    expect(src).toContain('<TabIcon name="flag-outline" nameFocused="flag"');

    const stats = src.indexOf('name="statistics"');
    const goals = src.indexOf('name="goals"');
    const two = src.indexOf('name="two"');
    expect(stats).toBeGreaterThan(-1);
    expect(goals).toBeGreaterThan(stats);
    expect(two).toBeGreaterThan(goals);
  });

  it('registers both goal routes on the root stack', () => {
    const src = read('app/_layout.tsx');
    expect(src).toContain('name="goal/[id]"');
    expect(src).toContain('name="goal-form"');
    expect(src).toMatch(/name="goal-form" options=\{\{ headerShown: false, presentation: 'modal' \}\}/);
  });

  it('adds a Goals item to the desktop sidebar that lights up on goal routes', () => {
    const src = read('components/DesktopSidebar.tsx');
    expect(src).toContain("pathname.includes('goal')");
    expect(src).toContain("router.push('/(tabs)/goals')");
    expect(src).toContain("t('tabGoals')");

    const stats = src.indexOf("key: 'stats'");
    const goals = src.indexOf("key: 'goals'");
    const settings = src.indexOf("key: 'settings'");
    expect(goals).toBeGreaterThan(stats);
    expect(settings).toBeGreaterThan(goals);
  });
});

describe('screen copy', () => {
  const src = read('context/LanguageContext.tsx');
  const idBlock = src.slice(src.indexOf('  id: {'), src.indexOf('  en: {'));
  const enBlock = src.slice(src.indexOf('  en: {'), src.indexOf('export type TranslationKey'));

  const KEYS = [
    'goalDeleteConfirm',
    'goalDeleteContribution',
    'goalNoDeadline',
    'goalHistory',
    'goalStartDate',
    'goalTargetDate',
    'goalPickImage',
    'goalSeeAll',
    'goalEdit',
    'goalFieldTitle',
    'goalFieldDescription',
    'goalFieldAmount',
    'goalFieldColor',
    'goalDescriptionPlaceholder',
    'goalMonthsChip',
    'goalNotFound',
  ];

  it('defines every screen key in both languages', () => {
    const missing: string[] = [];
    for (const key of KEYS) {
      if (!new RegExp(`^\\s{4}${key}:`, 'm').test(idBlock)) missing.push(`id:${key}`);
      if (!new RegExp(`^\\s{4}${key}:`, 'm').test(enBlock)) missing.push(`en:${key}`);
    }
    expect(missing).toEqual([]);
  });

  it('keeps the exact delete copy from the brief', () => {
    expect(src).toContain(
      "goalDeleteConfirm: 'Hapus target ini? Uang yang terkunci akan kembali bebas dipakai.'"
    );
    expect(src).toContain(
      "goalDeleteConfirm: 'Delete this goal? Its locked money becomes free to spend again.'"
    );
    expect(src).toContain("goalDeleteContribution: 'Hapus setoran ini?'");
    expect(src).toContain("goalDeleteContribution: 'Delete this deposit?'");
    expect(src).toContain("goalNoDeadline: 'Tanpa batas waktu'");
    expect(src).toContain("goalNoDeadline: 'No deadline'");
    expect(src).toContain("goalHistory: 'Riwayat Setoran'");
    expect(src).toContain("goalHistory: 'Deposit History'");
    expect(src).toContain("goalPickImage: 'Pilih gambar'");
    expect(src).toContain("goalPickImage: 'Pick image'");
    expect(src).toContain("goalSeeAll: 'Lihat semua'");
    expect(src).toContain("goalSeeAll: 'See all'");
  });

  it('reuses the generic Save and Delete copy instead of duplicating it', () => {
    expect(src).toContain("saveBtn: 'Simpan'");
    expect(src).toContain("saveBtn: 'Save'");
    expect(src).toContain("delete: 'Hapus'");
    expect(src).toContain("delete: 'Delete'");
    expect(read('app/goal-form.tsx')).toContain("t('saveBtn')");
  });
});
