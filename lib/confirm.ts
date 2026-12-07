import { Alert, Platform } from 'react-native';

/**
 * Confirmation dialog that also works on web, where `Alert.alert` is a no-op.
 * Same platform branch as `app/modal.tsx`: `window.confirm` on web, the native
 * alert (destructive confirm) everywhere else.
 *
 * Shared so the goal detail screen and the Goals tab cannot drift apart; every
 * caller passes its own labels, so the helper stays free of i18n.
 */
export const showConfirm = (
  cancelLabel: string,
  title: string,
  message: string,
  confirmLabel: string,
  onConfirm: () => void
): void => {
  if (Platform.OS === 'web') {
    const text = [title, message].filter(Boolean).join('\n\n');
    const confirmed = typeof window !== 'undefined' ? window.confirm(text) : true;
    if (confirmed) onConfirm();
    return;
  }

  Alert.alert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
};
