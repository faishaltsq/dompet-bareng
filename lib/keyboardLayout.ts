/**
 * Keyboard geometry shared by SwipeableModal, KeyboardAwareScrollView and the web bridge.
 * Every value is in window coordinates (dp on native, CSS px on web).
 *
 * Android on Expo SDK 57 is always edge-to-edge (RN Modal windows too), so the window is
 * never resized for the IME: `softwareKeyboardLayoutMode: "resize"` stays in the manifest
 * but has no effect. Anything that can sit under the keyboard has to compute its own
 * overlap from the keyboard's top edge (`screenY`). The reported Android keyboard
 * `height` excludes the navigation bar, so lifting by `height` alone leaves the bottom
 * of a full-screen sheet covered.
 */

export type KeyboardFrame = {
  visible: boolean;
  /** Keyboard height as reported by the platform. */
  height: number;
  /** Top edge of the keyboard in window coordinates; Infinity while hidden. */
  screenY: number;
};

export const KEYBOARD_HIDDEN: KeyboardFrame = Object.freeze({
  visible: false,
  height: 0,
  screenY: Number.POSITIVE_INFINITY,
});

/** Smallest web viewport shrink treated as an on-screen keyboard (filters URL-bar collapse). */
export const WEB_KEYBOARD_MIN_HEIGHT = 120;

/** How far an element whose bottom edge sits at `bottom` reaches under the keyboard. */
export function keyboardOverlap(bottom: number, keyboardTop: number): number {
  if (!Number.isFinite(bottom) || !Number.isFinite(keyboardTop)) return 0;
  return Math.max(0, Math.round(bottom - keyboardTop));
}

/**
 * Web: the on-screen keyboard shrinks the visual viewport while fixed overlays keep the
 * layout viewport height. With `interactive-widget=resizes-content` (Chrome Android) both
 * shrink together, so this correctly reports no overlap.
 */
export function webKeyboardFrame(
  layoutViewportHeight: number,
  visualViewportHeight: number,
  visualViewportOffsetTop: number,
): KeyboardFrame {
  const top = visualViewportOffsetTop + visualViewportHeight;
  const height = Math.round(layoutViewportHeight - top);
  if (!(height >= WEB_KEYBOARD_MIN_HEIGHT)) return KEYBOARD_HIDDEN;
  return { visible: true, height, screenY: top };
}

export type ScrollIntoViewGeometry = {
  /** Scroll viewport frame in window coordinates. */
  scrollTop: number;
  scrollHeight: number;
  /** Window y of the scroll content origin (inner content view top). */
  contentTop: number;
  /** Focused input frame in window coordinates. */
  inputTop: number;
  inputHeight: number;
  /** Keyboard top edge in window coordinates (Infinity while hidden). */
  keyboardTop: number;
  /** Breathing room kept between the input and the visible edge. */
  margin: number;
};

/**
 * Absolute content offset that brings the focused input fully into the visible part of the
 * scroll viewport (above the keyboard), or null when it is already visible. The current
 * offset is derived from the content origin, so no onScroll bookkeeping is needed.
 */
export function scrollOffsetForInput(g: ScrollIntoViewGeometry): number | null {
  const visibleTop = g.scrollTop;
  const visibleBottom = Math.min(g.scrollTop + g.scrollHeight, g.keyboardTop);
  const room = visibleBottom - visibleTop;
  if (!(room > 0)) return null;

  const currentOffset = g.scrollTop - g.contentTop;
  const inputBottom = g.inputTop + g.inputHeight;
  let delta = 0;

  if (g.inputHeight + g.margin * 2 > room) {
    // Taller than the visible room (multiline note): align its top edge instead.
    delta = g.inputTop - (visibleTop + g.margin);
  } else if (inputBottom + g.margin > visibleBottom) {
    delta = inputBottom + g.margin - visibleBottom;
  } else if (g.inputTop - g.margin < visibleTop) {
    delta = g.inputTop - g.margin - visibleTop;
  }

  if (Math.abs(delta) < 1) return null;
  return Math.max(0, Math.round(currentOffset + delta));
}

export type SheetHeightInput = {
  /** Height the sheet would like to have without a keyboard. */
  requested: number;
  /** Height of the full-screen container the sheet is anchored to. */
  containerHeight: number;
  /** Keyboard top edge in window coordinates (Infinity while hidden). */
  keyboardTop: number;
  /** Safe-area top inset (status bar / notch). */
  topInset: number;
  gap?: number;
  min?: number;
};

/** Max height for a bottom sheet that has to fit between the status bar and the keyboard. */
export function sheetMaxHeight(o: SheetHeightInput): number {
  const gap = o.gap ?? 12;
  const floor = Math.min(o.min ?? 160, o.requested);
  const bottom = Number.isFinite(o.keyboardTop) ? Math.min(o.containerHeight, o.keyboardTop) : o.containerHeight;
  const available = bottom - o.topInset - gap;
  return Math.round(Math.max(Math.min(o.requested, available), floor));
}
