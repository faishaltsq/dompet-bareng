import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { create, act, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';

declare const global: { IS_REACT_ACT_ENVIRONMENT?: boolean };
global.IS_REACT_ACT_ENVIRONMENT = true;

const keyboard = vi.hoisted(() => ({ frame: { visible: false, height: 0, screenY: Number.POSITIVE_INFINITY } }));

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('@/hooks/useKeyboardFrame', () => ({
  useKeyboardFrame: () => keyboard.frame,
}));

import ClayTabBar from '../../components/ClayTabBar';

type Route = { key: string; name: string; params?: object };

function makeProps(index: number, opts: { prevent?: boolean; bottomInset?: number } = {}) {
  const routes: Route[] = [
    { key: 'index-1', name: 'index' },
    { key: 'statistics-2', name: 'statistics' },
    { key: 'hidden-3', name: 'hidden' },
    { key: 'two-4', name: 'two' },
  ];
  const icon = (name: string) => ({ focused, color }: { focused: boolean; color: string }) =>
    React.createElement('Icon', { name, focused, color });
  const descriptors = {
    'index-1': { options: { title: 'Beranda', tabBarIcon: icon('home') } },
    'statistics-2': { options: { title: 'Statistik', tabBarIcon: icon('pie') } },
    'hidden-3': { options: { title: 'Hidden', href: null } },
    'two-4': { options: { title: 'Pengaturan', tabBarIcon: icon('settings') } },
  };
  const navigation = {
    emit: vi.fn(() => ({ defaultPrevented: Boolean(opts.prevent) })),
    navigate: vi.fn(),
  };
  return {
    state: { index, routes },
    descriptors,
    navigation,
    insets: { top: 0, left: 0, right: 0, bottom: opts.bottomInset ?? 24 },
  } as any;
}

async function render(props: any): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(React.createElement(ClayTabBar, props));
  });
  return renderer;
}

// Host components are mocked as plain strings, which ReactTestInstance types as ElementType.
const isHost = (n: ReactTestInstance, type: string) => (n.type as unknown) === type;
const tabs = (r: ReactTestRenderer) => r.root.findAll(n => isHost(n, 'Pressable') && n.props.accessibilityRole === 'tab');

describe('ClayTabBar', () => {
  beforeEach(() => {
    keyboard.frame = { visible: false, height: 0, screenY: Number.POSITIVE_INFINITY };
  });

  it('renders one tab per visible route and skips href:null routes', async () => {
    const r = await render(makeProps(0));
    expect(tabs(r).map(t => t.props.accessibilityLabel)).toEqual(['Beranda', 'Statistik', 'Pengaturan']);
    expect(JSON.stringify(r.toJSON())).not.toContain('Hidden');
  });

  it('marks only the focused tab as selected and gives it the on-primary icon colour', async () => {
    const r = await render(makeProps(1));
    expect(tabs(r).map(t => t.props.accessibilityState.selected)).toEqual([false, true, false]);
    const icons = r.root.findAll(n => isHost(n, 'Icon'));
    const pie = icons.find(i => i.props.name === 'pie')!;
    const home = icons.find(i => i.props.name === 'home')!;
    expect(pie.props.focused).toBe(true);
    expect(pie.props.color).toBe('#FFFFFF');
    expect(home.props.focused).toBe(false);
    expect(home.props.color).not.toBe('#FFFFFF');
  });

  it('navigates to an unfocused tab after emitting tabPress', async () => {
    const props = makeProps(0);
    const r = await render(props);
    await act(async () => tabs(r)[2].props.onPress());
    expect(props.navigation.emit).toHaveBeenCalledWith({ type: 'tabPress', target: 'two-4', canPreventDefault: true });
    expect(props.navigation.navigate).toHaveBeenCalledWith('two', undefined);
  });

  it('does not navigate when pressing the focused tab or when tabPress is prevented', async () => {
    const focused = makeProps(0);
    const r1 = await render(focused);
    await act(async () => tabs(r1)[0].props.onPress());
    expect(focused.navigation.emit).toHaveBeenCalledTimes(1);
    expect(focused.navigation.navigate).not.toHaveBeenCalled();

    const prevented = makeProps(0, { prevent: true });
    const r2 = await render(prevented);
    await act(async () => tabs(r2)[1].props.onPress());
    expect(prevented.navigation.navigate).not.toHaveBeenCalled();
  });

  it('emits tabLongPress on long press', async () => {
    const props = makeProps(0);
    const r = await render(props);
    await act(async () => tabs(r)[1].props.onLongPress());
    expect(props.navigation.emit).toHaveBeenCalledWith({ type: 'tabLongPress', target: 'statistics-2' });
  });

  it('floats above the safe area with a 12dp minimum gap', async () => {
    const withInset = await render(makeProps(0, { bottomInset: 30 }));
    expect(withInset.root.findAll(n => isHost(n, 'View'))[0].props.style[1]).toEqual({ bottom: 30 });
    const noInset = await render(makeProps(0, { bottomInset: 0 }));
    expect(noInset.root.findAll(n => isHost(n, 'View'))[0].props.style[1]).toEqual({ bottom: 12 });
  });

  it('hides itself while the keyboard is open', async () => {
    keyboard.frame = { visible: true, height: 280, screenY: 560 };
    const r = await render(makeProps(0));
    expect(r.toJSON()).toBeNull();
  });
});
