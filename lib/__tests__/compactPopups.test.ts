import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// A desktop browser window, the size of the one the calendar bug was reported on.
vi.mock('react-native', () => {
  class Value {
    constructor(public value: number) {}
    setValue(value: number) {
      this.value = value;
    }
  }
  const animation = { start: (done?: (result: { finished: boolean }) => void) => done?.({ finished: true }) };
  return {
    Modal: 'Modal',
    View: 'View',
    Text: 'Text',
    TouchableOpacity: 'TouchableOpacity',
    StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
    Animated: { Value, View: 'AnimatedView', timing: () => animation, spring: () => animation },
    PanResponder: { create: () => ({ panHandlers: {} }) },
    Keyboard: { dismiss: () => {} },
    BackHandler: { addEventListener: () => ({ remove: () => {} }) },
    useWindowDimensions: () => ({ width: 1914, height: 918 }),
  };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock('@/components/KeyboardAwareScrollView', () => ({ default: 'KeyboardAwareScrollView' }));
vi.mock('@/hooks/useKeyboardFrame', () => ({
  useKeyboardFrame: () => ({ visible: false, height: 0, screenY: Number.POSITIVE_INFINITY }),
}));

import SwipeableModal from '../../components/SwipeableModal';
import { CompactWidth } from '../../constants/theme';

const ROOT = join(__dirname, '..', '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
/** The body of a flat style entry such as `card: { ... }`. */
const styleBlock = (src: string, key: string) => src.match(new RegExp(`\\n\\s+${key}: \\{([^}]*)\\}`))?.[1] ?? '';

const sheetStyle = (props: Record<string, unknown> = {}) => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      React.createElement(SwipeableModal, {
        visible: true,
        onClose: () => {},
        children: React.createElement('Text', null, 'Isi panel'),
        ...props,
      })
    );
  });
  const sheet = renderer.root.findByType('AnimatedView' as never);
  return Object.assign({}, ...[sheet.props.style].flat(Infinity).filter(Boolean));
};

describe('popups on a wide window', () => {
  it('caps every bottom sheet at a compact width and centres it, the way the calendar is', () => {
    expect(sheetStyle()).toMatchObject({ width: '100%', maxWidth: 520, alignSelf: 'center' });
  });

  it('lets a sheet ask for a narrower cap, as the calendars do', () => {
    expect(sheetStyle({ style: CompactWidth.calendar }).maxWidth).toBe(460);
  });

  it.each([
    ['components/MascotOverlay.tsx', 'bottomSheet'],
    ['components/ReceiptReviewModal.tsx', 'card'],
    ['components/NotificationModal.tsx', 'detailCard'],
  ])('caps %s, which draws its own popup instead of using the shared sheet', (file, key) => {
    expect(styleBlock(read(file), key)).toContain('...CompactWidth.sheet');
  });

  it('gives the mascot chat a backdrop over the whole window, so a click beside the narrowed panel closes it', () => {
    // A backdrop that only filled the strip above the panel ignored clicks beside it, and on web
    // its focus ring ran across the window as a line level with the panel's top edge.
    expect(styleBlock(read('components/MascotOverlay.tsx'), 'modalBackdrop')).toContain('...StyleSheet.absoluteFill');
  });

  it.each([['app/modal.tsx'], ['app/goal-form.tsx'], ['app/challenge-form.tsx']])(
    'keeps the form in %s in a centred column instead of stretching across the window',
    file => {
      expect(styleBlock(read(file), 'root')).toContain('...CompactWidth.form');
    }
  );

  it('never reaches a phone: every cap is wider than a portrait phone screen', () => {
    // The app is portrait-only, and the widest current iPhone (16 Pro Max) is 440pt wide.
    const WIDEST_PORTRAIT_PHONE = 440;
    for (const cap of Object.values(CompactWidth)) {
      expect(cap.maxWidth).toBeGreaterThanOrEqual(WIDEST_PORTRAIT_PHONE);
    }
  });
});

describe('alerts and confirms', () => {
  it('all go through showAlert, so none of them is silent or a bare browser box on web', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== '__tests__') walk(path);
          continue;
        }
        if (!/\.tsx?$/.test(name)) continue;
        const file = relative(ROOT, path).replace(/\\/g, '/');
        if (file === 'lib/appAlert.ts') continue;
        readFileSync(path, 'utf8')
          .split(/\r?\n/)
          .forEach((line, index) => {
            if (/Alert\.alert\(|window\.(confirm|alert)\(/.test(line)) offenders.push(`${file}:${index + 1}`);
          });
      }
    };
    for (const dir of ['app', 'components', 'context', 'hooks', 'lib']) walk(join(ROOT, dir));
    expect(offenders).toEqual([]);
  });
});
