import { describe, expect, it } from 'vitest';
import type { Draft } from './contracts';
import { afterSignIn, keptUnsentOf } from './kept-unsent';

const draft = (o: Partial<Draft>): Draft => ({ draft_id: 'D1', device_id: 'DEV', staff_id: 'S1', order_type: 'dine_in', cart: { lines: [] }, updated_at: 1, held: false, ...o });
const inflight = { command_id: 'C1', payload: { order_id: 'O1' } } as unknown as Draft['inflight'];

describe('[02a v1.1.23 DN-74] the restored unsent order after sign-in', () => {
  it('a kept free-table cart with a Send in flight is the restored unsent order (its free-table route)', () => {
    const kept = keptUnsentOf([draft({ free_table: true, table_id: 'TBL-7', table_name: 'T7', party_size: 2, inflight })]);
    expect(kept).toEqual({ table_id: 'TBL-7', table_name: 'T7', href: '/order/dine_in/TBL-7?free=1&guests=2' });
  });

  it('none: no Send in flight, a held draft, a seated table\'s draft, a takeaway', () => {
    expect(keptUnsentOf([draft({ free_table: true, table_id: 'TBL-7' })])).toBeNull();
    expect(keptUnsentOf([draft({ free_table: true, table_id: 'TBL-7', inflight, held: true })])).toBeNull();
    expect(keptUnsentOf([draft({ seating_id: 'SEAT-1', inflight })])).toBeNull();
    expect(keptUnsentOf([draft({ order_type: 'takeaway', inflight })])).toBeNull();
  });

  it('the newest kept one when there are two', () => {
    const kept = keptUnsentOf([
      draft({ draft_id: 'A', free_table: true, table_id: 'TBL-2', table_name: 'T2', inflight, updated_at: 5 }),
      draft({ draft_id: 'B', free_table: true, table_id: 'TBL-7', table_name: 'T7', inflight, updated_at: 9 }),
    ]);
    expect(kept?.table_name).toBe('T7');
  });

  it('no action since the sign-in → open it; the person acted → stay (the floor notice); none kept → the landing', () => {
    const kept = keptUnsentOf([draft({ free_table: true, table_id: 'TBL-7', table_name: 'T7', inflight })])!;
    expect(afterSignIn(kept, false)).toEqual({ kind: 'open', kept });
    expect(afterSignIn(kept, true)).toEqual({ kind: 'stay', kept });
    expect(afterSignIn(null, true)).toEqual({ kind: 'landing' });
    expect(afterSignIn(null, false)).toEqual({ kind: 'landing' });
  });
});
