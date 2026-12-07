import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, Shadows } from '@/constants/theme';
import SwipeableModal from '@/components/SwipeableModal';
import ClayButton from '@/components/ClayButton';
import { useLanguage } from '@/context/LanguageContext';
import type { TranslationKey } from '@/context/LanguageContext';
import { formatRupiah, formatCurrencyInput, parseCurrencyInput } from '@/lib/utils';
import { addContribution } from '@/lib/goalsApi';
import type { Goal } from '@/lib/goals';

export interface ContributeSheetProps {
  visible: boolean;
  goal: Goal;
  onClose: () => void;
  onDone: (updated: Goal, crossedTarget: boolean) => void;
  /** Prefill for a deposit the user was already asked for (e.g. the weekly challenge). */
  initialAmount?: number;
}

type ContributionKind = 'deposit' | 'withdraw';

const QUICK_AMOUNTS = [50_000, 100_000, 500_000, 1_000_000];

/** i18n keys travel as Error.message from the data layer. */
const I18N_ERROR_PREFIX = 'goalErr';

export default function ContributeSheet({ visible, goal, onClose, onDone, initialAmount }: ContributeSheetProps) {
  const { t } = useLanguage();
  const [kind, setKind] = useState<ContributionKind>('deposit');
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A reopened sheet always starts from a clean slate (and a fresh goal balance),
  // except for an amount the caller already asked for.
  useEffect(() => {
    if (!visible) return;
    setKind('deposit');
    setAmountText(initialAmount && initialAmount > 0 ? formatCurrencyInput(String(initialAmount)) : '');
    setNote('');
    setSubmitting(false);
    setError(null);
  }, [visible, goal.id, initialAmount]);

  const amount = parseCurrencyInput(amountText);

  const exceedsBalance = kind === 'withdraw' && amount > goal.current_amount;
  const disabled = submitting || amount <= 0 || exceedsBalance;

  const balanceHint = useMemo(
    () =>
      kind === 'withdraw'
        ? `${t('goalWithdraw')}: ${formatRupiah(goal.current_amount)}`
        : formatRupiah(Math.max(0, goal.target_amount - goal.current_amount)),
    [kind, goal.current_amount, goal.target_amount, t]
  );

  const submit = async () => {
    if (disabled) return;
    setSubmitting(true);
    setError(null);

    try {
      const updated = await addContribution(goal.id, amount, kind, note.trim() || undefined);
      const crossedTarget = !goal.is_achieved && updated.is_achieved;
      onDone(updated, crossedTarget);
      onClose();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setError(message.startsWith(I18N_ERROR_PREFIX) ? t(message as TranslationKey) : t('alertSystemError'));
      setSubmitting(false);
    }
  };

  return (
    <SwipeableModal visible={visible} onClose={onClose} scrollable maxHeight={560}>
      <Text style={styles.title}>{goal.title}</Text>

      <View style={styles.segment}>
        {(['deposit', 'withdraw'] as ContributionKind[]).map(option => {
          const active = kind === option;
          return (
            <TouchableOpacity
              key={option}
              style={[styles.segmentItem, active && styles.segmentItemActive]}
              onPress={() => {
                setKind(option);
                setError(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t(option === 'deposit' ? 'goalDeposit' : 'goalWithdraw')}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {t(option === 'deposit' ? 'goalDeposit' : 'goalWithdraw')}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.amountWell}>
        <Text style={styles.amountPrefix}>Rp</Text>
        <TextInput
          style={styles.amountInput}
          value={amountText}
          onChangeText={value => {
            setAmountText(formatCurrencyInput(value));
            setError(null);
          }}
          placeholder="0"
          placeholderTextColor={Colors.textMuted}
          keyboardType="number-pad"
          accessibilityLabel={t('goalDeposit')}
        />
      </View>

      <Text style={styles.balanceHint}>{balanceHint}</Text>

      <View style={styles.quickRow}>
        {QUICK_AMOUNTS.map(quick => (
          <TouchableOpacity
            key={quick}
            style={styles.quickChip}
            onPress={() => {
              setAmountText(formatCurrencyInput(String(quick)));
              setError(null);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.quickChipText}>
              {quick >= 1_000_000 ? `${quick / 1_000_000}jt` : `${quick / 1000}rb`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.noteWell}>
        <Ionicons name="create-outline" size={16} color={Colors.textMuted} />
        <TextInput
          style={styles.noteInput}
          value={note}
          onChangeText={setNote}
          placeholder={t('goalNotePlaceholder')}
          placeholderTextColor={Colors.textMuted}
          maxLength={120}
        />
      </View>

      {error && (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle-outline" size={16} color={Colors.expense} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <ClayButton
        label={t(kind === 'deposit' ? 'goalDeposit' : 'goalWithdraw')}
        onPress={() => void submit()}
        disabled={disabled}
        loading={submitting}
        fullWidth
        style={styles.submit}
      />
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
  segment: {
    flexDirection: 'row',
    backgroundColor: Colors.cardAlt,
    borderRadius: Radius.full,
    padding: 4,
    marginBottom: 14,
    ...Shadows.inset,
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: Radius.full,
  },
  segmentItemActive: {
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.primary,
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
    fontSize: 15,
    fontWeight: '800',
    color: Colors.textMuted,
  },
  amountInput: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
    color: Colors.textDark,
    padding: 0,
  },
  balanceHint: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
    marginTop: 6,
    marginBottom: 10,
    textAlign: 'right',
  },
  quickRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  quickChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  quickChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primary,
  },
  noteWell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 14,
    ...Shadows.inset,
  },
  noteInput: {
    flex: 1,
    fontSize: 13,
    color: Colors.textDark,
    padding: 0,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.expenseSoft,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.expense,
  },
  submit: {
    marginTop: 2,
  },
});
