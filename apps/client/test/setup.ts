import { afterEach } from 'vitest';
import { resetGridStore } from '../src/features/kds/fixed-grid';
import { PASS_FILTER_KEY } from '../src/features/pass/order-filter';

// R23: React's act() warns unless the test environment says it runs act.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ⚠️ 03b v1.0.43 KQ25-1: the grid slot maps and the Pass filter are kept per device (module store + localStorage); every
// test starts on a fresh device
afterEach(() => {
  resetGridStore();
  try {
    globalThis.localStorage?.removeItem(PASS_FILTER_KEY);
  } catch {
    // no storage in this environment
  }
});
