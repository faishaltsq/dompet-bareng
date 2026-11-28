import { describe, it, expect, vi } from 'vitest';
import { Colors, Shadows, ClayShadowsCss, ClayShadowsAndroid } from '../../constants/theme';

vi.mock('@expo/vector-icons', () => ({ Ionicons: { glyphMap: {} } }));

import { CATEGORY_META } from '../utils';

/** WCAG 2.x relative luminance of a #RRGGBB colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const AA = 4.5;

describe('clay palette contrast (WCAG AA for normal text)', () => {
  const surfaces = {
    background: Colors.background,
    surface: Colors.surface,
    surfaceInset: Colors.surfaceInset,
  };

  it.each(Object.entries(surfaces))('body text tokens are readable on %s', (_, bg) => {
    expect(contrast(Colors.textDark, bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(Colors.textSecondary, bg)).toBeGreaterThanOrEqual(AA);
    expect(contrast(Colors.textMuted, bg)).toBeGreaterThanOrEqual(AA);
    expect(contrast(Colors.primary, bg)).toBeGreaterThanOrEqual(AA);
  });

  it('white text is readable on every saturated button fill', () => {
    for (const fill of [Colors.primary, Colors.primaryDark, Colors.income, Colors.expense, Colors.accentBlue]) {
      expect(contrast(Colors.textOnPrimary, fill)).toBeGreaterThanOrEqual(AA);
    }
  });

  it('money text stays readable on its own soft tint and on the canvas', () => {
    const pairs: Array<[string, string]> = [
      [Colors.income, Colors.incomeSoft],
      [Colors.expense, Colors.expenseSoft],
      [Colors.savingsText, Colors.savingsSoft],
      [Colors.income, Colors.background],
      [Colors.expense, Colors.background],
      [Colors.savingsText, Colors.surface],
    ];
    for (const [fg, bg] of pairs) {
      expect(contrast(fg, bg)).toBeGreaterThanOrEqual(AA);
    }
  });

  it('primary text stays readable on the selected (primarySoft) fill', () => {
    expect(contrast(Colors.primary, Colors.primarySoft)).toBeGreaterThanOrEqual(AA);
    expect(contrast(Colors.textDark, Colors.primarySoft)).toBeGreaterThanOrEqual(7);
  });
});

describe('category colours', () => {
  it.each(Object.entries(CATEGORY_META))('%s text colour is readable on surfaces and on its own tint', (_, meta) => {
    // `color` is used for amounts, percentages and selected-chip labels, not only icons.
    expect(contrast(meta.color, Colors.surface)).toBeGreaterThanOrEqual(AA);
    expect(contrast(meta.color, Colors.background)).toBeGreaterThanOrEqual(AA);
    expect(contrast(meta.color, meta.bg)).toBeGreaterThanOrEqual(AA);
  });

  it('warning text is readable on the warning tint', () => {
    expect(contrast(Colors.warningText, Colors.warningSoft)).toBeGreaterThanOrEqual(AA);
  });
});

describe('clay shadow tokens', () => {
  const SHADOW = /^(inset )?-?\d+px -?\d+px \d+px( -?\d+px)? rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (0|1|0?\.\d+)\)$/;

  it('both platform sets define the same tokens', () => {
    expect(Object.keys(ClayShadowsAndroid).sort()).toEqual(Object.keys(ClayShadowsCss).sort());
  });

  it('Shadows resolves to the CSS set off Android', () => {
    expect(Shadows).toBe(ClayShadowsCss);
  });

  it.each(Object.entries(ClayShadowsCss))('css %s uses boxShadow only', (_, token) => {
    expect(Object.keys(token)).toEqual(['boxShadow']);
  });

  it.each(Object.entries(ClayShadowsCss).filter(([name]) => name !== 'none'))(
    'css %s is a valid comma-separated CSS box-shadow list',
    (_, token) => {
      const layers = (token.boxShadow ?? '').split(/,\s*(?![^(]*\))/);
      expect(layers.length).toBeGreaterThan(0);
      for (const layer of layers) {
        expect(layer.trim()).toMatch(SHADOW);
      }
    },
  );

  it('css raised surfaces carry the clay inner highlight and inner shade', () => {
    for (const name of ['card', 'cardSm', 'clayButton', 'hero', 'header'] as const) {
      const shadow = ClayShadowsCss[name].boxShadow;
      expect(shadow).toMatch(/inset 0px -\d+px/); // inner bottom shade
      expect(shadow).toMatch(/inset 0px \d+px/); // inner top highlight
    }
  });

  it.each(Object.entries(ClayShadowsAndroid))('android %s never uses a blurred boxShadow', (_, token) => {
    // On Android every boxShadow layer is a BlurMaskFilter pass behind an anti-aliased
    // clip, replayed on every frame of a scroll: elevation only.
    expect(token).not.toHaveProperty('boxShadow');
    if (token.elevation !== undefined) expect(token.elevation).toBeGreaterThanOrEqual(0);
  });

  it('android keeps the raised hierarchy: sheet > dock > hero > buttons > cards > chips', () => {
    const e = (n: keyof typeof ClayShadowsAndroid) => ClayShadowsAndroid[n].elevation ?? 0;
    expect(e('clayFloat')).toBeGreaterThan(e('header'));
    expect(e('header')).toBeGreaterThan(e('hero'));
    expect(e('hero')).toBeGreaterThan(e('clayButton'));
    expect(e('clayButton')).toBeGreaterThan(e('card'));
    expect(e('card')).toBeGreaterThan(e('cardSm'));
  });
});
