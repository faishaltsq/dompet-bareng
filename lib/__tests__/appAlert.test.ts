import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rn = vi.hoisted(() => ({ platform: { OS: 'web' }, alert: vi.fn() }));

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  StyleSheet: { create: (styles: unknown) => styles },
  Platform: rn.platform,
  Alert: { alert: rn.alert },
}));

// Forwards onClose, so a test can close the panel the way a backdrop tap, a swipe or Escape does.
vi.mock('@/components/SwipeableModal', () => ({
  default: ({ visible, onClose, children }: { visible: boolean; onClose: () => void; children?: React.ReactNode }) =>
    visible ? React.createElement('SwipeableModal', { onClose }, children) : null,
}));

vi.mock('@/context/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));

import AppAlertHost from '../../components/AppAlertHost';
import { Colors } from '../../constants/theme';
import { currentAlert, dismissAlert, showAlert } from '../appAlert';

let renderer: ReactTestRenderer;

const panel = (): ReactTestInstance | undefined => renderer.root.findAllByType('SwipeableModal' as never)[0];
const texts = () => renderer.root.findAllByType('Text' as never).map(node => node.props.children);
const buttons = () => renderer.root.findAllByType('TouchableOpacity' as never);
const label = (button: ReactTestInstance) => button.findByType('Text' as never).props.children;
const press = (text: string) => {
  const button = buttons().find(node => label(node) === text);
  if (!button) throw new Error(`no button labelled ${text}`);
  act(() => button.props.onPress());
};
const flatten = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

beforeEach(() => {
  rn.platform.OS = 'web';
  rn.alert.mockReset();
  act(() => {
    renderer = create(React.createElement(AppAlertHost));
  });
});

afterEach(() => {
  act(() => {
    for (let alert = currentAlert(); alert; alert = currentAlert()) dismissAlert(alert.id);
    renderer.unmount();
  });
});

describe('showAlert on a phone', () => {
  it('hands the alert to the system dialog unchanged', () => {
    rn.platform.OS = 'android';
    showAlert('Pengingat aktif', 'Kami ingatkan setiap jam 20.00.');
    expect(rn.alert).toHaveBeenCalledExactlyOnceWith('Pengingat aktif', 'Kami ingatkan setiap jam 20.00.');
    expect(currentAlert()).toBeUndefined();
  });
});

describe('showAlert on web', () => {
  it('shows the message in the app panel, because Alert.alert does nothing in a browser', () => {
    act(() => showAlert('Profil diperbarui', 'Namamu sudah disimpan.'));
    expect(rn.alert).not.toHaveBeenCalled();
    expect(panel()).toBeDefined();
    expect(texts()).toEqual(['Profil diperbarui', 'Namamu sudah disimpan.', 'alertOk']);
  });

  it('runs the chosen button, then closes the panel', () => {
    const onDelete = vi.fn();
    act(() =>
      showAlert('Hapus dompet?', 'Semua transaksinya ikut terhapus.', [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive', onPress: onDelete },
      ])
    );
    press('Hapus');
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(panel()).toBeUndefined();
  });

  it('treats closing the panel as Cancel, so a destructive action never runs by accident', () => {
    const onCancel = vi.fn();
    const onLeave = vi.fn();
    act(() =>
      showAlert('Keluar dari dompet?', undefined, [
        { text: 'Batal', style: 'cancel', onPress: onCancel },
        { text: 'Keluar', style: 'destructive', onPress: onLeave },
      ])
    );
    act(() => panel()!.props.onClose());
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onLeave).not.toHaveBeenCalled();
    expect(panel()).toBeUndefined();
  });

  it('runs the only button when a one-button message is closed, like pressing OK', () => {
    const goBack = vi.fn();
    act(() => showAlert('Berhasil', 'Transaksi tersimpan.', [{ text: 'OK', onPress: goBack }]));
    act(() => panel()!.props.onClose());
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it('shows alerts one after another instead of dropping the second', () => {
    act(() => {
      showAlert('Gagal menyimpan');
      showAlert('Coba lagi nanti');
    });
    expect(texts()).toContain('Gagal menyimpan');
    expect(texts()).not.toContain('Coba lagi nanti');
    press('alertOk');
    expect(texts()).toContain('Coba lagi nanti');
  });

  it('still shows the next alert when the first one is closed from the backdrop', () => {
    act(() => {
      showAlert('Pertama');
      showAlert('Kedua');
    });
    act(() => panel()!.props.onClose());
    expect(panel()).toBeDefined();
    expect(texts()).toContain('Kedua');
  });

  it('puts the action first in red when it is destructive, and Cancel last as a plain button', () => {
    act(() =>
      showAlert('Hapus transaksi?', undefined, [
        { text: 'Batal', style: 'cancel' },
        { text: 'Hapus', style: 'destructive' },
      ])
    );
    expect(buttons().map(label)).toEqual(['Hapus', 'Batal']);
    expect(flatten(buttons()[0].props.style).backgroundColor).toBe(Colors.expense);
    expect(flatten(buttons()[1].props.style).backgroundColor).toBeUndefined();
  });
});

describe('alert host', () => {
  it('is mounted once at the root, so an alert shows on every screen', () => {
    const layout = readFileSync(join(__dirname, '..', '..', 'app', '_layout.tsx'), 'utf8');
    expect(layout).toContain("import AppAlertHost from '@/components/AppAlertHost'");
    expect(layout.match(/<AppAlertHost \/>/g)).toHaveLength(1);
  });
});
