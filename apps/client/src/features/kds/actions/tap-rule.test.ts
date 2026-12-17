import { UNDO_DONE_MS } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { CONFIRM_MS, confirmShown, guardEnd, guarded, UNDO_GUARD_MS } from './tap-rule';

// ⚠️ 03b v1.0.42 KQ24-7 (QA24-7): one tap rule for the Pass and the KDS
describe('[03b v1.0.42 KQ24-7] the tap rule', () => {
  // ⚠️ 03b v1.0.48 KQ28-4 (QA27 #27): the ask waits 30 s (the Undo window's length) for a slow second tap; was 5 s
  it('[03b v1.0.48 KQ28-4] the ask shows 30 s (still never forever); the guard of a button in the tapped one\'s place is 2.5 s', () => {
    expect(CONFIRM_MS).toBe(30_000);
    expect(CONFIRM_MS).toBe(UNDO_DONE_MS);
    expect(UNDO_GUARD_MS).toBe(2_500);
    expect(confirmShown(1_000, 1_000 + 20_000)).toBe(true); // QA27 #27: a slow second tap
    expect(confirmShown(1_000, 1_000 + 29_999)).toBe(true);
    expect(confirmShown(1_000, 1_000 + 30_000)).toBe(false);
    expect(guarded(1_000, 2_500)).toBe(true); // QA24-7: the second tap 1.5 s later
    expect(guarded(1_000, 3_499)).toBe(true);
    expect(guarded(1_000, 3_500)).toBe(false);
    expect(guarded(null, 0)).toBe(false);
    expect(guardEnd(1_000, 2_000)).toBe(3_500);
    expect(guardEnd(1_000, 3_500)).toBeNull();
  });
});
