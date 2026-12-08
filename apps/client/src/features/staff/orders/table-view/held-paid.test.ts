import { describe, expect, it } from 'vitest';
import type { SeatingOrder } from '../contracts';
import { paidSentHeld, removedAtCounter } from './held-paid';

// ⚠️ 02b v1.0.46 DN-B49 (QA12-6): the one place that says a held round was sent by the bill's Paid.
const r = (x: Partial<SeatingOrder>): SeatingOrder => ({ order_id: 'O', held: false, billed: false, cancelled: false, held_after: null, lines: [], ...x }) as unknown as SeatingOrder;

describe('[02b v1.0.46 DN-B49] paidSentHeld', () => {
  // the hub's reads say held = false on a billed round (S6b); `held_paid` is the hub's fact (QA12 build shots)
  it('the hub\'s held_paid after_karahi → "naan"; plain → "items"; naan wins', () => {
    expect(paidSentHeld([r({ billed: true, held_paid: 'after_karahi' })])).toBe('dn.held.paid_naan');
    expect(paidSentHeld([r({ billed: true, held_paid: 'plain' })])).toBe('dn.held.paid_items');
    expect(paidSentHeld([r({ billed: true, held_paid: 'plain' }), r({ order_id: 'N', billed: true, held_paid: 'after_karahi' })])).toBe('dn.held.paid_naan');
  });
  it('held_paid null or absent (an older hub), or a cancelled round → no line', () => {
    expect(paidSentHeld([r({ held: true, billed: false, held_paid: null })])).toBeNull();
    expect(paidSentHeld([r({ billed: true })])).toBeNull();
    expect(paidSentHeld([r({ billed: true, held_paid: 'plain', cancelled: true })])).toBeNull();
    expect(paidSentHeld([])).toBeNull();
  });
});

describe('[05 v1.0.72 QA14-12] removedAtCounter', () => {
  it('sums the hub\'s held_removed over the seating\'s rounds (a removed round is cancelled, still counted); none / absent → 0', () => {
    expect(removedAtCounter([r({ cancelled: true, held_removed: 4 })])).toBe(4);
    expect(removedAtCounter([r({ cancelled: true, held_removed: 4 }), r({ order_id: 'N', held_removed: 1 })])).toBe(5);
    expect(removedAtCounter([r({}), r({ order_id: 'N', held: true })])).toBe(0);
  });
});
