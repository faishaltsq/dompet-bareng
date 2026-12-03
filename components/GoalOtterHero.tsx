import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, Radius, Shadows } from '@/constants/theme';
import OtterMascot from '@/components/OtterMascot';
import { AnimatedProgressBar } from '@/components/Animated';
import { useLanguage } from '@/context/LanguageContext';
import { formatRupiah } from '@/lib/utils';
import { computeGoalStatus, pickGoalOtter, type Goal } from '@/lib/goals';

export interface GoalOtterHeroProps {
  goal: Goal;
  lastContributionDate: string | null;
  size?: 'md' | 'lg';
}

/**
 * Otter + speech bubble + progress for one goal.
 *
 * The per-month line is only meaningful while the goal still has a deadline ahead:
 * after the target date passes (or the goal is reached) "Rp X/bulan lagi" is noise,
 * so it drops out for `overdue` and `achieved`.
 */
export default function GoalOtterHero({ goal, lastContributionDate, size = 'md' }: GoalOtterHeroProps) {
  const { t } = useLanguage();
  const summary = computeGoalStatus(goal);
  const otter = pickGoalOtter(summary, lastContributionDate);

  // goalOtterBehind carries {amount}; without a computable per-month figure the
  // on-track line is the honest one.
  const speechKey =
    otter.speechKey === 'goalOtterBehind' && summary.perMonthNeeded == null
      ? 'goalOtterOnTrack'
      : otter.speechKey;
  const speech = t(speechKey).replace('{amount}', formatRupiah(summary.perMonthNeeded ?? 0));

  const showPerMonth = summary.status === 'active' && summary.perMonthNeeded != null;
  const barColor = goal.color || Colors.primary;

  return (
    <View style={styles.container}>
      <View style={styles.otterRow}>
        <OtterMascot
          variant={otter.variant}
          size={size}
          speech={speech}
          speechPosition="right"
        />
      </View>

      <View style={styles.stats}>
        <View style={styles.amountRow}>
          <Text style={styles.current}>{formatRupiah(goal.current_amount)}</Text>
          <Text style={styles.target}> / {formatRupiah(goal.target_amount)}</Text>
        </View>

        <View style={styles.progressWrap}>
          <AnimatedProgressBar progress={summary.percent} color={barColor} height={10} />
        </View>

        <View style={styles.metaRow}>
          <Text style={[styles.percent, { color: barColor }]}>{summary.percent}%</Text>
          {showPerMonth && (
            <Text style={styles.perMonth}>
              {t('goalPerMonth').replace('{amount}', formatRupiah(summary.perMonthNeeded as number))}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 16,
    ...Shadows.card,
  },
  otterRow: {
    alignItems: 'flex-start',
  },
  stats: {
    gap: 6,
  },
  amountRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
  },
  current: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textDark,
  },
  target: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  progressWrap: {
    marginVertical: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  percent: {
    fontSize: 13,
    fontWeight: '800',
  },
  perMonth: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
    textAlign: 'right',
  },
});
