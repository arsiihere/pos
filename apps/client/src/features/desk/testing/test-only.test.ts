import { describe, expect, it } from 'vitest';

// 05 v1.0.43 (PHASE 2): the desk's in-memory hub fakes are test doubles only — no app file imports `desk/testing/`.

const sources = import.meta.glob(['../../../**/*.{ts,tsx}', '!../../../**/*.test.{ts,tsx}', '!../../../**/testing/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('[05 v1.0.43] desk fakes stay out of the app', () => {
  it('no non-test source imports from desk/testing', () => {
    const offenders = Object.entries(sources)
      .filter(([, text]) => /from\s+['"][^'"]*desk\/testing\/|from\s+['"]\.{1,2}\/(\.\.\/)*testing\//.test(text))
      .map(([file]) => file);
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });

  it('no app source reads a build-shot fixture hook', () => {
    const offenders = Object.entries(sources)
      .filter(([, text]) => /__POS_DESK_[A-Z0-9_]*FIXTURE__|__POS_DESK_FX__/.test(text))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });
});
