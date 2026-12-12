import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Radius, Shadows } from '@/constants/theme';
import SwipeableModal from '@/components/SwipeableModal';
import ClayButton from '@/components/ClayButton';
import { useLanguage } from '@/context/LanguageContext';
import type { TranslationKey } from '@/context/LanguageContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  createChallenge,
  validateChallengeInput,
  type ChallengeInput,
} from '@/lib/challengesApi';
import { WEEKLY_52_TOTAL_UNITS, formatChallengeDate, type ChallengeKind } from '@/lib/challenges';
import { daysBetween, groupGoals, localToday, type Goal } from '@/lib/goals';
import { formatCurrencyInput, formatRupiah, parseCurrencyInput } from '@/lib/utils';

export interface ChallengeStartSheetProps {
  visible: boolean;
  goals: Goal[];
  onClose: () => void;
  onCreated: () => void;
}

/** One deposit unit per week; the 52-week ladder multiplies it by the week number. */
const UNIT_OPTIONS = [5_000, 10_000, 20_000, 50_000];
const NO_SPEND_TARGETS = [4, 8, 12];
const DEFAULT_TARGET = 8;

/** 52 weeks inclusive: start + 363 days is the last day of week 52. */
const WEEKLY_52_SPAN_DAYS = 363;
/** Longest no-spend window the table accepts: 30 days inclusive. */
const NO_SPEND_MAX_SPAN_DAYS = 29;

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

/**
 * A no-spend challenge runs to the end of the current month; when there are fewer
 * days left than the target asks for, it stretches to the 30-day table maximum.
 */
function noSpendEndDate(today: string, target: number): string {
  const monthEnd = lastDayOfMonth(today);
  const remainingDays = daysBetween(today, monthEnd) + 1;
  return remainingDays >= target ? monthEnd : shiftDays(today, NO_SPEND_MAX_SPAN_DAYS);
}

function formatUnit(unit: number): string {
  return `${unit / 1000}rb`;
}

/** A preset chip or the "Lainnya" chip with a typed value. */
type ChoiceMode = 'preset' | 'custom';

/**
 * Starting a challenge: pick a kind, then either a goal + unit (52 weeks) or a
 * day target (no-spend), from the chips or typed after "Lainnya". Nothing is
 * written until `validateChallengeInput` accepts the payload, so a stale goal or
 * an out-of-range number can never reach the table's checks. A challenge with
 * its own name and rule lives on its own screen, one tap away.
 */
export default function ChallengeStartSheet({
  visible,
  goals,
  onClose,
  onCreated,
}: ChallengeStartSheetProps) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  const activeGoals = useMemo(() => groupGoals(goals).active, [goals]);

  const [kind, setKind] = useState<ChallengeKind>('weekly_52');
  const [goalId, setGoalId] = useState<string | null>(null);
  const [unit, setUnit] = useState<number>(UNIT_OPTIONS[0]);
  const [unitMode, setUnitMode] = useState<ChoiceMode>('preset');
  const [unitText, setUnitText] = useState('');
  const [target, setTarget] = useState<number>(DEFAULT_TARGET);
  const [targetMode, setTargetMode] = useState<ChoiceMode>('preset');
  const [targetText, setTargetText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Every open starts from the defaults, never from the previous attempt. The goal
  // is left null so it always resolves to the first *currently* active goal, even
  // if the list refreshes while the sheet is open.
  useEffect(() => {
    if (!visible) return;
    setKind('weekly_52');
    setGoalId(null);
    setUnit(UNIT_OPTIONS[0]);
    setUnitMode('preset');
    setUnitText('');
    setTarget(DEFAULT_TARGET);
    setTargetMode('preset');
    setTargetText('');
    setSaving(false);
    setError(null);
  }, [visible]);

  const selectedGoalId =
    goalId && activeGoals.some(goal => goal.id === goalId) ? goalId : activeGoals[0]?.id ?? null;

  // A typed value counts only while its "Lainnya" chip is selected.
  const chosenUnit = unitMode === 'custom' ? parseCurrencyInput(unitText) : unit;
  const chosenTarget = targetMode === 'custom' ? parseCurrencyInput(targetText) : target;

  const today = localToday();
  const weeklyStart = today;
  const weeklyEnd = shiftDays(today, WEEKLY_52_SPAN_DAYS);
  const noSpendEnd = noSpendEndDate(today, chosenTarget);

  const submit = async () => {
    if (saving || !workspaceId) return;

    const input: ChallengeInput =
      kind === 'weekly_52'
        ? {
            kind: 'weekly_52',
            goal_id: selectedGoalId,
            unit_amount: chosenUnit,
            target_count: null,
            start_date: weeklyStart,
            end_date: weeklyEnd,
          }
        : {
            kind: 'no_spend',
            goal_id: null,
            unit_amount: null,
            target_count: chosenTarget,
            start_date: today,
            end_date: noSpendEnd,
          };

    const check = validateChallengeInput(input);
    if (!check.ok) {
      setError(check.errorKey);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await createChallenge(workspaceId, input);
      onCreated();
      onClose();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setError(message.startsWith('challengeErr') ? message : 'alertSystemError');
      setSaving(false);
    }
  };

  const openGoalForm = () => {
    onClose();
    router.push({ pathname: '/goal-form' });
  };

  const openCustomForm = () => {
    onClose();
    router.push({ pathname: '/challenge-form' });
  };

  const customChip = (active: boolean, label: string, onPress: () => void) => (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {t('challengeCustomOption')}
      </Text>
    </TouchableOpacity>
  );

  return (
    <SwipeableModal visible={visible} onClose={onClose} scrollable maxHeight={620}>
      <Text style={styles.title}>{t('challengeSectionTitle')}</Text>

      <View style={styles.kindRow}>
        {(['weekly_52', 'no_spend'] as ChallengeKind[]).map(option => {
          const active = kind === option;
          const label = t(option === 'weekly_52' ? 'challengeWeekly52Title' : 'challengeNoSpendTitle');
          return (
            <TouchableOpacity
              key={option}
              style={[styles.kindChip, active && styles.chipActive]}
              onPress={() => {
                setKind(option);
                setError(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={label}
            >
              <Text style={[styles.kindText, active && styles.chipTextActive]} numberOfLines={1}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {kind === 'weekly_52' ? (
        activeGoals.length === 0 ? (
          <View style={styles.needGoalBox}>
            <Text style={styles.needGoal}>{t('challengeNeedGoal')}</Text>
            <ClayButton label={t('goalNew')} onPress={openGoalForm} fullWidth />
          </View>
        ) : (
          <>
            <Text style={styles.desc}>{t('challengeWeekly52Desc')}</Text>

            <View style={styles.chipsWrap}>
              {activeGoals.map(goal => {
                const active = selectedGoalId === goal.id;
                return (
                  <TouchableOpacity
                    key={goal.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setGoalId(goal.id);
                      setError(null);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`challengeGoal-${goal.id}`}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                      {goal.title}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.chipsWrap}>
              {UNIT_OPTIONS.map(option => {
                const active = unitMode === 'preset' && unit === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setUnit(option);
                      setUnitMode('preset');
                      setError(null);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`challengeUnit-${option}`}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                      {formatUnit(option)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              {customChip(unitMode === 'custom', 'challengeUnit-custom', () => {
                setUnitMode('custom');
                setError(null);
              })}
            </View>

            {unitMode === 'custom' ? (
              <View style={styles.inputBlock}>
                <Text style={styles.inputLabel}>{t('challengeUnitCustomLabel')}</Text>
                <View style={styles.inputWell}>
                  <Text style={styles.inputPrefix}>Rp</Text>
                  <TextInput
                    style={styles.input}
                    value={unitText}
                    onChangeText={value => {
                      setUnitText(formatCurrencyInput(value));
                      setError(null);
                    }}
                    placeholder="25.000"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={13}
                    autoFocus
                    accessibilityLabel={t('challengeUnitCustomLabel')}
                  />
                </View>
              </View>
            ) : null}

            <Text
              style={styles.total}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {t('challengeTotal52').replace(
                '{amount}',
                formatRupiah(chosenUnit * WEEKLY_52_TOTAL_UNITS)
              )}
            </Text>
          </>
        )
      ) : (
        <>
          <Text style={styles.desc}>{t('challengeNoSpendDesc')}</Text>

          <View style={styles.chipsWrap}>
            {NO_SPEND_TARGETS.map(option => {
              const active = targetMode === 'preset' && target === option;
              return (
                <TouchableOpacity
                  key={option}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => {
                    setTarget(option);
                    setTargetMode('preset');
                    setError(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`challengeTarget-${option}`}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                    {t('challengeNoSpendProgress')
                      .replace('{n}', String(option))
                      .replace('{target}', String(option))}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {customChip(targetMode === 'custom', 'challengeTarget-custom', () => {
              setTargetMode('custom');
              setError(null);
            })}
          </View>

          {targetMode === 'custom' ? (
            <View style={styles.inputBlock}>
              <Text style={styles.inputLabel}>{t('challengeTargetCustomLabel')}</Text>
              <View style={styles.inputWell}>
                <TextInput
                  style={styles.input}
                  value={targetText}
                  onChangeText={value => {
                    setTargetText(value.replace(/[^0-9]/g, ''));
                    setError(null);
                  }}
                  placeholder="10"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="number-pad"
                  maxLength={2}
                  autoFocus
                  accessibilityLabel={t('challengeTargetCustomLabel')}
                />
              </View>
            </View>
          ) : null}
        </>
      )}

      <Text style={styles.range} numberOfLines={1}>
        {kind === 'weekly_52'
          ? `${formatChallengeDate(weeklyStart, language)} – ${formatChallengeDate(weeklyEnd, language)}`
          : `${formatChallengeDate(today, language)} – ${formatChallengeDate(noSpendEnd, language)}`}
      </Text>

      {error ? (
        <Text style={styles.error} numberOfLines={2}>
          {t(error as TranslationKey)}
        </Text>
      ) : null}

      {kind === 'weekly_52' && activeGoals.length === 0 ? null : (
        <ClayButton
          label={t('challengeStart')}
          onPress={() => submit()}
          disabled={saving || !workspaceId}
          loading={saving}
          fullWidth
        />
      )}

      <TouchableOpacity
        style={styles.customCta}
        onPress={openCustomForm}
        accessibilityRole="button"
        accessibilityLabel={t('challengeCustomCta')}
        activeOpacity={0.85}
      >
        <Ionicons name="create-outline" size={18} color={Colors.primary} />
        <View style={styles.customCtaText}>
          <Text style={styles.customCtaTitle} numberOfLines={1}>
            {t('challengeCustomCta')}
          </Text>
          <Text style={styles.customCtaDesc} numberOfLines={2}>
            {t('challengeCustomCtaDesc')}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
      </TouchableOpacity>
    </SwipeableModal>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.textDark,
    marginBottom: 12,
  },
  kindRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  kindChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceInset,
  },
  desc: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
    lineHeight: 17,
    marginBottom: 10,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  chip: {
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceInset,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  kindText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipTextActive: {
    color: Colors.textOnPrimary,
  },
  total: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.textDark,
    marginBottom: 4,
  },
  range: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
    marginBottom: 10,
  },
  needGoalBox: {
    gap: 10,
    paddingVertical: 6,
  },
  needGoal: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
    textAlign: 'center',
  },
  error: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.expense,
    marginBottom: 10,
  },
  inputBlock: {
    gap: 6,
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  inputWell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...Shadows.inset,
  },
  inputPrefix: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.textMuted,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textDark,
    padding: 0,
  },
  customCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.primarySoft,
    borderStyle: 'dashed',
  },
  customCtaText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  customCtaTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.primary,
  },
  customCtaDesc: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
    lineHeight: 15,
  },
});
