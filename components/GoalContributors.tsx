import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';

import { Colors, Radius, Shadows } from '@/constants/theme';
import { useLanguage } from '@/context/LanguageContext';
import { formatRupiah } from '@/lib/utils';
import {
  localToday,
  summarizeContributorsByUser,
  topSaverThisMonth,
  type LedgerRow,
} from '@/lib/goals';

type MemberName = { display_name: string | null; email: string | null };

export interface GoalContributorsProps {
  rows: LedgerRow[];
  members: Record<string, MemberName>;
  color: string;
}

/**
 * A stacked bar stays legible when a workspace has more savers than opacity
 * steps: the steps cycle, and the exact share is always printed next to the name.
 */
const SEGMENT_OPACITIES = [1, 0.68, 0.46, 0.3];

function segmentOpacity(index: number): number {
  return SEGMENT_OPACITIES[index % SEGMENT_OPACITIES.length];
}

/**
 * Who put the money in this goal: one stacked bar segment per member plus the
 * exact total and share, and the month's top saver. Pure display — the caller
 * owns the ledger query and the members map.
 */
export default function GoalContributors({ rows, members, color }: GoalContributorsProps) {
  const { t } = useLanguage();
  const contributors = useMemo(() => summarizeContributorsByUser(rows), [rows]);
  const topSaver = useMemo(() => topSaverThisMonth(rows, localToday()), [rows]);

  // Nothing saved yet (or every saver withdrew it all): the card would be empty noise.
  if (contributors.length === 0) return null;

  const nameFor = (userId: string | null): string => {
    const member = userId ? members[userId] : undefined;
    return member?.display_name || member?.email || t('roleMember');
  };

  const barColor = color || Colors.primary;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('goalContributorsTitle')}</Text>

      <View style={styles.bar}>
        {contributors.map((entry, index) => (
          <View
            key={entry.userId ?? `anon-${index}`}
            style={[
              styles.segment,
              { flexGrow: Math.max(entry.share, 0.02), backgroundColor: barColor, opacity: segmentOpacity(index) },
            ]}
          />
        ))}
      </View>

      <View style={styles.list}>
        {contributors.map((entry, index) => (
          <View key={entry.userId ?? `anon-${index}`} style={styles.row}>
            <View
              style={[styles.dot, { backgroundColor: barColor, opacity: segmentOpacity(index) }]}
            />
            <Text style={styles.name} numberOfLines={1}>
              {nameFor(entry.userId)}
            </Text>
            <Text style={styles.amount}>{formatRupiah(entry.total)}</Text>
            <Text style={styles.share}>{`${Math.round(entry.share * 100)}%`}</Text>
          </View>
        ))}
      </View>

      {topSaver ? (
        <Text style={styles.topSaver}>
          🏆 {t('goalTopSaver').replace('{name}', nameFor(topSaver.userId))}
        </Text>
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
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.textDark,
  },
  bar: {
    flexDirection: 'row',
    height: 10,
    borderRadius: Radius.full,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceInset,
  },
  segment: {
    flexBasis: 0,
    height: '100%',
  },
  list: {
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  name: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
  },
  amount: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.textSecondary,
  },
  share: {
    minWidth: 36,
    fontSize: 12,
    fontWeight: '800',
    color: Colors.primaryDark,
    textAlign: 'right',
  },
  topSaver: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
});
