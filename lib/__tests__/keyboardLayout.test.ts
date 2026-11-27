import { describe, expect, it } from 'vitest';
import {
  KEYBOARD_HIDDEN,
  keyboardOverlap,
  scrollOffsetForInput,
  sheetMaxHeight,
  webKeyboardFrame,
} from '../keyboardLayout';

// Geometry measured on an Android 16 emulator (Expo SDK 57, RN 0.86, edge-to-edge):
// the window never shrinks, the IME just covers the bottom of it.
const ANDROID_16 = { windowHeight: 850.9, keyboardTop: 572, keyboardHeight: 254.9 };

describe('keyboardOverlap', () => {
  it('lifts a full-height edge-to-edge sheet by keyboard + navigation bar', () => {
    expect(keyboardOverlap(ANDROID_16.windowHeight, ANDROID_16.keyboardTop)).toBe(279);
    // The raw Android keyboard height excludes the nav bar, so using it would leave 24dp covered.
    expect(keyboardOverlap(ANDROID_16.windowHeight, ANDROID_16.keyboardTop)).toBeGreaterThan(ANDROID_16.keyboardHeight);
  });

  it('is zero when the element already ends above the keyboard', () => {
    expect(keyboardOverlap(540, 572)).toBe(0);
  });

  it('is zero while the keyboard is hidden', () => {
    expect(keyboardOverlap(850, KEYBOARD_HIDDEN.screenY)).toBe(0);
    expect(keyboardOverlap(Number.NaN, 572)).toBe(0);
  });
});

describe('webKeyboardFrame', () => {
  it('reads an iOS Safari keyboard from the shrunken visual viewport', () => {
    expect(webKeyboardFrame(800, 480, 0)).toEqual({ visible: true, height: 320, screenY: 480 });
  });

  it('accounts for the visual viewport being scrolled inside the layout viewport', () => {
    expect(webKeyboardFrame(800, 400, 100)).toEqual({ visible: true, height: 300, screenY: 500 });
  });

  it('ignores URL-bar collapse and resizes-content layouts', () => {
    expect(webKeyboardFrame(800, 760, 0)).toBe(KEYBOARD_HIDDEN);
    expect(webKeyboardFrame(520, 520, 0)).toBe(KEYBOARD_HIDDEN);
  });
});

describe('scrollOffsetForInput', () => {
  const base = { scrollTop: 0, scrollHeight: 754.5, contentTop: 0, margin: 12 };

  it('scrolls an input hidden behind the keyboard to just above it', () => {
    const y = scrollOffsetForInput({ ...base, inputTop: 717.45, inputHeight: 47.27, keyboardTop: ANDROID_16.keyboardTop });
    expect(y).toBe(205);
  });

  it('adds to the current scroll offset instead of resetting it', () => {
    // Content already scrolled by 100 → content origin sits 100dp above the viewport top.
    const y = scrollOffsetForInput({ ...base, contentTop: -100, inputTop: 717.45, inputHeight: 47.27, keyboardTop: ANDROID_16.keyboardTop });
    expect(y).toBe(305);
  });

  it('leaves a visible input alone', () => {
    expect(scrollOffsetForInput({ ...base, inputTop: 300, inputHeight: 48, keyboardTop: ANDROID_16.keyboardTop })).toBeNull();
  });

  it('uses the scroll viewport bottom when the container already ends above the keyboard', () => {
    // Sheet lifted above the keyboard: viewport ends at 420, keyboard starts at 572.
    const y = scrollOffsetForInput({ scrollTop: 200, scrollHeight: 220, contentTop: 200, inputTop: 400, inputHeight: 48, keyboardTop: 572, margin: 12 });
    expect(y).toBe(40);
  });

  it('scrolls back up when the input sits above the viewport', () => {
    const y = scrollOffsetForInput({ scrollTop: 100, scrollHeight: 400, contentTop: -200, inputTop: 60, inputHeight: 48, keyboardTop: 572, margin: 12 });
    expect(y).toBe(248);
  });

  it('top-aligns a multiline input taller than the visible room', () => {
    const y = scrollOffsetForInput({ scrollTop: 0, scrollHeight: 754.5, contentTop: 0, inputTop: 500, inputHeight: 600, keyboardTop: 572, margin: 12 });
    expect(y).toBe(488);
  });

  it('never returns a negative offset', () => {
    const y = scrollOffsetForInput({ scrollTop: 100, scrollHeight: 400, contentTop: 100, inputTop: 40, inputHeight: 48, keyboardTop: 572, margin: 12 });
    expect(y).toBe(0);
  });
});

describe('sheetMaxHeight', () => {
  const sheet = { requested: 680, containerHeight: 850.9, topInset: 24 };

  it('keeps the requested height while the keyboard is hidden', () => {
    expect(sheetMaxHeight({ ...sheet, keyboardTop: KEYBOARD_HIDDEN.screenY })).toBe(680);
  });

  it('fits the sheet between the status bar and the keyboard', () => {
    expect(sheetMaxHeight({ ...sheet, keyboardTop: ANDROID_16.keyboardTop })).toBe(536);
  });

  it('never collapses below the minimum usable height', () => {
    expect(sheetMaxHeight({ ...sheet, keyboardTop: 150 })).toBe(160);
  });
});
