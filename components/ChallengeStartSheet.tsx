import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';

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
import { WEEKLY_52_TOTAL_UNITS, type ChallengeKind } from '@/lib/challenges';
import { daysBetween, groupGoals, localToday, type Goal } from '@/lib/goals';
import { formatRupiah } from '@/lib/utils';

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

/**
 * Starting a challenge: pick a kind, then either a goal + unit (52 weeks) or a
 * day target (no-spend). Nothing is written until `validateChallengeInput`
 * accepts the payload, so a stale goal can never reach the table's checks.
 */
export default function ChallengeStartSheet({
  visible,
  goals,
  onClose,
  onCreated,
}: ChallengeStartSheetProps) {
  const { t } = useLanguage();
  const router = useRouter();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  const activeGoals = useMemo(() => groupGoals(goals).active, [goals]);

  const [kind, setKind] = useState<ChallengeKind>('weekly_52');
  const [goalId, setGoalId] = useState<string | null>(null);
  const [unit, setUnit] = useState<number>(UNIT_OPTIONS[0]);
  const [target, setTarget] = useState<number>(DEFAULT_TARGET);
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
    setTarget(DEFAULT_TARGET);
    setSaving(false);
    setError(null);
  }, [visible]);

  const selectedGoalId =
    goalId && activeGoals.some(goal => goal.id === goalId) ? goalId : activeGoals[0]?.id ?? null;

  const today = localToday();
  const weeklyStart = today;
  const weeklyEnd = shiftDays(today, WEEKLY_52_SPAN_DAYS);
  const noSpendEnd = noSpendEndDate(today, target);

  const submit = async () => {
    if (saving || !workspaceId) return;

    const input: ChallengeInput =
      kind === 'weekly_52'
        ? {
            kind: 'weekly_52',
            goal_id: selectedGoalId,
            unit_amount: unit,
            target_count: null,
            start_date: weeklyStart,
            end_date: weeklyEnd,
          }
        : {
            kind: 'no_spend',
            goal_id: null,
            unit_amount: null,
            target_count: target,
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
                const active = unit === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setUnit(option);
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
            </View>

            <Text
              style={styles.total}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
            >
              {t('challengeTotal52').replace(
                '{amount}',
                formatRupiah(unit * WEEKLY_52_TOTAL_UNITS)
              )}
            </Text>
          </>
        )
      ) : (
        <>
          <Text style={styles.desc}>{t('challengeNoSpendDesc')}</Text>

          <View style={styles.chipsWrap}>
            {NO_SPEND_TARGETS.map(option => {
              const active = target === option;
              return (
                <TouchableOpacity
                  key={option}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => {
                    setTarget(option);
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
          </View>
        </>
      )}

      <Text style={styles.range} numberOfLines={1}>
        {kind === 'weekly_52' ? `${weeklyStart} – ${weeklyEnd}` : `${today} – ${noSpendEnd}`}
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
});
