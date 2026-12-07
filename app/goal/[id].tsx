import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Image,
  ActivityIndicator,
  Alert,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';

import { useWorkspace } from '@/context/WorkspaceContext';
import { useLanguage } from '@/context/LanguageContext';
import { Colors, Radius, Shadows, Motion } from '@/constants/theme';
import OtterMascot from '@/components/OtterMascot';
import GoalOtterHero from '@/components/GoalOtterHero';
import ContributeSheet from '@/components/ContributeSheet';
import GoalCelebration from '@/components/GoalCelebration';
import GoalContributors from '@/components/GoalContributors';
import SwipeableModal from '@/components/SwipeableModal';
import { supabase } from '@/lib/supabase';
import {
  deleteContribution,
  deleteGoal,
  listContributionLedger,
  listContributions,
  type GoalContribution,
  type LedgerRow,
} from '@/lib/goalsApi';
import { resolveGoalImageUrl } from '@/lib/goalImages';
import { computeGoalStatus, localToday, type Goal } from '@/lib/goals';
import { useGoals } from '@/hooks/useGoals';
import { formatDateTime, formatRupiah } from '@/lib/utils';

/** Signed URLs live 5 minutes; re-sign after 4 so a long view never shows a dead image. */
const SIGNED_URL_FRESH_MS = 4 * 60 * 1000;

type MemberName = { display_name: string | null; email: string | null };

const showConfirm = (
  cancelLabel: string,
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void
) => {
  if (Platform.OS === 'web') {
    const text = [title, message].filter(Boolean).join('\n\n');
    const confirmed = typeof window !== 'undefined' ? window.confirm(text) : true;
    if (confirmed) onConfirm();
    return;
  }

  Alert.alert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
};

/**
 * Alert.alert is a no-op on react-native-web, so a failure there would be silent.
 * Same platform branch as app/modal.tsx.
 */
const showAlert = (title: string, message?: string) => {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert([title, message].filter(Boolean).join('\n\n'));
    return;
  }
  Alert.alert(title, message);
};

function formatDateRange(start: string, target: string | null, noDeadline: string): string {
  if (!target) return `${start} → ${noDeadline}`;
  return `${start} → ${target}`;
}

export default function GoalDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const isLargeScreen = width >= 768;
  const { id } = useLocalSearchParams<{ id: string }>();
  const goalId = Array.isArray(id) ? id[0] : id;
  const { t } = useLanguage();
  const { activeWorkspace, loadingWorkspaces } = useWorkspace();
  const {
    goals,
    lastContributionByGoal,
    loading: goalsLoading,
    refresh: refreshGoals,
  } = useGoals(activeWorkspace?.id);

  const goal = useMemo(() => goals.find(row => row.id === goalId) ?? null, [goals, goalId]);

  const [contributions, setContributions] = useState<GoalContribution[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [members, setMembers] = useState<Record<string, MemberName>>({});
  const [sheetVisible, setSheetVisible] = useState(false);
  const [celebrationGoal, setCelebrationGoal] = useState<Goal | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const signedAtRef = useRef(0);
  const signedPathRef = useRef<string | null>(null);
  const imagePath = goal?.image_path ?? null;

  const loadHistory = useCallback(async () => {
    if (!goalId) {
      setContributions([]);
      setLedger([]);
      setLoadingHistory(false);
      return;
    }
    // The page of 100 rows is for display; the ledger is the full source for the
    // per-member totals, so both are fetched side by side and either may fail
    // without hiding the other.
    const [historyRows, ledgerRows] = await Promise.all([
      listContributions(goalId).catch(() => [] as GoalContribution[]),
      listContributionLedger(goalId).catch(() => [] as LedgerRow[]),
    ]);
    setContributions(historyRows);
    setLedger(ledgerRows);
    setLoadingHistory(false);
  }, [goalId]);

  const loadMembers = useCallback(async () => {
    if (!activeWorkspace?.id) return;
    const { data, error } = await supabase
      .from('workspace_members')
      .select('user_id, profiles(display_name, email)')
      .eq('workspace_id', activeWorkspace.id);

    if (error || !data) return;

    const next: Record<string, MemberName> = {};
    for (const row of data as Array<Record<string, any>>) {
      next[String(row.user_id)] = {
        display_name: row.profiles?.display_name ?? null,
        email: row.profiles?.email ?? null,
      };
    }
    setMembers(next);
  }, [activeWorkspace?.id]);

  useFocusEffect(
    useCallback(() => {
      void refreshGoals();
      void loadHistory();
      void loadMembers();
    }, [refreshGoals, loadHistory, loadMembers])
  );

  // Goal pictures are private: sign the path again when it changes or the view regains focus.
  useFocusEffect(
    useCallback(() => {
      if (!imagePath) {
        setImageUrl(null);
        signedAtRef.current = 0;
        signedPathRef.current = null;
        return;
      }

      const stale = imagePath !== signedPathRef.current;
      signedPathRef.current = imagePath;
      if (!stale && Date.now() - signedAtRef.current <= SIGNED_URL_FRESH_MS) return;

      let cancelled = false;
      void (async () => {
        try {
          const url = await resolveGoalImageUrl(imagePath);
          if (cancelled) return;
          setImageUrl(url);
          signedAtRef.current = url ? Date.now() : 0;
        } catch {
          if (!cancelled) {
            setImageUrl(null);
            signedAtRef.current = 0;
          }
        }
      })();

      return () => {
        cancelled = true;
      };
    }, [imagePath])
  );

  const handleContributed = useCallback(
    (updated: Goal, crossedTarget: boolean) => {
      if (crossedTarget) setCelebrationGoal(updated);
      void refreshGoals();
      void loadHistory();
    },
    [refreshGoals, loadHistory]
  );

  const handleDeleteGoal = useCallback(() => {
    if (!goal || deleting) return;
    setMenuVisible(false);

    const run = async () => {
      setDeleting(true);
      try {
        await deleteGoal(goal);
        router.back();
      } catch {
        showAlert(t('alertFailed'), t('alertSystemError'));
        setDeleting(false);
      }
    };

    showConfirm(t('cancel'), goal.title, t('goalDeleteConfirm'), t('delete'), () => void run());
  }, [goal, deleting, router, t]);

  const handleDeleteContribution = useCallback(
    (contribution: GoalContribution) => {
      showConfirm(
        t('cancel'),
        formatRupiah(contribution.amount),
        t('goalDeleteContribution'),
        t('delete'),
        () => {
          void (async () => {
            try {
              await deleteContribution(contribution.id);
              await refreshGoals();
              await loadHistory();
            } catch {
              showAlert(t('alertFailed'), t('alertSystemError'));
            }
          })();
        }
      );
    },
    [refreshGoals, loadHistory, t]
  );

  if (!goal) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        {goalsLoading || loadingWorkspaces ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        ) : (
          <View style={styles.notFoundBox}>
            <OtterMascot variant="thinking" size="lg" />
            <Text style={styles.notFoundText}>{t('goalNotFound')}</Text>
            <TouchableOpacity style={styles.backFallback} onPress={() => router.back()}>
              <Text style={styles.backFallbackText}>{t('backAction')}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  }

  const goalSummary = computeGoalStatus(goal, localToday());
  const lastContributionDate = lastContributionByGoal[goal.id] ?? null;
  const heroColor = goal.color || Colors.primary;

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 8,
            paddingBottom: Math.max(insets.bottom, 16) + 96,
            maxWidth: isLargeScreen ? 880 : undefined,
            alignSelf: 'center',
            width: '100%',
          },
        ]}
      >
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.iconButton}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel={t('backAction')}
          >
            <Ionicons name="chevron-back" size={20} color={Colors.textDark} />
          </TouchableOpacity>

          <Text style={styles.topBarTitle} numberOfLines={1}>
            {goal.title}
          </Text>

          <TouchableOpacity
            style={styles.iconButton}
            onPress={() => setMenuVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={t('goalEdit')}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={Colors.textDark} />
          </TouchableOpacity>
        </View>

        <Animated.View
          entering={reducedMotion ? FadeIn.duration(Motion.duration.fast) : FadeInDown.duration(Motion.duration.emphasis)}
          style={[styles.heroImageWrap, { backgroundColor: heroColor }]}
        >
          {imageUrl ? (
            <Image source={{ uri: imageUrl }} style={styles.heroImage} resizeMode="cover" />
          ) : (
            <View style={styles.heroFallback}>
              <Ionicons
                name={(goal.icon || 'flag-outline') as keyof typeof Ionicons.glyphMap}
                size={44}
                color={Colors.textOnPrimary}
              />
            </View>
          )}
        </Animated.View>

        <GoalOtterHero goal={goal} lastContributionDate={lastContributionDate} size="lg" />

        <View style={styles.infoCard}>
          <View style={styles.infoRow}>
            <Ionicons name="calendar-outline" size={16} color={Colors.textMuted} />
            <Text style={styles.infoText}>
              {formatDateRange(goal.start_date, goal.target_date, t('goalNoDeadline'))}
            </Text>
          </View>

          {goal.description ? <Text style={styles.description}>{goal.description}</Text> : null}

          {goalSummary.perMonthNeeded != null && goalSummary.status === 'active' ? (
            <View style={styles.perMonthPill}>
              <Ionicons name="trending-up-outline" size={14} color={Colors.primaryDark} />
              <Text style={styles.perMonthText}>
                {t('goalPerMonth').replace('{amount}', formatRupiah(goalSummary.perMonthNeeded))}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          {/* One entry point: the sheet itself carries the Setor/Tarik toggle, so two
              buttons that open the same sheet in the same state would be a lie. */}
          <TouchableOpacity
            style={[styles.actionButton, styles.actionPrimary]}
            onPress={() => setSheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={`${t('goalDeposit')} / ${t('goalWithdraw')}`}
          >
            <Ionicons name="swap-vertical-outline" size={18} color={Colors.textOnPrimary} />
            <Text style={styles.actionPrimaryText}>
              {t('goalDeposit')} / {t('goalWithdraw')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* One member saving alone needs no ranking; the card appears with the second member. */}
        {Object.keys(members).length >= 2 ? (
          <GoalContributors rows={ledger} members={members} color={heroColor} />
        ) : null}

        <View style={styles.historyHeader}>
          <Text style={styles.historyTitle}>{t('goalHistory')}</Text>
          <Text style={styles.historyCount}>{contributions.length}</Text>
        </View>

        {loadingHistory ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        ) : contributions.length === 0 ? (
          <Text style={styles.emptyHistory}>{t('goalOtterFresh')}</Text>
        ) : (
          <View style={styles.historyList}>
            {contributions.map(contribution => {
              const member = contribution.user_id ? members[contribution.user_id] : undefined;
              const name = member?.display_name || member?.email || t('roleMember');
              const isDeposit = contribution.kind === 'deposit';

              return (
                <TouchableOpacity
                  key={contribution.id}
                  style={styles.historyRow}
                  onLongPress={() => handleDeleteContribution(contribution)}
                  delayLongPress={400}
                  accessibilityRole="button"
                  accessibilityLabel={`${name} ${formatRupiah(contribution.amount)}`}
                >
                  <View
                    style={[
                      styles.historyIcon,
                      { backgroundColor: isDeposit ? Colors.incomeSoft : Colors.expenseSoft },
                    ]}
                  >
                    <Ionicons
                      name={isDeposit ? 'arrow-down' : 'arrow-up'}
                      size={15}
                      color={isDeposit ? Colors.income : Colors.expense}
                    />
                  </View>

                  <View style={styles.historyBody}>
                    <Text style={styles.historyName} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={styles.historyMeta} numberOfLines={1}>
                      {formatDateTime(contribution.created_at)}
                      {contribution.note ? ` · ${contribution.note}` : ''}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.historyAmount,
                      { color: isDeposit ? Colors.income : Colors.expense },
                    ]}
                  >
                    {isDeposit ? '+' : '−'}
                    {formatRupiah(contribution.amount)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <ContributeSheet
        visible={sheetVisible}
        goal={goal}
        onClose={() => setSheetVisible(false)}
        onDone={handleContributed}
      />

      <GoalCelebration
        visible={celebrationGoal != null}
        goal={celebrationGoal ?? goal}
        onClose={() => setCelebrationGoal(null)}
      />

      <SwipeableModal visible={menuVisible} onClose={() => setMenuVisible(false)}>
        <View style={styles.menu}>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => {
              setMenuVisible(false);
              router.push({ pathname: '/goal-form', params: { id: goal.id } });
            }}
            accessibilityRole="button"
          >
            <Ionicons name="create-outline" size={18} color={Colors.primaryDark} />
            <Text style={styles.menuItemText}>{t('goalEdit')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuItem}
            disabled={deleting}
            onPress={handleDeleteGoal}
            accessibilityRole="button"
          >
            <Ionicons name="trash-outline" size={18} color={Colors.expense} />
            <Text style={[styles.menuItemText, { color: Colors.expense }]}>{t('delete')}</Text>
          </TouchableOpacity>
        </View>
      </SwipeableModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 12,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  topBarTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: Colors.textDark,
    textAlign: 'center',
  },
  heroImageWrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    ...Shadows.card,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 14,
    gap: 8,
    ...Shadows.card,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  description: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.textMuted,
  },
  perMonthPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  perMonthText: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: Radius.lg,
  },
  actionPrimary: {
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  actionPrimaryText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textOnPrimary,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  historyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.textDark,
  },
  historyCount: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textMuted,
  },
  historyList: {
    gap: 8,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: 10,
    ...Shadows.cardSm,
  },
  historyIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyBody: {
    flex: 1,
    gap: 2,
  },
  historyName: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
  },
  historyMeta: {
    fontSize: 11,
    color: Colors.textMuted,
  },
  historyAmount: {
    fontSize: 12,
    fontWeight: '800',
  },
  emptyHistory: {
    fontSize: 12,
    color: Colors.textMuted,
    paddingVertical: 8,
  },
  loadingBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  notFoundBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 24,
  },
  notFoundText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  backFallback: {
    marginTop: 6,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: Radius.full,
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  backFallbackText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textOnPrimary,
  },
  menu: {
    gap: 6,
    paddingBottom: 12,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textDark,
  },
});
