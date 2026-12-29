// 12r v0.10 §3.7 DP-6, DP-7, DP-9, §3.7a rows 4 – 8, §6.2 #16 (§10.1 test R6; R1 for #16).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BILAL, CARD, EP, JC, MIN, ok, OWAIS, startDoor, ulid, type DoorHub } from './door-fixtures';
import { signInOn } from '../billing/fixtures';
import type { Who } from '../customers/fixtures';
import { sendQueued } from '../helpers/rider-device';
import { pairDevice } from '../helpers/test-hub';
import { meterCommand } from '../inventory/fixtures/meters';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
});
afterEach(() => d.stop());

const queuedAtTap = (hub: DoorHub, b: { order_id: string; trip_id: string }, door_payment_id: string, at: number, command_id: string) => () =>
  sendQueued(hub.h.hub, hub.phone(), 'record-door-payment', 'RecordDoorPayment', { door_payment_id, order_id: b.order_id, trip_id: b.trip_id, mode_id: JC, shown_minor: hub.price(b.order_id, JC) }, at, command_id);
const proof = (id: string) => d.db().prepare('SELECT reference, reference_key, photo_at FROM door_payment_proofs WHERE door_payment_id = ?').get(id);
const rows = () => d.db().prepare('SELECT COUNT(*) FROM delivery_door_payments').pluck().get();

describe('[12r R6] #16 RecordDoorPayment', () => {
  it('live, with the phone\'s price; the number only in door_payment_proofs; 2 statements with a number (+ 1 for an archived customer), 1 without; audited', async () => {
    const [a, b] = [await d.out(), await d.out()];
    expect(d.price(a.order_id, JC)).toBeLessThan(d.price(a.order_id, 'cash'));
    const m = meterCommand(d.h.hub, 'record-door-payment');
    const id = ulid();
    const r = ok(await d.tap(a, { id, reference: ' tx-90 12 ' }));
    expect(m.handler).toBe(3); // ⚠️ 12r v0.10 §6.8: #16's own 2, + 1 with a number: is this customer archived since
    expect(r.result).toEqual({ changed: true, door_payment_id: id, state: 'live' });
    expect(r.events).toEqual([
      expect.objectContaining({ event_type: 'DoorPaymentRecorded', stream_type: 'delivery', stream_id: a.order_id, payload: { door_payment_id: id, order_id: a.order_id, trip_id: a.trip_id, rider_staff_id: OWAIS, mode_id: JC, shown_minor: d.price(a.order_id, JC), state: 'live', source: 'rider', has_reference: true, recorded_at: d.h.hub.clock.branchNow() } }),
    ]);
    expect(d.door(id)).toMatchObject({ state: 'live', reason: null, owed_to: null, owed_minor: 0, seen_minor: null, payment_id: null });
    expect(proof(id)).toEqual({ reference: 'tx-90 12', reference_key: 'TX9012', photo_at: null });
    expect(d.db().prepare("SELECT COUNT(*) FROM events WHERE payload LIKE '%90 12%'").pluck().get()).toBe(0);
    ok(await d.tap(b));
    expect(m.handler).toBe(1);
    expect(d.db().prepare("SELECT COUNT(*) FROM audit_entries WHERE action = 'door_payment_recorded'").pluck().get()).toBe(2);
  });

  it('one per order and trip: the same again → changed false with the first id, a number he adds is kept, the first number stands; another amount or mode → 409', async () => {
    const a = await d.out();
    const first = ulid();
    ok(await d.tap(a, { id: first }));
    expect(ok(await d.tap(a, { reference: 'N1' })).result).toEqual({ changed: false, door_payment_id: first, state: 'live' });
    expect(proof(first)).toMatchObject({ reference: 'N1' });
    ok(await d.tap(a, { reference: 'N2' }));
    expect(proof(first)).toMatchObject({ reference: 'N1' });
    expect((await d.tap(a, { shown_minor: 100 })).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', details: { state: 'out' } });
    expect((await d.tap(a, { mode_id: EP })).error).toMatchObject({ code: 'DELIVERY_STATE_CHANGED' });
    expect(rows()).toBe(1);
  });

  it('the answer was lost: the same command_id → the stored answer; the tap keeps its own time, not before the dispatch', async () => {
    const [a, b] = [await d.out(), await d.out()];
    d.h.hub.clock.advance(10 * MIN);
    const at = d.h.hub.clock.branchNow();
    d.h.hub.clock.advance(20 * MIN);
    const id = ulid();
    const send = queuedAtTap(d, a, id, at, 'tap-1');
    expect(await send()).toMatchObject({ status: 200, replay: false });
    expect(await send()).toMatchObject({ status: 200, replay: true, result: { changed: true, door_payment_id: id } });
    expect(d.door(id)!['recorded_at']).toBe(at);
    const late = ulid();
    await queuedAtTap(d, b, late, 1_000, 'tap-2')();
    expect(d.door(late)!['recorded_at']).toBe(d.key(b.order_id)['dispatched_at']);
    expect(rows()).toBe(2);
  });

  it('an id used for another order or trip → 409; cash or an unknown mode → 422; a mode or card switched off since → recorded (DP-7); an unknown order → 422', async () => {
    const [a, b, c] = [await d.out(), await d.out(), await d.out()];
    const id = ulid();
    ok(await d.tap(a, { id }));
    expect((await d.tap(b, { id })).error).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', details: { field: 'door_payment_id', id } });
    expect((await d.tap(b, { mode_id: 'cash' })).error).toMatchObject({ code: 'PAYMENT_MODE_INVALID', details: { mode_id: 'cash' } });
    expect((await d.tap(b, { mode_id: 'NOPE', shown_minor: 5 })).error).toMatchObject({ code: 'PAYMENT_MODE_INVALID', details: { mode_id: 'NOPE' } });
    const shown_minor = d.price(b.order_id, JC);
    d.switchOff(JC);
    expect(ok(await d.tap(b, { shown_minor })).result).toMatchObject({ changed: true, state: 'live' });
    expect(ok(await d.tap(c, { mode_id: CARD })).result).toMatchObject({ changed: true, state: 'live' }); // door_card_enabled is off here
    expect((await d.tap({ order_id: 'NOPE', trip_id: a.trip_id }, { shown_minor: 5 })).error).toMatchObject({ code: 'ORDER_NOT_DELIVERY' });
  });

  it("another rider's trip, a trip without this order, the same rider on a tablet, the counter → 403; nothing written", async () => {
    const [a, b] = [await d.out(), await d.out(BILAL)];
    const tablet = signInOn(d.h.hub, OWAIS, pairDevice(d.h.hub, { type: 'tablet' })) as unknown as Who;
    expect((await d.tap(b)).error).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect((await d.tap({ order_id: b.order_id, trip_id: a.trip_id })).error).toMatchObject({ code: 'PERMISSION_DENIED' });
    for (const who of [tablet, d.counter()]) expect((await d.tap(a, { who })).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'deliver-orders' } });
    expect(rows()).toBe(0);
  });

  it('[§3.7a] where a late tap lands: came back, cancelled, re-sent to another rider, paid at the counter, booked as cash', async () => {
    const lands = async (b: { order_id: string; trip_id: string }, shown_minor: number) => {
      const id = ulid();
      const r = ok(await d.tap(b, { id, shown_minor })).result!;
      const row = d.door(id)!;
      expect({ state: r['state'], reason: r['reason'] }).toEqual({ state: row['state'], reason: row['reason'] });
      return [row['state'], row['reason'], row['owed_to']];
    };
    const a = await d.out();
    const jc = d.price(a.order_id, JC);
    ok(await d.back(a));
    expect(await lands(a, jc)).toEqual(['unmatched', 'came_back', 'customer']);
    // his first trip's tap, while Bilal is out with it: nobody knows yet whose
    const b = await d.out();
    ok(await d.back(b));
    const again = await d.go([b.order_id], BILAL);
    expect(await lands(b, jc)).toEqual(['unmatched', 'other_trip', null]);
    // each trip keeps its own
    ok(await d.tap({ order_id: b.order_id, trip_id: again }, { who: d.phone(BILAL), shown_minor: jc }));
    expect(d.db().prepare('SELECT state FROM delivery_door_payments WHERE root_order_id = ? ORDER BY recorded_at, state').pluck().all(b.order_id).sort()).toEqual(['live', 'unmatched']);
    // cancelled
    const c = await d.out();
    ok(await d.back(c));
    const charge = d.key(c.order_id)['charge_line_id'] as string;
    ok(await d.h.call(d.h.who('S_MGR'), 'VoidItems', { order_id: c.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: c.line, disposition: 'wastage' }, { order_item_id: charge, disposition: 'none' }] }));
    expect(d.key(c.order_id)['state']).toBe('cancelled');
    expect(await lands(c, jc)).toEqual(['unmatched', 'cancelled', 'customer']);
    // paid before the dispatch, still OUT; then delivered
    for (const deliver of [false, true]) {
      const p = await d.placed({ pay_plan: 'prepaid' });
      d.ready(p.order_id);
      d.db().prepare('UPDATE delivery_orders SET billed = 1 WHERE bill_key = ?').run(`delivery:${p.order_id}`);
      const trip_id = await d.go([p.order_id]);
      if (deliver) ok(await d.done({ order_id: p.order_id, trip_id }));
      expect(await lands({ order_id: p.order_id, trip_id }, jc)).toEqual(['unmatched', 'paid', 'customer']);
    }
    // settled before this module: no booking is known
    const e = await d.out();
    d.db().prepare("UPDATE delivery_keys SET state = 'settled' WHERE root_order_id = ?").run(e.order_id);
    expect(await lands(e, jc)).toEqual(['unmatched', 'paid', 'customer']);
    // booked as the rider's cash: rows 6 and 8 decide when the money is found
    const f = await d.out();
    d.db().prepare("UPDATE delivery_keys SET state = 'settled' WHERE root_order_id = ?").run(f.order_id);
    d.db().prepare("INSERT INTO delivery_settled_orders (settlement_id, root_order_id, trip_id, booked, cash_minor) VALUES ('X1', ?, ?, 'cash', 1)").run(f.order_id, f.trip_id);
    expect(await lands(f, jc)).toEqual(['unmatched', 'settled', null]);
  });

  it('[DP-9] typed by hand at the counter first: his tap answers with that row, his number and another amount change nothing but an empty number', async () => {
    const a = await d.out();
    d.db().prepare("INSERT INTO delivery_door_payments (door_payment_id, bill_key, root_order_id, trip_id, rider_staff_id, mode_id, shown_minor, state, source, recorded_at) VALUES ('HAND', ?, ?, ?, ?, ?, 5, 'settled', 'cashier', 1)").run(`delivery:${a.order_id}`, a.order_id, a.trip_id, OWAIS, EP);
    expect(ok(await d.tap(a, { reference: 'N1' })).result).toEqual({ changed: false, door_payment_id: 'HAND', state: 'settled' });
    expect(proof('HAND')).toMatchObject({ reference: 'N1' });
    expect(rows()).toBe(1);
  });
});
