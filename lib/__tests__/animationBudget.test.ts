import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * An infinite Reanimated loop keeps the UI thread producing frames forever, so Android
 * re-composites the whole screen on every vsync even while the user does nothing.
 * Loops must be finite unless they only live while something is loading.
 */
const ROOT = join(__dirname, '..', '..');
const LOADING_ONLY = new Set(['components/Skeleton.tsx']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Second top-level argument of every `withRepeat(` call in a source file. */
function repeatCounts(src: string): string[] {
  const counts: string[] = [];
  let from = 0;
  for (;;) {
    const start = src.indexOf('withRepeat(', from);
    if (start < 0) return counts;
    let depth = 0;
    let arg = 0;
    let current = '';
    for (let i = start + 'withRepeat('.length; i < src.length; i++) {
      const ch = src[i];
      if ('([{'.includes(ch)) depth++;
      if (')]}'.includes(ch)) {
        if (depth === 0) break;
        depth--;
      }
      if (ch === ',' && depth === 0) {
        if (arg === 1) break;
        arg++;
        current = '';
        continue;
      }
      if (arg === 1) current += ch;
    }
    counts.push(current.trim() || '<default>');
    from = start + 1;
  }
}

describe('animation budget', () => {
  const files = ['app', 'components']
    .flatMap(dir => sourceFiles(join(ROOT, dir)))
    .map(path => ({ path: relative(ROOT, path).replace(/\\/g, '/'), src: readFileSync(path, 'utf8') }))
    .filter(f => f.src.includes('withRepeat('));

  it('finds the Reanimated loops it is meant to police', () => {
    expect(files.map(f => f.path)).toContain('components/MascotOverlay.tsx');
  });

  it.each(files.filter(f => !LOADING_ONLY.has(f.path)).map(f => [f.path, f.src] as const))(
    '%s only runs finite withRepeat loops',
    (_, src) => {
      for (const count of repeatCounts(src)) {
        // withRepeat's default count is 2; -1 / Infinity / a missing count elsewhere loops forever.
        expect(count, `withRepeat count "${count}"`).toMatch(/^[1-9]\d*$/);
      }
    },
  );
});
