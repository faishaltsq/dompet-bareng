import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Vibration,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import Animated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';

import { useWorkspace } from '@/context/WorkspaceContext';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import * as Crypto from 'expo-crypto';
import {
  inspectReceiptImage,
  type ReceiptImage,
  type ScannedTransaction,
} from '@/lib/transactionInput.cjs';
import { scanTransactionImage } from '@/lib/gemini';
import { resolveModalPrefill } from '@/lib/modalPrefill';
import { uploadPrivateReceipt } from '@/lib/receipts';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, formatCurrencyInput, parseCurrencyInput } from '@/lib/utils';
import { Colors, Shadows, Radius } from '@/constants/theme';
import { useGoals } from '@/hooks/useGoals';
import { addContribution } from '@/lib/goalsApi';
import { resolveSetAsideAmount } from '@/lib/goals';
import { saveIncomeWithSetAside } from '@/lib/setAside';
import ReceiptReviewModal from '@/components/ReceiptReviewModal';
import KeyboardAwareScrollView from '@/components/KeyboardAwareScrollView';
import SetAsidePicker, { type SetAsideValue } from '@/components/SetAsidePicker';

const showAlert = (
  title: string,
  message?: string,
  buttons?: Array<{ text: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' }>
) => {
  if (Platform.OS === 'web') {
    const text = [title, message].filter(Boolean).join('\n\n');
    if (!buttons || buttons.length <= 1) {
      if (typeof window !== 'undefined') window.alert(text);
      buttons?.[0]?.onPress?.();
    } else {
      const confirmed = typeof window !== 'undefined' ? window.confirm(text) : true;
      if (confirmed) {
        const okBtn = buttons.find((b) => b.style !== 'cancel') || buttons[0];
        okBtn?.onPress?.();
      } else {
        const cancelBtn = buttons.find((b) => b.style === 'cancel');
        cancelBtn?.onPress?.();
      }
    }
    return;
  }
  Alert.alert(title, message, buttons as any);
};

async function getBase64FromUri(uri: string): Promise<string | null> {
  if (uri.startsWith('data:')) {
    const comma = uri.indexOf(',');
    return comma >= 0 ? uri.slice(comma + 1) : null;
  }
  if (Platform.OS === 'web' && typeof fetch !== 'undefined') {
    try {
      const res = await fetch(uri);
      const blob = await res.blob();
      return new Promise<string | null>((resolve) => {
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

export default function AddTransactionModal() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, language } = useLanguage();
  const params = useLocalSearchParams();
  const { addTransaction, uploadReceiptImage, activeWorkspace } = useWorkspace();
  const { user } = useAuth();
  const { goals } = useGoals(activeWorkspace?.id);
  const scrollRef = useRef<ScrollView>(null);

  // Resolve once on mount: bill/settle-up links carry the form's starting values, and a later
  // background param update must not overwrite what the user has typed since.
  const [prefill] = useState(() => resolveModalPrefill(params));
  const [type, setType] = useState<'expense' | 'income'>(prefill.type);
  const [amount, setAmount] = useState(
    prefill.amountInput ? formatCurrencyInput(prefill.amountInput) : ''
  );
  const [category, setCategory] = useState<string>(prefill.category);
  const [description, setDescription] = useState(prefill.description);
  const [setAside, setSetAside] = useState<SetAsideValue>(null);
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [receiptBase64, setReceiptBase64] = useState<string | null>(null);
  const [inspectedImage, setInspectedImage] = useState<ReceiptImage | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScannedTransaction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const categories = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  const isExpense = type === 'expense';

  const handleSwitchType = (t: 'expense' | 'income') => {
    setType(t);
    setCategory(t === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0]);
    // A set-aside only exists on an income; switching to expense must clear it so a
    // stale choice cannot fire from a form that no longer shows the picker.
    if (t === 'expense') setSetAside(null);
  };

  const handleScanReceipt = async () => {
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showAlert(t('alertPermissionRequired'), t('alertGalleryPermission'));
        return;
      }
    }

    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.8,
        base64: true,
      });
    } catch (pickerErr: any) {
      showAlert(
        language === 'id' ? 'Gagal Membuka File' : 'Failed to Open File',
        pickerErr?.message || ''
      );
      return;
    }

    if (result.canceled || !result.assets || !result.assets[0]) return;

    const asset = result.assets[0];
    let base64Data = asset.base64 || null;

    if (!base64Data && asset.uri) {
      base64Data = await getBase64FromUri(asset.uri);
    }

    if (!base64Data) {
      showAlert(
        language === 'id' ? 'Gagal Membaca Gambar' : 'Failed to Read Image',
        language === 'id'
          ? 'Data gambar tidak dapat dibaca. Silakan pilih file gambar JPG atau PNG.'
          : 'Image data could not be read. Please choose a JPG or PNG image file.'
      );
      return;
    }

    let inspected: ReceiptImage;
    try {
      inspected = inspectReceiptImage(base64Data);
    } catch (err: any) {
      showAlert('Format Tidak Didukung', err?.message || 'Gagal membaca gambar');
      return;
    }

    setReceiptUri(asset.uri);
    setReceiptBase64(base64Data);
    setInspectedImage(inspected);
    setScanning(true);
    setScanResult(null);

    try {
      const scanned = await scanTransactionImage(inspected, type);
      setScanResult(scanned);
      setShowReviewModal(true);
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengenali dokumen';
      showAlert('Hasil Scan', `Dokumen belum berhasil dikenali otomatis (${msg}). Anda tetap bisa mengisi nominal secara manual.`);
    } finally {
      setScanning(false);
    }
  };

  const handleApplyScan = () => {
    if (!scanResult) return;
    setAmount(formatCurrencyInput(String(scanResult.amount)));
    if (scanResult.category) {
      setCategory(scanResult.category);
    }
    if (scanResult.description) {
      setDescription(scanResult.description);
    }
    setScanResult(null);
  };

  const handlePickReceipt = async () => {
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showAlert(t('alertPermissionRequired'), t('alertGalleryPermission'));
        return;
      }
    }
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
        base64: true,
      });
    } catch (pickerErr: any) {
      showAlert(
        language === 'id' ? 'Gagal Membuka File' : 'Failed to Open File',
        pickerErr?.message || ''
      );
      return;
    }

    if (!result.canceled && result.assets && result.assets[0]) {
      const asset = result.assets[0];
      let b64 = asset.base64 || null;
      if (!b64 && asset.uri) {
        b64 = await getBase64FromUri(asset.uri);
      }
      setReceiptUri(asset.uri);
      setReceiptBase64(b64);
      try {
        if (b64) {
          setInspectedImage(inspectReceiptImage(b64));
        }
      } catch {
        // ignore for manual attach
      }
    }
  };

  const handleRemoveReceipt = () => {
    setReceiptUri(null);
    setReceiptBase64(null);
    setInspectedImage(null);
    setScanResult(null);
  };

  const handleAmountChange = (text: string) => {
    setAmount(formatCurrencyInput(text));
  };

  const handleSubmit = async () => {
    const num = parseCurrencyInput(amount);
    if (isNaN(num) || num <= 0) {
      showAlert(t('alertAttention'), t('alertAmountInvalid'));
      return;
    }
    // A typed set-aside the user can't have meant (under Rp 1.000 or more than the
    // income) stops here, before anything is saved, instead of silently not moving.
    if (!isExpense && setAside?.percent === 'custom' && resolveSetAsideAmount(num, setAside) <= 0) {
      showAlert(t('alertAttention'), t('setAsideCustomInvalid'));
      return;
    }
    setSubmitting(true);

    let imageUrl: string | null = null;
    let receiptPath: string | null = null;
    const transactionId = Crypto.randomUUID();

    if (inspectedImage && activeWorkspace && user) {
      try {
        receiptPath = await uploadPrivateReceipt(inspectedImage, {
          transactionId,
          workspaceId: activeWorkspace.id,
          userId: user.id,
        });
      } catch (err) {
        console.warn('Private receipt upload failed, trying fallback:', err);
        const proceed = await new Promise<boolean>((resolve) => {
          showAlert(
            t('alertReceiptUploadFailed'),
            t('alertReceiptUploadBody'),
            [
              { text: t('cancel'), style: 'cancel', onPress: () => resolve(false) },
              { text: t('alertReceiptSaveWithout'), onPress: () => resolve(true) },
            ],
          );
        });
        if (!proceed) {
          setSubmitting(false);
          return;
        }
      }
    } else if (receiptUri) {
      imageUrl = await uploadReceiptImage(receiptUri, receiptBase64);
      if (!imageUrl) {
        const proceed = await new Promise<boolean>((resolve) => {
          showAlert(
            t('alertReceiptUploadFailed'),
            t('alertReceiptUploadBody'),
            [
              { text: t('cancel'), style: 'cancel', onPress: () => resolve(false) },
              { text: t('alertReceiptSaveWithout'), onPress: () => resolve(true) },
            ],
          );
        });
        if (!proceed) {
          setSubmitting(false);
          return;
        }
      }
    }

    // Navigate back immediately — the optimistic insert and any set-aside run in background
    Vibration.vibrate(80);
    router.back();

    const transactionInput = {
      id: transactionId,
      type,
      amount: num,
      category,
      description: description.trim() || null,
      image_url: receiptPath ? null : imageUrl,
      receipt_path: receiptPath,
      transaction_date: new Date().toLocaleDateString('en-CA'),
    };

    // A set-aside needs the income to exist before money moves into the goal, so the
    // two writes go through the ordered helper. Without one, the previous optimistic
    // fire-and-forget path is unchanged.
    const setAsideAmount = !isExpense && setAside ? resolveSetAsideAmount(num, setAside) : 0;
    if (!isExpense && setAside && setAsideAmount > 0) {
      const goalId = setAside.goalId;
      const note = t('setAsideNote').replace('{category}', category);
      void saveIncomeWithSetAside({
        addTransaction: () => addTransaction(transactionInput),
        addContribution: () => addContribution(goalId, setAsideAmount, 'deposit', note),
      }).then(result => {
        if (result === 'failed') {
          showAlert(t('alertFailed'), t('alertTxSaveFailed'));
        } else if (result === 'saved_without_set_aside') {
          showAlert(t('alertFailed'), t('setAsideFailed'));
        }
      });
      return;
    }

    addTransaction(transactionInput).catch(() => {
      showAlert(t('alertFailed'), t('alertTxSaveFailed'));
    });
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />

      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Ionicons name="close" size={22} color={Colors.primaryDark} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>{t('recordTxTitle')}</Text>
        <View style={{ width: 40 }} />
      </View>

      {/*
        Android edge-to-edge tidak me-resize window saat keyboard muncul, jadi
        KeyboardAwareScrollView mengukur posisi field vs tepi atas keyboard dan
        menggulir field yang sedang fokus tepat di atas keyboard.
      */}
      <View style={s.kav}>
        <KeyboardAwareScrollView
          ref={scrollRef}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Type Switch */}
          <Animated.View entering={FadeInDown.duration(350)} style={s.switchRow}>
            <TouchableOpacity
              style={[s.switchBtn, !isExpense && s.switchBtnInactive, isExpense && s.switchBtnExpense]}
              onPress={() => handleSwitchType('expense')}
              activeOpacity={0.8}
            >
              <Ionicons
                name="arrow-down-circle-outline"
                size={20}
                color={isExpense ? Colors.expense : Colors.textMuted}
                style={{ marginRight: 6 }}
              />
              <Text style={[s.switchText, isExpense && s.switchTextActive]}>{t('expense')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.switchBtn, isExpense && s.switchBtnInactive, !isExpense && s.switchBtnIncome]}
              onPress={() => handleSwitchType('income')}
              activeOpacity={0.8}
            >
              <Ionicons
                name="arrow-up-circle-outline"
                size={20}
                color={!isExpense ? Colors.income : Colors.textMuted}
                style={{ marginRight: 6 }}
              />
              <Text style={[s.switchText, !isExpense && s.switchTextActive]}>{t('income')}</Text>
            </TouchableOpacity>
          </Animated.View>

          {/* Scan Struk / Bukti Transfer Action */}
          <Animated.View entering={FadeInDown.delay(30).duration(350)} style={s.scanBtnContainer}>
            <TouchableOpacity
              style={s.scanBtn}
              onPress={handleScanReceipt}
              disabled={scanning}
              activeOpacity={0.85}
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel="Scan Struk atau Bukti Transfer"
            >
              {scanning ? (
                <View style={s.scanBtnInner}>
                  <ActivityIndicator size="small" color="#fff" />
                  <Text style={s.scanBtnText}>
                    {language === 'id' ? '  Sedang Memindai Struk...' : '  Scanning Receipt...'}
                  </Text>
                </View>
              ) : (
                <View style={s.scanBtnInner}>
                  <Ionicons name="scan-outline" size={20} color="#fff" style={{ marginRight: 8 }} />
                  <Text style={s.scanBtnText}>
                    {language === 'id' ? 'Scan Struk / Bukti Transfer' : 'Scan Receipt / Transfer'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </Animated.View>

          {/* Scan Result Card */}
          {scanResult && (
            <Animated.View entering={FadeIn.duration(250)} style={s.scanResultCard}>
              <View style={s.scanResultHeader}>
                <Ionicons name="sparkles" size={18} color={Colors.primary} />
                <Text style={s.scanResultTitle}>
                  {language === 'id' ? 'Hasil Deteksi AI' : 'AI Detection Result'}
                </Text>
              </View>
              <View style={s.scanResultBody}>
                <Text style={s.scanResultAmount}>
                  Rp {scanResult.amount.toLocaleString('id-ID')}
                </Text>
                <Text style={s.scanResultMeta}>
                  {scanResult.category} • {scanResult.description || '-'}
                </Text>
              </View>
              <View style={s.scanResultActions}>
                <TouchableOpacity
                  style={s.applyBtn}
                  onPress={handleApplyScan}
                  activeOpacity={0.8}
                >
                  <Ionicons name="checkmark-circle" size={16} color="#fff" style={{ marginRight: 4 }} />
                  <Text style={s.applyBtnText}>
                    {language === 'id' ? 'Terapkan ke Form' : 'Apply to Form'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.discardBtn}
                  onPress={() => setScanResult(null)}
                  activeOpacity={0.8}
                >
                  <Text style={s.discardBtnText}>
                    {language === 'id' ? 'Batal' : 'Discard'}
                  </Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          )}

          {/* Amount Input */}
          <Animated.View entering={FadeInDown.delay(60).duration(350)} style={s.amountCard}>
            <Text style={s.amountCurrency}>Rp</Text>
            <TextInput
              style={[s.amountInput, { color: isExpense ? Colors.expense : Colors.income }]}
              placeholder="0"
              placeholderTextColor={Colors.borderDark}
              keyboardType="numeric"
              value={amount}
              onChangeText={handleAmountChange}
              autoFocus={!prefill.amountInput}
            />
          </Animated.View>

          {/* Category Chips */}
          <Animated.View entering={FadeInDown.delay(100).duration(350)}>
            <Text style={s.sectionLabel}>{t('categoryLabel')}</Text>
            <View style={s.chipsWrap}>
              {categories.map(cat => {
                const active = category === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[s.chip, active && {
                      backgroundColor: isExpense ? Colors.expenseSoft : Colors.incomeSoft,
                      borderColor: isExpense ? Colors.expenseBright : Colors.incomeBright,
                    }]}
                    onPress={() => setCategory(cat)}
                  >
                    <Text style={[s.chipText, active && {
                      color: isExpense ? Colors.expense : Colors.income,
                      fontWeight: '700',
                    }]}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Animated.View>

          {/* Sisihkan sebagian pemasukan ke target — hanya untuk income */}
          {!isExpense && (
            <Animated.View entering={FadeInDown.delay(120).duration(350)}>
              <SetAsidePicker
                income={parseCurrencyInput(amount)}
                goals={goals}
                value={setAside}
                onChange={setSetAside}
              />
            </Animated.View>
          )}

          {/* Catatan + Tambah Struk */}
          <Animated.View entering={FadeInDown.delay(140).duration(350)} style={s.noteSection}>
            {/* Label row: "Catatan" + tombol "+ Tambah Struk" */}
            <View style={s.noteLabelRow}>
              <Text style={s.sectionLabel}>{t('noteOptional')}</Text>
              <TouchableOpacity style={s.receiptBtn} onPress={handlePickReceipt}>
                <Ionicons name="attach" size={14} color={Colors.primary} />
                <Text style={s.receiptBtnText}>{t('addReceipt')}</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={s.noteInput}
              placeholder={language === 'id' ? 'Misal: Makan siang soto, bayar listrik...' : 'e.g. Lunch, electricity bill...'}
              placeholderTextColor={Colors.textMuted}
              value={description}
              onChangeText={setDescription}
              multiline
            />

            {/* Preview struk jika sudah dipilih */}
            {receiptUri && (
              <Animated.View entering={FadeIn.duration(250)} style={s.receiptPreview}>
                <View style={s.receiptPreviewHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Ionicons name="camera-outline" size={13} color={Colors.textSecondary} />
                    <Text style={s.receiptPreviewLabel}>{language === 'id' ? 'Foto Struk' : 'Receipt Photo'}</Text>
                  </View>
                  <TouchableOpacity onPress={handleRemoveReceipt} style={s.receiptRemoveBtn}>
                    <Ionicons name="close" size={13} color={Colors.expense} />
                    <Text style={s.receiptRemoveBtnText}>{language === 'id' ? 'Hapus' : 'Remove'}</Text>
                  </TouchableOpacity>
                </View>
                <Image source={{ uri: receiptUri }} style={s.receiptImg} resizeMode="cover" />
              </Animated.View>
            )}
          </Animated.View>

          {/* Save Button */}
          <Animated.View entering={FadeInDown.delay(180).duration(350)}>
            <TouchableOpacity
              style={[
                s.saveBtn,
                { backgroundColor: isExpense ? Colors.expense : Colors.income },
                submitting && { opacity: 0.6 },
              ]}
              onPress={handleSubmit}
              disabled={submitting}
              accessible={true}
              accessibilityRole="button"
              accessibilityLabel={`${t('saveBtn')} ${isExpense ? t('expense') : t('income')}`}
              accessibilityState={{ disabled: submitting }}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text style={s.saveBtnText}>
                  {t('saveBtn')} {isExpense ? t('expense') : t('income')}
                </Text>
              )}
            </TouchableOpacity>
          </Animated.View>
        </KeyboardAwareScrollView>
      </View>
      <ReceiptReviewModal
        visible={showReviewModal && !!scanResult}
        data={
          scanResult
            ? {
                amount: scanResult.amount,
                merchant: scanResult.description || '',
                category: scanResult.category || category,
                type,
                date: new Date().toISOString().split('T')[0],
                imageUri: receiptUri || undefined,
              }
            : null
        }
        onClose={() => setShowReviewModal(false)}
        onConfirm={(confirmed) => {
          setAmount(formatCurrencyInput(String(confirmed.amount)));
          if (confirmed.category) setCategory(confirmed.category);
          if (confirmed.merchant) setDescription(confirmed.merchant);
          setShowReviewModal(false);
          setScanResult(null);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  kav: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.cardSm,
  },
  backBtnText: { color: Colors.primaryDark, fontSize: 16, fontWeight: '700' },
  headerTitle: { fontSize: 18, fontWeight: '900', color: Colors.textDark },

  content: {
    flexGrow: 1,
    backgroundColor: Colors.background,
    paddingHorizontal: 20,
    paddingTop: 6,
    gap: 18,
    // padding bawah ekstra agar tombol simpan tidak menempel tepi layar
    paddingBottom: 40,
  },

  switchRow: { flexDirection: 'row', gap: 12 },
  switchBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 15,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: Colors.surfaceInset,
    ...Shadows.inset,
  },
  switchBtnExpense: {
    backgroundColor: Colors.expenseSoft,
    borderColor: Colors.expenseBright,
    ...Shadows.card,
  },
  switchBtnIncome: {
    backgroundColor: Colors.incomeSoft,
    borderColor: Colors.incomeBright,
    ...Shadows.card,
  },
  switchBtnInactive: {},
  switchEmoji: { fontSize: 16 },
  switchText: { fontSize: 14, fontWeight: '600', color: Colors.textMuted },
  switchTextActive: { color: Colors.textDark, fontWeight: '800' },

  amountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceInset,
    borderRadius: 26,
    paddingHorizontal: 22,
    paddingVertical: 18,
    gap: 8,
    ...Shadows.inset,
  },
  amountCurrency: { fontSize: 28, fontWeight: '900', color: Colors.textSecondary },
  amountInput: { flex: 1, fontSize: 40, fontWeight: '900', padding: 0 },

  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: 'transparent',
    ...Shadows.cardSm,
  },
  chipText: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary },

  // Catatan section
  noteSection: { gap: 8 },
  noteLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  receiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.accentBlueSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    ...Shadows.cardSm,
  },
  receiptBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.accentBlue,
  },
  noteInput: {
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    backgroundColor: Colors.surfaceInset,
    minHeight: 86,
    textAlignVertical: 'top',
    color: Colors.textDark,
    ...Shadows.inset,
  },

  // Receipt preview (di dalam section catatan)
  receiptPreview: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    padding: 12,
    gap: 8,
    ...Shadows.cardSm,
  },
  receiptPreviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  receiptPreviewLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  receiptRemoveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.expenseSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  receiptRemoveBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.expense,
  },
  receiptImg: {
    width: '100%',
    height: 140,
    borderRadius: 10,
  },

  saveBtn: {
    borderRadius: 24,
    paddingVertical: 17,
    alignItems: 'center',
    ...Shadows.clayAny,
  },
  saveBtnText: { color: '#fff', fontWeight: '800', fontSize: 16 },

  // Scan Receipt
  scanBtnContainer: {
    marginVertical: 4,
  },
  scanBtn: {
    backgroundColor: Colors.primaryDark,
    borderRadius: 22,
    paddingVertical: 15,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    ...Shadows.clayAny,
  },
  scanBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanBtnText: {
    color: Colors.textOnPrimary,
    fontWeight: '800',
    fontSize: 14,
  },
  scanResultCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    padding: 16,
    borderWidth: 2,
    borderColor: Colors.primaryLight,
    gap: 10,
    ...Shadows.card,
  },
  scanResultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scanResultTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primaryDark,
  },
  scanResultBody: {
    gap: 4,
  },
  scanResultAmount: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.textDark,
  },
  scanResultMeta: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  scanResultActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  applyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: 11,
    borderRadius: 16,
    minHeight: 42,
    ...Shadows.clayButton,
  },
  applyBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  discardBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
    ...Shadows.cardSm,
  },
  discardBtnText: {
    color: Colors.textSecondary,
    fontWeight: '600',
    fontSize: 13,
  },
});
