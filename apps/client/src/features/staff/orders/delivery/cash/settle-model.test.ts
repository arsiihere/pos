import { describe, expect, it } from 'vitest';
import type { RiderCash } from './model';
import { settleCount, settlePayload, settleReady, type SettleTaps } from './settle-model';

// 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 SettleRider, §8 desk Riders (frames RiderReturn, RiderReturnFix, SettleExact,
// SettleShort, BuyerId): what the cashier tapped → what the rider should bring, the count's verdict, #8's payload.

const rider: RiderCash = {
  staff_id: 'S_RIDER',
  name: 'Faisal',
  out_since: 1_000,
  out_now: 1,
  phone_has_trip: false,
  deliveries: [
    { order_id: 'D3', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: null, token_label: 'D3', state: 'delivered', door_dues: [{ mode_ids: ['JAZZ'], due_minor: 132_000 }], area_name: 'Garden', paid: false, cash_due_minor: 132_000, delivered_at: 2_000 },
    { order_id: 'D4', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: null, token_label: 'D4', state: 'delivered', door_dues: [{ mode_ids: ['JAZZ', 'BANK'], due_minor: 248_000 }], area_name: 'Garden', paid: false, cash_due_minor: 248_000, delivered_at: 2_000 },
    { order_id: 'D5', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: 'B5', token_label: 'D5', state: 'delivered', door_dues: [], area_name: 'Uni', paid: true, cash_due_minor: 0, delivered_at: 2_000 },
    { order_id: 'D6', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: null, token_label: 'D6', state: 'out', door_dues: [{ mode_ids: [], due_minor: 165_000 }], area_name: 'Uni', paid: false, cash_due_minor: 165_000, delivered_at: null },
  ],
  came_back: [],
  floats: [{ trip_id: 'T1', float_minor: 200_000, dispatched_at: 1_000 }],
  should_bring_minor: 745_000,
  short_today_minor: 0,
  receivables: [],
};

const none: SettleTaps = { door_paid: {}, buyers: {} };

describe('[12 v1.6 S-4, S-12, §8] settle model', () => {
  it('should bring = Σ cash due of the unpaid keys not paid at the door + Σ floats (the hub formula)', () => {
    expect(settleCount(rider, none, 0).should_minor).toBe(132_000 + 248_000 + 165_000 + 200_000);
    const paid = settleCount(rider, { ...none, door_paid: { D4: { mode_id: 'BANK', reference: 'TX 48K291' } } }, 0);
    expect(paid.should_minor).toBe(132_000 + 165_000 + 200_000);
  });

  it('the verdict: left to count (nothing counted), exact, short by, extra', () => {
    expect(settleCount(rider, none, 0).verdict).toEqual({ kind: 'left', minor: 745_000 });
    expect(settleCount(rider, none, 745_000).verdict).toEqual({ kind: 'exact' });
    expect(settleCount(rider, none, 730_000).verdict).toEqual({ kind: 'short', minor: 15_000 });
    expect(settleCount(rider, none, 750_000).verdict).toEqual({ kind: 'extra', minor: 5_000 });
  });

  it('ready: a short needs a reason; "other" needs its note; a door payment needs its reference; nothing to settle → not ready', () => {
    expect(settleReady(rider, none, 745_000, { reason: null, note: '' })).toBe('ok');
    expect(settleReady(rider, none, 730_000, { reason: null, note: '' })).toBe('short_reason');
    expect(settleReady(rider, none, 730_000, { reason: 'other', note: ' ' })).toBe('short_note');
    expect(settleReady(rider, none, 730_000, { reason: 'lost', note: '' })).toBe('ok');
    expect(settleReady(rider, { ...none, door_paid: { D4: { mode_id: 'BANK', reference: '' } } }, 745_000, { reason: null, note: '' })).toBe('door_reference');
    expect(settleReady(rider, none, 0, { reason: null, note: '' })).toBe('count');
    expect(settleReady({ ...rider, deliveries: [], floats: [] }, none, 0, { reason: null, note: '' })).toBe('nothing');
  });

  it('#8 payload: every OUT / DELIVERED key and every float trip; given; the cash mode; reason only for a short; door_paid and buyers only when tapped', () => {
    const p = settlePayload(rider, { door_paid: { D4: { mode_id: 'BANK', reference: ' TX 48K291 ' } }, buyers: { D3: { name: 'Usman', type: 'NTN', value: '1234567-8' } } }, 547_000, { reason: null, note: '' }, { settlement_id: 'S1', attempt_id: 'A1', mode_id: 'CASH' });
    expect(p).toEqual({
      settlement_id: 'S1',
      attempt_id: 'A1',
      rider_staff_id: 'S_RIDER',
      order_ids: ['D3', 'D4', 'D5', 'D6'],
      trip_ids: ['T1'],
      given_minor: 547_000,
      mode_id: 'CASH',
      door_paid: [{ order_id: 'D4', mode_id: 'BANK', reference: 'TX 48K291' }],
      buyers: [{ order_id: 'D3', name: 'Usman', tax_id: { type: 'NTN', value: '1234567-8' } }],
    });
    const short = settlePayload(rider, none, 730_000, { reason: 'other', note: ' gave one customer 150 extra ' }, { settlement_id: 'S2', attempt_id: 'A2', mode_id: 'CASH', short_approval_alert_id: 'AL1' });
    expect(short).toMatchObject({ short_reason_code: 'other', short_reason_note: 'gave one customer 150 extra', short_approval_alert_id: 'AL1' });
    expect(short).not.toHaveProperty('door_paid');
    expect(settlePayload(rider, none, 745_000, { reason: 'lost', note: '' }, { settlement_id: 'S3', attempt_id: 'A3', mode_id: 'CASH' })).not.toHaveProperty('short_reason_code');
  });
});
