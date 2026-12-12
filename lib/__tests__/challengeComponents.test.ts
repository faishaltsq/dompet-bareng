import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  addContribution: vi.fn(),
  push: vi.fn(),
}));

// The real dictionary lives in a provider; the components only need the same
// templates so the assertions read the copy the user will actually see.
const copy = vi.hoisted(() => {
  const templates: Record<string, string> = {
    challengeSectionTitle: 'Tantangan',
    challengeStart: 'Mulai tantangan',
    challengeEnd: 'Hentikan',
    challengeEndConfirm: 'Hentikan tantangan ini? Progresnya tidak bisa dilanjutkan.',
    challengeWeekly52Title: 'Nabung 52 Minggu',
    challengeWeekly52Desc: 'Minggu ke-1 setor 1×, minggu ke-2 setor 2×, dan seterusnya.',
    challengeWeekLabel: 'Minggu {n}/52',
    challengeTotal52: 'Total 52 minggu: {amount}',
    challengeDepositWeek: 'Setor {amount}',
    challengeNoSpendTitle: 'Hari Tanpa Jajan',
    challengeNoSpendDesc: 'Hari tanpa pengeluaran (tagihan rutin tidak dihitung).',
    challengeNoSpendProgress: '{n}/{target} hari',
    challengeDone: 'Tantangan selesai! 🎉',
    challengeFailed: 'Belum berhasil kali ini, coba lagi yuk',
    challengeNeedGoal: 'Buat target dulu untuk tantangan ini',
    streakWeeks: '🔥 {n} minggu beruntun',
    streakBest: 'Rekor: {n} minggu',
    streakOtterNone: 'Setor sekali minggu ini buat mulai streak!',
    streakOtterHot: 'Streak-mu panas banget! 🔥',
    streakOtterActive: 'Minggu ini aman, lanjutkan!',
    streakOtterAtRisk: 'Belum setor minggu ini, streak-mu terancam!',
    streakOtterBroken: 'Streak-nya putus… mulai lagi yuk',
    goalNew: 'Target Baru',
    challengeSaveRegularTitle: 'Nabung Rutin',
    challengeSpendCapTitle: 'Batas Belanja',
    challengePeriodDay: 'Hari',
    challengePeriodWeek: 'Minggu',
    challengePeriodMonth: 'Bulan',
    challengePeriodProgress: '{label} {n}/{total}',
    challengeSavedOf: '{saved} dari {total}',
    challengeSpentOf: '{spent} dari {cap}',
    challengeCapLeft: 'Sisa {amount} · ± {daily}/hari',
    challengeCapOver: 'Lewat batas {amount}',
    challengeStartsOn: 'Mulai {date}',
    challengeCategoryAll: 'Semua (kecuali tagihan)',
    challengeCustomOption: 'Lainnya',
    challengeUnitCustomLabel: 'Nominal minggu ke-1',
    challengeTargetCustomLabel: 'Jumlah hari (maks 30)',
    challengeCustomCta: 'Bikin tantangan sendiri',
    challengeCustomCtaDesc: 'Nama, aturan, nominal, dan tanggalnya kamu yang tentukan.',
  };
  return { templates };
});

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Image: 'Image',
  Modal: 'Modal',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Alert: { alert: vi.fn() },
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s ?? {}, absoluteFill: {} },
  // Web is the stricter branch: Alert.alert is a no-op there, so anything the
  // components lean on for confirmation must go through lib/confirm, which asks in the app's own panel.
  Platform: { OS: 'web', select: (obj: any) => obj.web },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));

vi.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

vi.mock('expo-router', () => ({ useRouter: () => ({ push: h.push }) }));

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
    language: 'id',
    t: (key: string) => copy.templates[key] ?? key,
  }),
}));

vi.mock('@/context/WorkspaceContext', () => ({
  useWorkspace: () => ({ activeWorkspace: { id: 'ws-1' } }),
}));

// The transport is irrelevant here; only the write that the sheet performs is asserted.
vi.mock('@/lib/supabase', () => ({ supabase: {} }));

vi.mock('@/lib/challengesApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../challengesApi')>();
  return { ...actual, createChallenge: h.createChallenge };
});

vi.mock('@/lib/goalsApi', () => ({
  addContribution: h.addContribution,
  GOAL_TARGET_MAX: 1_000_000_000_000,
}));

import SavingStreakCard from '../../components/SavingStreakCard';
import ChallengeCard from '../../components/ChallengeCard';
import ChallengeStartSheet from '../../components/ChallengeStartSheet';
import ContributeSheet from '../../components/ContributeSheet';
import { showConfirm } from '../confirm';
import { currentAlert, dismissAlert, resolveAlert } from '../appAlert';
import {
  computeNoSpend,
  computeSaveRegular,
  computeSavingStreak,
  computeSpendCap,
  computeWeekly52,
  type Challenge,
} from '../challenges';
import { Colors } from '../../constants/theme';
import { daysBetween, localToday, type Goal } from '../goals';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function shiftDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function lastDayOfMonth(date: string): string {
  const [year, month] = date.split('-').map(Number);
  return `${year}-${pad2(month)}-${pad2(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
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

function makeChallenge(partial: Partial<Challenge> = {}): Challenge {
  return {
    id: 'challenge-1',
    workspace_id: 'ws-1',
    created_by: 'user-1',
    kind: 'weekly_52',
    goal_id: 'goal-1',
    unit_amount: 10000,
    target_count: null,
    start_date: '2026-12-01',
    end_date: '2027-11-29',
    ended_at: null,
    created_at: '2026-12-01T01:00:00+07:00',
    title: null,
    category: null,
    period: null,
    ...partial,
  };
}

beforeEach(() => {
  h.createChallenge.mockReset();
  h.addContribution.mockReset();
  h.push.mockReset();
});

describe('SavingStreakCard', () => {
  it('renders the reminder otter, the current count and eight week dots when the streak is at risk', async () => {
    const streak = computeSavingStreak(['2026-12-10'], '2026-12-20');
    expect(streak.state).toBe('at_risk');

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(SavingStreakCard, { streak }));
    });

    const otter = renderer.root.findByType('OtterMascot');
    expect(otter.props.variant).toBe('reminder');
    expect(otter.props.size).toBe('sm');
    expect(otter.props.speech).toBe('Belum setor minggu ini, streak-mu terancam!');

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('🔥 1 minggu beruntun');
    expect(json).toContain('Rekor: 1 minggu');
    expect(renderer.root.findAll((node: any) => node.props?.testID === 'streak-week-dot')).toHaveLength(8);
  });

  it('celebrates a four-week streak with the hot otter', async () => {
    const streak = computeSavingStreak(
      ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-20'],
      '2026-12-20'
    );
    expect(streak.current).toBe(3);

    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(SavingStreakCard, { streak }));
    });

    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('happy');
    expect(JSON.stringify(renderer.toJSON())).toContain('🔥 3 minggu beruntun');
  });
});

describe('ChallengeCard', () => {
  const today = '2026-12-20';

  async function renderCard(props: React.ComponentProps<typeof ChallengeCard>) {
    let renderer: any;
    await act(async () => {
      renderer = create(React.createElement(ChallengeCard, props));
    });
    return renderer;
  }

  it('asks for the catch-up amount on a behind 52-week challenge', async () => {
    const challenge = makeChallenge();
    const weekly52 = computeWeekly52(challenge, 0, today);
    expect(weekly52.status).toBe('behind');

    const goal = makeGoal();
    const onDeposit = vi.fn();
    const renderer = await renderCard({ challenge, goal, weekly52, onDeposit, onEnd: vi.fn() });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Nabung 52 Minggu');
    expect(json).toContain('Dana Darurat');
    expect(json).toContain('Minggu 3/52');
    expect(json).toContain('Setor Rp 60.000');

    const button = renderer.root.findAll(
      (node: any) => node.props?.accessibilityLabel === 'Setor Rp 60.000' && node.props?.accessibilityRole === 'button'
    )[0];
    expect(button).toBeDefined();
    await act(async () => {
      button.props.onPress();
    });
    expect(onDeposit).toHaveBeenCalledWith(goal, 60000);
  });

  it('shows the failed copy and a crying otter when a no-spend challenge is out of reach', async () => {
    const challenge = makeChallenge({
      id: 'challenge-ns',
      kind: 'no_spend',
      goal_id: null,
      unit_amount: null,
      target_count: 4,
      start_date: '2026-12-01',
      end_date: '2026-12-21',
    });
    const spent = Array.from({ length: 19 }, (_, index) => `2026-12-${pad2(index + 1)}`);
    const noSpend = computeNoSpend(challenge, spent, today);
    expect(noSpend.status).toBe('failed');

    const renderer = await renderCard({ challenge, noSpend, onEnd: vi.fn() });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Hari Tanpa Jajan');
    expect(json).toContain('0/4 hari');
    expect(json).toContain('Belum berhasil kali ini, coba lagi yuk');
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('crying');

    const days = (state: string) =>
      renderer.root.findAll((node: any) => node.props?.testID === `no-spend-${state}`);
    expect(days('spent')).toHaveLength(19);
    expect(days('today')).toHaveLength(1);
    expect(days('future')).toHaveLength(1);
  });

  it('says the challenge is complete and drops the deposit button when it is done', async () => {
    const challenge = makeChallenge({ unit_amount: 1000 });
    const weekly52 = computeWeekly52(challenge, 1378000, today);
    expect(weekly52.status).toBe('done');

    const renderer = await renderCard({
      challenge,
      goal: makeGoal(),
      weekly52,
      onDeposit: vi.fn(),
      onEnd: vi.fn(),
    });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Tantangan selesai! 🎉');
    expect(json).not.toContain('Setor ');
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('rich');
  });

  const saveChallenge = (partial: Partial<Challenge> = {}) =>
    makeChallenge({
      id: 'challenge-save',
      kind: 'save_regular',
      title: 'Nabung harian',
      unit_amount: 20000,
      target_count: 30,
      period: 'day',
      start_date: '2026-12-14',
      end_date: '2027-01-12',
      ...partial,
    });

  const capChallenge = (partial: Partial<Challenge> = {}) =>
    makeChallenge({
      id: 'challenge-cap',
      kind: 'spend_cap',
      title: 'Hemat makan',
      goal_id: null,
      unit_amount: 500000,
      category: 'Makan & Minum',
      start_date: '2026-12-14',
      end_date: '2027-01-12',
      ...partial,
    });

  const buttonLabelled = (renderer: any, label: string) =>
    renderer.root.findAll(
      (node: any) => node.props?.accessibilityLabel === label && node.props?.accessibilityRole === 'button'
    )[0];

  it('shows a regular-saving run under its own name and asks for the catch-up', async () => {
    const challenge = saveChallenge();
    const saveRegular = computeSaveRegular(challenge, 100000, today);
    expect(saveRegular.status).toBe('behind');

    const goal = makeGoal();
    const onDeposit = vi.fn();
    const renderer = await renderCard({ challenge, goal, saveRegular, onDeposit, onEnd: vi.fn() });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Nabung harian');
    expect(json).toContain('Dana Darurat');
    expect(json).toContain('Hari 7/30');
    expect(json).toContain('Rp 100.000 dari Rp 600.000');
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('reminder');

    const button = buttonLabelled(renderer, 'Setor Rp 40.000');
    expect(button).toBeDefined();
    await act(async () => {
      button.props.onPress();
    });
    expect(onDeposit).toHaveBeenCalledWith(goal, 40000);
  });

  it('never asks for more than what is left of a regular-saving run', async () => {
    const challenge = saveChallenge();
    const saveRegular = computeSaveRegular(challenge, 590000, '2027-01-11');
    expect(saveRegular.status).toBe('on_track');

    const renderer = await renderCard({
      challenge,
      goal: makeGoal(),
      saveRegular,
      onDeposit: vi.fn(),
      onEnd: vi.fn(),
    });

    expect(buttonLabelled(renderer, 'Setor Rp 10.000')).toBeDefined();
    expect(buttonLabelled(renderer, 'Setor Rp 20.000')).toBeUndefined();
  });

  it('waits for the first day of a run that has not started, without a deposit button', async () => {
    const challenge = saveChallenge({ start_date: '2026-12-24', end_date: '2027-01-22' });
    const saveRegular = computeSaveRegular(challenge, 0, today);
    expect(saveRegular.status).toBe('upcoming');

    const renderer = await renderCard({
      challenge,
      goal: makeGoal(),
      saveRegular,
      onDeposit: vi.fn(),
      onEnd: vi.fn(),
    });

    expect(JSON.stringify(renderer.toJSON())).toContain('Mulai 24 Des 2026');
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('sleeping');
    expect(
      renderer.root.findAll((node: any) => String(node.props?.accessibilityLabel ?? '').startsWith('Setor'))
    ).toHaveLength(0);
  });

  it('turns the cap bar amber near the limit and spells out the daily allowance', async () => {
    const challenge = capChallenge();
    const spendCap = computeSpendCap(challenge, 420000, today);
    expect(spendCap.status).toBe('on_track');

    const renderer = await renderCard({ challenge, spendCap, onEnd: vi.fn() });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Hemat makan');
    expect(json).toContain('Makan & Minum');
    expect(json).toContain('Rp 420.000 dari Rp 500.000');
    expect(json).toContain('Sisa Rp 80.000 · ± Rp 3.300/hari');

    const bar = renderer.root.findByType('AnimatedProgressBar');
    expect(bar.props.color).toBe(Colors.warning);
    expect(bar.props.progress).toBe(84);
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('panic');
    expect(
      renderer.root.findAll((node: any) => String(node.props?.accessibilityLabel ?? '').startsWith('Setor'))
    ).toHaveLength(0);
  });

  it('says how far a spending cap was overshot', async () => {
    const challenge = capChallenge({ category: null });
    const spendCap = computeSpendCap(challenge, 520000, today);
    expect(spendCap.status).toBe('failed');

    const renderer = await renderCard({ challenge, spendCap, onEnd: vi.fn() });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('Semua (kecuali tagihan)');
    expect(json).toContain('Lewat batas Rp 20.000');
    expect(json).toContain('Belum berhasil kali ini, coba lagi yuk');
    expect(renderer.root.findByType('AnimatedProgressBar').props.color).toBe(Colors.expense);
    expect(renderer.root.findByType('OtterMascot').props.variant).toBe('crying');
  });

  it('draws a bar instead of a calendar for a no-spend run longer than a month', async () => {
    const challenge = makeChallenge({
      id: 'challenge-long',
      kind: 'no_spend',
      title: '100 hari tanpa nonton',
      goal_id: null,
      unit_amount: null,
      target_count: 100,
      category: 'Hiburan',
      start_date: '2026-12-14',
      end_date: '2027-03-23',
    });
    const noSpend = computeNoSpend(challenge, [], today);

    const renderer = await renderCard({ challenge, noSpend, onEnd: vi.fn() });

    const json = JSON.stringify(renderer.toJSON());
    expect(json).toContain('100 hari tanpa nonton');
    expect(json).toContain('Hiburan');
    expect(json).toContain('6/100 hari');
    expect(renderer.root.findAll((node: any) => String(node.props?.testID ?? '').startsWith('no-spend-'))).toHaveLength(0);
    expect(renderer.root.findByType('AnimatedProgressBar').props.progress).toBe(6);
  });

  it('hands the stop action to the caller without confirming on its own', async () => {
    const challenge = makeChallenge();
    const onEnd = vi.fn();
    const renderer = await renderCard({
      challenge,
      goal: makeGoal(),
      weekly52: computeWeekly52(challenge, 0, today),
      onEnd,
    });

    const stop = renderer.root.findAll(
      (node: any) => node.props?.accessibilityLabel === 'Hentikan' && node.props?.accessibilityRole === 'button'
    )[0];
    await act(async () => {
      stop.props.onPress();
    });
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});

describe('ChallengeStartSheet', () => {
  async function renderSheet(props: Partial<React.ComponentProps<typeof ChallengeStartSheet>> = {}) {
    const onClose = vi.fn();
    const onCreated = vi.fn();
    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(ChallengeStartSheet, {
          visible: true,
          goals: [makeGoal(), makeGoal({ id: 'goal-2', title: 'Liburan' })],
          onClose,
          onCreated,
          ...props,
        })
      );
    });
    return { renderer, onClose, onCreated };
  }

  const findLabel = (renderer: any, label: string) =>
    renderer.root.findAll((node: any) => node.props?.accessibilityLabel === label)[0];

  it('offers the goal CTA instead of a dead end when no goal is active', async () => {
    const { renderer } = await renderSheet({
      goals: [makeGoal({ is_achieved: true, achieved_at: '2026-12-01T10:00:00+07:00' })],
    });

    expect(JSON.stringify(renderer.toJSON())).toContain('Buat target dulu untuk tantangan ini');

    const cta = renderer.root.findByType('ClayButton');
    await act(async () => {
      cta.props.onPress();
    });

    expect(h.push).toHaveBeenCalledWith({ pathname: '/goal-form' });
    expect(h.createChallenge).not.toHaveBeenCalled();
  });

  it('creates a no-spend challenge that ends with the month', async () => {
    h.createChallenge.mockResolvedValue(makeChallenge({ kind: 'no_spend', target_count: 8 }));
    const { renderer, onClose, onCreated } = await renderSheet();

    await act(async () => {
      findLabel(renderer, 'Hari Tanpa Jajan').props.onPress();
    });
    await act(async () => {
      findLabel(renderer, 'challengeTarget-8').props.onPress();
    });
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    const today = localToday();
    const monthEnd = lastDayOfMonth(today);
    const remainingDays = daysBetween(today, monthEnd) + 1;
    const expectedEnd = remainingDays >= 8 ? monthEnd : shiftDays(today, 29);

    expect(h.createChallenge).toHaveBeenCalledWith('ws-1', {
      kind: 'no_spend',
      goal_id: null,
      unit_amount: null,
      target_count: 8,
      start_date: today,
      end_date: expectedEnd,
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('creates a 52-week challenge for the chosen goal and unit, and spells out the 52-week total', async () => {
    h.createChallenge.mockResolvedValue(makeChallenge());
    const { renderer } = await renderSheet();

    await act(async () => {
      findLabel(renderer, 'challengeGoal-goal-2').props.onPress();
    });
    await act(async () => {
      findLabel(renderer, 'challengeUnit-20000').props.onPress();
    });

    expect(JSON.stringify(renderer.toJSON())).toContain('Total 52 minggu: Rp 27.560.000');

    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    const today = localToday();
    expect(h.createChallenge).toHaveBeenCalledWith('ws-1', {
      kind: 'weekly_52',
      goal_id: 'goal-2',
      unit_amount: 20000,
      target_count: null,
      start_date: today,
      end_date: shiftDays(today, 363),
    });
  });

  const typeInto = async (renderer: any, label: string, text: string) => {
    const input = findLabel(renderer, label);
    expect(input).toBeDefined();
    await act(async () => {
      input.props.onChangeText(text);
    });
    return findLabel(renderer, label);
  };

  it('lets the user type their own week-1 amount', async () => {
    h.createChallenge.mockResolvedValue(makeChallenge());
    const { renderer } = await renderSheet();

    await act(async () => {
      findLabel(renderer, 'challengeUnit-custom').props.onPress();
    });
    const input = await typeInto(renderer, 'Nominal minggu ke-1', '25000');
    expect(input.props.value).toBe('25.000');
    expect(JSON.stringify(renderer.toJSON())).toContain('Total 52 minggu: Rp 34.450.000');

    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    expect(h.createChallenge).toHaveBeenCalledWith(
      'ws-1',
      expect.objectContaining({ kind: 'weekly_52', goal_id: 'goal-1', unit_amount: 25000 })
    );
  });

  it('keeps a typed week-1 amount inside Rp 1.000..10 juta without writing', async () => {
    const { renderer, onClose } = await renderSheet();

    await act(async () => {
      findLabel(renderer, 'challengeUnit-custom').props.onPress();
    });
    await typeInto(renderer, 'Nominal minggu ke-1', '500');
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    expect(JSON.stringify(renderer.toJSON())).toContain('challengeErrUnitRange');
    expect(h.createChallenge).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('lets the user type their own no-spend target', async () => {
    h.createChallenge.mockResolvedValue(makeChallenge({ kind: 'no_spend', target_count: 20 }));
    const { renderer } = await renderSheet();

    await act(async () => {
      findLabel(renderer, 'Hari Tanpa Jajan').props.onPress();
    });
    await act(async () => {
      findLabel(renderer, 'challengeTarget-custom').props.onPress();
    });
    const input = await typeInto(renderer, 'Jumlah hari (maks 30)', '2a0');
    expect(input.props.value).toBe('20');
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    const today = localToday();
    const monthEnd = lastDayOfMonth(today);
    const expectedEnd = daysBetween(today, monthEnd) + 1 >= 20 ? monthEnd : shiftDays(today, 29);
    expect(h.createChallenge).toHaveBeenCalledWith('ws-1', {
      kind: 'no_spend',
      goal_id: null,
      unit_amount: null,
      target_count: 20,
      start_date: today,
      end_date: expectedEnd,
    });
  });

  it('rejects a typed no-spend target the 30-day window cannot hold', async () => {
    const { renderer } = await renderSheet();

    await act(async () => {
      findLabel(renderer, 'Hari Tanpa Jajan').props.onPress();
    });
    await act(async () => {
      findLabel(renderer, 'challengeTarget-custom').props.onPress();
    });
    await typeInto(renderer, 'Jumlah hari (maks 30)', '45');
    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    expect(JSON.stringify(renderer.toJSON())).toContain('challengeErrTargetRange');
    expect(h.createChallenge).not.toHaveBeenCalled();
  });

  it('opens the custom challenge form, even when there is no goal yet', async () => {
    const { renderer, onClose } = await renderSheet({ goals: [] });

    const cta = findLabel(renderer, 'Bikin tantangan sendiri');
    expect(cta).toBeDefined();
    await act(async () => {
      cta.props.onPress();
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(h.push).toHaveBeenCalledWith({ pathname: '/challenge-form' });
  });

  it('surfaces an i18n error key and keeps the sheet open when the write fails', async () => {
    h.createChallenge.mockRejectedValueOnce(new Error('challengeErrUnitRange'));
    const { renderer, onClose, onCreated } = await renderSheet();

    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });

    expect(JSON.stringify(renderer.toJSON())).toContain('challengeErrUnitRange');
    expect(onClose).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();

    // The payload is checked against the table's rules before anything is written.
    const src = read('components/ChallengeStartSheet.tsx');
    expect(src).toContain('validateChallengeInput');
    expect(src.indexOf('validateChallengeInput(input)')).toBeLessThan(
      src.indexOf('await createChallenge(')
    );
  });
});

describe('ContributeSheet initial amount', () => {
  it('prefills the amount the challenge asks for and deposits it as is', async () => {
    const goal = makeGoal({ current_amount: 500000 });
    h.addContribution.mockResolvedValue(makeGoal({ current_amount: 560000 }));

    let renderer: any;
    await act(async () => {
      renderer = create(
        React.createElement(ContributeSheet, {
          visible: true,
          goal,
          initialAmount: 60000,
          onClose: vi.fn(),
          onDone: vi.fn(),
        })
      );
    });

    const input = renderer.root.findAll((node: any) => node.props?.placeholder === '0')[0];
    expect(input.props.value).toBe('60.000');

    await act(async () => {
      await renderer.root.findByType('ClayButton').props.onPress();
    });
    expect(h.addContribution).toHaveBeenCalledWith(goal.id, 60000, 'deposit', undefined);
  });
});

describe('shared confirm helper', () => {
  it('lives in lib/confirm and is reused by the goal detail screen and the goals tab', () => {
    const detail = read('app/goal/[id].tsx');
    expect(detail).not.toContain('const showConfirm =');
    expect(detail).toContain("from '@/lib/confirm'");

    const goalsTab = read('app/(tabs)/goals.tsx');
    expect(goalsTab).toContain("from '@/lib/confirm'");
    expect(goalsTab).toContain('challengeEndConfirm');
  });

  it('asks in the app panel on web and runs the callback only when the user confirms', () => {
    const onConfirm = vi.fn();
    showConfirm('Batal', 'Hentikan', 'Yakin?', 'Hentikan', onConfirm);
    const asked = currentAlert();
    expect(asked).toMatchObject({ title: 'Hentikan', message: 'Yakin?' });
    expect(asked?.buttons?.map(button => button.style)).toEqual(['cancel', 'destructive']);

    // Closing the panel counts as Cancel.
    dismissAlert(asked!.id);
    expect(onConfirm).not.toHaveBeenCalled();

    showConfirm('Batal', 'Hentikan', 'Yakin?', 'Hentikan', onConfirm);
    const again = currentAlert()!;
    resolveAlert(again.id, again.buttons?.find(button => button.style === 'destructive'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(currentAlert()).toBeUndefined();
  });
});

describe('challenge layout guards', () => {
  const sheetSrc = read('components/ChallengeStartSheet.tsx');
  const cardSrc = read('components/ChallengeCard.tsx');
  const goalsSrc = read('app/(tabs)/goals.tsx');
  const homeSrc = read('app/(tabs)/index.tsx');

  it('keeps long rupiah strings inside the card', () => {
    // The total line and the deposit label must shrink or ellipsize, never overflow.
    expect(sheetSrc).toMatch(/numberOfLines=\{1\}[\s\S]{0,200}challengeTotal52/);
    expect(sheetSrc).toMatch(/adjustsFontSizeToFit/);
    expect(cardSrc).toContain("t('challengeDepositWeek')");
    expect(cardSrc).toMatch(/numberOfLines=\{1\}[\s\S]{0,120}depositLabel/);
    expect(cardSrc).toMatch(/depositText: \{[\s\S]{0,120}flexShrink: 1/);
  });

  it('lets the chips wrap on a narrow screen', () => {
    expect(sheetSrc).toMatch(/chipsWrap: \{[\s\S]{0,120}flexWrap: 'wrap'/);
    expect(cardSrc).toMatch(/daysGrid: \{[\s\S]{0,120}flexWrap: 'wrap'/);
  });

  it('gives the challenges section its own spacing above and below', () => {
    const sectionStart = goalsSrc.indexOf('challengeSection: {');
    expect(sectionStart).toBeGreaterThan(-1);
    const section = goalsSrc.slice(sectionStart, sectionStart + 220);
    expect(section).toMatch(/marginTop:/);
    expect(section).toMatch(/marginBottom:/);
    expect(section).toMatch(/gap:/);
  });

  it('wires the streak and the challenge cards into the goals tab, above the segments', () => {
    expect(goalsSrc).toContain('useChallenges');
    expect(goalsSrc).toContain('goalsVersion');
    expect(goalsSrc).toContain('isChallengeVisible');
    expect(goalsSrc).toContain('saveRegularById');
    expect(goalsSrc).toContain('spendCapById');
    expect(goalsSrc).toContain('initialAmount');

    const streakAt = goalsSrc.indexOf('<SavingStreakCard');
    const sheetAt = goalsSrc.indexOf('<ChallengeStartSheet');
    const segmentAt = goalsSrc.indexOf('<View style={styles.segment}>');
    expect(streakAt).toBeGreaterThan(-1);
    expect(sheetAt).toBeGreaterThan(-1);
    expect(segmentAt).toBeGreaterThan(streakAt);
  });

  it('hands the same streak to both home renders and renders a chip only for a live streak', () => {
    expect(homeSrc).toContain('useChallenges(');
    expect((homeSrc.match(/streakWeeks=/g) ?? []).length).toBe(2);

    const cardSrcHome = read('components/SavingsGoalCard.tsx');
    expect(cardSrcHome).toContain('streakWeeks');
    expect(cardSrcHome).toContain('🔥');
  });
});

describe('challenge copy', () => {
  const src = read('context/LanguageContext.tsx');
  const idBlock = src.slice(src.indexOf('  id: {'), src.indexOf('  en: {'));
  const enBlock = src.slice(src.indexOf('  en: {'), src.indexOf('export type TranslationKey'));

  const KEYS = [
    'challengeSectionTitle',
    'challengeStart',
    'challengeEnd',
    'challengeEndConfirm',
    'challengeWeekly52Title',
    'challengeWeekly52Desc',
    'challengeWeekLabel',
    'challengeTotal52',
    'challengeDepositWeek',
    'challengeNoSpendTitle',
    'challengeNoSpendDesc',
    'challengeNoSpendProgress',
    'challengeDone',
    'challengeFailed',
    'challengeNeedGoal',
    'challengeErrGoalRequired',
    'challengeErrUnitRange',
    'challengeErrTargetRange',
    'challengeErrRangeTooLong',
    'streakWeeks',
    'streakBest',
    'streakOtterNone',
    'streakOtterHot',
    'streakOtterActive',
    'streakOtterAtRisk',
    'streakOtterBroken',
    'challengeSaveRegularTitle',
    'challengeSpendCapTitle',
    'challengePeriodDay',
    'challengePeriodWeek',
    'challengePeriodMonth',
    'challengePeriodProgress',
    'challengeSavedOf',
    'challengeSpentOf',
    'challengeCapLeft',
    'challengeCapOver',
    'challengeStartsOn',
    'challengeCategoryAll',
    'challengeCustomOption',
    'challengeUnitCustomLabel',
    'challengeTargetCustomLabel',
    'challengeCustomCta',
    'challengeCustomCtaDesc',
    'challengeFormTitle',
    'challengeErrTitle',
    'challengeErrAmountRange',
    'challengeErrCountRange',
    'challengeErrCategory',
  ];

  it('defines every challenge and streak key in both languages', () => {
    const missing: string[] = [];
    for (const key of KEYS) {
      if (!new RegExp(`^\\s{4}${key}:`, 'm').test(idBlock)) missing.push(`id:${key}`);
      if (!new RegExp(`^\\s{4}${key}:`, 'm').test(enBlock)) missing.push(`en:${key}`);
    }
    expect(missing).toEqual([]);
  });

  it('keeps the exact copy from the plan', () => {
    expect(src).toContain("challengeSectionTitle: 'Tantangan'");
    expect(src).toContain("challengeSectionTitle: 'Challenges'");
    expect(src).toContain("challengeStart: 'Mulai tantangan'");
    expect(src).toContain("challengeStart: 'Start a challenge'");
    expect(src).toContain(
      "challengeEndConfirm: 'Hentikan tantangan ini? Progresnya tidak bisa dilanjutkan.'"
    );
    expect(src).toContain(
      "challengeEndConfirm: \"Stop this challenge? Its progress can't be resumed.\""
    );
    expect(src).toContain("challengeWeekly52Title: 'Nabung 52 Minggu'");
    expect(src).toContain("challengeWeekly52Title: '52-Week Saving'");
    expect(src).toContain(
      "challengeWeekly52Desc: 'Minggu ke-1 setor 1×, minggu ke-2 setor 2×, dan seterusnya.'"
    );
    expect(src).toContain("challengeWeekLabel: 'Minggu {n}/52'");
    expect(src).toContain("challengeWeekLabel: 'Week {n}/52'");
    expect(src).toContain("challengeTotal52: 'Total 52 minggu: {amount}'");
    expect(src).toContain("challengeTotal52: '52-week total: {amount}'");
    expect(src).toContain("challengeDepositWeek: 'Setor {amount}'");
    expect(src).toContain("challengeDepositWeek: 'Deposit {amount}'");
    expect(src).toContain("challengeNoSpendTitle: 'Hari Tanpa Jajan'");
    expect(src).toContain("challengeNoSpendTitle: 'No-Spend Days'");
    expect(src).toContain("challengeNoSpendProgress: '{n}/{target} hari'");
    expect(src).toContain("challengeNoSpendProgress: '{n}/{target} days'");
    expect(src).toContain("challengeFailed: 'Belum berhasil kali ini, coba lagi yuk'");
    expect(src).toContain("challengeFailed: 'Not this time — try again?'");
    expect(src).toContain("challengeNeedGoal: 'Buat target dulu untuk tantangan ini'");
    expect(src).toContain("streakWeeks: '🔥 {n} minggu beruntun'");
    expect(src).toContain("streakWeeks: '🔥 {n}-week streak'");
    expect(src).toContain("streakBest: 'Rekor: {n} minggu'");
    expect(src).toContain("streakBest: 'Best: {n} weeks'");
    expect(src).toContain("streakOtterAtRisk: 'Belum setor minggu ini, streak-mu terancam!'");
  });
});
