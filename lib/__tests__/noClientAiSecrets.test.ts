import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * babel-preset-expo inlines every EXPO_PUBLIC_* reference into the shipped bundle, which is
 * how an AI API key and a tunnel host ended up readable in the web build. Nothing in app
 * code may read an AI secret or endpoint from the client.
 */
const ROOT = join(__dirname, '..', '..');
const sources = ['lib/gemini.ts', 'lib/otterData.ts', 'lib/otterQuery.ts', 'api/ai-chat.js'];

describe('client bundle carries no AI credentials', () => {
  it.each(sources)('%s does not read an AI key from the client env', file => {
    const src = readFileSync(join(ROOT, file), 'utf8');
    expect(src).not.toMatch(/EXPO_PUBLIC_AI_API_KEY/);
    expect(src).not.toMatch(/EXPO_PUBLIC_GEMINI_API_KEY/);
    expect(src).not.toMatch(/NINEROUTER_KEY/);
  });

  it('the receipt scan has no direct vision fallback', () => {
    const src = readFileSync(join(ROOT, 'lib/gemini.ts'), 'utf8');
    expect(src).not.toMatch(/Direct AI vision fallback/);
    expect(src).not.toMatch(/EXPO_PUBLIC_AI_TAILSCALE_URL/);
    expect(src).toContain('proxyEndpoint()');
  });
});
