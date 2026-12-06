import { describe, expect, it } from 'vitest';

// 05 v1.0.43 DU-25 (PHASE 2): fixtures out of the app — the phone's fake lives in desk/testing/ and only tests import
// it; the PHASE 1 build-shot switch `__POS_DESK_U4_FIXTURE__` is gone from the app.

const APP = import.meta.glob(['../../../**/*.{ts,tsx}', '!../../../**/*.test.*', '!../testing/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
/** a file of the desk feature (the glob keys are relative to this folder) */
const inDesk = (path: string) => path.startsWith('./') || /^\.\.\/(?!\.\.)/.test(path);

describe('[05 v1.0.43 DU-25] no fixture in the app', () => {
  it('reads the app sources (the glob is not empty)', () => {
    expect(Object.keys(APP)).toContain('./PhoneRoute.tsx');
    expect(Object.keys(APP).length).toBeGreaterThan(50);
  });

  it('no app file imports from desk/testing/', () => {
    const offenders = Object.entries(APP)
      .filter(([path, text]) => /['"][^'"]*desk\/testing\//.test(text) || (inDesk(path) && /['"](\.\.?\/)+testing\//.test(text)))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('no app file reads window.__POS_DESK_U4_FIXTURE__', () => {
    expect(Object.entries(APP).filter(([, text]) => text.includes('__POS_DESK_U4_FIXTURE__')).map(([path]) => path)).toEqual([]);
  });
});
