import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { create, act } from 'react-test-renderer';

declare const global: { IS_REACT_ACT_ENVIRONMENT?: boolean };
global.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => s ?? {} },
}));

vi.mock('@expo/vector-icons', () => ({
  Ionicons: (props: any) => React.createElement('Ionicons', props),
}));

// Forwards the sheet props, so the test can check how the calendar sizes its sheet.
vi.mock('@/components/SwipeableModal', () => ({
  default: ({
    visible,
    children,
    ...sheetProps
  }: {
    visible: boolean;
    children?: React.ReactNode;
    [prop: string]: unknown;
  }) => (visible ? React.createElement('SwipeableModal', sheetProps, children) : null),
}));

vi.mock('@/context/LanguageContext', () => ({
  useLanguage: () => ({ t: (key: string) => key, language: 'id' }),
}));

import CalendarDropdownModal from '../../components/CalendarDropdownModal';

async function renderCalendar() {
  let renderer: any;
  await act(async () => {
    renderer = create(
      React.createElement(CalendarDropdownModal, {
        visible: true,
        onClose: vi.fn(),
        currentFilter: { type: 'month', label: 'thisMonth', monthIndex: 10, year: 2026 },
        onSelectFilter: vi.fn(),
      })
    );
  });
  return renderer;
}

describe('CalendarDropdownModal', () => {
  it('keeps its sheet narrow on a wide web window so the month and the apply button fit', async () => {
    const renderer = await renderCalendar();

    // Day cells are a seventh of the sheet wide and almost as tall; an uncapped desktop
    // sheet pushed most of the month and the apply row below the screen.
    const sheet = renderer.root.findByType('SwipeableModal' as any);
    expect(sheet.props.style).toMatchObject({ width: '100%', maxWidth: 460, alignSelf: 'center' });
  });

  it('scrolls its content so the apply row stays reachable on a short laptop window', async () => {
    const renderer = await renderCalendar();

    // Six weeks of days plus the apply row are ~650px; a 1366x657 browser leaves the sheet
    // ~558px, which cut the apply button off before the sheet could scroll.
    const sheet = renderer.root.findByType('SwipeableModal' as any);
    expect(sheet.props.scrollable).toBe(true);
  });
});
