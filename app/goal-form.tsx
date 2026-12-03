import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Image,
  KeyboardAvoidingView,
  Platform,
  Switch,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';

import { useWorkspace } from '@/context/WorkspaceContext';
import { useLanguage } from '@/context/LanguageContext';
import type { TranslationKey } from '@/context/LanguageContext';
import { Colors, Radius, Shadows } from '@/constants/theme';
import KeyboardAwareScrollView from '@/components/KeyboardAwareScrollView';
import GoalDatePicker from '@/components/GoalDatePicker';
import GoalOtterHero from '@/components/GoalOtterHero';
import ClayButton from '@/components/ClayButton';
import { useGoals } from '@/hooks/useGoals';
import { inspectReceiptImage, type ReceiptImage } from '@/lib/transactionInput.cjs';
import {
  buildGoalFormInitial,
  computeGoalStatus,
  durationPresetToDate,
  GOAL_COLOR_SWATCHES,
  localToday,
  type Goal,
  type GoalFormState,
} from '@/lib/goals';
import { createGoal, updateGoal, validateGoalInput } from '@/lib/goalsApi';
import { resolveGoalImageUrl, uploadGoalImage } from '@/lib/goalImages';
import { formatCurrencyInput, formatRupiah, parseCurrencyInput } from '@/lib/utils';

const DURATION_PRESETS: Array<3 | 6 | 12> = [3, 6, 12];

const showAlert = (title: string, message?: string) => {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert([title, message].filter(Boolean).join('\n\n'));
    return;
  }
  Alert.alert(title, message);
};

async function getBase64FromUri(uri: string): Promise<string | null> {
  if (uri.startsWith('data:')) {
    const comma = uri.indexOf(',');
    return comma >= 0 ? uri.slice(comma + 1) : null;
  }
  if (Platform.OS === 'web' && typeof fetch !== 'undefined') {
    try {
      const response = await fetch(uri);
      const blob = await response.blob();
      return await new Promise<string | null>(resolve => {
        const reader = new FileReader();
        reader.onload = () => {
          const str = reader.result as string;
          const comma = str.indexOf(',');
          resolve(comma >= 0 ? str.slice(comma + 1) : str);
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * A form-only preview goal. Nothing here is persisted: the hero only needs the
 * field shape to compute the percentage and the per-month figure while typing.
 */
function buildPreviewGoal(state: GoalFormState, existing: Goal | undefined): Goal {
  const now = new Date().toISOString();
  return {
    id: existing?.id ?? 'preview',
    workspace_id: existing?.workspace_id ?? '',
    created_by: existing?.created_by ?? null,
    title: state.title || ' ',
    description: state.description || null,
    target_amount: parseCurrencyInput(state.targetAmount),
    current_amount: existing?.current_amount ?? 0,
    start_date: state.startDate,
    target_date: state.targetDate,
    icon: state.icon,
    color: state.color,
    image_path: state.imagePath,
    is_achieved: existing?.is_achieved ?? false,
    achieved_at: existing?.achieved_at ?? null,
    created_at: existing?.created_at ?? now,
    updated_at: existing?.updated_at ?? now,
  };
}

export default function GoalFormScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string }>();
  const goalId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { t } = useLanguage();
  const { activeWorkspace, loadingWorkspaces } = useWorkspace();
  const { goals, loading: goalsLoading } = useGoals(activeWorkspace?.id);

  const existing = useMemo(() => goals.find(row => row.id === goalId), [goals, goalId]);
  // A deep link to a goal that no longer exists must not silently turn into
  // "create new" — and on a cold start the workspace id is briefly undefined, so
  // "no goal found yet" only means missing once both loaders have settled.
  const missingGoal = Boolean(goalId) && !goalsLoading && !loadingWorkspaces && !existing;

  const [state, setState] = useState<GoalFormState>(() => buildGoalFormInitial(undefined, localToday()));
  const [hydrated, setHydrated] = useState(false);
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  // Which field the shared picker writes: the start date has no minimum, the
  // target date cannot be earlier than the start date.
  const [datePickerTarget, setDatePickerTarget] = useState<'start' | 'target'>('target');
  const [pickedImage, setPickedImage] = useState<ReceiptImage | null>(null);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const scrollRef = useRef<any>(null);

  // Editing: fill the form once the goal has loaded, never clobbering later typing.
  useEffect(() => {
    if (hydrated || !goalId) return;
    if (!existing) return;
    setState(buildGoalFormInitial(existing, localToday()));
    setHydrated(true);
  }, [existing, goalId, hydrated]);

  useEffect(() => {
    if (!existing?.image_path) {
      setExistingImageUrl(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const url = await resolveGoalImageUrl(existing.image_path);
        if (!cancelled) setExistingImageUrl(url);
      } catch {
        if (!cancelled) setExistingImageUrl(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [existing?.image_path]);

  const patch = useCallback((changes: Partial<GoalFormState>) => {
    setState(prev => ({ ...prev, ...changes }));
    setErrorKey(null);
  }, []);

  const handlePickImage = useCallback(async () => {
    if (Platform.OS !== 'web') {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showAlert(t('alertPermissionRequired'), t('alertGalleryPermission'));
        return;
      }
    }

    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.7,
        base64: true,
      });
    } catch (failure) {
      showAlert(t('alertFailed'), failure instanceof Error ? failure.message : '');
      return;
    }

    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    const base64 = asset.base64 || (asset.uri ? await getBase64FromUri(asset.uri) : null);
    if (!base64) {
      showAlert(t('alertFailed'), t('goalImageFailed'));
      return;
    }

    let inspected: ReceiptImage;
    try {
      inspected = inspectReceiptImage(base64);
    } catch (failure) {
      showAlert(t('alertFailed'), failure instanceof Error ? failure.message : '');
      return;
    }

    setPickedImage(inspected);
    setPickedUri(asset.uri);
  }, [t]);

  const previewGoal = useMemo(() => buildPreviewGoal(state, existing), [state, existing]);
  const previewSummary = useMemo(() => computeGoalStatus(previewGoal), [previewGoal]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    if (!activeWorkspace?.id) return;

    const targetAmount = parseCurrencyInput(state.targetAmount);
    const input = {
      title: state.title.trim(),
      description: state.description.trim() || null,
      target_amount: targetAmount,
      start_date: state.startDate,
      target_date: state.targetDate,
      color: state.color,
      icon: state.icon,
    };

    const validation = validateGoalInput(input);
    if (!validation.ok) {
      setErrorKey(validation.errorKey);
      return;
    }

    setSaving(true);
    setErrorKey(null);

    let saved: Goal;
    try {
      saved = existing
        ? await updateGoal(existing.id, input)
        : await createGoal(activeWorkspace.id, input);
    } catch (failure) {
      setErrorKey(failure instanceof Error && failure.message.startsWith('goalErr') ? failure.message : 'alertSystemError');
      setSaving(false);
      return;
    }

    // The goal exists at this point: a failed upload must not undo it.
    if (pickedImage) {
      try {
        const path = await uploadGoalImage(pickedImage, activeWorkspace.id, saved.id);
        saved = await updateGoal(saved.id, { image_path: path });
      } catch {
        showAlert(t('goalImageFailed'));
      }
    }

    setSaving(false);
    router.replace({ pathname: '/goal/[id]', params: { id: saved.id } });
  }, [saving, activeWorkspace?.id, state, existing, pickedImage, router, t]);

  const openDatePicker = useCallback((target: 'start' | 'target') => {
    setDatePickerTarget(target);
    setDatePickerVisible(true);
  }, []);

  const previewImageUri = pickedUri ?? existingImageUrl;

  // Edit deep link: the goal list is still in flight, so Save would create a
  // duplicate instead of updating. Show a spinner until it settles.
  if (goalId && (goalsLoading || loadingWorkspaces)) {
    return (
      <View style={[styles.root, styles.centered]}>
        <StatusBar style="dark" />
        <ActivityIndicator color={Colors.primary} />
      </View>
    );
  }

  if (missingGoal) {
    return (
      <View style={[styles.root, styles.centered]}>
        <StatusBar style="dark" />
        <Ionicons name="search-outline" size={40} color={Colors.textMuted} />
        <Text style={styles.notFoundText}>{t('goalNotFound')}</Text>
        <ClayButton label={t('backAction')} onPress={() => router.back()} />
      </View>
    );
  }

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
        <Text style={styles.headerTitle}>{existing ? t('goalEdit') : t('goalNew')}</Text>
        <View style={styles.iconButtonPlaceholder} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <KeyboardAwareScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 24 },
          ]}
        >
          <View style={styles.previewCard}>
            <GoalOtterHero goal={previewGoal} lastContributionDate={null} />
          </View>

          {previewSummary.status === 'active' && previewSummary.perMonthNeeded != null ? (
            <Text style={styles.previewHint}>
              {t('goalPerMonth').replace('{amount}', formatRupiah(previewSummary.perMonthNeeded))}
            </Text>
          ) : null}

          <TouchableOpacity
            style={[styles.imagePicker, previewImageUri ? styles.imagePickerFilled : null]}
            onPress={() => void handlePickImage()}
            accessibilityRole="button"
            accessibilityLabel={t('goalPickImage')}
          >
            {previewImageUri ? (
              <Image source={{ uri: previewImageUri }} style={styles.imagePreview} resizeMode="cover" />
            ) : (
              <View style={[styles.imageFallback, { backgroundColor: state.color }]}>
                <Ionicons name="image-outline" size={26} color={Colors.textOnPrimary} />
              </View>
            )}
            <View style={styles.imagePickerLabel}>
              <Ionicons name="camera-outline" size={16} color={Colors.primaryDark} />
              <Text style={styles.imagePickerText}>{t('goalPickImage')}</Text>
            </View>
          </TouchableOpacity>

          <View style={styles.field}>
            <Text style={styles.label}>{t('goalFieldTitle')}</Text>
            <TextInput
              style={styles.input}
              value={state.title}
              onChangeText={value => patch({ title: value })}
              placeholder={t('goalFieldTitle')}
              placeholderTextColor={Colors.textMuted}
              maxLength={60}
              accessibilityLabel={t('goalFieldTitle')}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>{t('goalFieldDescription')}</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline]}
              value={state.description}
              onChangeText={value => patch({ description: value })}
              placeholder={t('goalDescriptionPlaceholder')}
              placeholderTextColor={Colors.textMuted}
              multiline
              maxLength={200}
              accessibilityLabel={t('goalFieldDescription')}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>{t('goalFieldAmount')}</Text>
            <View style={styles.amountWell}>
              <Text style={styles.amountPrefix}>Rp</Text>
              <TextInput
                style={styles.amountInput}
                value={state.targetAmount}
                onChangeText={value => patch({ targetAmount: formatCurrencyInput(value) })}
                placeholder="0"
                placeholderTextColor={Colors.textMuted}
                keyboardType="number-pad"
                accessibilityLabel={t('goalFieldAmount')}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>{t('goalStartDate')}</Text>
            <TouchableOpacity
              style={styles.dateButton}
              onPress={() => openDatePicker('start')}
              accessibilityRole="button"
              accessibilityLabel={t('goalStartDate')}
            >
              <Ionicons name="calendar-outline" size={16} color={Colors.textMuted} />
              <Text style={styles.dateText}>{state.startDate}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.field}>
            <View style={styles.toggleRow}>
              <Text style={styles.label}>{t('goalTargetDate')}</Text>
              <View style={styles.toggleWrap}>
                <Text style={styles.toggleLabel}>{t('goalNoDeadline')}</Text>
                <Switch
                  value={state.targetDate == null}
                  onValueChange={noDeadline =>
                    patch({ targetDate: noDeadline ? null : durationPresetToDate(state.startDate, 3) })
                  }
                  trackColor={{ false: Colors.borderDark, true: Colors.primary }}
                  thumbColor={Colors.surface}
                  accessibilityLabel={t('goalNoDeadline')}
                />
              </View>
            </View>

            {state.targetDate != null ? (
              <>
                <TouchableOpacity
                  style={styles.dateButton}
                  onPress={() => openDatePicker('target')}
                  accessibilityRole="button"
                  accessibilityLabel={t('goalTargetDate')}
                >
                  <Ionicons name="flag-outline" size={16} color={Colors.textMuted} />
                  <Text style={styles.dateText}>{state.targetDate}</Text>
                </TouchableOpacity>

                <View style={styles.presetRow}>
                  {DURATION_PRESETS.map(months => (
                    <TouchableOpacity
                      key={months}
                      style={styles.presetChip}
                      onPress={() =>
                        patch({ targetDate: durationPresetToDate(state.startDate, months) })
                      }
                      accessibilityRole="button"
                      accessibilityLabel={t('goalMonthsChip').replace('{n}', String(months))}
                    >
                      <Text style={styles.presetChipText}>
                        {t('goalMonthsChip').replace('{n}', String(months))}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : null}
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>{t('goalFieldColor')}</Text>
            <View style={styles.swatchRow}>
              {GOAL_COLOR_SWATCHES.map(color => {
                const selected = state.color === color;
                return (
                  <TouchableOpacity
                    key={color}
                    style={[
                      styles.swatch,
                      { backgroundColor: color },
                      selected && styles.swatchSelected,
                    ]}
                    onPress={() => patch({ color })}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={color}
                  >
                    {selected ? <Ionicons name="checkmark" size={16} color={Colors.textOnPrimary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {errorKey ? (
            <View style={styles.errorRow}>
              <Ionicons name="alert-circle-outline" size={16} color={Colors.expense} />
              <Text style={styles.errorText}>{t(errorKey as TranslationKey)}</Text>
            </View>
          ) : null}

          <ClayButton
            label={t('saveBtn')}
            onPress={() => void handleSave()}
            loading={saving}
            disabled={saving}
            size="lg"
            fullWidth
            style={styles.saveButton}
          />
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>

      <GoalDatePicker
        visible={datePickerVisible}
        value={datePickerTarget === 'start' ? state.startDate : state.targetDate}
        minDate={datePickerTarget === 'start' ? undefined : state.startDate}
        onSelect={date => {
          patch(
            datePickerTarget === 'start'
              ? { startDate: date }
              : { targetDate: date }
          );
          setDatePickerVisible(false);
        }}
        onClose={() => setDatePickerVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
  },
  notFoundText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textSecondary,
    textAlign: 'center',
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
    gap: 14,
  },
  previewCard: {
    borderRadius: Radius.xl,
  },
  previewHint: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primaryDark,
    textAlign: 'center',
    marginTop: -4,
  },
  imagePicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 12,
    ...Shadows.card,
  },
  imagePickerFilled: {
    padding: 8,
  },
  imagePreview: {
    width: 64,
    height: 64,
    borderRadius: Radius.md,
  },
  imageFallback: {
    width: 64,
    height: 64,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imagePickerLabel: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  imagePickerText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primaryDark,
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
  inputMultiline: {
    minHeight: 74,
    textAlignVertical: 'top',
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
    fontSize: 20,
    fontWeight: '800',
    color: Colors.textDark,
    padding: 0,
  },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...Shadows.cardSm,
  },
  dateText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  toggleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toggleLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  presetChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primary,
  },
  swatchRow: {
    flexDirection: 'row',
    gap: 10,
  },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: {
    borderWidth: 2,
    borderColor: Colors.textOnPrimary,
    ...Shadows.clayButton,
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
