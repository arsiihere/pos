import { createRequire } from 'node:module';

// A DOM for a client test that has to run in the node environment: a test that drives the REAL hub in-process (08c
// u3, test #35's real-route half). Under jsdom, vite's web transform rewrites the hub's `new URL(…, import.meta.url)`
// into an asset URL and the hub cannot load, so such a test opts into `@vitest-environment node` and imports this
// module FIRST (before react-dom), which installs a jsdom window's globals on globalThis.
type Win = Window & typeof globalThis;
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new (html: string, o?: { url?: string; pretendToBeVisual?: boolean }) => { window: Win } };

const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://hub.local/admin/food-cost/', pretendToBeVisual: true });
const g = globalThis as unknown as Record<string, unknown>;
for (const key of ['window', 'document', 'navigator', 'location', 'sessionStorage', 'localStorage', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia'] as const) {
  if (key === 'navigator' && g['navigator'] !== undefined) {
    Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
    continue;
  }
  const value = (window as unknown as Record<string, unknown>)[key];
  g[key] = typeof value === 'function' && !/^[A-Z]/.test(key) ? (value as (...a: unknown[]) => unknown).bind(window) : value;
}
if (typeof g['matchMedia'] !== 'function') {
  g['matchMedia'] = (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  (window as unknown as Record<string, unknown>)['matchMedia'] = g['matchMedia'];
}
