import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeIn, useReducedMotion } from 'react-native-reanimated';

import { useWorkspace } from '@/context/WorkspaceContext';
import { useLanguage } from '@/context/LanguageContext';
import { Colors, Radius, Shadows, Motion } from '@/constants/theme';
import OtterMascot, { type OtterVariant } from '@/components/OtterMascot';
import EmptyState from '@/components/EmptyState';
import GoalListItem from '@/components/GoalListItem';
import { useGoals } from '@/hooks/useGoals';
import { computeEnvelopeBalance } from '@/lib/envelopeAccounting';
import { groupGoals, type Goal, type GoalStatus } from '@/lib/goals';
import { formatRupiah } from '@/lib/utils';

const SEGMENTS: GoalStatus[] = ['active', 'achieved', 'overdue'];

const SEGMENT_LABELS: Record<GoalStatus, 'goalsActive' | 'goalsAchieved' | 'goalsOverdue'> = {
  active: 'goalsActive',
  achieved: 'goalsAchieved',
  overdue: 'goalsOverdue',
};

const EMPTY_LABELS: Record<GoalStatus, 'goalEmptyActive' | 'goalEmptyAchieved' | 'goalEmptyOverdue'> = {
  active: 'goalEmptyActive',
  achieved: 'goalEmptyAchieved',
  overdue: 'goalEmptyOverdue',
};

const EMPTY_OTTER: Record<GoalStatus, OtterVariant> = {
  active: 'welcome',
  achieved: 'thinking',
  overdue: 'happy',
};

export default function GoalsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;
  const { t } = useLanguage();
  const { activeWorkspace, summary, loadingWorkspaces } = useWorkspace();

  const { goals, lastContributionByGoal, loading, error, refresh } = useGoals(activeWorkspace?.id);
  const [segment, setSegment] = useState<GoalStatus>('active');
  const [refreshing, setRefreshing] = useState(false);

  // Coming back from the form or the detail screen must show the new numbers.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  const grouped = useMemo(() => groupGoals(goals), [goals]);

  const envelope = useMemo(
    () => computeEnvelopeBalance(summary.income, summary.expense, goals),
    [summary.income, summary.expense, goals]
  );

  const rows = grouped[segment];

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const openGoal = useCallback(
    (goal: Goal) => {
      router.push({ pathname: '/goal/[id]', params: { id: goal.id } });
    },
    [router]
  );

  const openForm = useCallback(() => {
    router.push({ pathname: '/goal-form' });
  }, [router]);

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
      <View style={styles.headerTopRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>{t('tabGoals')}</Text>
          {activeWorkspace && (
            <View style={styles.wsBadge}>
              <Text style={styles.wsBadgeText} numberOfLines={1}>
                {activeWorkspace.name}
              </Text>
            </View>
          )}
        </View>
        <OtterMascot variant="happy" size="sm" animated={false} accessible={false} />
      </View>

      <View style={styles.lockedCard}>
        <View style={styles.lockedRow}>
          <View style={styles.lockedIcon}>
            <Ionicons name="lock-closed-outline" size={18} color={Colors.primaryDark} />
          </View>
          <View style={styles.lockedTextWrap}>
            <Text style={styles.lockedLabel}>{t('lockedInGoals')}</Text>
            <Text style={styles.lockedAmount}>{formatRupiah(envelope.reservedInGoals)}</Text>
          </View>
          <View style={styles.lockedRight}>
            <Text style={styles.lockedLabel}>{t('readyToSpend')}</Text>
            <Text
              style={[
                styles.lockedFree,
                envelope.isOverallocated && { color: Colors.expense },
              ]}
            >
              {formatRupiah(envelope.freeToSpend)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.segment}>
        {SEGMENTS.map(option => {
          const active = segment === option;
          return (
            <TouchableOpacity
              key={option}
              style={[styles.segmentItem, active && styles.segmentItemActive]}
              onPress={() => setSegment(option)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t(SEGMENT_LABELS[option])}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {t(SEGMENT_LABELS[option])}
              </Text>
              <View style={[styles.segmentCount, active && styles.segmentCountActive]}>
                <Text style={[styles.segmentCountText, active && styles.segmentCountTextActive]}>
                  {grouped[option].length}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />

      <FlatList
        data={rows}
        keyExtractor={goal => goal.id}
        ListHeaderComponent={header}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 96 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
        renderItem={({ item, index }) => (
          <Animated.View
            entering={
              reducedMotion
                ? FadeIn.duration(Motion.duration.fast)
                : FadeInDown.duration(Motion.duration.normal).delay(Math.min(index, 6) * Motion.stagger.short)
            }
            style={styles.itemWrap}
          >
            <GoalListItem
              goal={item}
              onPress={() => openGoal(item)}
              lastContributionDate={lastContributionByGoal[item.id] ?? null}
            />
          </Animated.View>
        )}
        ListEmptyComponent={
          loading || loadingWorkspaces ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={Colors.primary} />
            </View>
          ) : (
            <EmptyState
              mascot={EMPTY_OTTER[segment]}
              title={t(EMPTY_LABELS[segment])}
              actionLabel={segment === 'active' ? t('goalNew') : undefined}
              onAction={segment === 'active' ? openForm : undefined}
            />
          )
        }
      />

      {error ? (
        <View style={styles.errorBar}>
          <Ionicons name="alert-circle-outline" size={16} color={Colors.expense} />
          <Text style={styles.errorText} numberOfLines={2}>
            {error}
          </Text>
        </View>
      ) : null}

      <TouchableOpacity
        style={[
          styles.fab,
          { bottom: Math.max(insets.bottom, 16) + (isLargeScreen ? 16 : 84) },
        ]}
        onPress={openForm}
        accessibilityRole="button"
        accessibilityLabel={t('goalNew')}
      >
        <Ionicons name="add" size={22} color={Colors.textOnPrimary} />
        <Text style={styles.fabText}>{t('goalNew')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  listContent: {
    paddingHorizontal: 16,
    gap: 10,
  },
  header: {
    paddingBottom: 12,
    gap: 12,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTitleWrap: {
    flex: 1,
    gap: 4,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: Colors.textDark,
    letterSpacing: -0.4,
  },
  wsBadge: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.surface,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
    ...Shadows.cardSm,
  },
  wsBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  lockedCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 14,
    ...Shadows.card,
  },
  lockedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  lockedIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primarySoft,
    ...Shadows.blob,
  },
  lockedTextWrap: {
    flex: 1,
    gap: 1,
  },
  lockedRight: {
    alignItems: 'flex-end',
    gap: 1,
  },
  lockedLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  lockedAmount: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.textDark,
  },
  lockedFree: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.income,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: Colors.cardAlt,
    borderRadius: Radius.full,
    padding: 4,
    ...Shadows.inset,
  },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: Radius.full,
  },
  segmentItemActive: {
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.primary,
  },
  segmentCount: {
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceInset,
    alignItems: 'center',
  },
  segmentCountActive: {
    backgroundColor: Colors.primarySoft,
  },
  segmentCountText: {
    fontSize: 10,
    fontWeight: '800',
    color: Colors.textMuted,
  },
  segmentCountTextActive: {
    color: Colors.primaryDark,
  },
  itemWrap: {
    marginTop: 2,
  },
  loadingBox: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  errorBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.expenseSoft,
    ...Shadows.cardSm,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.expense,
  },
  fab: {
    position: 'absolute',
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: Radius.full,
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  fabText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textOnPrimary,
  },
});
