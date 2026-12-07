import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Radius, Shadows } from '@/constants/theme';
import OtterMascot from '@/components/OtterMascot';
import { AnimatedProgressBar } from '@/components/Animated';
import { useLanguage } from '@/context/LanguageContext';
import type {
  Challenge,
  NoSpendDayState,
  NoSpendProgress,
  Weekly52Progress,
} from '@/lib/challenges';
import { localToday, type Goal } from '@/lib/goals';
import { formatRupiah } from '@/lib/utils';

export interface ChallengeCardProps {
  challenge: Challenge;
  /** Goal behind a weekly_52 challenge; its title is the card subtitle. */
  goal?: Goal;
  weekly52?: Weekly52Progress;
  noSpend?: NoSpendProgress;
  onDeposit?: (goal: Goal, amount: number) => void;
  /** The caller confirms and calls `endChallenge`; the card never decides alone. */
  onEnd: () => void;
}

const CHALLENGE_WEEKS = 52;

const DAY_STYLE: Record<NoSpendDayState, object> = {
  clean: { backgroundColor: Colors.income },
  spent: { backgroundColor: Colors.textMuted },
  today: { borderWidth: 1.5, borderColor: Colors.primary },
  future: { borderWidth: 1, borderColor: Colors.surfaceInset },
};

/**
 * One challenge: the 52-week variant counts weeks and offers the next deposit,
 * the no-spend variant draws the calendar. Every money string is single-line and
 * shrinkable, so a long rupiah amount can never push the card wider than the screen.
 */
export default function ChallengeCard({
  challenge,
  goal,
  weekly52,
  noSpend,
  onDeposit,
  onEnd,
}: ChallengeCardProps) {
  const { t } = useLanguage();
  const isWeekly = challenge.kind === 'weekly_52';
  const status = isWeekly ? weekly52?.status : noSpend?.status;

  const otterVariant =
    status === 'done'
      ? 'rich'
      : status === 'failed'
        ? 'crying'
        : status === 'behind'
          ? 'reminder'
          : 'happy';

  const title = isWeekly ? t('challengeWeekly52Title') : t('challengeNoSpendTitle');
  const subtitle = isWeekly ? goal?.title ?? null : null;
  const canEnd = challenge.ended_at == null && challenge.end_date >= localToday();
  const dateRange = `${challenge.start_date} – ${challenge.end_date}`;

  const depositAmount = weekly52
    ? weekly52.amountToCatchUp > 0
      ? weekly52.amountToCatchUp
      : weekly52.amountThisWeek
    : 0;
  const depositLabel = t('challengeDepositWeek').replace('{amount}', formatRupiah(depositAmount));
  const showDeposit = Boolean(weekly52) && weekly52?.status !== 'done' && Boolean(goal) && Boolean(onDeposit);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <OtterMascot variant={otterVariant} size="sm" animated={false} accessible={false} />
      </View>

      {isWeekly ? (
        weekly52 ? (
          <>
            <View style={styles.progressWrap}>
              <AnimatedProgressBar
                progress={Math.round((weekly52.completedWeeks / CHALLENGE_WEEKS) * 100)}
                color={Colors.primary}
                height={8}
              />
            </View>

            <View style={styles.metaRow}>
              <Text style={styles.weekLabel} numberOfLines={1}>
                {t('challengeWeekLabel').replace('{n}', String(weekly52.weekNumber))}
              </Text>
              <Text style={styles.weeksDone} numberOfLines={1}>
                {weekly52.completedWeeks}/{CHALLENGE_WEEKS}
              </Text>
            </View>

            {weekly52.status === 'done' ? (
              <Text style={styles.done} numberOfLines={2}>
                {t('challengeDone')}
              </Text>
            ) : showDeposit && goal && onDeposit ? (
              <TouchableOpacity
                style={styles.depositBtn}
                onPress={() => onDeposit(goal, depositAmount)}
                accessibilityRole="button"
                accessibilityLabel={depositLabel}
                activeOpacity={0.85}
              >
                <Ionicons name="add" size={14} color={Colors.textOnPrimary} />
                <Text
                  style={styles.depositText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {depositLabel}
                </Text>
              </TouchableOpacity>
            ) : null}
          </>
        ) : (
          <Text style={styles.mutedRange} numberOfLines={1}>
            {dateRange}
          </Text>
        )
      ) : noSpend ? (
        <>
          <Text style={styles.progressText} numberOfLines={1}>
            {t('challengeNoSpendProgress')
              .replace('{n}', String(noSpend.cleanDays))
              .replace('{target}', String(noSpend.target))}
          </Text>

          <View style={styles.daysGrid}>
            {noSpend.days.map(day => (
              <View key={day.date} testID={`no-spend-${day.state}`} style={[styles.dayCell, DAY_STYLE[day.state]]} />
            ))}
          </View>

          {noSpend.status === 'done' ? (
            <Text style={styles.done} numberOfLines={2}>
              {t('challengeDone')}
            </Text>
          ) : noSpend.status === 'failed' ? (
            <Text style={styles.failed} numberOfLines={2}>
              {t('challengeFailed')}
            </Text>
          ) : null}
        </>
      ) : (
        <Text style={styles.mutedRange} numberOfLines={1}>
          {dateRange}
        </Text>
      )}

      {canEnd ? (
        <TouchableOpacity
          style={styles.stopBtn}
          onPress={onEnd}
          accessibilityRole="button"
          accessibilityLabel={t('challengeEnd')}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="close-circle-outline" size={13} color={Colors.textMuted} />
          <Text style={styles.stopText} numberOfLines={1}>
            {t('challengeEnd')}
          </Text>
        </TouchableOpacity>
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
    ...Shadows.card,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.textDark,
  },
  subtitle: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  progressWrap: {
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  weekLabel: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  weeksDone: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.primary,
  },
  depositBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  depositText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '800',
    color: Colors.textOnPrimary,
  },
  progressText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textDark,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  dayCell: {
    width: 16,
    height: 16,
    borderRadius: 5,
  },
  done: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.income,
  },
  failed: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.expense,
  },
  mutedRange: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingVertical: 2,
  },
  stopText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textMuted,
  },
});
