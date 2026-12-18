import { describe, expect, it } from 'vitest';
import * as domain from './index';
import { SLIP_THRESHOLD_DEFAULT_MS, isRunningLate, nextFoodAt, lateLevel, lateMinutes, waiterLate, type PromisedRound } from './late';

// 03a v1.2.17 L-6, L-7, L-8; ⚠️ 03a v1.2.18 LN-1 / LN-2: the one "running late" rule — NOW past the promise P.
const M = 60_000;
const P = Date.UTC(2026, 11, 5, 10, 59); // 3:59 PM PKT

describe('[03a v1.2.18 LN-1] isRunningLate / lateLevel (now, not the projection)', () => {
  it('[L-7] slip_threshold_ms default 120 000, exported from @pos/domain', () => {
    expect(SLIP_THRESHOLD_DEFAULT_MS).toBe(120_000);
    expect(domain.SLIP_THRESHOLD_DEFAULT_MS).toBe(120_000);
    expect(domain.isRunningLate).toBe(isRunningLate);
    expect(domain.waiterLate).toBe(waiterLate);
    expect(domain.nextFoodAt).toBe(nextFoodAt);
  });

  it('[03a v1.2.18 LN-1] late only when now passes P + threshold (strict)', () => {
    const base = { in_flight: true, promise_ms: P, threshold_ms: 2 * M };
    expect(lateLevel(P, 2 * M)).toBe(P + 2 * M);
    expect(isRunningLate({ ...base, now_ms: P + 2 * M })).toBe(false);
    expect(isRunningLate({ ...base, now_ms: P + 2 * M + 1 })).toBe(true);
    // QA2 5:29: P 5:38, now 5:29 → never late, whatever the engine projects
    expect(isRunningLate({ ...base, threshold_ms: 0, now_ms: P - 9 * M })).toBe(false);
  });

  it('[03a v1.2.18 LN-1] never late without a promise or for a line not in flight', () => {
    expect(isRunningLate({ in_flight: true, promise_ms: null, now_ms: P + 60 * M, threshold_ms: 0 })).toBe(false);
    expect(isRunningLate({ in_flight: false, promise_ms: P, now_ms: P + 60 * M, threshold_ms: 0 })).toBe(false);
  });
});

describe('[03a v1.2.18 LN-2] lateMinutes / waiterLate', () => {
  it('[03a v1.2.18 LN-2] lateMinutes = ceil((now − P) / 1 min), never below 0', () => {
    expect(lateMinutes(P + 6 * M, P)).toBe(6);
    expect(lateMinutes(P + 6 * M + 1, P)).toBe(7);
    expect(lateMinutes(P + 1, P)).toBe(1);
    expect(lateMinutes(P - 5 * M, P)).toBe(0);
  });

  it('[03a v1.2.18 LN-2] waiterLate: threshold 0; minutes from P + 1 ms, null at P, before it, without P or not in flight', () => {
    expect(waiterLate({ in_flight: true, promise_ms: P, now_ms: P })).toBeNull();
    expect(waiterLate({ in_flight: true, promise_ms: P, now_ms: P - 3 * M })).toBeNull();
    expect(waiterLate({ in_flight: true, promise_ms: P, now_ms: P + 1 })).toBe(1);
    expect(waiterLate({ in_flight: true, promise_ms: P, now_ms: P + 2 * M + 1 })).toBe(3);
    expect(waiterLate({ in_flight: false, promise_ms: P, now_ms: P + 9 * M })).toBeNull();
    expect(waiterLate({ in_flight: true, promise_ms: null, now_ms: P + 9 * M })).toBeNull();
  });
});

// ⚠️ 02a v1.1.29 DN-87 (QA21-14): the earliest promise still owed (was DN-B39's foodTogetherAt, the latest)
describe('[02a v1.1.29 DN-87] nextFoodAt', () => {
  const r = (over: Partial<PromisedRound>): PromisedRound => ({ promise_ms: P, held: false, cancelled: false, cooking: true, ...over });

  it('[QA21-14] the EARLIEST promise over the live, not held rounds with food still to cook: a second round never moves it later', () => {
    expect(nextFoodAt([r({ promise_ms: P }), r({ promise_ms: P + 10 * M })])).toBe(P);
    expect(nextFoodAt([r({ promise_ms: P + 5 * M }), r({ promise_ms: P + 2 * M })])).toBe(P + 2 * M);
  });

  it('a round with nothing left to cook (at the Pass, handed over, served) is no longer owed; a paid round still cooking is', () => {
    expect(nextFoodAt([r({ cooking: false }), r({ promise_ms: P + 10 * M })])).toBe(P + 10 * M);
    expect(nextFoodAt([r({ promise_ms: P + 3 * M })])).toBe(P + 3 * M);
  });

  it('held, cancelled and unpromised rounds do not count; none → null', () => {
    const early = P - 30 * M;
    expect(nextFoodAt([r({}), r({ promise_ms: early, held: true })])).toBe(P);
    expect(nextFoodAt([r({}), r({ promise_ms: early, cancelled: true })])).toBe(P);
    expect(nextFoodAt([r({}), r({ promise_ms: null })])).toBe(P);
    expect(nextFoodAt([])).toBeNull();
    expect(nextFoodAt([r({ cooking: false })])).toBeNull();
  });
});
