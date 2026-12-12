import React, { useMemo } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';

import { Colors, Radius, Shadows } from '@/constants/theme';
import { useLanguage } from '@/context/LanguageContext';
import { formatCurrencyInput, formatRupiah, parseCurrencyInput } from '@/lib/utils';
import {
  SET_ASIDE_PERCENTS,
  computeSetAside,
  groupGoals,
  resolveSetAsideAmount,
  type Goal,
  type SetAsideSelection,
} from '@/lib/goals';

/** What the income form remembers: the goal plus a percentage chip or a typed amount. */
export type SetAsideValue = ({ goalId: string } & SetAsideSelection) | null;

export interface SetAsidePickerProps {
  /** Parsed income amount; drives the preview and the disabled chips. */
  income: number;
  goals: Goal[];
  value: SetAsideValue;
  onChange: (value: SetAsideValue) => void;
}

/**
 * "Set aside" choice for an income: a percentage chip or a typed amount
 * ("Lainnya"), plus the goal it lands in. Only an active goal can receive money,
 * so an empty active group hides the whole section instead of offering a dead
 * end. The caller owns the state; this component only reports what the user picked.
 */
export default function SetAsidePicker({ income, goals, value, onChange }: SetAsidePickerProps) {
  const { t } = useLanguage();
  const activeGoals = useMemo(() => groupGoals(goals).active, [goals]);

  if (activeGoals.length === 0) return null;

  const selectedGoalId = value?.goalId ?? activeGoals[0].id;
  const selectedGoal = activeGoals.find(goal => goal.id === selectedGoalId) ?? activeGoals[0];
  const selectedAmount = resolveSetAsideAmount(income, value);
  const isCustom = value?.percent === 'custom';
  const customAmount = value?.percent === 'custom' ? value.customAmount : 0;
  // A typed amount that cannot move says so; an empty field just waits for input.
  const customInvalid = isCustom && customAmount > 0 && selectedAmount === 0;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('setAsideTitle')}</Text>

      <View style={styles.chipsWrap}>
        <TouchableOpacity
          style={[styles.chip, !value && styles.chipActive]}
          onPress={() => onChange(null)}
          accessibilityRole="button"
          accessibilityState={{ selected: !value }}
          accessibilityLabel={t('setAsideNone')}
        >
          <Text style={[styles.chipText, !value && styles.chipTextActive]}>
            {t('setAsideNone')}
          </Text>
        </TouchableOpacity>

        {SET_ASIDE_PERCENTS.map(percent => {
          const preview = computeSetAside(income, percent);
          const disabled = preview <= 0;
          const active = value?.percent === percent;
          return (
            <TouchableOpacity
              key={percent}
              style={[styles.chip, active && styles.chipActive, disabled && styles.chipDisabled]}
              onPress={() => onChange({ goalId: selectedGoalId, percent })}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled }}
              accessibilityLabel={`${percent}%`}
            >
              <Text
                style={[styles.chipText, active && styles.chipTextActive, disabled && styles.chipTextDisabled]}
              >
                {`${percent}%`}
              </Text>
            </TouchableOpacity>
          );
        })}

        <TouchableOpacity
          style={[styles.chip, isCustom && styles.chipActive]}
          onPress={() => onChange({ goalId: selectedGoalId, percent: 'custom', customAmount })}
          accessibilityRole="button"
          accessibilityState={{ selected: isCustom }}
          accessibilityLabel={t('setAsideOther')}
        >
          <Text style={[styles.chipText, isCustom && styles.chipTextActive]}>{t('setAsideOther')}</Text>
        </TouchableOpacity>
      </View>

      {value?.percent === 'custom' ? (
        <View style={styles.amountWell}>
          <Text style={styles.amountPrefix}>Rp</Text>
          <TextInput
            style={styles.amountInput}
            value={value.customAmount > 0 ? formatCurrencyInput(String(value.customAmount)) : ''}
            onChangeText={text => onChange({ ...value, customAmount: parseCurrencyInput(text) })}
            placeholder="0"
            placeholderTextColor={Colors.textMuted}
            keyboardType="number-pad"
            maxLength={16}
            autoFocus
            accessibilityLabel={t('setAsideCustomLabel')}
          />
        </View>
      ) : null}

      {value ? (
        <>
          <View style={styles.chipsWrap}>
            {activeGoals.map(goal => {
              const active = goal.id === selectedGoalId;
              return (
                <TouchableOpacity
                  key={goal.id}
                  style={[styles.goalChip, active && styles.goalChipActive]}
                  onPress={() => onChange({ ...value, goalId: goal.id })}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`goalChip-${goal.id}`}
                >
                  <Text
                    style={[styles.goalChipText, active && styles.goalChipTextActive]}
                    numberOfLines={1}
                  >
                    {goal.title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {customInvalid ? (
            <Text style={styles.invalid}>{t('setAsideCustomInvalid')}</Text>
          ) : selectedAmount > 0 ? (
            <Text style={styles.hint}>
              {t('setAsideHint')
                .replace('{amount}', formatRupiah(selectedAmount))
                .replace('{goal}', selectedGoal.title)}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 14,
    gap: 10,
    ...Shadows.cardSm,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceInset,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  chipActive: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primaryLight,
  },
  chipDisabled: {
    opacity: 0.4,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipTextActive: {
    color: Colors.primaryDark,
    fontWeight: '800',
  },
  chipTextDisabled: {
    color: Colors.textMuted,
  },
  goalChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySoft,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  goalChipActive: {
    borderColor: Colors.primary,
  },
  goalChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primaryDark,
  },
  goalChipTextActive: {
    fontWeight: '800',
  },
  hint: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.primaryDark,
  },
  invalid: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.expense,
  },
  amountWell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...Shadows.inset,
  },
  amountPrefix: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.textMuted,
  },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textDark,
    padding: 0,
  },
});
