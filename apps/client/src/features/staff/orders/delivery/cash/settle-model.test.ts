import { describe, expect, it } from 'vitest';
import type { RiderCash } from './model';
import { cameBackStops, settleCount, settlePayload, settleReady, type SettleTaps } from './settle-model';

// 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 SettleRider, §8 desk Riders (frames RiderReturn, RiderReturnFix, SettleExact,
// SettleShort, BuyerId): what the cashier tapped → what the rider should bring, the count's verdict, #8's payload.

const rider: RiderCash = {
  staff_id: 'S_RIDER',
  name: 'Faisal',
  out_since: 1_000,
  out_now: 1,
  phone_has_trip: false,
  deliveries: [
    { order_id: 'D3', trip_id: 'T1', rider_said: null, bill_id: null, token_label: 'D3', state: 'delivered', door_dues: [{ mode_ids: ['JAZZ'], due_minor: 132_000 }], area_name: 'Garden', paid: false, cash_due_minor: 132_000, delivered_at: 2_000 },
    { order_id: 'D4', trip_id: 'T1', rider_said: null, bill_id: null, token_label: 'D4', state: 'delivered', door_dues: [{ mode_ids: ['JAZZ', 'BANK'], due_minor: 248_000 }], area_name: 'Garden', paid: false, cash_due_minor: 248_000, delivered_at: 2_000 },
    { order_id: 'D5', trip_id: 'T1', rider_said: null, bill_id: 'B5', token_label: 'D5', state: 'delivered', door_dues: [], area_name: 'Uni', paid: true, cash_due_minor: 0, delivered_at: 2_000 },
    { order_id: 'D6', trip_id: 'T1', rider_said: null, bill_id: null, token_label: 'D6', state: 'out', door_dues: [{ mode_ids: [], due_minor: 165_000 }], area_name: 'Uni', paid: false, cash_due_minor: 165_000, delivered_at: null },
  ],
  came_back: [],
  floats: [{ trip_id: 'T1', float_minor: 200_000, dispatched_at: 1_000 }],
  should_bring_minor: 745_000,
  short_today_minor: 0,
  receivables: [],
};

// ⚠️ 12r v0.10 RC-5: D6 is OUT, so it is answered first
const none: SettleTaps = { door_paid: {}, buyers: {}, stops: { D6: { kind: 'delivered' } } };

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
    const p = settlePayload(rider, { ...none, door_paid: { D4: { mode_id: 'BANK', reference: ' TX 48K291 ' } }, buyers: { D3: { name: 'Usman', type: 'NTN', value: '1234567-8' } } }, 547_000, { reason: null, note: '' }, { settlement_id: 'S1', attempt_id: 'A1', mode_id: 'CASH' });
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

// ⚠️ 12r v0.10 §3.6 RC-5, RC-8 (12r pseudocode 02 `settleReady`): the bags, then the OUT stops, then the money
describe('[12r RC-5, RC-8] what is asked before the total', () => {
  const back = (bag: 'waiting' | 'here' | 'missing' | null): RiderCash => ({ ...rider, came_back: [{ order_id: 'D7', trip_id: 'T1', token_label: 'D7', area_name: 'Uni', reason: 'refused', bag }] });
  const stop = (answer: SettleTaps['stops'][string] | undefined): SettleTaps => ({ ...none, stops: answer === undefined ? {} : { D6: answer } });
  const quiet = { reason: null, note: '' };

  it('a bag not checked comes first; here, missing and an old row do not block', () => {
    expect(settleReady(back('waiting'), stop(undefined), 0, quiet)).toBe('bags');
    for (const bag of ['here', 'missing', null] as const) expect(settleReady(back(bag), none, 745_000, quiet)).toBe('ok');
  });

  it('then every OUT stop, before the count; Came back needs its reason, and a note for Other', () => {
    expect(settleReady(rider, stop(undefined), 0, quiet)).toBe('stops');
    expect(settleReady(rider, stop({ kind: 'came_back', reason: null, note: '' }), 0, quiet)).toBe('stop_reason');
    expect(settleReady(rider, stop({ kind: 'came_back', reason: 'other', note: '  ' }), 0, quiet)).toBe('stop_note');
    expect(settleReady(rider, stop({ kind: 'came_back', reason: 'refused', note: '' }), 0, quiet)).toBe('count');
  });

  it('a stop that came back is not in the settle: not in the total, not in #8, whatever else was tapped on it', () => {
    const taps: SettleTaps = { door_paid: { D6: { mode_id: 'JAZZ', reference: '' } }, buyers: { D6: { name: 'A', type: 'NTN', value: '1' } }, stops: { D6: { kind: 'came_back', reason: 'refused', note: '' } } };
    expect(settleCount(rider, taps, 0).should_minor).toBe(132_000 + 248_000 + 200_000);
    expect(settleReady(rider, taps, 580_000, quiet)).toBe('ok');
    const p = settlePayload(rider, taps, 580_000, quiet, { settlement_id: 'S1', attempt_id: 'A1', mode_id: 'CASH' });
    expect(p.order_ids).toEqual(['D3', 'D4', 'D5']);
    expect(p).not.toHaveProperty('door_paid');
    expect(p).not.toHaveProperty('buyers');
    expect(cameBackStops(rider, taps).map((d) => d.order_id)).toEqual(['D6']);
  });

  it("the rider's own tap wins: an answer counts only while the stop is OUT", () => {
    const taps = stop({ kind: 'came_back', reason: 'refused', note: '' });
    const tapped: RiderCash = { ...rider, out_now: 0, deliveries: rider.deliveries.map((d) => ({ ...d, state: 'delivered' as const })) };
    expect(cameBackStops(tapped, taps)).toEqual([]);
    expect(settleCount(tapped, taps, 0).should_minor).toBe(745_000);
  });

  it('everything he still had came back and there is no change money: only the marks are left to send; cash for nothing is refused', () => {
    const one: RiderCash = { ...rider, deliveries: rider.deliveries.filter((d) => d.order_id === 'D6'), floats: [] };
    const taps = stop({ kind: 'came_back', reason: 'refused', note: '' });
    expect(settleReady(one, taps, 0, quiet)).toBe('ok');
    expect(settleReady(one, taps, 100, quiet)).toBe('nothing');
  });
});
