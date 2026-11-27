import { useEffect, useState } from 'react';
import { Keyboard, Platform, type KeyboardEvent } from 'react-native';
import { KEYBOARD_HIDDEN, webKeyboardFrame, type KeyboardFrame } from '@/lib/keyboardLayout';

type VisualViewportLike = {
  height: number;
  offsetTop: number;
  addEventListener: (type: 'resize' | 'scroll', listener: () => void) => void;
  removeEventListener: (type: 'resize' | 'scroll', listener: () => void) => void;
};

type WebGlobal = { visualViewport?: VisualViewportLike | null; innerHeight?: number };

function sameFrame(a: KeyboardFrame, b: KeyboardFrame): boolean {
  if (a.visible !== b.visible) return false;
  if (!a.visible) return true;
  return Math.abs(a.height - b.height) < 1 && Math.abs(a.screenY - b.screenY) < 1;
}

function readNativeFrame(): KeyboardFrame {
  if (Platform.OS === 'web' || !Keyboard.isVisible()) return KEYBOARD_HIDDEN;
  const metrics = Keyboard.metrics();
  return metrics ? { visible: true, height: metrics.height, screenY: metrics.screenY } : KEYBOARD_HIDDEN;
}

/**
 * Live on-screen keyboard frame in window coordinates.
 * Native: Keyboard events (Android only emits the `Did` pair, after the IME animation).
 * Web: `visualViewport`, which shrinks for the keyboard while fixed overlays do not.
 */
export function useKeyboardFrame(): KeyboardFrame {
  const [frame, setFrame] = useState<KeyboardFrame>(readNativeFrame);

  useEffect(() => {
    const update = (next: KeyboardFrame) => setFrame(prev => (sameFrame(prev, next) ? prev : next));

    if (Platform.OS === 'web') {
      const web = globalThis as WebGlobal;
      const viewport = web.visualViewport;
      if (!viewport) return;
      const onViewportChange = () =>
        update(webKeyboardFrame(web.innerHeight ?? viewport.height, viewport.height, viewport.offsetTop));
      viewport.addEventListener('resize', onViewportChange);
      viewport.addEventListener('scroll', onViewportChange);
      onViewportChange();
      return () => {
        viewport.removeEventListener('resize', onViewportChange);
        viewport.removeEventListener('scroll', onViewportChange);
      };
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (event: KeyboardEvent) =>
      update({ visible: true, height: event.endCoordinates.height, screenY: event.endCoordinates.screenY });
    const onHide = () => update(KEYBOARD_HIDDEN);
    const subscriptions = [Keyboard.addListener(showEvent, onShow), Keyboard.addListener(hideEvent, onHide)];
    // A sheet can mount while the keyboard is already open (typing, then tapping a button).
    update(readNativeFrame());
    return () => subscriptions.forEach(subscription => subscription.remove());
  }, []);

  return frame;
}
