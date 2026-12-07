import { describe, expect, it } from 'vitest';
import type { SeatingOrder } from '../contracts';
import { paidSentHeld } from './held-paid';

// ⚠️ 02b v1.0.46 DN-B49 (QA12-6): the one place that says a held round was sent by the bill's Paid.
const r = (x: Partial<SeatingOrder>): SeatingOrder => ({ order_id: 'O', held: false, billed: false, cancelled: false, held_after: null, lines: [], ...x }) as unknown as SeatingOrder;

describe('[02b v1.0.46 DN-B49] paidSentHeld', () => {
  it('a naan-after-karahi round held and billed → "naan"; any other held + billed → "items"; naan wins', () => {
    expect(paidSentHeld([r({ held: true, billed: true, held_after: 'karahi' })])).toBe('dn.held.paid_naan');
    expect(paidSentHeld([r({ held: true, billed: true })])).toBe('dn.held.paid_items');
    expect(paidSentHeld([r({ held: true, billed: true }), r({ order_id: 'N', held: true, billed: true, held_after: 'karahi' })])).toBe('dn.held.paid_naan');
  });
  it('held but not billed, sent by hand (held = false), or cancelled → no line', () => {
    expect(paidSentHeld([r({ held: true, billed: false })])).toBeNull();
    expect(paidSentHeld([r({ held: false, billed: true })])).toBeNull();
    expect(paidSentHeld([r({ held: true, billed: true, cancelled: true })])).toBeNull();
    expect(paidSentHeld([])).toBeNull();
  });
});
