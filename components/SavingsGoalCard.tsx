import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, Shadows } from '@/constants/theme';
import { formatRupiah } from '@/lib/utils';
import { AnimatedProgressBar } from '@/components/Animated';
import OtterMascot from '@/components/OtterMascot';
import { useLanguage } from '@/context/LanguageContext';
import { computeGoalStatus, pickGoalOtter, type Goal } from '@/lib/goals';

export interface SavingsGoalCardProps {
  goals: Goal[];
  onAddGoal: () => void;
  onOpenGoal: (goal: Goal) => void;
  onContribute: (goal: Goal) => void;
  onSeeAll: () => void;
  /** Newest deposit per goal id ('YYYY-MM-DD' or ISO); a goal without one keeps the percent-only mood. */
  lastContributionByGoal?: Record<string, string>;
  /** Weekly saving streak; the header shows a compact chip only when it is alive. */
  streakWeeks?: number;
}

export default function SavingsGoalCard({
  goals,
  onAddGoal,
  onOpenGoal,
  onContribute,
  onSeeAll,
  lastContributionByGoal,
  streakWeeks,
}: SavingsGoalCardProps) {
  const { t } = useLanguage();

  // Achieved goals belong to the Goals tab; the home card is a nudge to keep going.
  // Ordering is the caller's (groupGoals: active by deadline, then overdue).
  const visibleGoals = (goals || []).filter((g) => !g.is_achieved);
  const isEmpty = visibleGoals.length === 0;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.headerTitleWrap}>
          <View style={styles.iconCircle}>
            <Ionicons name="flag-outline" size={16} color={Colors.primary} />
          </View>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {t('savingsTarget')}
          </Text>
          {!isEmpty && (
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>{visibleGoals.length}</Text>
            </View>
          )}
          {typeof streakWeeks === 'number' && streakWeeks > 0 && (
            <View style={styles.streakChip}>
              <Text style={styles.streakChipText} numberOfLines={1}>
                {`🔥 ${streakWeeks}`}
              </Text>
            </View>
          )}
        </View>

        <TouchableOpacity
          onPress={onAddGoal}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={t('goalNew')}
        >
          <Text style={styles.addText}>+ {t('goalNew')}</Text>
        </TouchableOpacity>
      </View>

      {isEmpty ? (
        <View style={styles.emptyBox}>
          <OtterMascot variant="welcome" size="sm" animated={false} accessible={false} />
          <Text style={styles.emptyText}>{t('goalEmptyCta')}</Text>
          <TouchableOpacity
            style={styles.emptyBtn}
            onPress={onAddGoal}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('goalNew')}
          >
            <Ionicons name="add" size={14} color={Colors.textOnPrimary} />
            <Text style={styles.emptyBtnText}>{t('goalNew')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.scrollList}
          >
            {visibleGoals.map(goal => {
              const summary = computeGoalStatus(goal);
              const otter = pickGoalOtter(summary, lastContributionByGoal?.[goal.id] ?? null);

              return (
                <TouchableOpacity
                  key={goal.id}
                  style={styles.goalItem}
                  onPress={() => onOpenGoal(goal)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={goal.title}
                >
                  <View style={styles.goalTop}>
                    <Text style={styles.goalTitle} numberOfLines={1}>
                      {goal.title}
                    </Text>
                    <OtterMascot
                      variant={otter.variant}
                      size="sm"
                      animated={false}
                      accessible={false}
                    />
                  </View>

                  <View style={styles.progressWrap}>
                    <AnimatedProgressBar
                      progress={summary.percent}
                      color={goal.color || Colors.primary}
                    />
                  </View>

                  <View style={styles.amountRow}>
                    <Text style={styles.currentAmount}>{formatRupiah(goal.current_amount)}</Text>
                    <Text style={styles.targetAmount}> / {formatRupiah(goal.target_amount)}</Text>
                    <Text style={styles.goalPercent}>{summary.percent}%</Text>
                  </View>

                  <TouchableOpacity
                    style={styles.contributeBtn}
                    onPress={() => onContribute(goal)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={t('goalDeposit')}
                  >
                    <Ionicons name="add" size={14} color="#FFFFFF" style={{ marginRight: 2 }} />
                    <Text style={styles.contributeBtnText}>{t('goalDeposit')}</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <TouchableOpacity
            style={styles.seeAllBtn}
            onPress={onSeeAll}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('goalSeeAll')}
          >
            <Text style={styles.seeAllText}>{t('goalSeeAll')}</Text>
            <Ionicons name="arrow-forward" size={13} color={Colors.primary} />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 16,
    marginBottom: 16,
    ...Shadows.card,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    minWidth: 0,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.blob,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textDark,
    flexShrink: 1,
  },
  countBadge: {
    backgroundColor: Colors.surfaceInset,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primary,
  },
  streakChip: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
    flexShrink: 0,
  },
  streakChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  addText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.primary,
  },
  emptyBox: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  emptyText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
    textAlign: 'center',
  },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.primary,
    borderRadius: Radius.full,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 2,
    ...Shadows.clayButton,
  },
  emptyBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textOnPrimary,
  },
  scrollList: {
    gap: 12,
    paddingRight: 8,
  },
  goalItem: {
    width: 220,
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.md,
    padding: 12,
    ...Shadows.inset,
  },
  goalTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    minHeight: 48,
  },
  goalTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
    flex: 1,
    marginRight: 6,
  },
  progressWrap: {
    marginVertical: 4,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginVertical: 8,
  },
  currentAmount: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.textDark,
  },
  targetAmount: {
    fontSize: 11,
    color: Colors.textMuted,
    flex: 1,
  },
  goalPercent: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.primary,
  },
  contributeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingVertical: 8,
    ...Shadows.clayButton,
  },
  contributeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 12,
    paddingVertical: 6,
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primary,
  },
});
