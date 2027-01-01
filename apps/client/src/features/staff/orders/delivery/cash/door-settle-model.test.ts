import { describe, expect, it } from 'vitest';
import type { RiderCash } from './model';
import { asksOf, cameBackStops, doorAnswer, extraChoices, extraFor, laterStops, NO_TAPS, settleCount, settlePayload, settleReady, tickOf, toggleExtra, type SettleTaps } from './door-settle-model';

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

// ⚠️ 12r v0.10 RC-5: D6 is OUT, so it is answered first
const none: SettleTaps = { ...NO_TAPS, stops: { D6: { kind: 'delivered' } } };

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
  const back = (bag: 'waiting' | 'here' | 'missing' | null): RiderCash => ({ ...rider, came_back: [{ order_id: 'D7', trip_id: 'T1', token_label: 'D7', area_name: 'Uni', reason: 'refused', bag, cash_due_minor: 100_000 }] });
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
    const taps: SettleTaps = { ...NO_TAPS, door_paid: { D6: { mode_id: 'JAZZ', reference: '' } }, buyers: { D6: { name: 'A', type: 'NTN', value: '1' } }, stops: { D6: { kind: 'came_back', reason: 'refused', note: '' } } };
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

// ⚠️ 12r v0.10 §3.7 DP-5, DP-9, DP-14, DP-16 (12r pseudocode 02 `settleCount`, `settleReady`): the door payments of a settle
describe('[12r DP-5, DP-14, DP-16] payments taken at the door', () => {
  const quiet = { reason: null, note: '' };
  const pay = (id: string, o: Partial<RiderCash['deliveries'][number]['door_payments'][number]> = {}) => ({ door_payment_id: id, trip_id: 'T1', state: 'live' as const, mode_id: 'JAZZ', shown_minor: 132_000, reference: null, has_photo: false, ...o });
  /** D3 as given; D4 and D6 left out, no change money */
  const one = (o: Partial<RiderCash['deliveries'][number]> = {}, r: Partial<RiderCash> = {}): RiderCash => ({ ...rider, out_now: 0, floats: [], deliveries: [{ ...rider.deliveries[0]!, cash_due_minor: 145_000, door_payments: [pay('P1')], ...o }], ...r });
  const tick = (o: Partial<SettleTaps['door_paid'][string]> = {}): SettleTaps => ({ ...NO_TAPS, door_paid: { D3: { mode_id: 'JAZZ', reference: '0412', door_payment_id: 'P1', seen_minor: 132_000, ...o } } });
  const d3 = (r: RiderCash) => r.deliveries[0]!;
  const ids = { settlement_id: 'S1', attempt_id: 'A1', mode_id: 'CASH' };

  it('an open one is answered first and is in no total before that; It is there → no cash; Not there → the cash price', () => {
    const r = one();
    expect(settleReady(r, NO_TAPS, 0, quiet)).toBe('doors');
    expect(settleCount(r, NO_TAPS, 0).should_minor).toBe(0);
    expect([settleCount(r, tick(), 0).should_minor, settleReady(r, tick(), 0, quiet)]).toEqual([0, 'ok']);
    const not: SettleTaps = { ...NO_TAPS, passed: ['P1'] };
    expect([doorAnswer(d3(r), not), settleCount(r, not, 0).should_minor, settleReady(r, not, 0, quiet)]).toEqual(['not_there', 145_000, 'count']);
  });

  it('#8 names every payment she saw, the ticked one with its number and the amount she saw', () => {
    const r = one({ door_payments: [pay('P1'), pay('P0', { trip_id: 'T0', state: 'unmatched' })] });
    expect(settleReady(r, tick(), 0, quiet)).toBe('ok'); // one tick for an order: the other stays in Door payments
    const p = settlePayload(r, tick(), 0, quiet, ids);
    expect(p.door_payments_seen).toEqual(['P1', 'P0']);
    expect(p.door_paid).toEqual([{ order_id: 'D3', mode_id: 'JAZZ', reference: '0412', door_payment_id: 'P1', seen_minor: 132_000 }]);
  });

  it('two open ones: Not there on one still asks for the other', () => {
    const r = one({ door_payments: [pay('P1'), pay('P0', { trip_id: 'T0' })] });
    expect(settleReady(r, { ...NO_TAPS, passed: ['P1'] }, 0, quiet)).toBe('doors');
    expect(settleReady(r, { ...NO_TAPS, passed: ['P1', 'P0'] }, 145_000, quiet)).toBe('ok');
  });

  it('too little is not a tick; a mode Q2 has no price for is left to the hub', () => {
    expect(settleReady(one(), tick({ seen_minor: 131_000 }), 0, quiet)).toBe('door_low');
    expect(settleReady(one(), tick({ seen_minor: 140_000 }), 0, quiet)).toBe('ok');
    expect(settleReady(one(), tick({ mode_id: 'OFF', seen_minor: 100 }), 0, quiet)).toBe('ok');
    expect(settleReady(one(), tick({ reference: ' ' }), 0, quiet)).toBe('door_reference');
  });

  describe('a payment of an earlier trip', () => {
    const old = (said: 'cash' | 'already_paid' | null) => one({ rider_said: said, door_payments: [pay('P0', { trip_id: 'T0', state: 'unmatched' })] });
    const t = (cash?: false) => tick({ door_payment_id: 'P0', ...(cash === undefined ? {} : { rider_took_cash: cash }) });

    it('he said nothing: she asks if he took cash, and No goes to the hub', () => {
      expect(settleReady(old(null), t(), 0, quiet)).toBe('took_cash');
      expect(settleReady(old(null), t(false), 0, quiet)).toBe('ok');
      expect(settlePayload(old(null), t(false), 0, quiet, ids).door_paid![0]).toMatchObject({ door_payment_id: 'P0', rider_took_cash: false });
    });
    it('he said already paid: nothing more is asked', () => expect(settleReady(old('already_paid'), t(), 0, quiet)).toBe('ok'));
    it('he said cash: it cannot be ticked, so nothing is asked and the cash is due; a tick made before his tap falls away', () => {
      const r = old('cash');
      expect([asksOf(d3(r)), tickOf(d3(r), t(false)), settleReady(r, t(false), 145_000, quiet)]).toEqual([[], null, 'ok']);
      const p = settlePayload(r, t(false), 145_000, quiet, ids);
      expect(p).not.toHaveProperty('door_paid');
      expect(p.door_payments_seen).toEqual(['P0']);
    });
  });

  it('he said already paid and nothing is recorded: it is asked too; the tick is one typed by hand', () => {
    const r = one({ rider_said: 'already_paid', door_payments: [] });
    expect(settleReady(r, NO_TAPS, 0, quiet)).toBe('doors');
    const taps: SettleTaps = { ...NO_TAPS, door_paid: { D3: { mode_id: 'JAZZ', reference: '77', seen_minor: 132_000 } } };
    expect(settleReady(r, taps, 0, quiet)).toBe('ok');
    expect(settlePayload(r, taps, 0, quiet, ids).door_paid).toEqual([{ order_id: 'D3', mode_id: 'JAZZ', reference: '77', seen_minor: 132_000 }]);
  });

  it('typed by hand, then his phone sends the payment: the recorded one is asked (DP-9)', () => {
    const taps: SettleTaps = { ...NO_TAPS, door_paid: { D3: { mode_id: 'JAZZ', reference: '77' } } };
    expect(settleReady(one({ door_payments: [] }), taps, 0, quiet)).toBe('ok');
    expect(settleReady(one(), taps, 0, quiet)).toBe('doors');
  });

  it('Check later leaves the order out; one still OUT is marked Delivered first; alone, only the mark is sent', () => {
    const later: SettleTaps = { ...NO_TAPS, later: ['D3'] };
    const two = one({}, { deliveries: [{ ...rider.deliveries[0]!, door_payments: [pay('P1')] }, rider.deliveries[1]!] });
    expect(settleCount(two, later, 0).should_minor).toBe(248_000);
    const p = settlePayload(two, later, 248_000, quiet, ids);
    expect(p.order_ids).toEqual(['D4']);
    expect(p).not.toHaveProperty('door_payments_seen');
    expect(laterStops(two, later)).toEqual([]);
    expect(settleReady(one(), later, 0, quiet)).toBe('nothing');
    const out = one({ state: 'out' });
    const said: SettleTaps = { ...later, stops: { D3: { kind: 'delivered' } } };
    expect(laterStops(out, said).map((d) => d.order_id)).toEqual(['D3']);
    expect(settleReady(out, said, 0, quiet)).toBe('ok');
  });

  it('extra cash he handed in before for this order: he brings that much less, never below 0', () => {
    expect(settleCount(one({ door_payments: [], extra_minor: 45_000 }), NO_TAPS, 0).should_minor).toBe(100_000);
    expect(settleCount(one({ door_payments: [], extra_minor: 200_000 }), NO_TAPS, 0).should_minor).toBe(0);
    expect(settleCount(one({ extra_minor: 45_000 }), tick(), 0).should_minor).toBe(0);
  });

  it('He has no cash: 0 counted is a short with its reason, not "left to count" (P-13)', () => {
    const r = one({ door_payments: [] });
    expect(settleReady(r, NO_TAPS, 0, quiet)).toBe('count');
    const no: SettleTaps = { ...NO_TAPS, no_cash: true };
    expect(settleCount(r, no, 0).verdict).toEqual({ kind: 'short', minor: 145_000 });
    expect(settleReady(r, no, 0, quiet)).toBe('short_reason');
    expect(settlePayload(r, no, 0, { reason: 'lost', note: '' }, ids)).toMatchObject({ given_minor: 0, short_reason_code: 'lost' });
  });

  describe('extra cash gets an order', () => {
    const back = { order_id: 'D9', trip_id: 'T1', token_label: 'D9', area_name: 'Old Town', reason: 'refused', bag: 'here' as const, cash_due_minor: 160_000 };
    it('it is asked when he brings more and an order can be named; his came-back ones and the ticked ones', () => {
      const r = one({}, { came_back: [back] });
      expect(extraChoices(r, tick()).map((x) => [x.order_id, x.why, x.amount_minor])).toEqual([['D9', 'came_back', 160_000], ['D3', 'ticked', 145_000]]);
      expect(settleReady(r, tick(), 145_000, quiet)).toBe('extra');
      expect(settleReady(r, { ...tick(), extra_for: [] }, 145_000, quiet)).toBe('ok');
      expect(settleReady(one({ door_payments: [] }), NO_TAPS, 150_000, quiet)).toBe('ok'); // nothing to name
    });
    it('at most the cash price of that order goes to it; "I don\'t know" sends nothing', () => {
      const r = one({}, { came_back: [back] });
      const named = (order_id: string | null): SettleTaps => ({ ...tick(), extra_for: order_id === null ? [] : [order_id] });
      expect(extraFor(r, named('D3'), 200_000)).toEqual([{ order_id: 'D3', amount_minor: 145_000 }]);
      expect(extraFor(r, named('D9'), 200_000)).toEqual([{ order_id: 'D9', amount_minor: 160_000 }]);
      // paid before it went out: no cash can be for it
      expect(extraChoices(one({}, { came_back: [{ ...back, cash_due_minor: 0 }] }), tick()).map((x) => x.order_id)).toEqual(['D3']);
      expect(settlePayload(r, named('D3'), 100_000, quiet, ids).extra_for).toEqual([{ order_id: 'D3', amount_minor: 100_000 }]);
      expect(settlePayload(r, named(null), 100_000, quiet, ids)).not.toHaveProperty('extra_for');
      expect(settlePayload(r, named('D3'), 0, quiet, ids)).not.toHaveProperty('extra_for');
    });
    it('two orders share it: each its own price first, the one without a price takes the rest; two without a price cannot be shared out', () => {
      const noPrice = (order_id: string) => ({ order_id, trip_id: back.trip_id, token_label: order_id, area_name: back.area_name, reason: back.reason, bag: back.bag }); // an older hub
      const r = one({}, { came_back: [noPrice('D9'), noPrice('D8'), { ...back, order_id: 'D7', cash_due_minor: 100_000 }] });
      const said = (...ids_: string[]): SettleTaps => ({ ...tick(), extra_for: ids_ });
      expect(extraFor(r, said('D9', 'D3', 'D7'), 300_000)).toEqual([{ order_id: 'D7', amount_minor: 100_000 }, { order_id: 'D3', amount_minor: 145_000 }, { order_id: 'D9', amount_minor: 55_000 }]);
      expect(extraFor(r, said('D7', 'D3'), 120_000)).toEqual([{ order_id: 'D7', amount_minor: 100_000 }, { order_id: 'D3', amount_minor: 20_000 }]);
      const c = extraChoices(r, tick());
      expect(toggleExtra(c, ['D7', 'D9'], 'D8')).toEqual(['D7', 'D8']);
      expect(toggleExtra(c, ['D7', 'D9'], 'D9')).toEqual(['D7']);
    });
    it('a stop marked Came back in this sheet can be named; an order that is no choice any more is asked again', () => {
      const r = one({ state: 'out', door_payments: [] }, { floats: rider.floats });
      const taps: SettleTaps = { ...NO_TAPS, stops: { D3: { kind: 'came_back', reason: 'refused', note: '' } } };
      expect(settleReady(r, taps, 345_000, quiet)).toBe('extra');
      expect(settleReady(r, { ...taps, extra_for: ['D3'] }, 345_000, quiet)).toBe('ok');
      expect(settleReady(r, { ...taps, extra_for: ['D8'] }, 345_000, quiet)).toBe('extra');
    });
  });
});
