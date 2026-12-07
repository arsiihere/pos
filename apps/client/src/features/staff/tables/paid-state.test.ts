import { describe, expect, it } from 'vitest';
import { paidState } from './paid-state';

// ⚠️ 02a v1.1.18 DN-47 (QA12-1): THE paid-state rule
describe('[02a v1.1.18 DN-47] paidState', () => {
  it('[02a v1.1.18 DN-47] not paid → null; paid with food owed → coming n; paid with nothing owed → paid', () => {
    expect(paidState({ state: 'ORDERED', food_pending: false, unserved_count: 3 })).toBeNull();
    expect(paidState({ state: 'BILL_REQUESTED' })).toBeNull();
    expect(paidState({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 1 })).toEqual({ kind: 'coming', n: 1 });
    expect(paidState({ state: 'NEEDS_CLEANING', food_pending: false, unserved_count: 0 })).toEqual({ kind: 'paid' });
    expect(paidState({ state: 'NEEDS_CLEANING' })).toEqual({ kind: 'paid' });
    // the sheet's live BillClosed patch may carry unserved_count before food_pending: count wins
    expect(paidState({ state: 'NEEDS_CLEANING', unserved_count: 2 })).toEqual({ kind: 'coming', n: 2 });
  });
});
