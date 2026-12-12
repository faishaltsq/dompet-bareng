import React, { useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import SwipeableModal from '@/components/SwipeableModal';
import { Colors, Shadows } from '@/constants/theme';
import { useLanguage } from '@/context/LanguageContext';
import { currentAlert, dismissAlert, resolveAlert, subscribeToAlerts, type QueuedAlert } from '@/lib/appAlert';

/**
 * Shows `showAlert` messages and confirmations on web, in the same compact panel as every other
 * sheet. Mounted once in the root layout. On phones the queue stays empty, because `showAlert`
 * hands alerts to the system dialog there.
 */
export default function AppAlertHost() {
  const { t } = useLanguage();
  const alert = useSyncExternalStore(subscribeToAlerts, currentAlert, currentAlert);

  // Keeps the last alert's text on screen while the panel slides away after a button press.
  const [lastShown, setLastShown] = useState<QueuedAlert | undefined>(undefined);
  if (alert && alert !== lastShown) setLastShown(alert);
  const shown = alert ?? lastShown;

  // SwipeableModal hides itself before it calls onClose, so the next alert in line needs a fresh one.
  const [instance, setInstance] = useState(0);

  if (!shown) return null;

  const buttons = shown.buttons?.length ? shown.buttons : [{ text: t('alertOk') }];
  const actions = buttons.filter(button => button.style !== 'cancel');
  const cancels = buttons.filter(button => button.style === 'cancel');

  return (
    <SwipeableModal
      key={instance}
      visible={Boolean(alert)}
      onClose={() => {
        dismissAlert(shown.id);
        setInstance(value => value + 1);
      }}
    >
      <Text style={s.title}>{shown.title}</Text>
      {shown.message ? <Text style={s.message}>{shown.message}</Text> : null}

      <View style={s.buttons}>
        {actions.map((button, index) => (
          <TouchableOpacity
            key={`action-${index}`}
            style={[s.action, button.style === 'destructive' && s.destructive]}
            onPress={() => resolveAlert(shown.id, button)}
            accessibilityRole="button"
          >
            <Text style={s.actionText}>{button.text ?? t('alertOk')}</Text>
          </TouchableOpacity>
        ))}
        {cancels.map((button, index) => (
          <TouchableOpacity
            key={`cancel-${index}`}
            style={s.cancel}
            onPress={() => resolveAlert(shown.id, button)}
            accessibilityRole="button"
          >
            <Text style={s.cancelText}>{button.text ?? t('cancel')}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </SwipeableModal>
  );
}

const s = StyleSheet.create({
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: Colors.textDark,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textSecondary,
    marginTop: 6,
  },
  buttons: {
    marginTop: 18,
    gap: 8,
  },
  action: {
    backgroundColor: Colors.primary,
    borderRadius: 22,
    paddingVertical: 16,
    alignItems: 'center',
    ...Shadows.float,
  },
  destructive: {
    backgroundColor: Colors.expense,
  },
  actionText: {
    color: Colors.textOnPrimary,
    fontWeight: '800',
    fontSize: 15.5,
  },
  cancel: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  cancelText: {
    color: Colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
});
