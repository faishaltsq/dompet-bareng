import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Radius, Shadows } from '@/constants/theme';
import OtterMascot, { type OtterVariant } from '@/components/OtterMascot';
import { AnimatedProgressBar } from '@/components/Animated';
import { useLanguage, type TranslationKey } from '@/context/LanguageContext';
import {
  challengeTitleKey,
  formatChallengeDate,
  type Challenge,
  type ChallengePeriod,
  type NoSpendDayState,
  type NoSpendProgress,
  type SaveRegularProgress,
  type SpendCapProgress,
  type Weekly52Progress,
} from '@/lib/challenges';
import { localToday, type Goal } from '@/lib/goals';
import { formatRupiah, getLocalizedCategory } from '@/lib/utils';

export interface ChallengeCardProps {
  challenge: Challenge;
  /** Goal behind a weekly_52 or save_regular challenge; its title is the card subtitle. */
  goal?: Goal;
  weekly52?: Weekly52Progress;
  noSpend?: NoSpendProgress;
  saveRegular?: SaveRegularProgress;
  spendCap?: SpendCapProgress;
  onDeposit?: (goal: Goal, amount: number) => void;
  /** The caller confirms and calls `endChallenge`; the card never decides alone. */
  onEnd: () => void;
}

const CHALLENGE_WEEKS = 52;

/** Past a month the no-spend calendar would outgrow the card; a bar says the same. */
const NO_SPEND_GRID_MAX_DAYS = 31;

/** From this share of a spending cap the bar turns amber. */
const CAP_WARNING_RATIO = 0.8;

const PERIOD_LABEL_KEY: Record<ChallengePeriod, TranslationKey> = {
  day: 'challengePeriodDay',
  week: 'challengePeriodWeek',
  month: 'challengePeriodMonth',
};

const DAY_STYLE: Record<NoSpendDayState, object> = {
  clean: { backgroundColor: Colors.income },
  spent: { backgroundColor: Colors.textMuted },
  today: { borderWidth: 1.5, borderColor: Colors.primary },
  future: { borderWidth: 1, borderColor: Colors.surfaceInset },
};

function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / whole) * 100)));
}

/**
 * One challenge, drawn by kind: the 52-week ladder and regular saving count
 * periods and offer the next deposit, no-spend draws the calendar (a bar past a
 * month) and a spending cap draws how much of it is used. Every money string is
 * single-line and shrinkable, so a long rupiah amount can never push the card
 * wider than the screen.
 */
export default function ChallengeCard({
  challenge,
  goal,
  weekly52,
  noSpend,
  saveRegular,
  spendCap,
  onDeposit,
  onEnd,
}: ChallengeCardProps) {
  const { t, language } = useLanguage();
  const { kind } = challenge;

  const status =
    kind === 'weekly_52'
      ? weekly52?.status
      : kind === 'no_spend'
        ? noSpend?.status
        : kind === 'save_regular'
          ? saveRegular?.status
          : spendCap?.status;

  const capNearLimit = Boolean(spendCap) && (spendCap?.usedRatio ?? 0) >= CAP_WARNING_RATIO;

  const otterVariant: OtterVariant =
    status === 'done'
      ? 'rich'
      : status === 'failed'
        ? 'crying'
        : status === 'behind'
          ? 'reminder'
          : status === 'upcoming'
            ? 'sleeping'
            : capNearLimit
              ? 'panic'
              : 'happy';

  const title = challenge.title ?? t(challengeTitleKey(kind));
  const categoryLabel = challenge.category
    ? getLocalizedCategory(challenge.category, language)
    : t('challengeCategoryAll');
  // Savings name their goal; spending rules name what they watch. The no-spend
  // preset watches everything and has always gone without a subtitle.
  const subtitle =
    kind === 'weekly_52' || kind === 'save_regular'
      ? goal?.title ?? null
      : kind === 'spend_cap' || challenge.title || challenge.category
        ? categoryLabel
        : null;

  const canEnd = challenge.ended_at == null && challenge.end_date >= localToday();
  const dateRange = `${formatChallengeDate(challenge.start_date, language)} – ${formatChallengeDate(
    challenge.end_date,
    language
  )}`;
  const startsOn = t('challengeStartsOn').replace(
    '{date}',
    formatChallengeDate(challenge.start_date, language)
  );

  // The next deposit: the catch-up when behind, otherwise this period's amount,
  // never more than what is left of a regular-saving run.
  let depositAmount = 0;
  if (kind === 'weekly_52' && weekly52 && weekly52.status !== 'done') {
    depositAmount = weekly52.amountToCatchUp > 0 ? weekly52.amountToCatchUp : weekly52.amountThisWeek;
  } else if (
    kind === 'save_regular' &&
    saveRegular &&
    (saveRegular.status === 'on_track' || saveRegular.status === 'behind')
  ) {
    const next = saveRegular.amountToCatchUp > 0 ? saveRegular.amountToCatchUp : saveRegular.amountPerPeriod;
    depositAmount = Math.min(next, Math.max(0, saveRegular.grandTotal - saveRegular.savedSoFar));
  }
  const depositLabel = t('challengeDepositWeek').replace('{amount}', formatRupiah(depositAmount));
  const showDeposit = depositAmount > 0 && Boolean(goal) && Boolean(onDeposit);

  let body: React.ReactNode = (
    <Text style={styles.mutedRange} numberOfLines={1}>
      {dateRange}
    </Text>
  );

  if (kind === 'weekly_52' && weekly52) {
    body = (
      <>
        <View style={styles.progressWrap}>
          <AnimatedProgressBar
            progress={percent(weekly52.completedWeeks, CHALLENGE_WEEKS)}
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
      </>
    );
  } else if (kind === 'save_regular' && saveRegular) {
    const periodLabel = t(PERIOD_LABEL_KEY[challenge.period ?? 'day']);
    body = (
      <>
        <View style={styles.progressWrap}>
          <AnimatedProgressBar
            progress={percent(saveRegular.completedPeriods, saveRegular.totalPeriods)}
            color={Colors.primary}
            height={8}
          />
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.weekLabel} numberOfLines={1}>
            {saveRegular.status === 'upcoming'
              ? startsOn
              : t('challengePeriodProgress')
                  .replace('{label}', periodLabel)
                  .replace('{n}', String(saveRegular.periodNumber))
                  .replace('{total}', String(saveRegular.totalPeriods))}
          </Text>
          <Text style={styles.metaValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {t('challengeSavedOf')
              .replace('{saved}', formatRupiah(saveRegular.savedSoFar))
              .replace('{total}', formatRupiah(saveRegular.grandTotal))}
          </Text>
        </View>
      </>
    );
  } else if (kind === 'spend_cap' && spendCap) {
    const barColor =
      spendCap.status === 'failed' ? Colors.expense : capNearLimit ? Colors.warning : Colors.primary;
    body = (
      <>
        <View style={styles.progressWrap}>
          <AnimatedProgressBar
            progress={percent(spendCap.spent, spendCap.cap)}
            color={barColor}
            height={8}
          />
        </View>
        <Text style={styles.progressText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
          {t('challengeSpentOf')
            .replace('{spent}', formatRupiah(spendCap.spent))
            .replace('{cap}', formatRupiah(spendCap.cap))}
        </Text>
        {spendCap.status === 'failed' ? (
          <Text style={styles.failed} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {t('challengeCapOver').replace('{amount}', formatRupiah(spendCap.spent - spendCap.cap))}
          </Text>
        ) : spendCap.status === 'upcoming' ? (
          <Text style={styles.mutedRange} numberOfLines={1}>
            {startsOn}
          </Text>
        ) : spendCap.status === 'on_track' ? (
          <Text style={styles.metaLine} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {t('challengeCapLeft')
              .replace('{amount}', formatRupiah(spendCap.remaining))
              .replace('{daily}', formatRupiah(spendCap.dailyAllowance))}
          </Text>
        ) : null}
      </>
    );
  } else if (kind === 'no_spend' && noSpend) {
    body = (
      <>
        <Text style={styles.progressText} numberOfLines={1}>
          {t('challengeNoSpendProgress')
            .replace('{n}', String(noSpend.cleanDays))
            .replace('{target}', String(noSpend.target))}
        </Text>
        {noSpend.days.length > NO_SPEND_GRID_MAX_DAYS ? (
          <View style={styles.progressWrap}>
            <AnimatedProgressBar
              progress={percent(noSpend.cleanDays, noSpend.target)}
              color={Colors.income}
              height={8}
            />
          </View>
        ) : (
          <View style={styles.daysGrid}>
            {noSpend.days.map(day => (
              <View key={day.date} testID={`no-spend-${day.state}`} style={[styles.dayCell, DAY_STYLE[day.state]]} />
            ))}
          </View>
        )}
        {noSpend.status === 'upcoming' ? (
          <Text style={styles.mutedRange} numberOfLines={1}>
            {startsOn}
          </Text>
        ) : null}
      </>
    );
  }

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

      {body}

      {status === 'done' ? (
        <Text style={styles.done} numberOfLines={2}>
          {t('challengeDone')}
        </Text>
      ) : status === 'failed' ? (
        <Text style={styles.failed} numberOfLines={2}>
          {t('challengeFailed')}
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
  metaValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '800',
    color: Colors.primary,
  },
  metaLine: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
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
