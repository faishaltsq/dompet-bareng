import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, Shadows } from '@/constants/theme';
import SwipeableModal from '@/components/SwipeableModal';
import { useLanguage } from '@/context/LanguageContext';
import { buildMonthGrid } from '@/lib/goals';

export interface GoalDatePickerProps {
  visible: boolean;
  value: string | null;
  /** 'YYYY-MM-DD'; every earlier day renders disabled. */
  minDate?: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const MONTHS_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAYS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const DAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * A day cell is a seventh of the sheet wide and almost as tall, so the sheet stops growing
 * here. Uncapped, a desktop window made each day ~254px tall and pushed most of the month
 * out of the 520px sheet. Phones are narrower than this, so they look the same.
 */
const SHEET_MAX_WIDTH = 460;

function parseDateKey(value: string | null): { year: number; monthIndex: number } | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), monthIndex: Number(match[2]) - 1 };
}

/**
 * Single-date picker for a goal deadline.
 *
 * Deliberately separate from `CalendarDropdownModal`, which selects a transaction
 * *range*: this one picks one day and has no presets, so the two never share state.
 */
export default function GoalDatePicker({
  visible,
  value,
  minDate,
  onSelect,
  onClose,
}: GoalDatePickerProps) {
  const { language } = useLanguage();
  const months = language === 'id' ? MONTHS_ID : MONTHS_EN;
  const days = language === 'id' ? DAYS_ID : DAYS_EN;

  const initial = parseDateKey(value);
  const [viewYear, setViewYear] = useState(initial?.year ?? new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(initial?.monthIndex ?? new Date().getMonth());

  // Reopening on a new value must not keep the month browsed last time.
  useEffect(() => {
    if (!visible) return;
    const next = parseDateKey(value);
    if (next) {
      setViewYear(next.year);
      setViewMonth(next.monthIndex);
    }
  }, [visible, value]);

  if (!visible) return null;

  const step = (delta: number) => {
    const next = viewMonth + delta;
    if (next < 0) {
      setViewMonth(11);
      setViewYear(year => year - 1);
    } else if (next > 11) {
      setViewMonth(0);
      setViewYear(year => year + 1);
    } else {
      setViewMonth(next);
    }
  };

  const cells = buildMonthGrid(viewYear, viewMonth);

  return (
    <SwipeableModal visible={visible} onClose={onClose} maxHeight={520} style={styles.sheet}>
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            testID="goal-picker-prev"
            onPress={() => step(-1)}
            style={styles.arrow}
            accessibilityRole="button"
            accessibilityLabel={language === 'id' ? 'Bulan sebelumnya' : 'Previous month'}
          >
            <Ionicons name="chevron-back" size={20} color={Colors.primaryDark} />
          </TouchableOpacity>

          <Text style={styles.monthLabel} accessibilityRole="header">
            {months[viewMonth]} {viewYear}
          </Text>

          <TouchableOpacity
            testID="goal-picker-next"
            onPress={() => step(1)}
            style={styles.arrow}
            accessibilityRole="button"
            accessibilityLabel={language === 'id' ? 'Bulan berikutnya' : 'Next month'}
          >
            <Ionicons name="chevron-forward" size={20} color={Colors.primaryDark} />
          </TouchableOpacity>
        </View>

        <View style={styles.dayHeaderRow}>
          {days.map(label => (
            <Text key={label} style={styles.dayHeader}>
              {label}
            </Text>
          ))}
        </View>

        <View style={styles.grid}>
          {cells.map((date, index) => {
            if (!date) return <View key={`blank-${index}`} style={styles.cell} />;

            const disabled = minDate != null && date < minDate;
            const selected = value === date;
            const dayNumber = Number(date.slice(8, 10));

            return (
              <TouchableOpacity
                key={date}
                testID={date}
                style={styles.cell}
                disabled={disabled}
                onPress={() => {
                  // Native respects `disabled`; the guard keeps web and tests honest too.
                  if (disabled) return;
                  onSelect(date);
                }}
                accessibilityRole="button"
                accessibilityState={{ disabled, selected }}
              >
                <View style={[styles.dayCircle, selected && styles.dayCircleSelected]}>
                  <Text
                    style={[
                      styles.dayNumber,
                      disabled && styles.dayNumberDisabled,
                      selected && styles.dayNumberSelected,
                    ]}
                  >
                    {dayNumber}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </SwipeableModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    maxWidth: SHEET_MAX_WIDTH,
    alignSelf: 'center',
  },
  container: {
    paddingHorizontal: 4,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 6,
    backgroundColor: Colors.surfaceInset,
    borderRadius: Radius.lg,
    marginBottom: 8,
    ...Shadows.inset,
  },
  arrow: {
    padding: 7,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
    ...Shadows.cardSm,
  },
  monthLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: Colors.textDark,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    paddingVertical: 6,
  },
  dayHeader: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '14.28%',
    aspectRatio: 1.05,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  dayCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleSelected: {
    backgroundColor: Colors.primary,
    ...Shadows.clayButton,
  },
  dayNumber: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textDark,
  },
  dayNumberDisabled: {
    color: Colors.borderDark,
  },
  dayNumberSelected: {
    color: Colors.textOnPrimary,
    fontWeight: '800',
  },
});
