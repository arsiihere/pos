import { describe, expect, it } from 'vitest';
import { cashModes, repayCheck, riderRows, ridersOnDesk, writeOffCheck, type RiderCash } from './model';

// 12 v1.5 §8 desk Riders (§11 task 11b; frames RiderReturn, DebtRepay): the Riders section of the desk rail from Q2
// `rider-cash`, and the checks of #9 RepayRiderShort / #10 WriteOffRiderShort before they are sent.

const rider = (o: Partial<RiderCash> = {}): RiderCash => ({
  staff_id: 'S_F',
  name: 'Faisal',
  out_since: 1_000,
  out_now: 2,
  phone_has_trip: false,
  deliveries: [
    { order_id: 'O3', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: 'B3', token_label: 'D3', state: 'delivered', door_dues: [], area_name: 'Garden Block', paid: false, cash_due_minor: 132_000, delivered_at: 2_000 },
    { order_id: 'O5', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: 'B5', token_label: 'D5', state: 'out', door_dues: [], area_name: 'University Road', paid: true, cash_due_minor: 0, delivered_at: null },
  ],
  came_back: [],
  floats: [{ trip_id: 'T1', float_minor: 200_000, dispatched_at: 1_000 }],
  should_bring_minor: 332_000,
  short_today_minor: 0,
  receivables: [],
  ...o,
});

describe('[12 v1.5 §8 desk Riders] riderRows', () => {
  it('one row per rider: orders (out + delivered + came back), back when nothing is out, should bring, owes', () => {
    const rows = riderRows([
      rider(),
      rider({ staff_id: 'S_N', name: 'Naveed', out_now: 0, out_since: null, came_back: [{ order_id: 'O9', trip_id: 'T1', bag: 'here', token_label: 'D9', area_name: 'Old Town', reason: 'refused', cash_due_minor: 100_000 }], receivables: [{ receivable_id: 'R1', open_minor: 15_000, business_date: '2026-12-08' }, { receivable_id: 'R2', open_minor: 5_000, business_date: '2026-12-10' }] }),
    ]);
    expect(rows).toEqual([
      { staff_id: 'S_F', name: 'Faisal', orders: 2, back: false, out_since: 1_000, bring_minor: 332_000, owes_minor: 0, came_back: 0 },
      { staff_id: 'S_N', name: 'Naveed', orders: 3, back: true, out_since: null, bring_minor: 332_000, owes_minor: 20_000, came_back: 1 },
    ]);
  });

  it('a rider with only an old short (nothing out today) still has a row', () => {
    const rows = riderRows([rider({ out_now: 0, out_since: null, deliveries: [], floats: [], should_bring_minor: 0, receivables: [{ receivable_id: 'R1', open_minor: 15_000, business_date: '2026-12-08' }] })]);
    expect(rows).toEqual([{ staff_id: 'S_F', name: 'Faisal', orders: 0, back: true, out_since: null, bring_minor: 0, owes_minor: 15_000, came_back: 0 }]);
  });
});

describe('[12 v1.4 #9, #10] checks before sending', () => {
  it('repay: at least 1, never more than is open (RIDER_RECEIVABLE_EXCEEDED on the hub)', () => {
    expect(repayCheck(0, 15_000)).toBe('zero');
    expect(repayCheck(15_001, 15_000)).toBe('over');
    expect(repayCheck(15_000, 15_000)).toBe('ok');
    expect(repayCheck(5_000, 15_000)).toBe('ok');
  });

  it('write off: a reason; "other" needs a note (the hub refuses it without one)', () => {
    expect(writeOffCheck(null, '')).toBe(false);
    expect(writeOffCheck('left_job', '')).toBe(true);
    expect(writeOffCheck('other', '  ')).toBe(false);
    expect(writeOffCheck('other', 'paid by his brother')).toBe(true);
  });

  it('cash modes only (the hub refuses a non-cash repay: PAYMENT_MODE_INVALID)', () => {
    const modes = [
      { mode_id: 'cash', name: 'Cash', payment_class: 'cash' as const, is_active: true, sort_order: 1 },
      { mode_id: 'jazz', name: 'JazzCash', payment_class: 'digital' as const, is_active: true, sort_order: 2 },
    ];
    expect(cashModes(modes).map((m) => m.mode_id)).toEqual(['cash']);
  });
});

describe('[12 v1.5 §8] ridersOnDesk', () => {
  it('only with delivery on and settle-rider-cash (Q2 refuses everyone else)', () => {
    const on = { delivery: { enabled: true } };
    expect(ridersOnDesk(on, (p) => p === 'settle-rider-cash')).toBe(true);
    expect(ridersOnDesk(on, () => false)).toBe(false);
    expect(ridersOnDesk({ delivery: { enabled: false } }, () => true)).toBe(false);
    expect(ridersOnDesk(null, () => true)).toBe(false);
  });
});
