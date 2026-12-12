import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useWorkspace } from '@/context/WorkspaceContext';
import { useLanguage } from '@/context/LanguageContext';
import type { TranslationKey } from '@/context/LanguageContext';
import { Colors, CompactWidth, Radius, Shadows } from '@/constants/theme';
import KeyboardAwareScrollView from '@/components/KeyboardAwareScrollView';
import GoalDatePicker from '@/components/GoalDatePicker';
import ClayButton from '@/components/ClayButton';
import { useGoals } from '@/hooks/useGoals';
import { CHALLENGE_PERIODS, formatChallengeDate, type ChallengePeriod } from '@/lib/challenges';
import { CHALLENGE_TITLE_MAX, createChallenge } from '@/lib/challengesApi';
import {
  CHALLENGE_FORM_RULES,
  CHALLENGE_WINDOW_PRESETS,
  buildChallengeFormInitial,
  previewChallengeForm,
  resolveChallengeForm,
  shiftChallengeStart,
  windowEndForDays,
  type ChallengeFormRule,
  type ChallengeFormState,
} from '@/lib/challengeForm';
import { groupGoals, localToday } from '@/lib/goals';
import {
  EXPENSE_CATEGORIES,
  formatCurrencyInput,
  formatRupiah,
  getLocalizedCategory,
} from '@/lib/utils';

const RULE_COPY: Record<
  ChallengeFormRule,
  { title: TranslationKey; desc: TranslationKey; icon: keyof typeof Ionicons.glyphMap }
> = {
  save_regular: { title: 'challengeSaveRegularTitle', desc: 'challengeSaveRegularDesc', icon: 'repeat-outline' },
  no_spend: { title: 'challengeNoSpendTitle', desc: 'challengeNoSpendCustomDesc', icon: 'leaf-outline' },
  spend_cap: { title: 'challengeSpendCapTitle', desc: 'challengeSpendCapDesc', icon: 'speedometer-outline' },
};

const PERIOD_KEY: Record<ChallengePeriod, TranslationKey> = {
  day: 'challengePeriodDay',
  week: 'challengePeriodWeek',
  month: 'challengePeriodMonth',
};

const onlyDigits = (value: string) => value.replace(/[^0-9]/g, '');

/**
 * A challenge the user writes themselves: a name, one of three rules and the
 * numbers and dates that rule needs. Every rule checks against the same table
 * limits as the presets, through `resolveChallengeForm`, before anything is
 * written; the goals tab refetches on focus once this screen closes.
 */
export default function ChallengeFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useLanguage();
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id;
  const { goals } = useGoals(workspaceId);

  const activeGoals = useMemo(() => groupGoals(goals).active, [goals]);
  const activeGoalIds = useMemo(() => activeGoals.map(goal => goal.id), [activeGoals]);

  const today = localToday();
  const [state, setState] = useState<ChallengeFormState>(() => buildChallengeFormInitial(today));
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const patch = useCallback((changes: Partial<ChallengeFormState>) => {
    setState(prev => ({ ...prev, ...changes }));
    setErrorKey(null);
  }, []);

  // Same fallback as the preset sheet: a goal that stopped being active while the
  // form was open quietly hands over to the first active one.
  const selectedGoalId =
    state.goalId && activeGoalIds.includes(state.goalId) ? state.goalId : activeGoalIds[0] ?? null;

  const preview = previewChallengeForm(state);

  let summary: string | null = null;
  if (preview.rule === 'save_regular' && preview.amount > 0 && preview.times > 0) {
    summary = t('challengeSummarySave')
      .replace('{amount}', formatRupiah(preview.amount))
      .replace('{times}', String(preview.times))
      .replace('{total}', formatRupiah(preview.total))
      .replace('{date}', formatChallengeDate(preview.endDate, language));
  } else if (preview.rule === 'no_spend' && preview.targetDays > 0) {
    summary = t('challengeSummaryNoSpend')
      .replace('{n}', String(preview.targetDays))
      .replace('{days}', String(preview.windowDays));
  } else if (preview.rule === 'spend_cap' && preview.cap > 0) {
    summary = t('challengeSummaryCap')
      .replace('{amount}', formatRupiah(preview.cap))
      .replace('{days}', String(preview.windowDays))
      .replace('{daily}', formatRupiah(preview.dailyAllowance));
  }

  const handleSave = useCallback(async () => {
    if (saving || !workspaceId) return;

    const resolved = resolveChallengeForm(state, activeGoalIds);
    if (!resolved.ok) {
      setErrorKey(resolved.errorKey);
      return;
    }

    setSaving(true);
    setErrorKey(null);
    try {
      await createChallenge(workspaceId, resolved.input);
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setErrorKey(message.startsWith('challengeErr') ? message : 'alertSystemError');
      setSaving(false);
      return;
    }
    setSaving(false);
    router.back();
  }, [saving, workspaceId, state, activeGoalIds, router]);

  const renderChip = (
    key: string,
    label: string,
    active: boolean,
    onPress: () => void
  ) => (
    <TouchableOpacity
      key={key}
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  const categoryField = (
    <View style={styles.field}>
      <Text style={styles.label}>{t('challengeFieldCategory')}</Text>
      <View style={styles.chipsWrap}>
        {renderChip('all', t('challengeCategoryAll'), state.category == null, () => patch({ category: null }))}
        {EXPENSE_CATEGORIES.map(category =>
          renderChip(
            category,
            getLocalizedCategory(category, language),
            state.category === category,
            () => patch({ category })
          )
        )}
      </View>
    </View>
  );

  const startField = (
    <View style={styles.dateCol}>
      <Text style={styles.label}>{t('challengeFieldStart')}</Text>
      <TouchableOpacity
        style={styles.dateButton}
        onPress={() => setPicker('start')}
        accessibilityRole="button"
        accessibilityLabel={t('challengeFieldStart')}
      >
        <Ionicons name="calendar-outline" size={16} color={Colors.textMuted} />
        <Text style={styles.dateText} numberOfLines={1}>
          {formatChallengeDate(state.startDate, language)}
        </Text>
      </TouchableOpacity>
    </View>
  );

  const windowFields = (
    <View style={styles.field}>
      <View style={styles.dateRow}>
        {startField}
        <View style={styles.dateCol}>
          <Text style={styles.label}>{t('challengeFieldEnd')}</Text>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() => setPicker('end')}
            accessibilityRole="button"
            accessibilityLabel={t('challengeFieldEnd')}
          >
            <Ionicons name="flag-outline" size={16} color={Colors.textMuted} />
            <Text style={styles.dateText} numberOfLines={1}>
              {formatChallengeDate(state.endDate, language)}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.chipsWrap}>
        {CHALLENGE_WINDOW_PRESETS.map(days => {
          const end = windowEndForDays(state.startDate, days);
          return renderChip(
            String(days),
            t('challengeDaysChip').replace('{n}', String(days)),
            state.endDate === end,
            () => patch({ endDate: end })
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />

      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('cancel')}
        >
          <Ionicons name="close" size={20} color={Colors.textDark} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {t('challengeFormTitle')}
        </Text>
        <View style={styles.iconButtonPlaceholder} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <KeyboardAwareScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 24 },
          ]}
        >
          <View style={styles.field}>
            <Text style={styles.label}>{t('challengeFieldName')}</Text>
            <TextInput
              style={styles.input}
              value={state.title}
              onChangeText={value => patch({ title: value })}
              placeholder={t('challengeNamePlaceholder')}
              placeholderTextColor={Colors.textMuted}
              maxLength={CHALLENGE_TITLE_MAX}
              accessibilityLabel={t('challengeFieldName')}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>{t('challengeFieldRule')}</Text>
            <View style={styles.ruleList}>
              {CHALLENGE_FORM_RULES.map(rule => {
                const active = state.rule === rule;
                const ruleCopy = RULE_COPY[rule];
                return (
                  <TouchableOpacity
                    key={rule}
                    style={[styles.ruleCard, active && styles.ruleCardActive]}
                    onPress={() => patch({ rule })}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={t(ruleCopy.title)}
                    activeOpacity={0.85}
                  >
                    <View style={[styles.ruleIcon, active && styles.ruleIconActive]}>
                      <Ionicons
                        name={ruleCopy.icon}
                        size={18}
                        color={active ? Colors.textOnPrimary : Colors.primary}
                      />
                    </View>
                    <View style={styles.ruleText}>
                      <Text style={styles.ruleTitle} numberOfLines={1}>
                        {t(ruleCopy.title)}
                      </Text>
                      <Text style={styles.ruleDesc} numberOfLines={2}>
                        {t(ruleCopy.desc)}
                      </Text>
                    </View>
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={18}
                      color={active ? Colors.primary : Colors.textMuted}
                    />
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {state.rule === 'save_regular' ? (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>{t('challengeFieldAmountPerDeposit')}</Text>
                <View style={styles.amountWell}>
                  <Text style={styles.amountPrefix}>Rp</Text>
                  <TextInput
                    style={styles.amountInput}
                    value={state.saveAmount}
                    onChangeText={value => patch({ saveAmount: formatCurrencyInput(value) })}
                    placeholder="0"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={13}
                    accessibilityLabel={t('challengeFieldAmountPerDeposit')}
                  />
                </View>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t('challengeFieldEvery')}</Text>
                <View style={styles.chipsWrap}>
                  {CHALLENGE_PERIODS.map(period =>
                    renderChip(period, t(PERIOD_KEY[period]), state.period === period, () =>
                      patch({ period })
                    )
                  )}
                </View>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t('challengeFieldTimes')}</Text>
                <TextInput
                  style={styles.input}
                  value={state.saveTimes}
                  onChangeText={value => patch({ saveTimes: onlyDigits(value) })}
                  placeholder="30"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel={t('challengeFieldTimes')}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{t('challengeFieldGoal')}</Text>
                {activeGoals.length === 0 ? (
                  <View style={styles.needGoalBox}>
                    <Text style={styles.needGoal}>{t('challengeNeedGoal')}</Text>
                    <ClayButton
                      label={t('goalNew')}
                      onPress={() => router.push({ pathname: '/goal-form' })}
                      variant="secondary"
                      fullWidth
                    />
                  </View>
                ) : (
                  <View style={styles.chipsWrap}>
                    {activeGoals.map(goal =>
                      renderChip(goal.id, goal.title, selectedGoalId === goal.id, () =>
                        patch({ goalId: goal.id })
                      )
                    )}
                  </View>
                )}
              </View>

              <View style={styles.field}>
                <View style={styles.dateRow}>{startField}</View>
              </View>
            </>
          ) : state.rule === 'no_spend' ? (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>{t('challengeFieldTargetDays')}</Text>
                <TextInput
                  style={styles.input}
                  value={state.noSpendDays}
                  onChangeText={value => patch({ noSpendDays: onlyDigits(value) })}
                  placeholder="7"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel={t('challengeFieldTargetDays')}
                />
              </View>
              {categoryField}
              {windowFields}
            </>
          ) : (
            <>
              <View style={styles.field}>
                <Text style={styles.label}>{t('challengeFieldCap')}</Text>
                <View style={styles.amountWell}>
                  <Text style={styles.amountPrefix}>Rp</Text>
                  <TextInput
                    style={styles.amountInput}
                    value={state.capAmount}
                    onChangeText={value => patch({ capAmount: formatCurrencyInput(value) })}
                    placeholder="0"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={13}
                    accessibilityLabel={t('challengeFieldCap')}
                  />
                </View>
              </View>
              {categoryField}
              {windowFields}
            </>
          )}

          {summary ? (
            <View style={styles.summaryBox}>
              <Ionicons name="sparkles-outline" size={16} color={Colors.primaryDark} />
              <Text style={styles.summaryText}>{summary}</Text>
            </View>
          ) : null}

          {errorKey ? (
            <View style={styles.errorRow}>
              <Ionicons name="alert-circle-outline" size={16} color={Colors.expense} />
              <Text style={styles.errorText}>{t(errorKey as TranslationKey)}</Text>
            </View>
          ) : null}

          <ClayButton
            label={t('challengeStart')}
            onPress={() => void handleSave()}
            loading={saving}
            disabled={saving || !workspaceId}
            size="lg"
            fullWidth
            style={styles.saveButton}
          />
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>

      <GoalDatePicker
        visible={picker != null}
        value={picker === 'end' ? state.endDate : state.startDate}
        minDate={picker === 'end' ? state.startDate : today}
        onSelect={date => {
          if (picker === 'start') {
            setState(prev => shiftChallengeStart(prev, date));
            setErrorKey(null);
          } else {
            patch({ endDate: date });
          }
          setPicker(null);
        }}
        onClose={() => setPicker(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
    // A centred column on a wide web window; the cream around it is the navigator's own background.
    ...CompactWidth.form,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 10,
  },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
    color: Colors.textDark,
    textAlign: 'center',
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
  iconButtonPlaceholder: {
    width: 38,
    height: 38,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 16,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  input: {
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textDark,
    ...Shadows.inset,
  },
  ruleList: {
    gap: 8,
  },
  ruleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: 'transparent',
    ...Shadows.cardSm,
  },
  ruleCardActive: {
    borderColor: Colors.primary,
  },
  ruleIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primarySoft,
  },
  ruleIconActive: {
    backgroundColor: Colors.primary,
  },
  ruleText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  ruleTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textDark,
  },
  ruleDesc: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
    lineHeight: 15,
  },
  amountWell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    ...Shadows.inset,
  },
  amountPrefix: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.textMuted,
  },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 20,
    fontWeight: '800',
    color: Colors.textDark,
    padding: 0,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.surfaceInset,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  chipText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipTextActive: {
    color: Colors.textOnPrimary,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dateCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
    ...Shadows.cardSm,
  },
  dateText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
  },
  needGoalBox: {
    gap: 10,
    paddingVertical: 4,
  },
  needGoal: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  summaryBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  summaryText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primaryDark,
    lineHeight: 17,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.expenseSoft,
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Colors.expense,
  },
  saveButton: {
    marginTop: 4,
  },
});
