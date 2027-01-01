// 12r v0.12 §3.1a (12-Q71, 12-Q72), test R-OFF (4) and the hub's part of SW-2: with the rider app off the counter's commands
// are 12 v1.7's, and what was open when it went off is still finished (SW-4).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Reply } from '../customers/fixtures';
import { setRiderApp } from '../helpers/rider-device';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { ALI, BILAL, CARD, JC, MANAGER, ok, OWAIS, startDoor, ulid, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor({ more_grants: ['remove-service-charge'], ali_asks: ['remove-service-charge'] });
  await d.shift();
});
afterEach(() => d.stop());

const settled = (r: Reply) => r.events.find((e) => e.event_type === 'RiderSettled')!.payload as Record<string, unknown>;
const NEW = ['orders', 'door_payments', 'said_order_ids', 'extra_for', 'extra_used'];
const news = (r: Reply) => NEW.filter((k) => k in settled(r));
const doors = () => d.db().prepare('SELECT door_payment_id, state FROM delivery_door_payments').all();
const paidBy = (order_id: string) =>
  d.db().prepare('SELECT p.mode_id, p.amount_minor FROM bill_payments p JOIN bills b ON b.bill_id = p.bill_id WHERE b.table_key = ? AND p.removed_at IS NULL').all(`delivery:${order_id}`);
const delivered = async () => {
  const b = await d.out();
  ok(await d.done(b));
  return b;
};

describe('[12r SW-2] the settle with the rider app off', () => {
  it('cash and a wallet at the door: the same money, no door payment is written, and the event is as before the module', async () => {
    const [a, b] = [await delivered(), await delivered()];
    const [cash, jc] = [d.price(a.order_id, 'cash'), d.price(b.order_id, JC)];
    setRiderApp(false);
    const r = ok(await d.settle([a.order_id, b.order_id], cash, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: 'R1' }] }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect(news(r)).toEqual([]);
    expect(doors()).toEqual([]);
    expect([paidBy(a.order_id), paidBy(b.order_id)]).toEqual([[{ mode_id: 'cash', amount_minor: cash }], [{ mode_id: JC, amount_minor: jc }]]);
    expect(d.expected()).toBe(cash);
  });

  it('S-12 as it was: a card is not taken, also with its own setting on; a mode that is off neither; a number used today is the payment\'s refusal; nothing is written', async () => {
    const [a, b] = [await delivered(), await delivered()];
    d.cardAtDoor(true);
    setRiderApp(false);
    const events = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const before = events();
    expect((await d.settle([a.order_id], 0, { door_paid: [{ order_id: a.order_id, mode_id: CARD, reference: '1234' }] })).error).toMatchObject({ code: 'DELIVERY_NOT_SETTLEABLE', details: { blocker: 'door_payment_invalid', reason: 'card_mode' } });
    expect(events()).toBe(before);
    ok(await d.settle([a.order_id], 0, { door_paid: [{ order_id: a.order_id, mode_id: JC, reference: 'R1' }] }));
    expect((await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: 'r-1' }] })).error).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    d.switchOff(JC);
    expect((await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: 'R2' }] })).error).toMatchObject({ details: { reason: 'mode_inactive' } });
  });

  it('extra cash is extra, as ever; it is not named for an order, and nobody opens a door payment by hand', async () => {
    const b = await delivered();
    setRiderApp(false);
    const extra = { extra_for: [{ order_id: b.order_id, amount_minor: 5_000 }] };
    expect((await d.settle([b.order_id], d.price(b.order_id, 'cash') + 5_000, extra)).error?.code).toBe('RIDER_APP_OFF');
    const r = ok(await d.settle([b.order_id], d.price(b.order_id, 'cash') + 5_000));
    expect([r.result, news(r)]).toMatchObject([{ extra_minor: 5_000 }, []]);
    expect((await d.ask({ door_payment_id: ulid(), order_id: b.order_id, trip_id: b.trip_id }, { mode_id: JC, reference: 'R9', seen_minor: 9_000 })).error?.code).toBe('RIDER_APP_OFF');
  });
});

describe('[12r SW-4] what was open when it went off', () => {
  it('a payment a rider recorded, on his phone or by a late tap, is still shown first and still ticked; the next settle is as before', async () => {
    const [a, late, plain] = [await d.out(), await d.out(), await delivered()];
    const id = ulid();
    ok(await d.tap(a, { id }));
    d.phone();
    setRiderApp(false);
    const lateId = ulid();
    ok(await d.tap(late, { id: lateId }));
    expect((await d.settle([a.order_id], 0)).error).toMatchObject({ details: { blocker: 'door_payment_changed' } });
    const tick = (order_id: string, door_payment_id: string, reference: string) => ({ door_paid: [{ order_id, mode_id: JC, reference, door_payment_id }], door_payments_seen: [door_payment_id] });
    ok(await d.settle([a.order_id], 0, tick(a.order_id, id, 'A1')));
    // seen, not in the account: cash, and the payment stays open for the counter
    const r = ok(await d.settle([late.order_id], d.price(late.order_id, 'cash'), { door_payments_seen: [lateId] }));
    expect(settled(r)['door_payments']).toMatchObject([{ door_payment_id: lateId, outcome: 'not_counted' }]);
    expect(doors()).toEqual([{ door_payment_id: id, state: 'settled' }, { door_payment_id: lateId, state: 'not_counted' }]);
    expect(await d.giveBack({ door_payment_id: lateId }, { mode_id: JC, reference: 'L1', seen_minor: d.door(lateId)!['shown_minor'] as number })).toMatchObject({ to: 'rider' });
    expect(news(ok(await d.settle([plain.order_id], d.price(plain.order_id, 'cash'))))).toEqual([]);
  });

  it('extra cash he named for an order is still his when that order is settled', async () => {
    const [x, other] = [await d.out(), await delivered()];
    ok(await d.back(x));
    ok(await d.settle([other.order_id], d.price(other.order_id, 'cash') + 4_000, { extra_for: [{ order_id: x.order_id, amount_minor: 4_000 }] }));
    await d.go([x.order_id]);
    setRiderApp(false);
    const due = d.price(x.order_id, 'cash');
    const r = ok(await d.settle([x.order_id], due - 4_000));
    expect(r.result).toMatchObject({ short_minor: 0 });
    expect(settled(r)['extra_used']).toMatchObject([{ order_id: x.order_id, amount_minor: 4_000 }]);
  });
});

describe("[12r SW-4, the lead's additions] one rider's open door payment, another rider's settle", () => {
  it("rider A has an open door payment and a bag nobody answered; rider B's settle is main's; A's payment and bag stay open", async () => {
    const [a, bag] = [await d.out(OWAIS), await d.out(OWAIS)];
    const id = ulid();
    ok(await d.tap(a, { id }));
    ok(await d.back(bag, d.phone()));
    const b = await d.out(BILAL);
    ok(await d.done(b));
    setRiderApp(false);
    const cash = d.price(b.order_id, 'cash');
    const r = ok(await d.settle([b.order_id], cash, {}, { rider: BILAL }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect(news(r)).toEqual([]);
    expect(d.expected()).toBe(cash);
    // nothing of A's went away with the switch
    expect(doors()).toEqual([{ door_payment_id: id, state: 'live' }]);
    expect(d.key(bag.order_id)).toMatchObject({ state: 'came_back', bag: 'waiting' });
  });
});

describe("[12r SW-5] repairs main's spec asks for stay with the rider app off", () => {
  it('[12 v1.7 CH-5, QA R-55] RemoveServiceCharge is refused while the delivery is out, and while it is delivered and not settled', async () => {
    const b = await d.out();
    setRiderApp(false);
    const remove = () => d.h.call(d.counter(), 'RemoveServiceCharge', { bill_ref: { order_id: b.order_id }, reason_code: 'customer_request' });
    const events = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    let before = events();
    expect((await remove()).error).toMatchObject({ code: 'DELIVERY_BILL_FROZEN', details: { order_id: b.order_id, state: 'out' } });
    expect(events()).toBe(before);
    ok(await d.done(b));
    before = events();
    expect((await remove()).error).toMatchObject({ code: 'DELIVERY_BILL_FROZEN', details: { order_id: b.order_id, state: 'delivered' } });
    expect(events()).toBe(before);
  });
});

describe("[12r SW-5] a rider's short with the rider app off", () => {
  it('[12 v1.8 D-1 (a), test 29; QA R-86; PAISA] the manager who answers gets the note she had to write; she herself does not', async () => {
    const b = await delivered();
    setRiderApp(false);
    const r = ok(await d.settle([b.order_id], d.price(b.order_id, 'cash') - 5_000, { short_reason_code: 'other', short_reason_note: 'he lost a note' }));
    const alert_id = (r.result as { pending: { alert_id: string } }).pending.alert_id;
    type Row = { alert_id: string; note_now?: string };
    const row = async (who: ReturnType<typeof d.counter>) => ((await d.h.query(who, 'requests-to-answer', {})).body.data as { requests: Row[] }).requests.find((x) => x.alert_id === alert_id);
    expect(await row(d.h.who(MANAGER))).toMatchObject({ note_now: 'he lost a note' });
    expect((await row(d.counter()))?.note_now).toBeUndefined();
  });
});

describe("[12r SW-5, the lead's addition] RemoveServiceCharge asked before he left", () => {
  it('[12 v1.7 CH-5, QA R-55] the approval is refused while the delivery is out; the request stays open and nothing is written', async () => {
    const cfg = branchConfig()!;
    swapBranchConfig({ config: { ...cfg, billing: { ...cfg.billing!, service_charge_on: true, service_charge_bp: 1_000, service_charge_scope: 'every_bill' } }, snapshotHash: 'c'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: d.h.hub.clock.branchNow() });
    setRiderApp(false);
    const o = await d.placed();
    const events = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
    const ali = d.counter(ALI);
    const ask = () => d.h.call(ali, 'RemoveServiceCharge', { bill_ref: { order_id: o.order_id }, reason_code: 'customer_request' });
    // 12 BL-7: a delivery never carries a service charge, also with "every bill", so nobody can ask this
    let before = events();
    expect((await ask()).error?.code).toBe('SERVICE_CHARGE_NOT_APPLIED');
    expect(events()).toBe(before);
    // the guard itself, on a charge put there by hand
    ok(await d.h.call(d.counter(), 'PrintCheckBill', { bill_ref: { order_id: o.order_id } }));
    expect(d.db().prepare('UPDATE bills SET sc_bp = 1000 WHERE table_key = ?').run(`delivery:${o.order_id}`).changes).toBe(1);
    const alert_id = (ok(await ask()).result as { pending: { alert_id: string } }).pending.alert_id;
    // he cannot leave while a request is open (dispatch: cancel_pending), so the row is put on the road by hand too
    d.ready(o.order_id);
    d.db().prepare("UPDATE delivery_keys SET state = 'out', trip_id = ? WHERE root_order_id = ?").run(ulid(), o.order_id);
    const who = d.h.who(MANAGER); // signed in before the count
    before = events();
    expect((await d.answer(alert_id, { who })).error).toMatchObject({ code: 'DELIVERY_BILL_FROZEN', details: { order_id: o.order_id, state: 'out' } });
    expect(events()).toBe(before);
    expect(d.db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(alert_id)).toBe('open');
  });
});

describe('[12r SW-5, 12-Q72] a changed rule is behind the switch', () => {
  it('R-2: an order with a removed addition is not sent while it is off (partly_cancelled), and is while it is on', async () => {
    const o = await d.placed();
    d.ready(o.order_id);
    const add = await d.placed({ adds_to: o.order_id });
    ok(await d.h.call(d.counter(), 'RemoveItems', { order_id: add.order_id, lines: [{ order_item_id: add.line }] }));
    setRiderApp(false);
    ok(await d.h.call(d.counter(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_OWAIS', present: true }));
    const send = () => d.h.call(d.counter(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_OWAIS', order_ids: [o.order_id] });
    expect((await send()).error).toMatchObject({ code: 'DELIVERY_NOT_DISPATCHABLE', details: { reason: 'partly_cancelled' } });
    setRiderApp(true);
    ok(await send());
  });

  it('CR-4: a new house in the same area prices the charge again while it is off; a charge somebody set stays while it is on', async () => {
    const o = await d.placed();
      const set = () => d.h.call(d.h.who('S_MGR'), 'SetDeliveryCharge', { order_id: o.order_id, note_id: ulid(), amount_minor: 3_000, reason: 'Near' });
    const move = async (address_text: string) => ok(await d.h.call(d.counter(), 'SetDeliveryAddress', { order_id: o.order_id, area_id: 'A1', address_text })).result!['charge_minor'];
    ok(await set());
    expect(await move('House 6')).toBe(3_000);
    setRiderApp(false);
    expect(await move('House 7')).toBe(10_000);
  });
});
