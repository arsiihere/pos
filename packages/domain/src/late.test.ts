import { describe, expect, it } from 'vitest';
import * as domain from './index';
import { SLIP_THRESHOLD_DEFAULT_MS, isRunningLate, lateLevel, lateMinutes } from './late';

// 03a v1.2.17 L-6, L-7, L-8: the one "running late" rule (against the group's promise P, never the kitchen target T).
const M = 60_000;
const P = Date.UTC(2026, 11, 5, 10, 59); // 3:59 PM PKT

describe('[03a v1.2.17 L-6] isRunningLate / lateLevel / lateMinutes', () => {
  it('[L-7] slip_threshold_ms default 120 000, exported from @pos/domain', () => {
    expect(SLIP_THRESHOLD_DEFAULT_MS).toBe(120_000);
    expect(domain.SLIP_THRESHOLD_DEFAULT_MS).toBe(120_000);
    expect(domain.isRunningLate).toBe(isRunningLate);
  });

  it('[L-1] late only when the projected land passes P + threshold (strict)', () => {
    const base = { in_flight: true, promise_ms: P, threshold_ms: 2 * M };
    expect(lateLevel(P, 2 * M)).toBe(P + 2 * M);
    expect(isRunningLate({ ...base, projected_land_ms: P + 2 * M })).toBe(false);
    expect(isRunningLate({ ...base, projected_land_ms: P + 2 * M + 1 })).toBe(true);
    // QA11 Token 11: T 3:56, projected 3:58:00.001 at 3:38 → past T + 2 min, but P (3:59) is safe → not late
    expect(isRunningLate({ ...base, projected_land_ms: P - M + 1 })).toBe(false);
  });

  it('[L-4, L-8] never late without a promise or for a line not in flight', () => {
    expect(isRunningLate({ in_flight: true, promise_ms: null, projected_land_ms: P + 60 * M, threshold_ms: 0 })).toBe(false);
    expect(isRunningLate({ in_flight: false, promise_ms: P, projected_land_ms: P + 60 * M, threshold_ms: 0 })).toBe(false);
  });

  it('[L-2] lateMinutes = ceil((land − P) / 1 min), never below 0', () => {
    expect(lateMinutes(P + 6 * M, P)).toBe(6);
    expect(lateMinutes(P + 6 * M + 1, P)).toBe(7);
    expect(lateMinutes(P + 1, P)).toBe(1);
    expect(lateMinutes(P - 5 * M, P)).toBe(0);
  });
});
