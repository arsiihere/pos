import { describe, expect, it } from 'vitest';
import { loadFailed } from './parts';

// ⚠️ 05 v1.0.68 QA11-8 (R11-8): between the days (Day 1 closed, Day 2 not started) the X answers BUSINESS_DAY_NOT_OPEN —
// that is no failure: no manager screen says "Bills didn't load" for it (and Try again has nothing to clear).
describe('[05 v1.0.68 QA11-8 (R11-8)] loadFailed', () => {
  it('BUSINESS_DAY_NOT_OPEN is not a load failure; a network or any other error is', () => {
    expect(loadFailed({ ok: true })).toBe(false);
    expect(loadFailed({ ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } } as never)).toBe(false);
    expect(loadFailed({ ok: false, error: { kind: 'network' } } as never)).toBe(true);
    expect(loadFailed({ ok: false, error: { kind: 'api', status: 500, code: 'INTERNAL', details: {} } } as never)).toBe(true);
  });
});
