import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  type GestureResponderEvent,
  type ScrollViewProps,
} from 'react-native';
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame';
import { keyboardOverlap, scrollOffsetForInput } from '@/lib/keyboardLayout';

type MeasureCallback = (x: number, y: number, width: number, height: number) => void;
type HostNode = {
  measureInWindow?: (callback: MeasureCallback) => void;
  contains?: (node: unknown) => boolean;
};
type ScrollViewWithHosts = ScrollView & {
  getNativeScrollRef?: () => HostNode | null;
  getInnerViewRef?: () => HostNode | null;
};

export type KeyboardAwareScrollViewProps = ScrollViewProps & {
  /** Space kept between the focused input and the keyboard / viewport edge. */
  keyboardMargin?: number;
};

// Android emits keyboardDidShow after the IME finished animating; iOS emits keyboardWillShow
// before, so wait for the slide (and for a sheet lifting above the keyboard) to settle.
const SETTLE_MS = Platform.OS === 'ios' ? 280 : 160;
const REFOCUS_MS = 260;

function focusedInput(): HostNode | null {
  if (Platform.OS === 'web') {
    const doc = (globalThis as { document?: { activeElement?: unknown } }).document;
    return (doc?.activeElement as HostNode | undefined) ?? null;
  }
  return (TextInput.State.currentlyFocusedInput() as unknown as HostNode | null) ?? null;
}

function basePaddingBottom(style: ScrollViewProps['contentContainerStyle']): number {
  const flat = StyleSheet.flatten(style) ?? {};
  const value = flat.paddingBottom ?? flat.paddingVertical ?? flat.padding;
  return typeof value === 'number' ? value : 0;
}

/**
 * ScrollView that keeps the focused TextInput above the on-screen keyboard. Android
 * (edge-to-edge) never resizes the window for the IME, so it measures the input, the
 * viewport and the keyboard top in window coordinates, pads the content by the part of
 * the viewport under the keyboard and scrolls just enough to reveal the input.
 */
const KeyboardAwareScrollView = forwardRef<ScrollView, KeyboardAwareScrollViewProps>(
  function KeyboardAwareScrollView(
    { keyboardMargin = 20, keyboardShouldPersistTaps = 'handled', contentContainerStyle, onTouchEnd, style, children, ...rest },
    ref,
  ) {
    const scrollRef = useRef<ScrollView>(null);
    useImperativeHandle(ref, () => scrollRef.current as ScrollView, []);

    const keyboard = useKeyboardFrame();
    const keyboardRef = useRef(keyboard);
    keyboardRef.current = keyboard;
    const [overlap, setOverlap] = useState(0);

    const revealFocusedInput = useCallback(() => {
      const kb = keyboardRef.current;
      const scroll = scrollRef.current as ScrollViewWithHosts | null;
      if (!scroll || !kb.visible) return;
      const host = scroll.getNativeScrollRef?.();
      const content = scroll.getInnerViewRef?.();
      const input = focusedInput();
      if (!host?.measureInWindow || !content?.measureInWindow || !input?.measureInWindow) return;
      try {
        // Several aware scroll views can be mounted (screen + sheet); only the owner reacts.
        if (typeof content.contains === 'function' && !content.contains(input)) return;
      } catch {
        return;
      }
      host.measureInWindow((_x, scrollTop, _w, scrollHeight) => {
        const nextOverlap = keyboardOverlap(scrollTop + scrollHeight, kb.screenY);
        setOverlap(prev => (Math.abs(prev - nextOverlap) > 1 ? nextOverlap : prev));
        input.measureInWindow?.((_ix, inputTop, _iw, inputHeight) => {
          content.measureInWindow?.((_cx, contentTop) => {
            const y = scrollOffsetForInput({
              scrollTop,
              scrollHeight,
              contentTop,
              inputTop,
              inputHeight,
              keyboardTop: kb.screenY,
              margin: keyboardMargin,
            });
            if (y !== null) scroll.scrollTo({ y, animated: true });
          });
        });
      });
    }, [keyboardMargin]);

    useEffect(() => {
      if (!keyboard.visible) {
        setOverlap(0);
        return;
      }
      const timer = setTimeout(revealFocusedInput, SETTLE_MS);
      return () => clearTimeout(timer);
    }, [keyboard.visible, keyboard.screenY, revealFocusedInput]);

    // Second pass once the extra bottom padding exists, so scrollTo is not clamped.
    useEffect(() => {
      if (overlap <= 0) return;
      const timer = setTimeout(revealFocusedInput, 60);
      return () => clearTimeout(timer);
    }, [overlap, revealFocusedInput]);

    const handleTouchEnd = useCallback(
      (event: GestureResponderEvent) => {
        onTouchEnd?.(event);
        // Tapping another field while the keyboard stays open emits no keyboard event.
        if (keyboardRef.current.visible) setTimeout(revealFocusedInput, REFOCUS_MS);
      },
      [onTouchEnd, revealFocusedInput],
    );

    return (
      <ScrollView
        ref={scrollRef}
        // Native ScrollView already shrinks inside a height-capped sheet; web needs it explicit.
        style={[styles.shrink, style]}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        contentContainerStyle={
          overlap > 0
            ? [contentContainerStyle, { paddingBottom: basePaddingBottom(contentContainerStyle) + overlap }]
            : contentContainerStyle
        }
        onTouchEnd={handleTouchEnd}
        {...rest}
      >
        {children}
      </ScrollView>
    );
  },
);

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
});

export default KeyboardAwareScrollView;
