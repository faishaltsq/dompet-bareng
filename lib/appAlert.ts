import { Alert, Platform, type AlertButton } from 'react-native';

/** An alert waiting for the app's own panel on web. */
export interface QueuedAlert {
  id: number;
  title: string;
  message?: string;
  buttons?: AlertButton[];
}

let queue: readonly QueuedAlert[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

const publish = (next: readonly QueuedAlert[]) => {
  queue = next;
  listeners.forEach(listener => listener());
};

/**
 * Use instead of `Alert.alert`, with the same arguments. React Native Web turns `Alert.alert`
 * into a no-op, so on web the alert waits in a queue that `AppAlertHost` shows in the app's own
 * compact panel, one at a time. Phones get the system dialog with exactly the arguments given.
 */
export function showAlert(...args: Parameters<typeof Alert.alert>): void {
  if (Platform.OS !== 'web') {
    Alert.alert(...args);
    return;
  }
  const [title, message, buttons] = args;
  publish([...queue, { id: nextId++, title, message, buttons }]);
}

/** The alert on screen; the others wait their turn. */
export const currentAlert = (): QueuedAlert | undefined => queue[0];

export function subscribeToAlerts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Closes the alert first and then runs the chosen button, so an alert opened by that button
 * shows next instead of waiting behind the one being closed.
 */
export function resolveAlert(id: number, button?: AlertButton): void {
  if (!queue.some(alert => alert.id === id)) return;
  publish(queue.filter(alert => alert.id !== id));
  button?.onPress?.();
}

/**
 * Closing the panel (backdrop, swipe or Escape) counts as Cancel, so a destructive action never
 * runs by accident. A message with a single button runs that button, as pressing OK would.
 */
export function dismissAlert(id: number): void {
  const buttons = queue.find(alert => alert.id === id)?.buttons ?? [];
  const cancel = buttons.find(button => button.style === 'cancel');
  resolveAlert(id, cancel ?? (buttons.length === 1 ? buttons[0] : undefined));
}
