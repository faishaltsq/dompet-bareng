import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

import { Colors, Radius, Shadows } from '@/constants/theme';
import OtterMascot from '@/components/OtterMascot';
import { useLanguage } from '@/context/LanguageContext';
import { pickStreakOtter, type SavingStreak } from '@/lib/challenges';

export interface SavingStreakCardProps {
  streak: SavingStreak;
}

/**
 * Weekly saving streak: the otter reacts to the state, the count is the hero,
 * and the last eight weeks are dots so a broken run is visible at a glance.
 * Pure display — the streak itself is computed from the deposit ledger.
 */
export default function SavingStreakCard({ streak }: SavingStreakCardProps) {
  const { t } = useLanguage();
  const otter = pickStreakOtter(streak);

  return (
    <View style={styles.card}>
      <OtterMascot
        variant={otter.variant}
        size="sm"
        speech={t(otter.speechKey)}
        speechPosition="right"
        animated={false}
        accessible={false}
        style={styles.otter}
      />

      <Text
        style={styles.count}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        accessibilityRole="header"
      >
        {t('streakWeeks').replace('{n}', String(streak.current))}
      </Text>

      <View style={styles.dotsRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {streak.lastWeeks.map((filled, index) => (
          <View
            key={index}
            testID="streak-week-dot"
            style={[styles.dot, filled ? styles.dotFilled : styles.dotEmpty]}
          />
        ))}
      </View>

      <Text style={styles.best} numberOfLines={1}>
        {t('streakBest').replace('{n}', String(streak.best))}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 14,
    gap: 8,
    ...Shadows.card,
  },
  otter: {
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    minWidth: 0,
  },
  count: {
    fontSize: 22,
    fontWeight: '900',
    color: Colors.textDark,
    letterSpacing: -0.4,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: Radius.full,
  },
  dotFilled: {
    backgroundColor: Colors.primary,
  },
  dotEmpty: {
    backgroundColor: Colors.surfaceInset,
  },
  best: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
});
