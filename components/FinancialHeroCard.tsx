import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, Shadows } from '@/constants/theme';
import { formatRupiah } from '@/lib/utils';
import { AnimatedFinanceAmount } from '@/components/Animated';
import { useLanguage } from '@/context/LanguageContext';

export interface FinancialHeroCardProps {
  totalBalance: number;
  reservedInGoals: number;
  freeToSpend: number;
  isOverallocated: boolean;
  walletName: string;
  role?: string;
  onSwitchWallet?: () => void;
}

export default function FinancialHeroCard({
  totalBalance,
  reservedInGoals,
  freeToSpend,
  isOverallocated,
  walletName,
  role,
  onSwitchWallet,
}: FinancialHeroCardProps) {
  const { t } = useLanguage();
  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <TouchableOpacity
          style={styles.walletPill}
          onPress={onSwitchWallet}
          disabled={!onSwitchWallet}
          activeOpacity={0.8}
        >
          <Ionicons name="wallet-outline" size={14} color={Colors.primary} />
          <Text style={styles.walletName} numberOfLines={1}>
            {walletName}
          </Text>
          {role && (
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{role}</Text>
            </View>
          )}
          {onSwitchWallet && <Ionicons name="chevron-down" size={12} color={Colors.textMuted} />}
        </TouchableOpacity>
      </View>

      <View style={styles.mainBalanceWrap}>
        <Text style={styles.mainBalanceLabel}>{t('heroReadyBalance')}</Text>
        <AnimatedFinanceAmount
          value={freeToSpend}
          style={[styles.mainBalanceAmount, isOverallocated && styles.textDanger]}
        />
      </View>

      <View style={styles.divider} />

      <View style={styles.subBalancesRow}>
        <View style={styles.subCol}>
          <Text style={styles.subLabel}>{t('heroTotalCash')}</Text>
          <Text style={styles.subAmount}>{formatRupiah(totalBalance)}</Text>
        </View>

        <View style={styles.verticalDivider} />

        <View style={styles.subCol}>
          <Text style={styles.subLabel}>{t('lockedInGoals')}</Text>
          <Text style={styles.subAmount}>{formatRupiah(reservedInGoals)}</Text>
        </View>
      </View>

      {isOverallocated && (
        <View style={styles.warningBanner}>
          <Ionicons name="alert-circle" size={14} color={Colors.expense} />
          <Text style={styles.warningText}>
            {t('goalsOverAllocated')}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    padding: 18,
    marginBottom: 16,
    ...Shadows.card,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceInset,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.full,
    gap: 6,
  },
  walletName: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
  },
  roleBadge: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radius.full,
  },
  roleText: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
  },
  mainBalanceWrap: {
    marginVertical: 4,
  },
  mainBalanceLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
    marginBottom: 2,
  },
  mainBalanceAmount: {
    fontSize: 26,
    fontWeight: '900',
    color: Colors.textDark,
    letterSpacing: -0.5,
  },
  textDanger: {
    color: Colors.expense,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 14,
  },
  subBalancesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  subCol: {
    flex: 1,
  },
  subLabel: {
    fontSize: 11,
    color: Colors.textMuted,
    marginBottom: 2,
  },
  subAmount: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textDark,
  },
  verticalDivider: {
    width: 1,
    backgroundColor: Colors.border,
    marginHorizontal: 12,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.expenseSoft,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: Radius.md,
    marginTop: 12,
  },
  warningText: {
    fontSize: 11,
    color: Colors.expense,
    fontWeight: '600',
  },
});
