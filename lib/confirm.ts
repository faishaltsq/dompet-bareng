import { showAlert } from './appAlert';

/**
 * Destructive confirmation that also works on web, where `Alert.alert` is a no-op:
 * `showAlert` asks in the app's own panel there and the native alert everywhere else.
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
  showAlert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: confirmLabel, style: 'destructive', onPress: onConfirm },
  ]);
};
