import { describe, expect, it } from 'vitest';
import { paidState, paidWordKey } from './paid-state';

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

// ⚠️ 02a v1.1.20 DN-58 (QA14-14 MAJOR): a bill returned in full reads "Refunded", never "Paid · 1 coming"
describe('[02a v1.1.20 DN-58] refunded', () => {
  it('[02a v1.1.20 DN-58] refunded with nothing owed → Refunded; the words: Paid · N coming / Paid / Refunded', () => {
    const r = paidState({ state: 'NEEDS_CLEANING', food_pending: false, unserved_count: 0, refunded: true });
    expect(r).toEqual({ kind: 'paid', refunded: true });
    expect(paidWordKey(r!)).toBe('dn.st.refunded');
    expect(paidWordKey({ kind: 'paid' })).toBe('dn.st.clean'); // ⚠️ 02a v1.1.33 DN-100 (QA25T-7): "To clean", was "Paid"
    expect(paidWordKey({ kind: 'coming', n: 1 })).toBe('dn.st.paid_n');
    expect(paidState({ state: 'ORDERED', refunded: true })).toBeNull();
  });
});
