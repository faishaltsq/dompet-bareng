import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Image,
  Alert,
  Platform,
  ActivityIndicator,
  TextInput,
  Modal,
  Dimensions,
  Pressable,
  Vibration,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import Animated, { FadeInDown, FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { useWorkspace } from '@/context/WorkspaceContext';
import { useLanguage } from '@/context/LanguageContext';
import {
  formatRupiah,
  formatDateTime,
  getCategoryMeta,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '@/lib/utils';
import { Colors, Shadows, Radius } from '@/constants/theme';
import SwipeableModal from '@/components/SwipeableModal';
import KeyboardAwareScrollView from '@/components/KeyboardAwareScrollView';
import { resolveReceiptUrl, type ReceiptRecord } from '@/lib/receipts';

export default function TransactionDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { transactions, deleteTransaction, updateTransaction } = useWorkspace();
  const { t, language } = useLanguage();

  const [isDeleting, setIsDeleting] = useState(false);
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const tx = transactions.find(t => t.id === id);

  // Edit modal state
  const [editCategory, setEditCategory] = useState(tx?.category || '');
  const [editDate, setEditDate] = useState(tx?.transaction_date || '');
  const [editDesc, setEditDesc] = useState(tx?.description || '');
  const [editAmount, setEditAmount] = useState(tx?.amount?.toString() || '');
  const [receiptZoom, setReceiptZoom] = useState(false);

  // ── Struk: signed URL sementara untuk receipt_path privat, fallback image_url lama ──
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState(false);
  const receiptExpiryRef = useRef<number | null>(null);

  const receiptRecord = (tx ?? undefined) as ReceiptRecord | undefined;
  const hasReceipt = Boolean(receiptRecord?.receipt_path || receiptRecord?.image_url);

  const loadReceipt = useCallback(async (record: ReceiptRecord) => {
    setReceiptLoading(true);
    setReceiptError(false);
    try {
      const resolved = await resolveReceiptUrl(record);
      setReceiptUrl(resolved?.url ?? null);
      receiptExpiryRef.current = resolved?.expiresAt ?? null;
      if (!resolved) setReceiptError(false);
    } catch (err) {
      console.warn('resolveReceiptUrl failed:', err);
      setReceiptUrl(null);
      receiptExpiryRef.current = null;
      setReceiptError(true);
    } finally {
      setReceiptLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!receiptRecord) {
      setReceiptUrl(null);
      receiptExpiryRef.current = null;
      return;
    }
    loadReceipt(receiptRecord);
  }, [receiptRecord?.receipt_path, receiptRecord?.image_url]); // eslint-disable-line react-hooks/exhaustive-deps

  // Refresh signed URL tepat sebelum kedaluwarsa saat modal zoom terbuka
  useEffect(() => {
    if (!receiptZoom || !receiptExpiryRef.current) return;
    const remaining = receiptExpiryRef.current - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => {
      if (receiptRecord) loadReceipt(receiptRecord);
    }, remaining - 5000);
    return () => clearTimeout(timer);
  }, [receiptZoom, receiptUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!tx) {
    return (
      <View style={[s.root, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <View style={s.notFoundBox}>
          <Ionicons name="search-outline" size={48} color={Colors.textMuted} />
          <Text style={s.notFoundText}>{t('txNotFound')}</Text>
          <TouchableOpacity style={s.backBtnFallback} onPress={() => router.back()}>
            <Text style={s.backBtnFallbackText}>{t('backAction')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const meta = getCategoryMeta(tx.category);
  const isIncome = tx.type === 'income';
  const availableCategories = isIncome ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const handleOpenEdit = () => {
    setEditCategory(tx.category);
    setEditDate(tx.transaction_date);
    setEditDesc(tx.description || '');
    setEditAmount(tx.amount.toString());
    setEditModalVisible(true);
  };

  const handleQuickDate = (type: 'today' | 'yesterday') => {
    const d = new Date();
    if (type === 'yesterday') d.setDate(d.getDate() - 1);
    setEditDate(d.toISOString().slice(0, 10));
  };

  const handleAdjustDate = (days: number) => {
    try {
      const base = editDate ? new Date(editDate) : new Date();
      if (!isNaN(base.getTime())) {
        base.setDate(base.getDate() + days);
        setEditDate(base.toISOString().slice(0, 10));
      }
    } catch {}
  };

  const handleSaveEdit = async () => {
    const cleanAmount = parseInt(editAmount.replace(/\D/g, ''), 10);
    if (isNaN(cleanAmount) || cleanAmount <= 0) {
      Alert.alert(t('alertAttention'), t('alertAmountPositive'));
      return;
    }
    if (!editCategory.trim()) {
      Alert.alert(t('alertAttention'), t('alertCategoryEmpty'));
      return;
    }
    const cleanDate = editDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      Alert.alert(t('alertFailed'), t('dateFormatHint'));
      return;
    }

    setIsSaving(true);
    const ok = await updateTransaction(tx.id, {
      amount: cleanAmount,
      category: editCategory.trim(),
      transaction_date: cleanDate,
      description: editDesc.trim() || null,
    });
    setIsSaving(false);

    if (ok) {
      setEditModalVisible(false);
      Alert.alert(t('alertSuccess'), t('updateTransactionSuccess'));
    } else {
      Alert.alert(t('alertFailed'), t('updateTransactionFailed'));
    }
  };

  const doDelete = async () => {
    setIsDeleting(true);
    Vibration.vibrate([0, 80, 60, 120]);
    const success = await deleteTransaction(tx.id);
    setIsDeleting(false);
    if (success) {
      router.back();
    } else {
      Alert.alert(t('alertFailed'), t('deleteTransactionFailed'));
    }
  };

  const handleDelete = () => {
    if (Platform.OS === 'web') {
      const confirmed = window.confirm(t('deleteTransactionConfirm'));
      if (confirmed) {
        doDelete();
      }
      return;
    }

    Alert.alert(
      t('deleteTransactionBtn'),
      t('deleteTransactionConfirm'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('delete'),
          style: 'destructive',
          onPress: doDelete,
        },
      ]
    );
  };

  // Format jam dari created_at dan tanggal transaksi
  const createdAt = formatDateTime(tx.created_at);
  const txDate = new Date(tx.transaction_date + 'T00:00:00').toLocaleDateString(language === 'id' ? 'id-ID' : 'en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const isEdited = Boolean(tx.updated_at);

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />

      {/* Header: Tombol kanan atas kosong agar judul tetap di tengah */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={24} color={Colors.primaryDark} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>{t('detailTransactionTitle')}</Text>
        <View style={{ width: 42 }} />
      </View>

      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero Amount Card */}
        <Animated.View
          entering={FadeInDown.duration(400)}
          style={[s.heroCard, { backgroundColor: isIncome ? Colors.income : Colors.expense }]}
        >
          <View style={[s.categoryIconCircle, { backgroundColor: 'rgba(255,255,255,0.22)' }]}>
            <Ionicons name={meta.icon || 'receipt-outline'} size={34} color="#FFFFFF" />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={s.heroCategory}>{tx.category}</Text>
            {isEdited && (
              <View style={s.heroEditedPill}>
                <Text style={s.heroEditedPillText}>{t('editedTag')}</Text>
              </View>
            )}
          </View>
          <TouchableOpacity onPress={handleOpenEdit} activeOpacity={0.8}>
            <Text style={s.heroAmount}>
              {isIncome ? '+' : '-'}{formatRupiah(tx.amount)}
            </Text>
          </TouchableOpacity>
          <View style={[s.heroBadge, {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
          }]}>
            <Ionicons
              name={isIncome ? 'arrow-up-circle-outline' : 'arrow-down-circle-outline'}
              size={15}
              color={isIncome ? Colors.income : Colors.expense}
            />
            <Text style={[s.heroBadgeText, { color: isIncome ? Colors.income : Colors.expense }]}>
              {isIncome ? t('income') : t('expense')}
            </Text>
          </View>
        </Animated.View>

        {/* Detail Info Rows */}
        <Animated.View entering={FadeInDown.delay(80).duration(400)} style={s.detailCard}>
          <DetailRow
            icon="calendar-outline"
            label={t('transactionDate')}
            value={txDate}
            isEdited={isEdited}
            onPress={handleOpenEdit}
          />
          <View style={s.divider} />
          <DetailRow
            icon={meta.icon || 'pricetag-outline'}
            label={t('transactionCategory')}
            value={tx.category}
            valueColor={meta.color}
            isEdited={isEdited}
            onPress={handleOpenEdit}
          />
          <View style={s.divider} />
          <DetailRow
            icon="time-outline"
            label={t('labelRecordedAt')}
            value={createdAt}
            subValue={tx.updated_at ? `(${t('lastEditedAt')}: ${formatDateTime(tx.updated_at)})` : undefined}
          />
          {tx.description ? (
            <>
              <View style={s.divider} />
              <DetailRow
                icon="document-text-outline"
                label={t('labelNote')}
                value={tx.description}
              />
            </>
          ) : null}
          <View style={s.divider} />
          <DetailRow
            icon="person-outline"
            label={t('labelRecordedBy')}
            value={tx.user_display_name || tx.user_email?.split('@')[0] || t('roleMember')}
          />
          <View style={s.divider} />
          <DetailRow
            icon="cash-outline"
            label={t('labelAmount')}
            value={formatRupiah(tx.amount)}
            valueColor={isIncome ? Colors.income : Colors.expense}
            valueBold
          />
        </Animated.View>

        {/* Struk / Receipt Image */}
        {hasReceipt ? (
          <>
            <Animated.View entering={FadeIn.delay(160).duration(400)} style={s.receiptCard}>
              <View style={s.receiptCardHeader}>
                <Ionicons name="image-outline" size={16} color={Colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={s.receiptCardTitle}>{t('labelReceiptPhoto')}</Text>
              </View>
              {receiptLoading || (receiptUrl === null && !receiptError) ? (
                <View style={s.receiptStateBox}>
                  <ActivityIndicator size="small" color={Colors.primary} />
                  <Text style={s.receiptStateText}>{t('receiptLoading')}</Text>
                </View>
              ) : receiptError ? (
                <View style={s.receiptStateBox}>
                  <Ionicons name="lock-closed-outline" size={22} color={Colors.textMuted} />
                  <Text style={s.receiptStateText}>{t('receiptLoadFailed')}</Text>
                  <TouchableOpacity
                    style={s.receiptRetryBtn}
                    onPress={() => receiptRecord && loadReceipt(receiptRecord)}
                    activeOpacity={0.8}
                  >
                    <Text style={s.receiptRetryBtnText}>{t('retry')}</Text>
                  </TouchableOpacity>
                </View>
              ) : receiptUrl ? (
                <TouchableOpacity onPress={() => setReceiptZoom(true)} activeOpacity={0.85}>
                  <Image
                    source={{ uri: receiptUrl }}
                    style={s.receiptImage}
                    resizeMode="contain"
                    accessible={true}
                    accessibilityLabel="Foto struk transaksi, tap untuk memperbesar"
                  />
                  <Text style={{ textAlign: 'center', fontSize: 11, color: Colors.textMuted, marginTop: 4 }}>{t('labelTapZoom')}</Text>
                </TouchableOpacity>
              ) : null}
            </Animated.View>

            {/* Receipt Zoom Modal */}
            <Modal visible={receiptZoom && Boolean(receiptUrl)} transparent animationType="fade" onRequestClose={() => setReceiptZoom(false)}>
              <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' }} onPress={() => setReceiptZoom(false)}>
                <Image
                  source={{ uri: receiptUrl ?? undefined }}
                  style={{ width: Dimensions.get('window').width, height: Dimensions.get('window').height * 0.85 }}
                  resizeMode="contain"
                />
                <Text style={{ color: '#fff', marginTop: 12, fontSize: 13, opacity: 0.7 }}>{t('labelTapClose')}</Text>
              </Pressable>
            </Modal>
          </>
        ) : null}

        {/* Action Buttons: Ubah & Hapus */}
        <Animated.View entering={FadeInDown.delay(200).duration(400)} style={s.actionRow}>
          <TouchableOpacity
            style={s.editFullBtn}
            onPress={handleOpenEdit}
            activeOpacity={0.8}
          >
            <Ionicons name="options-outline" size={18} color={Colors.primary} style={{ marginRight: 6 }} />
            <Text style={s.editFullBtnText}>{t('editTransaction')}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[s.deleteFullBtn, isDeleting && { opacity: 0.6 }]}
            onPress={handleDelete}
            disabled={isDeleting}
            activeOpacity={0.8}
          >
            {isDeleting ? (
              <ActivityIndicator size="small" color={Colors.expense} />
            ) : (
              <>
                <Ionicons name="trash-outline" size={18} color={Colors.expense} style={{ marginRight: 6 }} />
                <Text style={s.deleteFullBtnText}>{t('deleteTransactionBtn')}</Text>
              </>
            )}
          </TouchableOpacity>
        </Animated.View>
      </ScrollView>

      {/* ── MODAL UBAH TRANSAKSI ── */}
      <SwipeableModal
        visible={editModalVisible}
        onClose={() => setEditModalVisible(false)}
      >
        <Text style={s.modalTitle}>{t('editTransaction')}</Text>
        <Text style={s.modalSubtitle}>{t('editTransactionSubtitle')}</Text>

        <KeyboardAwareScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
          {/* Nominal */}
          <Text style={s.inputLabel}>{t('labelAmountRp')}</Text>
          <View style={s.amountInputRow}>
            <Text style={s.amountPrefix}>Rp</Text>
            <TextInput
              style={s.amountInput}
              value={editAmount}
              onChangeText={v => setEditAmount(v.replace(/\D/g, ''))}
              placeholder="0"
              placeholderTextColor={Colors.textMuted}
              keyboardType="number-pad"
              returnKeyType="done"
            />
          </View>
          {editAmount ? (
            <Text style={s.amountHint}>{formatRupiah(parseInt(editAmount || '0', 10))}</Text>
          ) : null}

          {/* Kategori */}
          <Text style={[s.inputLabel, { marginTop: 16 }]}>{t('transactionCategory')}</Text>
          <View style={s.categoryChipsWrap}>
            {availableCategories.map(cat => {
              const cMeta = getCategoryMeta(cat);
              const isSelected = editCategory === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[
                    s.catChip,
                    isSelected && { backgroundColor: cMeta.bg, borderColor: cMeta.color },
                  ]}
                  onPress={() => setEditCategory(cat)}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={cMeta.icon || 'pricetag-outline'}
                    size={15}
                    color={isSelected ? cMeta.color : Colors.textSecondary}
                    style={{ marginRight: 5 }}
                  />
                  <Text
                    style={[
                      s.catChipText,
                      isSelected && { color: cMeta.color, fontWeight: '800' },
                    ]}
                  >
                    {cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Tanggal Transaksi */}
          <Text style={[s.inputLabel, { marginTop: 16 }]}>{t('transactionDate')}</Text>
          <View style={s.quickDateRow}>
            <TouchableOpacity
              style={s.quickDateBtn}
              onPress={() => handleQuickDate('today')}
              activeOpacity={0.7}
            >
              <Text style={s.quickDateBtnText}>{t('quickToday')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.quickDateBtn}
              onPress={() => handleQuickDate('yesterday')}
              activeOpacity={0.7}
            >
              <Text style={s.quickDateBtnText}>{t('quickYesterday')}</Text>
            </TouchableOpacity>
          </View>

          <View style={s.datePickerRow}>
            <TouchableOpacity
              style={s.dateStepBtn}
              onPress={() => handleAdjustDate(-1)}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-back" size={18} color={Colors.textDark} />
            </TouchableOpacity>

            <TextInput
              style={s.dateInput}
              value={editDate}
              onChangeText={setEditDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={Colors.textMuted}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />

            <TouchableOpacity
              style={s.dateStepBtn}
              onPress={() => handleAdjustDate(1)}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-forward" size={18} color={Colors.textDark} />
            </TouchableOpacity>
          </View>
          <Text style={s.dateHint}>{t('dateFormatHint')}</Text>

          {/* Catatan (Opsional) */}
          <Text style={[s.inputLabel, { marginTop: 16 }]}>{t('noteOptional')}</Text>
          <TextInput
            style={s.textInput}
            value={editDesc}
            onChangeText={setEditDesc}
            placeholder={t('placeholderTxNote')}
            placeholderTextColor={Colors.textMuted}
            maxLength={100}
          />
        </KeyboardAwareScrollView>

        {/* Action Button */}
        <TouchableOpacity
          style={[s.modalSaveBtn, isSaving && { opacity: 0.6 }]}
          onPress={handleSaveEdit}
          disabled={isSaving}
          activeOpacity={0.8}
        >
          {isSaving ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={s.modalSaveBtnText}>{t('saveChangesBtn')}</Text>
          )}
        </TouchableOpacity>
      </SwipeableModal>
    </View>
  );
}

function DetailRow({
  icon,
  label,
  value,
  valueColor,
  valueBold,
  isEdited,
  subValue,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  valueColor?: string;
  valueBold?: boolean;
  isEdited?: boolean;
  subValue?: string;
  onPress?: () => void;
}) {
  const { t } = useLanguage();
  const content = (
    <View style={dr.row}>
      <View style={dr.iconWrap}>
        <Ionicons name={icon} size={18} color={Colors.textDark} />
      </View>
      <View style={dr.textWrap}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={dr.label}>{label}</Text>
          {isEdited && (
            <View style={dr.editedTag}>
              <Text style={dr.editedTagText}>{t('editedTag')}</Text>
            </View>
          )}
        </View>
        <Text style={[dr.value, valueColor ? { color: valueColor } : {}, valueBold && { fontWeight: '800' }]}>
          {value}
        </Text>
        {subValue && <Text style={dr.subValue}>{subValue}</Text>}
      </View>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.6}>
        {content}
      </TouchableOpacity>
    );
  }

  return content;
}

const dr = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.blob,
  },
  textWrap: { flex: 1, gap: 2 },
  label: { fontSize: 12, color: Colors.textMuted, fontWeight: '500' },
  value: { fontSize: 15, color: Colors.textDark, fontWeight: '600', lineHeight: 21 },
  subValue: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  editedTag: {
    backgroundColor: Colors.savingsSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  editedTagText: {
    fontSize: 10,
    fontWeight: '800',
    color: Colors.savingsText,
  },
});

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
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
  headerTitle: { fontSize: 18, fontWeight: '900', color: Colors.textDark },

  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },

  // Hero card
  heroCard: {
    borderRadius: Radius.xl,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    ...Shadows.clayAny,
  },
  categoryIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
    ...Shadows.blob,
  },
  heroCategory: {
    fontSize: 15,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.95)',
  },
  heroEditedPill: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  heroEditedPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
    textTransform: 'uppercase',
  },
  heroAmount: {
    fontSize: 34,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  heroBadge: {
    // A translucent white pill on the green/coral hero leaves white text at 3.7:1.
    // The solid surface keeps the label at full contrast on both hero colours.
    backgroundColor: Colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: Radius.full,
    marginTop: 4,
  },
  heroBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.income,
  },

  // Detail rows card
  detailCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    ...Shadows.card,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.borderLight,
    marginHorizontal: 16,
  },

  // Receipt
  receiptCard: {
    backgroundColor: Colors.card,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    ...Shadows.card,
  },
  receiptCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  receiptCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  receiptImage: {
    width: '100%',
    height: 260,
    backgroundColor: Colors.borderLight,
  },
  receiptStateBox: {
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 24,
  },
  receiptStateText: {
    fontSize: 13,
    color: Colors.textMuted,
    textAlign: 'center',
  },
  receiptRetryBtn: {
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: Radius.full,
    backgroundColor: Colors.primarySoft,
    ...Shadows.cardSm,
  },
  receiptRetryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.primary,
  },

  // Action Buttons
  actionRow: {
    gap: 10,
    marginTop: 6,
  },
  editFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: 22,
    paddingVertical: 15,
    ...Shadows.clayButton,
  },
  editFullBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: Colors.textOnPrimary,
  },
  deleteFullBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.expenseSoft,
    borderRadius: 22,
    paddingVertical: 15,
    ...Shadows.cardSm,
  },
  deleteFullBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: Colors.expense,
  },

  // Fallback
  notFoundBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 32,
  },
  notFoundText: {
    fontSize: 15,
    color: Colors.textMuted,
    textAlign: 'center',
  },
  backBtnFallback: {
    backgroundColor: Colors.primary,
    borderRadius: 22,
    paddingHorizontal: 24,
    paddingVertical: 13,
    marginTop: 8,
    ...Shadows.clayButton,
  },
  backBtnFallbackText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },

  // Modal Ubah
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textDark,
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 13,
    color: Colors.textMuted,
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
    marginBottom: 8,
  },
  categoryChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: 'transparent',
    ...Shadows.cardSm,
  },
  catChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textDark,
  },
  quickDateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  quickDateBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Radius.full,
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  quickDateBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: Colors.primary,
  },
  datePickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateStepBtn: {
    width: 44,
    height: 46,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.cardSm,
  },
  dateInput: {
    flex: 1,
    height: 46,
    borderRadius: 16,
    paddingHorizontal: 14,
    fontSize: 14,
    color: Colors.textDark,
    backgroundColor: Colors.surfaceInset,
    textAlign: 'center',
    fontWeight: '700',
    ...Shadows.inset,
  },
  dateHint: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 4,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    backgroundColor: Colors.surfaceInset,
    paddingHorizontal: 16,
    height: 56,
    gap: 6,
    ...Shadows.inset,
  },
  amountPrefix: {
    fontSize: 16,
    fontWeight: '800',
    color: Colors.primary,
  },
  amountInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: '900',
    color: Colors.textDark,
    height: 52,
  },
  amountHint: {
    fontSize: 12,
    color: Colors.primary,
    fontWeight: '600',
    marginTop: 4,
    marginLeft: 2,
  },
  textInput: {
    height: 48,
    borderRadius: 18,
    paddingHorizontal: 16,
    fontSize: 14.5,
    color: Colors.textDark,
    backgroundColor: Colors.surfaceInset,
    ...Shadows.inset,
  },
  modalSaveBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 22,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 18,
    ...Shadows.clayButton,
  },
  modalSaveBtnText: {
    color: Colors.textOnPrimary,
    fontSize: 15.5,
    fontWeight: '800',
  },
});
