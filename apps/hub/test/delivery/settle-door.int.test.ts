// 12r v0.10 §3.7 DP-5, DP-9 – DP-11, DP-14, DP-16, RC-7, §3.7a rows 1 – 3, §6.4 #8: the rider's settle with payments made at
// the door. §10.1 tests R7, R8c, R8e, R9 (numbers at the settle), R17, R18; every test ends with R15: a rebuild from the
// events = live.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { billingDayCloseGuard } from '../../src/billing/lanes/day-close';
import { DELIVERY_TABLES } from '../../src/delivery/projection';
import type { Reply } from '../customers/fixtures';
import { meterCommand } from '../inventory/fixtures/meters';
import { ALI, BILAL, CARD, EP, JC, ok, OWAIS, SANA, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
  await d.shift();
});
afterEach(async () => {
  const dump = () => JSON.stringify(DELIVERY_TABLES.map((t) => [t, d.db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));
  const live = dump();
  d.db().prepare("DELETE FROM projection_checkpoints WHERE projection = 'delivery'").run();
  d.h.hub.deps.projections.catchUp(d.db(), 'branch-1');
  const rebuilt = dump();
  await d.stop();
  expect(rebuilt).toBe(live);
});

type Tick = { order_id: string; mode_id?: string; reference?: string; door_payment_id?: string; seen_minor?: number; rider_took_cash?: boolean };
let n = 0;
const tick = (t: Tick) => ({ mode_id: JC, reference: `REF${(n += 1)}`, ...t });
const refusal = (r: Reply) => ({ code: r.error?.code, blocker: r.error?.details['blocker'], reason: r.error?.details['reason'] });
const blocked = (blocker: string, reason?: string) => ({ code: 'DELIVERY_NOT_SETTLEABLE', blocker, reason });
const settledEvent = (r: Reply) => r.events.find((e) => e.event_type === 'RiderSettled')!.payload as Record<string, never>;
const payments = (order_id: string) =>
  d.db().prepare("SELECT p.payment_id, p.mode_id, p.amount_minor, p.verify_state FROM bill_payments p JOIN bills b ON b.bill_id = p.bill_id WHERE b.table_key = ? AND p.removed_at IS NULL").all(`delivery:${order_id}`) as Array<{ payment_id: string; mode_id: string; amount_minor: number; verify_state: string | null }>;
const proofOf = (id: string) => d.db().prepare('SELECT reference FROM door_payment_proofs WHERE door_payment_id = ?').pluck().get(id);
const eventsNow = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
/** delivered, paid to JazzCash and recorded on his phone */
async function paidJc(o: { mode_id?: string; reference?: string; rider?: string } = {}): Promise<Bag & { id: string; jc: number; cash: number }> {
  const b = await d.out(o.rider);
  const id = ulid();
  const mode_id = o.mode_id ?? JC;
  const jc = d.price(b.order_id, mode_id);
  const cash = d.price(b.order_id, 'cash');
  ok(await d.tap(b, { id, mode_id, who: d.phone(o.rider), ...(o.reference === undefined ? {} : { reference: o.reference }) }));
  ok(await d.done(b, d.phone(o.rider)));
  return { ...b, id, jc, cash };
}

describe('[12r R7] ticked, seen and not ticked, typed by hand (§3.7a rows 1 – 3)', () => {
  it('seen = due: the wallet pays the bill at its own price, nothing is owed, no cash is asked; To verify; her number replaces his', async () => {
    const a = await paidJc({ reference: 'HIS' });
    const r = ok(await d.settle([a.order_id], 0, { door_paid: [tick({ order_id: a.order_id, door_payment_id: a.id, reference: 'HERS' })], door_payments_seen: [a.id] }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    const [pay] = payments(a.order_id);
    expect(pay).toMatchObject({ mode_id: JC, amount_minor: a.jc, verify_state: 'unverified' });
    expect(d.door(a.id)).toMatchObject({ state: 'settled', reason: null, seen_minor: a.jc, owed_minor: 0, owed_to: null, payment_id: pay!.payment_id, source: 'rider' });
    expect(proofOf(a.id)).toBe('HERS');
    expect(JSON.stringify(r.events)).not.toMatch(/HERS|HIS/);
    expect(d.key(a.order_id)).toMatchObject({ state: 'settled', settled_via: 'rider' });
    expect(d.expected()).toBe(0);
    const e = settledEvent(r);
    expect(e).toMatchObject({
      should_minor: 0,
      orders: [{ order_id: a.order_id, trip_id: a.trip_id, booked: 'door', cash_minor: 0, payment_id: pay!.payment_id, dues: { cash: a.cash, [JC]: a.jc, [EP]: a.jc, [CARD]: a.jc } }],
      door_payments: [{ door_payment_id: a.id, order_id: a.order_id, trip_id: a.trip_id, payment_id: pay!.payment_id, source: 'rider', mode_id: JC, outcome: 'settled', seen_minor: a.jc, owed_minor: 0 }],
    });
  });

  it('seen Rs 200 more: booked at the due, Rs 200 owed to the customer; seen less → door_payment_low, nothing written', async () => {
    const a = await paidJc();
    const go = (seen_minor: number) => d.settle([a.order_id], 0, { door_paid: [tick({ order_id: a.order_id, door_payment_id: a.id, seen_minor })], door_payments_seen: [a.id] });
    const before = eventsNow();
    expect(refusal(await go(a.jc - 1))).toEqual(blocked('door_payment_low'));
    expect(eventsNow()).toBe(before);
    ok(await go(a.jc + 20_000));
    expect(payments(a.order_id)).toMatchObject([{ amount_minor: a.jc }]);
    expect(d.door(a.id)).toMatchObject({ state: 'settled', seen_minor: a.jc + 20_000, owed_minor: 20_000, owed_to: 'customer' });
  });

  it('not shown to the cashier → door_payment_changed, also from a page that knows no door payments; shown and not ticked → his cash, not_counted', async () => {
    const a = await paidJc();
    const before = eventsNow();
    expect(refusal(await d.settle([a.order_id], a.cash))).toEqual(blocked('door_payment_changed'));
    expect(refusal(await d.settle([a.order_id], a.cash, { door_payments_seen: ['OTHER'] }))).toEqual(blocked('door_payment_changed'));
    expect(eventsNow()).toBe(before);
    const r = ok(await d.settle([a.order_id], a.cash, { door_payments_seen: [a.id] }));
    expect(payments(a.order_id)).toMatchObject([{ mode_id: 'cash', amount_minor: a.cash, verify_state: null }]);
    expect(d.door(a.id)).toMatchObject({ state: 'not_counted', payment_id: null, seen_minor: null });
    expect(settledEvent(r)).toMatchObject({ orders: [{ booked: 'cash', cash_minor: a.cash }], door_payments: [{ door_payment_id: a.id, outcome: 'not_counted', owed_minor: 0 }] });
    expect(d.expected()).toBe(a.cash);
  });

  it('typed by hand (a paper slip): creates the row, Rs 180 too much is owed, and the late tap changes nothing; without an id the hub gives one', async () => {
    const [a, b] = [await d.out(), await d.out()];
    const jc = d.price(a.order_id, JC);
    const hand = ulid();
    ok(await d.settle([a.order_id, b.order_id], 0, { door_paid: [tick({ order_id: a.order_id, door_payment_id: hand, seen_minor: jc + 18_000 }), tick({ order_id: b.order_id })] }));
    expect(d.door(hand)).toMatchObject({ source: 'cashier', state: 'settled', trip_id: a.trip_id, rider_staff_id: OWAIS, shown_minor: jc + 18_000, owed_minor: 18_000, owed_to: 'customer' });
    expect(d.db().prepare('SELECT source, state, owed_minor FROM delivery_door_payments WHERE root_order_id = ?').all(b.order_id)).toEqual([{ source: 'cashier', state: 'settled', owed_minor: 0 }]);
    const before = d.door(hand);
    expect(ok(await d.tap(a, { shown_minor: jc })).result).toEqual({ changed: false, door_payment_id: hand, state: 'settled' });
    expect(d.door(hand)).toEqual(before);
  });

  it('typed by hand beside a recorded one, a ticked id that is not open, or an id of another order → door_payment_changed; two ticks on one order → 400', async () => {
    const [a, b] = [await paidJc(), await paidJc()];
    const go = (door_paid: unknown[]) => d.settle([a.order_id], 0, { door_paid, door_payments_seen: [a.id] });
    const before = eventsNow();
    expect(refusal(await go([tick({ order_id: a.order_id, door_payment_id: ulid() })]))).toEqual(blocked('door_payment_changed'));
    expect(refusal(await go([tick({ order_id: a.order_id })]))).toEqual(blocked('door_payment_changed'));
    expect(refusal(await go([tick({ order_id: a.order_id, door_payment_id: b.id })]))).toEqual(blocked('door_payment_changed'));
    expect((await go([tick({ order_id: a.order_id, door_payment_id: a.id }), tick({ order_id: a.order_id })])).error).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(refusal(await d.settle([a.order_id], 0, { door_paid: [tick({ order_id: b.order_id, door_payment_id: b.id })], door_payments_seen: [a.id] }))).toEqual(blocked('door_payment_invalid'));
    expect(eventsNow()).toBe(before);
    // a free order, but the id is another order's
    const c = await d.out();
    expect(refusal(await d.settle([c.order_id], 0, { door_paid: [tick({ order_id: c.order_id, door_payment_id: b.id })] }))).toEqual(blocked('door_payment_changed'));
  });

  it('the method corrected by the cashier: it was Easypaisa; cash as a door payment stays refused', async () => {
    const a = await paidJc();
    const go = (mode_id: string) => d.settle([a.order_id], 0, { door_paid: [tick({ order_id: a.order_id, door_payment_id: a.id, mode_id })], door_payments_seen: [a.id] });
    expect(refusal(await go('cash'))).toEqual(blocked('door_payment_invalid', 'cash_mode'));
    ok(await go(EP));
    expect(d.door(a.id)).toMatchObject({ mode_id: EP, state: 'settled' });
    expect(payments(a.order_id)).toMatchObject([{ mode_id: EP }]);
  });

  it('a refused dish: the due is the fresh one, what he had paid for it is owed back', async () => {
    const p = await d.placed();
    const more = await d.placed({ adds_to: p.order_id });
    d.ready(p.order_id);
    d.ready(more.order_id);
    const trip_id = await d.go([p.order_id]);
    const a = { order_id: p.order_id, trip_id };
    const id = ulid();
    const was = d.price(a.order_id, JC);
    ok(await d.tap(a, { id }));
    ok(await d.done(a));
    const comp = ok(await d.h.call(d.counter(), 'CompLine', { order_item_id: more.line, units: 1, reason_code: 'quality' }));
    const alert_id = comp.result!['alert_id'] as string | undefined;
    if (alert_id !== undefined) ok(await d.h.call(d.h.who('S_MGR'), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: d.pin }));
    const due = d.price(a.order_id, JC);
    expect(due).toBeLessThan(was);
    ok(await d.settle([a.order_id], 0, { door_paid: [tick({ order_id: a.order_id, door_payment_id: id, seen_minor: was })], door_payments_seen: [id] }));
    expect(payments(a.order_id)).toMatchObject([{ amount_minor: due }]);
    expect(d.door(id)).toMatchObject({ owed_minor: was - due, owed_to: 'customer' });
  });

  it('[S-4] the money identity with cash, a wallet, a card and change money in one settle: the drawer moves by what he gave, less the change money it had sent', async () => {
    const cashBag = await d.placed();
    d.ready(cashBag.order_id);
    const trip_id = await d.go([cashBag.order_id], OWAIS, 50_000);
    expect(d.expected()).toBe(-50_000);
    ok(await d.done({ order_id: cashBag.order_id, trip_id }));
    const cash = d.price(cashBag.order_id, 'cash');
    const jc = await paidJc();
    const card = await paidJc({ mode_id: CARD });
    const given = cash + 50_000 + 700;
    const r = ok(
      await d.settle([cashBag.order_id, jc.order_id, card.order_id], given, {
        trip_ids: [trip_id],
        door_paid: [tick({ order_id: jc.order_id, door_payment_id: jc.id }), tick({ order_id: card.order_id, door_payment_id: card.id, mode_id: CARD, reference: 'ABC123' })],
        door_payments_seen: [jc.id, card.id],
      }),
    );
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 700 });
    expect(d.expected()).toBe(given - 50_000);
    expect([cashBag, jc, card].map((x) => payments(x.order_id).map((p) => [p.mode_id, p.amount_minor]))).toEqual([[['cash', cash]], [[JC, jc.jc]], [[CARD, card.jc]]]);
    const invoices = d.db().prepare('SELECT SUM(total_minor) FROM delivery_invoices WHERE dead = 0').pluck().get();
    expect(invoices).toBe(cash + jc.jc + card.jc);
  });
});

describe('[12r R8c] extra cash gets an order (DP-16)', () => {
  /** he took the cash, tapped Came back by mistake, and hands everything in */
  async function wrongBack() {
    const [a, b] = [await d.out(), await d.out()];
    const cash = d.price(a.order_id, 'cash');
    ok(await d.back(a, d.phone()));
    ok(await d.done(b));
    ok(await d.h.call(d.counter(), 'ConfirmBag', { order_id: a.order_id, trip_id: a.trip_id, here: true }));
    return { a, b, cash };
  }
  const extra = () => d.db().prepare('SELECT root_order_id, rider_staff_id, amount_minor, used_minor FROM delivery_extra_cash ORDER BY settlement_id, 1').all();

  it('named for the came-back order, corrected (RC-9), settled again with Rs 0: every shift has what was given in it, also with another cashier', async () => {
    const { a, b, cash } = await wrongBack();
    const first = ok(await d.settle([b.order_id], cash * 2, { extra_for: [{ order_id: a.order_id, amount_minor: cash }] }));
    expect(first.result).toMatchObject({ extra_minor: cash });
    expect(settledEvent(first)).toMatchObject({ extra_for: [{ order_id: a.order_id, amount_minor: cash }], drawer_delta_minor: cash });
    expect(d.expected(SANA)).toBe(cash * 2);
    ok(await d.done(a, d.counter(), { after_came_back: true }));
    await d.shift(ALI);
    const r = ok(await d.settle([a.order_id], 0, {}, { who: d.counter(ALI) }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect(settledEvent(r)).toMatchObject({ should_minor: 0, drawer_delta_minor: -cash, orders: [{ booked: 'cash', cash_minor: cash }], extra_used: [{ order_id: a.order_id, amount_minor: cash }] });
    expect(extra()).toEqual([{ root_order_id: a.order_id, rider_staff_id: OWAIS, amount_minor: cash, used_minor: cash }]);
    expect([d.expected(SANA), d.expected(ALI)]).toEqual([cash * 2, 0]);
  });

  it('a part of it: he brings the rest; more than the order costs: only its cash due counts; another rider\'s settle does not use it', async () => {
    const { a, b, cash } = await wrongBack();
    ok(await d.settle([b.order_id], cash + 60_000, { extra_for: [{ order_id: a.order_id, amount_minor: 60_000 }] }));
    ok(await d.done(a, d.counter(), { after_came_back: true }));
    expect(ok(await d.settle([a.order_id], cash - 60_000)).result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect(d.expected()).toBe(cash * 2);
    const again = await wrongBack();
    ok(await d.settle([again.b.order_id], cash * 2 + 5_000, { extra_for: [{ order_id: again.a.order_id, amount_minor: cash + 5_000 }] }));
    const trip_id = await d.go([again.a.order_id], BILAL); // sent again, Bilal took the cash
    ok(await d.done({ order_id: again.a.order_id, trip_id }));
    const bilal = await d.settle([again.a.order_id], 0, { short_reason_code: 'lost' }, { rider: BILAL });
    expect(ok(bilal).result).toMatchObject({ pending: { alert_id: expect.any(String) } }); // Owais's cash is not his
    expect(extra().map((x) => (x as { used_minor: number }).used_minor)).toEqual([60_000, 0]);
  });

  it('more than the order costs: only its cash due is used, the rest stays free', async () => {
    const { a, b, cash } = await wrongBack();
    ok(await d.settle([b.order_id], cash * 2 + 5_000, { extra_for: [{ order_id: a.order_id, amount_minor: cash + 5_000 }] }));
    ok(await d.done(a, d.counter(), { after_came_back: true }));
    const r = ok(await d.settle([a.order_id], 0));
    expect(settledEvent(r)).toMatchObject({ should_minor: 0, short_minor: 0, extra_minor: 0, extra_used: [{ amount_minor: cash }] });
    expect(extra()).toMatchObject([{ amount_minor: cash + 5_000, used_minor: cash }]);
    expect(d.expected()).toBe(cash * 2 + 5_000);
  });

  it('named for a ticked order of this settle; more than the extra, an order that is neither, or one named twice → 400', async () => {
    const a = await paidJc();
    const other = await d.out();
    const go = (extra_for: unknown[]) => d.settle([a.order_id], a.cash, { door_paid: [tick({ order_id: a.order_id, door_payment_id: a.id })], door_payments_seen: [a.id], extra_for });
    expect((await go([{ order_id: a.order_id, amount_minor: a.cash + 1 }])).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'extra_for' }] } });
    expect((await go([{ order_id: other.order_id, amount_minor: 1 }])).error).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((await go([{ order_id: a.order_id, amount_minor: 1 }, { order_id: a.order_id, amount_minor: 1 }])).error).toMatchObject({ code: 'VALIDATION_FAILED' });
    ok(await go([{ order_id: a.order_id, amount_minor: a.cash }]));
    expect(extra()).toEqual([{ root_order_id: a.order_id, rider_staff_id: OWAIS, amount_minor: a.cash, used_minor: 0 }]);
    expect(d.expected()).toBe(a.cash);
  });

  it('a short is approved against the new should', async () => {
    const { a, b, cash } = await wrongBack();
    ok(await d.settle([b.order_id], cash + 60_000, { extra_for: [{ order_id: a.order_id, amount_minor: 60_000 }] }));
    ok(await d.done(a, d.counter(), { after_came_back: true }));
    const r = await d.settleShort([a.order_id], cash - 70_000, true);
    expect(settledEvent(r)).toMatchObject({ should_minor: cash - 60_000, short_minor: 10_000, drawer_delta_minor: -70_000 });
    expect(d.expected()).toBe(cash + 60_000 + cash - 70_000);
  });
});

describe('[12r R8e] Check later (DP-14)', () => {
  it('two of three settled, the third waits and stops the day close; later ticked with Rs 0, or turned into his cash with a short', async () => {
    const waits = [await paidJc(), await paidJc()];
    const [a, b] = [await d.out(), await d.out()];
    ok(await d.settle([a.order_id, b.order_id], d.price(a.order_id, 'cash') * 2));
    for (const w of waits) {
      expect(d.key(w.order_id)['state']).toBe('delivered');
      expect(d.door(w.id)).toMatchObject({ state: 'live' });
    }
    expect(billingDayCloseGuard(d.db(), d.h.hub.deps.state.get() as never)).not.toBeNull();
    ok(await d.settle([waits[0]!.order_id], 0, { door_paid: [tick({ order_id: waits[0]!.order_id, door_payment_id: waits[0]!.id })], door_payments_seen: [waits[0]!.id] }));
    expect(d.door(waits[0]!.id)).toMatchObject({ state: 'settled' });
    const w = waits[1]!;
    await d.settleShort([w.order_id], 0, true, { door_payments_seen: [w.id] });
    expect(d.door(w.id)).toMatchObject({ state: 'not_counted' });
    expect(d.db().prepare('SELECT kind, amount_minor FROM rider_receivables').all()).toEqual([{ kind: 'short', amount_minor: w.cash }]);
  });
});

describe('[12r R9] a number counts once, at the settle (DP-10)', () => {
  it('used at the counter, at another door or twice in this settle → duplicate_reference; a card code of today → refused, an older one → a warning', async () => {
    const [a, b, c] = [await paidJc(), await paidJc(), await paidJc()];
    const go = (x: typeof a, reference: string, more: Record<string, unknown> = {}) => d.settle([x.order_id], 0, { door_paid: [tick({ order_id: x.order_id, door_payment_id: x.id, reference })], door_payments_seen: [x.id], ...more });
    ok(await go(a, 'TX 1'));
    expect(refusal(await go(b, 'tx-1'))).toEqual(blocked('door_payment_invalid', 'duplicate_reference'));
    const both = (r1: string, r2: string) =>
      d.settle([b.order_id, c.order_id], 0, { door_paid: [tick({ order_id: b.order_id, door_payment_id: b.id, reference: r1 }), tick({ order_id: c.order_id, door_payment_id: c.id, reference: r2 })], door_payments_seen: [b.id, c.id] });
    expect(refusal(await both('TX2', 'tx 2'))).toEqual(blocked('door_payment_invalid', 'duplicate_reference'));
    ok(await both('TX2', 'TX3'));
    const [e, f] = [await paidJc({ mode_id: CARD }), await paidJc({ mode_id: CARD })];
    const card = (x: typeof a) => d.settle([x.order_id], 0, { door_paid: [tick({ order_id: x.order_id, door_payment_id: x.id, mode_id: CARD, reference: 'ABC123' })], door_payments_seen: [x.id] });
    expect(ok(await card(e)).result).not.toHaveProperty('card_code_used_before');
    expect(refusal(await card(f))).toEqual(blocked('door_payment_invalid', 'duplicate_reference'));
    d.db().prepare("UPDATE bill_payments SET shift_id = 'OLD' WHERE mode_id = 'card'").run();
    const old = new Date(Date.parse(`${d.h.hub.deps.state.get().business_day!.business_date}T00:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    d.db().prepare("INSERT INTO shifts (shift_id, staff_id, business_date, opened_at, float_minor, state, expected_cash_minor) VALUES ('OLD', 'S_OLD', ?, 1, 0, 'closed', 0)").run(old);
    expect(ok(await card(f)).result).toMatchObject({ card_code_used_before: [f.order_id] });
  });
});

describe('[12r R17] switched off after the tap (DP-7)', () => {
  it('a recorded payment is ticked at its price, and booked; typed by hand it is refused as today; the card stays closed for a hand-typed row', async () => {
    const [a, c, b] = [await paidJc(), await paidJc({ mode_id: CARD }), await d.out()];
    d.switchOff(JC);
    ok(await d.settle([a.order_id, c.order_id], 0, { door_paid: [tick({ order_id: a.order_id, door_payment_id: a.id }), tick({ order_id: c.order_id, door_payment_id: c.id, mode_id: CARD, reference: 'ABC123' })], door_payments_seen: [a.id, c.id] }));
    expect(payments(a.order_id)).toMatchObject([{ mode_id: JC, amount_minor: a.jc, verify_state: 'unverified' }]);
    expect(refusal(await d.settle([b.order_id], 0, { door_paid: [tick({ order_id: b.order_id })] }))).toEqual(blocked('door_payment_invalid', 'mode_inactive'));
    expect(refusal(await d.settle([b.order_id], 0, { door_paid: [tick({ order_id: b.order_id, mode_id: CARD, reference: 'XYZ789' })] }))).toEqual(blocked('door_payment_invalid', 'card_mode'));
    // seen and not ticked: its price is still kept with the settle (§3.7a "due"), for the day it proves real
    const p = await d.out();
    const id = ulid();
    ok(await d.tap(p, { id, shown_minor: a.jc }));
    const r = ok(await d.settle([p.order_id], d.price(p.order_id, 'cash'), { door_payments_seen: [id] }));
    expect(settledEvent(r)).toMatchObject({ orders: [{ dues: { [JC]: a.jc } }] });
  });
});

describe('[12r DP-1, DP-2, R9] the card at the door', () => {
  it('off: no card price on rider-cash or the phone, and a card typed by hand is refused; on: the same price on both, and it settles; off again after the tap: ticked', async () => {
    const [a, b] = [await d.out(), await d.out()];
    const price = d.price(a.order_id, CARD);
    const shown = async () => {
      const cash = (await d.h.query(d.counter(), 'rider-cash', {})).body.data as { riders: Array<{ deliveries: Array<{ door_dues: Array<{ mode_ids: string[]; due_minor: number }> }> }> };
      const phone = (await d.h.query(d.phone(), 'my-trips', {})).body.data as { trips: Array<{ stops: Array<{ dues: Array<{ mode_id: string; due_minor: number }> }> }> };
      return [cash.riders[0]!.deliveries[0]!.door_dues.find((x) => x.mode_ids.includes(CARD))?.due_minor, phone.trips[0]!.stops[0]!.dues.find((x) => x.mode_id === CARD)?.due_minor];
    };
    const byHand = () => d.settle([a.order_id], 0, { door_paid: [tick({ order_id: a.order_id, mode_id: CARD, reference: 'ABC123' })] });
    expect(await shown()).toEqual([undefined, undefined]);
    expect(refusal(await byHand())).toEqual(blocked('door_payment_invalid', 'card_mode'));
    d.cardAtDoor(true);
    expect(await shown()).toEqual([price, price]);
    // ⚠️ 12r QA R-19: a number refused by the mode's rule names its order, and nothing is written
    const bad = await d.settle([a.order_id], 0, { door_paid: [tick({ order_id: a.order_id, mode_id: CARD, reference: '4471' })] });
    expect(bad.error).toMatchObject({ code: 'PAYMENT_REFERENCE_INVALID', details: { order_id: a.order_id, pattern: '^[A-Z0-9]{6}$' } });
    expect(payments(a.order_id)).toEqual([]);
    ok(await byHand());
    expect(payments(a.order_id)).toMatchObject([{ mode_id: CARD, amount_minor: price, verify_state: 'unverified' }]);
    const id = ulid();
    ok(await d.tap(b, { id, mode_id: CARD }));
    d.cardAtDoor(false);
    ok(await d.settle([b.order_id], 0, { door_paid: [tick({ order_id: b.order_id, door_payment_id: id, mode_id: CARD, reference: 'XYZ789' })], door_payments_seen: [id] }));
  });
});

describe('[12r R18] what the rider said (RC-7, DP-5)', () => {
  const said = (r: Reply) => settledEvent(r)['said_order_ids'];
  it('booked otherwise than he said → named in the event and the audit; booked as he said, or he said nothing → not', async () => {
    const [cash, already, plain, honest] = [await d.out(), await d.out(), await d.out(), await d.out()];
    ok(await d.done(cash, d.phone(), { rider_said: 'cash' }));
    ok(await d.done(already, d.phone(), { rider_said: 'already_paid' }));
    ok(await d.done(plain, d.phone()));
    ok(await d.done(honest, d.phone(), { rider_said: 'cash' }));
    const price = d.price(cash.order_id, 'cash');
    const r = ok(await d.settle([cash.order_id, already.order_id, plain.order_id, honest.order_id], price * 2, { door_paid: [tick({ order_id: cash.order_id }), tick({ order_id: plain.order_id })] }));
    expect(said(r)).toEqual([cash.order_id, already.order_id]);
    const detail = JSON.parse(d.db().prepare("SELECT detail_json FROM audit_entries WHERE action = 'rider_settled'").pluck().get() as string) as Record<string, unknown>;
    expect(detail['said_order_ids']).toEqual([cash.order_id, already.order_id]);
  });

  it("an earlier trip's payment: this rider said cash → refused; said already paid → ticked; said nothing → only after the cashier asked him", async () => {
    const jcOnFirstTrip = async () => {
      const a = await d.out();
      const id = ulid();
      ok(await d.tap(a, { id }));
      ok(await d.back(a));
      return { ...a, id, second: await d.go([a.order_id], BILAL) };
    };
    const go = (a: Awaited<ReturnType<typeof jcOnFirstTrip>>, more: Partial<Tick> = {}) => d.settle([a.order_id], 0, { door_paid: [tick({ order_id: a.order_id, door_payment_id: a.id, ...more })], door_payments_seen: [a.id] }, { rider: BILAL });
    const [x, y, z] = [await jcOnFirstTrip(), await jcOnFirstTrip(), await jcOnFirstTrip()];
    ok(await d.done({ order_id: x.order_id, trip_id: x.second }, d.phone(BILAL), { rider_said: 'cash' }));
    expect(refusal(await go(x))).toEqual(blocked('door_payment_invalid', 'rider_said_cash'));
    expect(refusal(await go(x, { rider_took_cash: false }))).toEqual(blocked('door_payment_invalid', 'rider_said_cash'));
    ok(await d.done({ order_id: y.order_id, trip_id: y.second }, d.phone(BILAL), { rider_said: 'already_paid' }));
    ok(await go(y));
    expect(d.door(y.id)).toMatchObject({ state: 'settled', trip_id: y.trip_id, rider_staff_id: OWAIS });
    ok(await d.done({ order_id: z.order_id, trip_id: z.second }, d.phone(BILAL)));
    // DP-9: with the earlier trip's payment open she uses that row, never a second one typed by hand
    expect(refusal(await go(z, { door_payment_id: undefined, rider_took_cash: false }))).toEqual(blocked('door_payment_changed'));
    expect(refusal(await go(z))).toEqual(blocked('door_payment_invalid', 'rider_said_cash'));
    expect(refusal(await go(z, { rider_took_cash: true }))).toEqual(blocked('door_payment_invalid', 'rider_said_cash'));
    ok(await go(z, { rider_took_cash: false }));
    // x: he brings his cash; the first trip's payment stays open for its owner (DP-11)
    ok(await d.settle([x.order_id], d.price(x.order_id, 'cash'), { door_payments_seen: [x.id] }, { rider: BILAL }));
    expect(d.door(x.id)).toMatchObject({ state: 'unmatched', reason: 'came_back', owed_to: 'customer' });
  });
});

describe('[12 S-11, 12r §6.4] statements of a settle with door payments', () => {
  it('n = 1 and 3 ticked keys: the settle of cash + 1 for the numbers, + 2 per tick (the number at the payment and in the proofs)', async () => {
    const m = meterCommand(d.h.hub, 'settle-rider');
    const out: number[] = [];
    for (const count of [1, 3]) {
      const bags = [];
      for (let i = 0; i < count; i += 1) bags.push(await paidJc());
      ok(await d.settle(bags.map((b) => b.order_id), 0, { door_paid: bags.map((b) => tick({ order_id: b.order_id, door_payment_id: b.id })), door_payments_seen: bags.map((b) => b.id) }));
      out.push(m.handler!);
    }
    expect(out[0]!).toBeLessThanOrEqual(16 + 26);
    expect(out[1]!).toBeLessThanOrEqual(16 + 3 * 26);
    expect(out).toEqual([29, 63]);
  });
});

// ⚠️ 12r QA R-09 (12 CH-5, 12-Q34, 12 test 58): D48 = 1 dish, D49 = 2 dishes, one of D49 refused. The hub was right before the
// button existed; these are QA's numbers.
describe('[12r R-09] a refused dish on a delivered order', () => {
  const comp = (line: string) => d.h.call(d.counter(), 'CompLine', { order_item_id: line, units: 1, reason_code: 'quality' });
  const asked = async (line: string) => ok(await comp(line)).result!['alert_id'] as string;
  async function kashif(): Promise<{ one: Bag; two: Bag }> {
    const one = await d.out();
    const two = await d.out(OWAIS, { quantity: 2 });
    ok(await d.done(one));
    return { one, two };
  }
  it('one of two dishes made free: he brings one dish less, exactly, short 0; OUT the comp is refused', async () => {
    const { one, two } = await kashif();
    const [first, before] = [d.price(one.order_id, 'cash'), d.price(two.order_id, 'cash')];
    expect((await comp(two.line)).error?.code).toBe('DELIVERY_BILL_FROZEN');
    ok(await d.done(two));
    // the manager says no: nothing changes; asked again and still open: not settleable; then yes
    ok(await d.answer(await asked(two.line), { decision: 'reject' }));
    expect(d.price(two.order_id, 'cash')).toBe(before);
    const alert_id = await asked(two.line);
    expect(refusal(await d.settle([one.order_id, two.order_id], first + before))).toEqual(blocked('comp_pending'));
    ok(await d.answer(alert_id));
    expect(before - d.price(two.order_id, 'cash')).toBe(174_000);
    const given = first + before - 174_000;
    expect(ok(await d.settle([one.order_id, two.order_id], given)).result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect(d.expected()).toBe(given);
  });

  it('paid by JazzCash: his phone recorded the price of two, the account shows the price of one: checked, nothing owed', async () => {
    const { two } = await kashif();
    const id = ulid();
    const recorded = d.price(two.order_id, JC);
    ok(await d.tap(two, { id, shown_minor: recorded, reference: 'R09' }));
    ok(await d.done(two, d.phone()));
    ok(await d.answer(await asked(two.line)));
    const seen_minor = d.price(two.order_id, JC);
    expect(recorded - seen_minor).toBe(157_500);
    const r = ok(await d.settle([two.order_id], 0, { door_paid: [tick({ order_id: two.order_id, door_payment_id: id, reference: 'R09', seen_minor })], door_payments_seen: [id] }));
    expect(r.result).toMatchObject({ short_minor: 0, extra_minor: 0 });
    expect(payments(two.order_id)).toMatchObject([{ mode_id: JC, amount_minor: seen_minor }]);
    expect(d.door(id)).toMatchObject({ state: 'settled', shown_minor: recorded, seen_minor, owed_minor: 0, owed_to: null });
  });
});
