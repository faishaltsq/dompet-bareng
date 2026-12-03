import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import { Colors, Radius, Shadows } from '@/constants/theme';
import OtterMascot from '@/components/OtterMascot';
import { AnimatedProgressBar } from '@/components/Animated';
import { useLanguage } from '@/context/LanguageContext';
import { formatRupiah } from '@/lib/utils';
import { resolveGoalImageUrl } from '@/lib/goalImages';
import { computeGoalStatus, pickGoalOtter, type Goal, type GoalStatus } from '@/lib/goals';

export interface GoalListItemProps {
  goal: Goal;
  onPress: () => void;
  lastContributionDate?: string | null;
}

/**
 * Signed URLs live 5 minutes; anything older than this is refreshed when the
 * screen regains focus, so a long-idle tab does not show a dead image.
 */
const SIGNED_URL_FRESH_MS = 4 * 60 * 1000;

const STATUS_COPY: Record<GoalStatus, { key: 'goalsActive' | 'goalsAchieved' | 'goalsOverdue'; color: string; bg: string }> = {
  active: { key: 'goalsActive', color: Colors.savingsText, bg: Colors.savingsSoft },
  achieved: { key: 'goalsAchieved', color: Colors.income, bg: Colors.incomeSoft },
  overdue: { key: 'goalsOverdue', color: Colors.expense, bg: Colors.expenseSoft },
};

export default function GoalListItem({ goal, onPress, lastContributionDate = null }: GoalListItemProps) {
  const { t } = useLanguage();
  const focused = useIsFocused();
  const summary = computeGoalStatus(goal);
  const otter = pickGoalOtter(summary, lastContributionDate);
  const badge = STATUS_COPY[summary.status];

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const imagePath = goal.image_path;
  const imagePathRef = useRef(imagePath);
  imagePathRef.current = imagePath;
  // Timestamp of the last successful signing; used to re-sign on refocus.
  const signedAtRef = useRef(0);
  // Path the current signed URL belongs to, so a changed picture re-signs at once.
  const signedPathRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!imagePath) {
        signedAtRef.current = 0;
        if (!cancelled) setImageUrl(null);
        return;
      }
      try {
        const url = await resolveGoalImageUrl(imagePath);
        if (cancelled || imagePathRef.current !== imagePath) return;
        setImageUrl(url);
        signedAtRef.current = url ? Date.now() : 0;
      } catch {
        // A broken link falls back to the colour + icon tile; the list must still render.
        if (!cancelled && imagePathRef.current === imagePath) {
          setImageUrl(null);
          signedAtRef.current = 0;
        }
      }
    };

    // Resolve on first mount and whenever the picture changes.
    const stale = imagePath !== signedPathRef.current;
    signedPathRef.current = imagePath;
    if (stale || Date.now() - signedAtRef.current > SIGNED_URL_FRESH_MS) {
      void load();
    }

    return () => {
      cancelled = true;
    };
  }, [imagePath, focused]);

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={goal.title}
    >
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={styles.thumb} resizeMode="cover" />
      ) : (
        <View style={[styles.thumb, styles.thumbFallback, { backgroundColor: goal.color || Colors.primarySoft }]}>
          <Ionicons
            name={(goal.icon || 'flag-outline') as keyof typeof Ionicons.glyphMap}
            size={22}
            color={Colors.textOnPrimary}
          />
        </View>
      )}

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={1}>
            {goal.title}
          </Text>
          <View style={[styles.badge, { backgroundColor: badge.bg }]}>
            <Text style={[styles.badgeText, { color: badge.color }]}>{t(badge.key)}</Text>
          </View>
        </View>

        <AnimatedProgressBar
          progress={summary.percent}
          color={goal.color || Colors.primary}
          height={7}
        />

        <View style={styles.metaRow}>
          <Text style={styles.amount}>
            {formatRupiah(goal.current_amount)}
            <Text style={styles.amountTarget}> / {formatRupiah(goal.target_amount)}</Text>
          </Text>
          <Text style={styles.percent}>{summary.percent}%</Text>
        </View>
      </View>

      <OtterMascot variant={otter.variant} size="sm" animated={false} accessible={false} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: 12,
    ...Shadows.cardSm,
  },
  thumb: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
  },
  thumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    // A circle here (not the photo's rounded square) so the tile reads as a badge.
    borderRadius: 26,
    ...Shadows.blob,
  },
  body: {
    flex: 1,
    gap: 5,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textDark,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  amount: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '800',
    color: Colors.textDark,
  },
  amountTarget: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  percent: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.primary,
  },
});
