import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, CompactWidth, Radius, Shadows } from '@/constants/theme';
import { receiptCategoryOptions, receiptCategorySelection } from '@/lib/receiptCategories';
import { Ionicons } from '@expo/vector-icons';
import KeyboardAwareScrollView from '@/components/KeyboardAwareScrollView';
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame';
import { keyboardOverlap, sheetMaxHeight } from '@/lib/keyboardLayout';
import { useLanguage } from '@/context/LanguageContext';

export interface ScannedReceiptData {
  amount: number;
  merchant?: string;
  category?: string;
  date?: string;
  imageUri?: string;
  /** Expense or income: decides which category chips are offered. */
  type?: 'expense' | 'income';
}

export interface ReceiptReviewModalProps {
  visible: boolean;
  data: ScannedReceiptData | null;
  onClose: () => void;
  onConfirm: (confirmedData: ScannedReceiptData) => void;
}

export default function ReceiptReviewModal({
  visible,
  data,
  onClose,
  onConfirm,
}: ReceiptReviewModalProps) {
  const { t } = useLanguage();
  const [amountStr, setAmountStr] = useState('');
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState<string>(receiptCategorySelection('expense'));
  const [date, setDate] = useState('');
  const keyboard = useKeyboardFrame();
  const insets = useSafeAreaInsets();
  const [overlayHeight, setOverlayHeight] = useState(0);

  useEffect(() => {
    if (data) {
      setAmountStr(data.amount ? String(data.amount) : '');
      setMerchant(data.merchant || '');
      setCategory(receiptCategorySelection(data?.type, data?.category));
      setDate(data.date || new Date().toISOString().split('T')[0]);
    }
  }, [data]);

  const categoryOptions = receiptCategoryOptions(data?.type ?? 'expense');

  if (!visible || !data) return null;

  // RN Modal windows are edge-to-edge on Android: rest the card on the keyboard's top edge.
  const lift = keyboard.visible && overlayHeight > 0 ? keyboardOverlap(overlayHeight, keyboard.screenY) : 0;
  const cardMaxHeight =
    overlayHeight > 0
      ? sheetMaxHeight({
          requested: overlayHeight * 0.85,
          containerHeight: overlayHeight,
          keyboardTop: lift > 0 ? keyboard.screenY : Number.POSITIVE_INFINITY,
          topInset: insets.top,
        })
      : undefined;
  const handleOverlayLayout = (event: LayoutChangeEvent) => {
    const { height } = event.nativeEvent.layout;
    if (height > 0 && Math.abs(height - overlayHeight) > 1) setOverlayHeight(height);
  };

  const handleSave = () => {
    const num = parseFloat(amountStr.replace(/[^0-9]/g, '')) || 0;
    if (num <= 0) return;

    onConfirm({
      ...data,
      amount: num,
      merchant: merchant.trim(),
      category: category.trim(),
      date,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay} onLayout={handleOverlayLayout}>
        <View
          style={[
            styles.card,
            { marginBottom: lift, paddingBottom: lift > 0 ? 16 : 20 + insets.bottom },
            cardMaxHeight !== undefined && { maxHeight: cardMaxHeight },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <Ionicons name="receipt-outline" size={20} color={Colors.primary} />
              <Text style={styles.headerTitle}>{t('receiptReviewTitle')}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={Colors.textMuted} />
            </TouchableOpacity>
          </View>

          <KeyboardAwareScrollView style={styles.body}>
            <Text style={styles.helperText}>
              {t('receiptReviewSub')}
            </Text>

            <Text style={styles.label}>{t('receiptAmount')}</Text>
            <TextInput
              style={styles.input}
              value={amountStr}
              onChangeText={setAmountStr}
              keyboardType="numeric"
              placeholder="0"
            />

            <Text style={styles.label}>{t('receiptMerchant')}</Text>
            <TextInput
              style={styles.input}
              value={merchant}
              onChangeText={setMerchant}
              placeholder={t('receiptPlaceholder')}
            />

            <Text style={styles.label}>{t('receiptCategory')}</Text>
            {/* Chips, not free text: a typed category the app does not know silently
                drops out of budgets, reports and filters. */}
            <View style={styles.chipsWrap}>
              {categoryOptions.map(option => {
                const active = option === category;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setCategory(option)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{option}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>{t('receiptDate')}</Text>
            <TextInput
              style={styles.input}
              value={date}
              onChangeText={setDate}
              placeholder="YYYY-MM-DD"
            />
          </KeyboardAwareScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelBtnText}>{t('cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.confirmBtn} onPress={handleSave}>
              <Text style={styles.confirmBtnText}>{t('receiptSave')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(63, 29, 18, 0.4)',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 20,
    maxHeight: '85%',
    ...Shadows.clayFloat,
    ...CompactWidth.sheet,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textDark,
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    marginBottom: 16,
  },
  helperText: {
    fontSize: 13,
    color: Colors.textMuted,
    marginBottom: 16,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
    marginBottom: 4,
  },
  input: {
    backgroundColor: Colors.surfaceInset,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: Colors.textDark,
    marginBottom: 12,
    ...Shadows.inset,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  chip: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.full,
    paddingHorizontal: 12,
    paddingVertical: 7,
    ...Shadows.cardSm,
  },
  chipActive: {
    backgroundColor: Colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  chipTextActive: {
    color: Colors.textOnPrimary,
  },

  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    ...Shadows.cardSm,
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  confirmBtn: {
    flex: 2,
    paddingVertical: 13,
    borderRadius: Radius.lg,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    ...Shadows.clayButton,
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
