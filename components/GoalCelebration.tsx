import React, { useEffect } from 'react';
import { Modal, View, Text, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  useReducedMotion,
  Easing,
} from 'react-native-reanimated';
import { Colors, Radius, Shadows } from '@/constants/theme';
import OtterMascot from '@/components/OtterMascot';
import ClayButton from '@/components/ClayButton';
import { useLanguage } from '@/context/LanguageContext';
import { formatRupiah } from '@/lib/utils';
import type { Goal } from '@/lib/goals';

export interface GoalCelebrationProps {
  visible: boolean;
  goal: Goal;
  onClose: () => void;
}

/** Each piece falls once; the whole burst is over well inside 1.5 s. */
const CONFETTI_DURATION = 900;
const CONFETTI_STAGGER = 60;
const CONFETTI_PIECES = Array.from({ length: 8 }, (_, index) => index);

const CONFETTI_COLORS = [
  Colors.savings,
  Colors.incomeBright,
  Colors.accentBlue,
  Colors.accentPurple,
  Colors.accentTeal,
  Colors.primaryLight,
  Colors.expenseBright,
  Colors.primary,
];

/** Stable pseudo-random spread so pieces never flicker between renders. */
const SPREAD = [-120, -78, -40, -12, 18, 46, 84, 118];

function ConfettiPiece({ index }: { index: number }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(
      index * CONFETTI_STAGGER,
      withTiming(1, { duration: CONFETTI_DURATION, easing: Easing.out(Easing.quad) })
    );
  }, [index, progress]);

  const drift = SPREAD[index % SPREAD.length];
  const size = 8 + (index % 3) * 3;

  const pieceStyle = useAnimatedStyle(() => ({
    opacity: progress.value < 0.85 ? 1 : (1 - progress.value) / 0.15,
    transform: [
      { translateY: -30 + progress.value * 260 },
      { translateX: drift * progress.value },
      { rotate: `${progress.value * (360 + index * 45)}deg` },
    ],
  }));

  return (
    <Animated.View
      style={[
        styles.confetti,
        {
          width: size,
          height: size * 1.6,
          backgroundColor: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
          left: `${18 + index * 9}%`,
        },
        pieceStyle,
      ]}
    />
  );
}

/**
 * Shown right after a deposit crosses the target. One-shot confetti only: no
 * `withRepeat`, so nothing keeps the UI thread busy once the burst is over.
 */
export default function GoalCelebration({ visible, goal, onClose }: GoalCelebrationProps) {
  const { t } = useLanguage();
  const shouldReduceMotion = useReducedMotion();

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        {!shouldReduceMotion && (
          <View style={styles.confettiField} pointerEvents="none">
            {CONFETTI_PIECES.map(index => (
              <ConfettiPiece key={index} index={index} />
            ))}
          </View>
        )}

        <View style={styles.card}>
          <OtterMascot variant="rich" size="xl" speech={t('goalOtterAchieved')} />

          <Text style={styles.title} numberOfLines={2}>
            {goal.title}
          </Text>

          <Text style={styles.amount}>
            {formatRupiah(goal.current_amount)}
            <Text style={styles.amountTarget}> / {formatRupiah(goal.target_amount)}</Text>
          </Text>

          <ClayButton
            label={t('goalCelebrateCta')}
            onPress={onClose}
            variant="primary"
            size="lg"
            fullWidth
            style={styles.cta}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(63, 29, 18, 0.32)',
    padding: 24,
  },
  confettiField: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  confetti: {
    position: 'absolute',
    top: 0,
    borderRadius: Radius.xs / 2,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.background,
    borderRadius: Radius.xl,
    paddingHorizontal: 24,
    paddingVertical: 28,
    ...Shadows.card,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textDark,
    textAlign: 'center',
    marginTop: 4,
  },
  amount: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.income,
  },
  amountTarget: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  cta: {
    marginTop: 8,
  },
});
