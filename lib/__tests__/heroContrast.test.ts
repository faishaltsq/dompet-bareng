import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A status pill that sits on the brown/green/coral hero cards cannot use a translucent
 * background with green or red text: on the hero's own colour the pair measures ~1:1 and
 * the label disappears (it shipped once on Beranda, Statistik and the detail screen).
 */
const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const styleBlock = (src: string, name: string) => {
  const at = src.indexOf(`\n  ${name}: {`);
  expect(at, `${name} style`).toBeGreaterThan(-1);
  const end = src.indexOf('\n  },', at);
  return src.slice(at, end);
};

describe('hero status pills', () => {
  it.each([
    ['app/(tabs)/index.tsx', ['desktopBadgeGreen', 'desktopBadgeRed']],
    ['app/(tabs)/statistics.tsx', ['desktopBadgeGreen', 'desktopBadgeRed']],
  ])('%s: hero badges are opaque and keep the status colour readable', (file, names) => {
    const src = read(file);
    for (const name of names) {
      const block = styleBlock(src, name);
      expect(block, `${name} must not be a translucent tint`).not.toMatch(/rgba\([^)]*0?\.\d+\s*\)/);
      expect(block).toMatch(/backgroundColor: Colors\.surface/);
    }
    for (const name of ['desktopBadgeGreenText', 'desktopBadgeRedText']) {
      const block = styleBlock(src, name);
      expect(block).not.toMatch(/-?rgba?\(\s*255\s*,\s*255\s*,\s*255/);
      expect(block).toMatch(/color: Colors\.(income|expense)/);
    }
  });

  it('transaction detail: the type badge is opaque with a status-coloured label', () => {
    const src = read('app/transaction/[id].tsx');
    const badge = styleBlock(src, 'heroBadge');
    expect(badge).toMatch(/backgroundColor: Colors\.surface/);
    expect(badge).not.toMatch(/rgba\(255,\s*255,\s*255/);
    expect(src).toContain("color={isIncome ? Colors.income : Colors.expense}");
  });

  it('statistics uses the red badge for a deficit', () => {
    expect(read('app/(tabs)/statistics.tsx')).toContain('balance >= 0 ? s.desktopBadgeGreen : s.desktopBadgeRed');
  });

  it('the floating tooltip stays off the wide layout', () => {
    const src = read('components/MascotOverlay.tsx');
    expect(src).toContain('tooltipText && !modalVisible && !wideLayout &&');
    expect(src).toMatch(/const wideLayout = windowWidth >= 900/);
  });
});
