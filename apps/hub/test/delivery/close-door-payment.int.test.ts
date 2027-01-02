// 12r v0.10 §3.7a rows 4 – 10, §6.4 #17 `CloseDoorPayment`, #19 `ResolveDoorPayment`, 01d kind `door_payment_return` (rows K-1,
// K-2, B-2). §10.1 test R8, R8b's fixed cases on the real commands, R9 (numbers) and R17 at a return. Every test ends with R15: a
// rebuild from the events = live, and with the drawers: expected cash = every rupee in and out.
import { MANAGER_REQUEST_KINDS } from '@pos/domain';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { purgeReturnRequests, RETURN_REQUEST_KEEP_MS } from '../../src/delivery/door-return';
import { DELIVERY_TABLES } from '../../src/delivery/projection';
import type { Reply } from '../customers/fixtures';
import { undoTakenBack0067 } from '../db/orders-delivery-0048';
import { ALI, BILAL, CARD, EP, JC, MANAGER, ok, OWAIS, SANA, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor({ float_minor: 1_000_000 }); // starting cash: a return is never more than the drawer holds (12r §6.4, QA R-40)
  await d.shift();
});
afterEach(async () => {
  const dump = () => JSON.stringify([...DELIVERY_TABLES, 'shifts'].map((t) => [t, d.db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));
  const live = dump();
  d.db().prepare("DELETE FROM projection_checkpoints WHERE projection IN ('delivery', 'shifts')").run();
  d.h.hub.deps.projections.catchUp(d.db(), 'branch-1');
  const rebuilt = dump();
  await d.stop();
  expect(rebuilt).toBe(live);
});

const DAY = 86_400_000;
let n = 0;
const ref = () => `TX${(n += 1)}00`;
const code = (r: Reply) => ({ code: r.error?.code, ...(r.error?.details ?? {}) });
const detailOf = (key: string) => d.db().prepare("SELECT json_extract(details_json, '$.' || ?) FROM alerts WHERE kind = 'door_payment_return' ORDER BY raised_at DESC LIMIT 1").pluck().get(key);
const eventsNow = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get();
const debts = () => d.db().prepare('SELECT kind, amount_minor, repaid_minor, written_off_minor, covered_minor FROM rider_receivables ORDER BY receivable_id').all();
const openRequests = () => d.db().prepare("SELECT alert_id FROM alerts WHERE state = 'open' AND kind = 'door_payment_return'").pluck().all();
type Tapped = Bag & { id: string; jc: number; cash: number };
/** delivered, paid to JazzCash, recorded, and the cashier could not find it: his own cash paid the order */
async function booked(o: { given?: (cash: number) => number; owed?: boolean; seen?: boolean } = {}): Promise<Tapped> {
  const b = await d.out();
  const id = ulid();
  const [jc, cash] = [d.price(b.order_id, JC), d.price(b.order_id, 'cash')];
  ok(await d.tap(b, { id }));
  ok(await d.done(b, d.phone()));
  const given = o.given?.(cash) ?? cash;
  if (given === cash) ok(await d.settle([b.order_id], cash, { door_payments_seen: [id] }));
  else ok(await d.settleShort([b.order_id], given, o.owed === true, { door_payments_seen: [id] }));
  return { ...b, id, jc, cash };
}
/** the bill is opened again and its payment taken off (row 9) */
async function takeOff(order_id: string): Promise<{ bill_id: string }> {
  const p = d.db().prepare('SELECT p.payment_id, p.bill_id FROM delivery_bills b JOIN bill_payments p ON p.bill_id = b.bill_id WHERE b.bill_key = ? AND p.removed_at IS NULL').get(`delivery:${order_id}`) as { payment_id: string; bill_id: string };
  ok(await d.h.call(d.h.who(MANAGER), 'ReopenBill', { bill_id: p.bill_id, reason_code: 'wrong_payment_mode' }));
  const r = ok(await d.h.call(d.counter(), 'RemovePayment', { payment_id: p.payment_id, reason_code: 'wrong_mode' }));
  const alert_id = (r.result?.['pending'] as { alert_id: string } | undefined)?.alert_id;
  if (alert_id !== undefined) ok(await d.answer(alert_id));
  return { bill_id: p.bill_id };
}
const payAtDesk = async (order_id: string, bill_id: string, mode_id: string): Promise<void> => {
  const amount = d.price(order_id, mode_id);
  ok(await d.h.call(d.counter(), 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id, direction: 'in', amount_minor: amount, expected_due_minor: amount, ...(mode_id === 'cash' ? {} : { reference: ref() }) }));
};

describe('[12r R8] row 6: it proves real, and the order was booked as his cash', () => {
  it('his full cash goes back (12-Q61): from the asking drawer, after the manager; the row closes, my-trips tells him; the number is in no event', async () => {
    const a = await booked();
    expect(d.expected()).toBe(a.cash);
    const asked = ok(await d.ask({ door_payment_id: a.id }, { reference: 'SECRET77', seen_minor: a.jc }));
    expect(asked.result).toMatchObject({ to: 'rider', cash_minor: a.cash });
    expect(d.expected()).toBe(a.cash); // nothing before the approval
    expect(d.door(a.id)).toMatchObject({ state: 'not_counted' });
    const alert_id = (asked.result as { pending: { alert_id: string } }).pending.alert_id;
    const r = ok(await d.answer(alert_id));
    expect(r.events.filter((e) => e.event_type.startsWith('Door'))).toMatchObject([
      { event_type: 'DoorPaymentReturned', payload: { door_payment_id: a.id, order_id: a.order_id, to: 'rider', rider_staff_id: OWAIS, mode_id: JC, seen_minor: a.jc, cash_minor: a.cash, short_used_minor: 0, covered_minor: 0, state_after: 'closed', owed_after_minor: 0, cash_mode_id: 'cash', alert_id } },
    ]);
    expect(d.expected()).toBe(0);
    expect(d.door(a.id)).toMatchObject({ state: 'closed', to_rider_minor: a.cash, seen_minor: a.jc, returned_by: MANAGER, returned_alert_id: alert_id });
    expect(JSON.stringify([...asked.events, ...r.events])).not.toContain('SECRET77');
    expect(d.db().prepare("SELECT COUNT(*) FROM alerts WHERE values_json LIKE '%SECRET77%' OR details_json LIKE '%SECRET77%'").pluck().get()).toBe(0);
    // QA R-25: the alert names the order only; the rider may not be who gets the cash
    expect(detailOf('identifier')).toMatch(/^D\d+( \d{4}-\d\d-\d\d)?$/);
    const trips = (await d.h.query(d.phone(), 'my-trips', {})).body.data as { returned: unknown[] };
    expect(trips.returned).toMatchObject([{ cash_minor: a.cash, by_name: 'Sana' }]);
    // twice → once
    expect(ok(await d.ask({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc })).result).toEqual({ changed: false });
  });

  it('his short: never repaid → Rs 0 and his debt is closed; a loss → Rs 0; repaid → the full cash; written off, in part or whole → Rs 0', async () => {
    const full = await booked({ given: () => 0, owed: true });
    expect(await d.giveBack({ door_payment_id: full.id }, { reference: ref(), seen_minor: full.jc })).toMatchObject({ to: 'rider', cash_minor: 0, short_used_minor: full.cash, covered_minor: full.cash });
    expect(debts()).toMatchObject([{ covered_minor: full.cash }]);
    const loss = await booked({ given: () => 0, owed: false });
    expect(await d.giveBack({ door_payment_id: loss.id }, { reference: ref(), seen_minor: loss.jc })).toMatchObject({ cash_minor: 0, short_used_minor: loss.cash, covered_minor: 0 });

    const paid = await booked({ given: () => 0, owed: true });
    const id = d.db().prepare('SELECT receivable_id FROM rider_receivables WHERE covered_minor = 0').pluck().get() as string;
    ok(await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id: id, amount_minor: paid.cash, mode_id: 'cash' }));
    const before = d.expected();
    expect(await d.giveBack({ door_payment_id: paid.id }, { reference: ref(), seen_minor: paid.jc })).toMatchObject({ cash_minor: paid.cash, short_used_minor: 0, covered_minor: 0 });
    expect(d.expected()).toBe(before - paid.cash);

    for (const part of [0.5, 1]) {
      const w = await booked({ given: () => 0, owed: true });
      const debt = d.db().prepare('SELECT receivable_id FROM rider_receivables WHERE covered_minor = 0 AND repaid_minor = 0 AND written_off_minor = 0').pluck().get() as string;
      const off = Math.round(w.cash * part);
      ok(await d.h.call(d.h.who(MANAGER), 'WriteOffRiderShort', { write_off_id: ulid(), receivable_id: debt, amount_minor: off, reason_code: 'unrecoverable' }));
      expect(await d.giveBack({ door_payment_id: w.id }, { reference: ref(), seen_minor: w.jc })).toMatchObject({ cash_minor: 0, covered_minor: w.cash - off });
    }
  });

  it('Rs 100 short: taken off once, whatever the number of payments of that settle', async () => {
    const [a, b] = [await d.out(), await d.out()];
    const [x, y] = [ulid(), ulid()];
    const [jc, cash] = [d.price(a.order_id, JC), d.price(a.order_id, 'cash')];
    ok(await d.tap(a, { id: x }));
    ok(await d.tap(b, { id: y }));
    ok(await d.settleShort([a.order_id, b.order_id], cash * 2 - 10_000, true, { door_payments_seen: [x, y] }));
    // both asked before either is approved: the second amount is stale and must be asked again
    const [one, two] = [await d.askId({ door_payment_id: x }, { reference: ref(), seen_minor: jc }), await d.askId({ door_payment_id: y }, { reference: ref(), seen_minor: jc })];
    ok(await d.answer(one));
    expect(d.door(x)).toMatchObject({ to_rider_minor: cash - 10_000 });
    expect(debts()).toEqual([{ kind: 'short', amount_minor: 10_000, repaid_minor: 0, written_off_minor: 0, covered_minor: 10_000 }]);
    const before = eventsNow();
    expect(code(await d.answer(two))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', reason: 'return_changed' });
    expect(d.db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'DoorPaymentReturned'").pluck().get()).toBe(1);
    expect(eventsNow()).toBe(before);
    expect(openRequests()).toEqual([two]);
    ok(await d.h.call(d.counter(), 'WithdrawRequest', { alert_id: two }));
    expect(await d.giveBack({ door_payment_id: y }, { reference: ref(), seen_minor: jc })).toMatchObject({ cash_minor: cash, short_used_minor: 0 });
  });

  it('12-Q68: Rs 10 missing → his cash less Rs 10; Rs 300 missing and Rs 300 short → less both, the debt closed', async () => {
    const a = await booked();
    expect(await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc - 1_000 })).toMatchObject({ cash_minor: a.cash - 1_000, state_after: 'closed' });
    const b = await booked({ given: (cash) => cash - 30_000, owed: true });
    expect(await d.giveBack({ door_payment_id: b.id }, { reference: ref(), seen_minor: b.jc - 30_000 })).toMatchObject({ cash_minor: b.cash - 60_000, covered_minor: 30_000 });
  });

  it('6b: Rs 200 too much → his cash to the rider, then Rs 200 to the customer with no number asked again', async () => {
    const a = await booked();
    expect(await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc + 20_000 })).toMatchObject({ to: 'rider', cash_minor: a.cash, state_after: 'settled', owed_after_minor: 20_000 });
    expect(d.door(a.id)).toMatchObject({ state: 'settled', owed_to: 'customer', owed_minor: 20_000 });
    expect(await d.giveBack({ door_payment_id: a.id })).toMatchObject({ to: 'customer', cash_minor: 20_000, owed_after_minor: 0 });
    expect(d.door(a.id)).toMatchObject({ owed_to: null, owed_minor: 0, to_customer_minor: 20_000, to_rider_minor: a.cash });
    expect(ok(await d.ask({ door_payment_id: a.id })).result).toEqual({ changed: false });
  });
});

describe('[12r R8] the customer\'s money: rows 2, 4, 7', () => {
  it('row 2: "too much" on a ticked payment goes back with no number (its own number passes); it stays counted', async () => {
    const b = await d.out();
    const id = ulid();
    const jc = d.price(b.order_id, JC);
    ok(await d.tap(b, { id }));
    ok(await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: 'OWN1', door_payment_id: id, seen_minor: jc + 18_000 }], door_payments_seen: [id] }));
    expect(await d.giveBack({ door_payment_id: id })).toMatchObject({ to: 'customer', cash_minor: 18_000, state_after: 'settled', seen_minor: jc + 18_000 });
    expect(d.door(id)).toMatchObject({ state: 'settled', owed_minor: 0, to_customer_minor: 18_000 });
    expect(d.expected()).toBe(-18_000);
  });

  it('row 4: it came back, or was cancelled: what was seen; before the delivery is settled → 409', async () => {
    const b = await d.out();
    const id = ulid();
    const jc = d.price(b.order_id, JC);
    ok(await d.tap(b, { id }));
    expect(code(await d.ask({ door_payment_id: id }, { reference: ref(), seen_minor: jc }))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', state: 'out' });
    ok(await d.done(b));
    expect(code(await d.ask({ door_payment_id: id }, { reference: ref(), seen_minor: jc }))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', state: 'delivered' });
    const c = await d.out();
    const back = ulid();
    ok(await d.tap(c, { id: back }));
    ok(await d.back(c));
    expect(await d.giveBack({ door_payment_id: back }, { reference: ref(), seen_minor: jc - 500 })).toMatchObject({ to: 'customer', cash_minor: jc - 500, state_after: 'closed' });
  });

  it('row 4: paid at the counter in cash before dispatch: the customer paid twice, and nobody is asked whose the cash was', async () => {
    const p = await d.placed({ pay_plan: 'prepaid' });
    const cash = d.price(p.order_id, 'cash');
    const jc = d.price(p.order_id, JC);
    const paid = ok(await d.h.call(d.counter(), 'AddPayment', { bill_ref: { order_id: p.order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: cash, expected_due_minor: cash }));
    ok(await d.h.call(d.counter(), 'CloseSplit', { bill_ref: { bill_id: paid.result!['bill_id'] }, split_no: 1, expected_total_minor: cash }));
    d.ready(p.order_id);
    const trip_id = await d.go([p.order_id]);
    const id = ulid();
    ok(await d.tap({ order_id: p.order_id, trip_id }, { id, shown_minor: jc }));
    ok(await d.done({ order_id: p.order_id, trip_id }));
    expect(await d.giveBack({ door_payment_id: id }, { reference: ref(), seen_minor: jc })).toMatchObject({ to: 'customer', cash_minor: jc });
  });

  it('row 7: paid on both trips; the one that was not ticked is the customer\'s, whichever it is', async () => {
    for (const ticked of [0, 1]) {
      const a = await d.out();
      const ids = [ulid(), ulid()];
      const jc = d.price(a.order_id, JC);
      ok(await d.tap(a, { id: ids[0]! }));
      ok(await d.back(a));
      const trip_id = await d.go([a.order_id], BILAL);
      ok(await d.tap({ order_id: a.order_id, trip_id }, { id: ids[1]!, who: d.phone(BILAL) }));
      ok(await d.settle([a.order_id], 0, { door_paid: [{ order_id: a.order_id, mode_id: JC, reference: ref(), door_payment_id: ids[ticked], rider_took_cash: false }], door_payments_seen: ids }, { rider: BILAL }));
      expect(await d.giveBack({ door_payment_id: ids[1 - ticked]! }, { reference: ref(), seen_minor: jc })).toMatchObject({ to: 'customer', cash_minor: jc });
    }
  });

  it('P-20: the counted one is charged to its rider, and this money is of another trip: the manager says whose the cash was; "the customer\'s" → what was seen, and the debt stands; "the rider\'s own" → refused', async () => {
    const a = await d.out();
    const ids = [ulid(), ulid()];
    const [jc, cash] = [d.price(a.order_id, JC), d.price(a.order_id, 'cash')];
    ok(await d.tap(a, { id: ids[0]! }));
    ok(await d.back(a));
    const trip_id = await d.go([a.order_id], BILAL);
    ok(await d.tap({ order_id: a.order_id, trip_id }, { id: ids[1]!, who: d.phone(BILAL) }));
    ok(await d.settle([a.order_id], 0, { door_paid: [{ order_id: a.order_id, mode_id: JC, reference: 'FALSE1', door_payment_id: ids[1] }], door_payments_seen: ids }, { rider: BILAL }));
    const payment_id = d.door(ids[1]!)!['payment_id'];
    const verify = (charge: string) => d.h.call(d.h.who(MANAGER), 'VerifyPayment', { payment_id, outcome: 'not_received', reason_code: 'other', note: 'x', charge });
    const found = { reference: ref(), seen_minor: jc - 500 };
    for (const charge of ['cashier', 'restaurant']) {
      ok(await verify(charge));
      expect(code(await d.ask({ door_payment_id: ids[0]! }, found))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', reason: 'payment_not_received' });
    }
    ok(await verify('rider'));
    const asked = ok(await d.ask({ door_payment_id: ids[0]! }, found));
    expect(asked.result).toMatchObject({ ask_whose: true, to: null, customer_minor: jc - 500, rider_minor: 0 });
    const { alert_id } = (asked.result as { pending: { alert_id: string } }).pending;
    expect(code(await d.answer(alert_id, { whose: 'rider' }))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', reason: 'payment_not_received' });
    const before = d.expected();
    ok(await d.answer(alert_id, { whose: 'customer' }));
    expect(d.expected()).toBe(before - (jc - 500));
    expect(d.door(ids[0]!)).toMatchObject({ state: 'closed', to_customer_minor: jc - 500, to_rider_minor: 0 });
    expect(debts()).toEqual([{ kind: 'door_payment', amount_minor: cash, repaid_minor: 0, written_off_minor: 0, covered_minor: 0 }]);
  });

  it('P-20 the other way round: the false one is the earlier trip\'s, and this money is of the settled trip itself → no question, correct that one first', async () => {
    const a = await d.out();
    const first = ulid();
    const jc = d.price(a.order_id, JC);
    ok(await d.tap(a, { id: first }));
    ok(await d.back(a));
    const trip_id = await d.go([a.order_id], BILAL);
    ok(await d.settle([a.order_id], 0, { door_paid: [{ order_id: a.order_id, mode_id: JC, reference: ref(), door_payment_id: first, rider_took_cash: false }], door_payments_seen: [first] }, { rider: BILAL }));
    ok(await d.h.call(d.h.who(MANAGER), 'VerifyPayment', { payment_id: d.door(first)!['payment_id'], outcome: 'not_received', reason_code: 'other', note: 'x', charge: 'rider' }));
    const late = ulid();
    ok(await d.tap({ order_id: a.order_id, trip_id }, { id: late, who: d.phone(BILAL), shown_minor: jc }));
    expect(code(await d.ask({ door_payment_id: late }, { reference: ref(), seen_minor: jc }))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', reason: 'payment_not_received' });
  });

  it('row 7: the counted one was marked not received → correct that one first', async () => {
    const a = await d.out();
    const ids = [ulid(), ulid()];
    const jc = d.price(a.order_id, JC);
    ok(await d.tap(a, { id: ids[0]! }));
    ok(await d.back(a));
    const trip_id = await d.go([a.order_id], BILAL);
    ok(await d.tap({ order_id: a.order_id, trip_id }, { id: ids[1]!, who: d.phone(BILAL) }));
    ok(await d.settle([a.order_id], 0, { door_paid: [{ order_id: a.order_id, mode_id: JC, reference: ref(), door_payment_id: ids[1] }], door_payments_seen: ids }, { rider: BILAL }));
    const payment_id = d.door(ids[1]!)!['payment_id'];
    d.db().prepare("INSERT INTO payment_verifications (payment_id, outcome, by_staff_id, at) VALUES (?, 'not_received', 'S_MGR', 1)").run(payment_id);
    expect(code(await d.ask({ door_payment_id: ids[0]! }, { reference: ref(), seen_minor: jc }))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', reason: 'payment_not_received' });
  });
});

describe('[12r R8] rows 8 and 9: the manager says whose the cash was (K-2)', () => {
  /** Omar paid by JazzCash on Owais's trip, it came back, and Bilal's settle booked cash */
  async function bilalsCash(): Promise<Tapped> {
    const a = await d.out();
    const id = ulid();
    const [jc, cash] = [d.price(a.order_id, JC), d.price(a.order_id, 'cash')];
    ok(await d.tap(a, { id }));
    ok(await d.back(a));
    const trip_id = await d.go([a.order_id], BILAL);
    ok(await d.done({ order_id: a.order_id, trip_id }, d.phone(BILAL), { rider_said: 'cash' }));
    ok(await d.settle([a.order_id], cash, { door_payments_seen: [id] }, { rider: BILAL }));
    return { ...a, id, jc, cash };
  }

  it('B-2 (QA R-37): what a rider said is his, never the other trip\'s rider\'s', async () => {
    const card = async (alert_id: string) => ((await d.h.query(d.h.who(MANAGER), 'requests-to-answer', {})).body.data as { requests: Array<{ alert_id: string; door_return?: unknown }> }).requests.find((r) => r.alert_id === alert_id)!.door_return;
    const a = await bilalsCash();
    expect(await card(await d.askId({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc }))).toMatchObject({ trip_rider_name: 'Owais', rider_said: 'cash', last_trip: false });
    // D136: he tapped Cash himself, and nobody recorded the payment
    const b = await d.out();
    ok(await d.done(b, d.phone(), { rider_said: 'cash' }));
    ok(await d.settle([b.order_id], d.price(b.order_id, 'cash')));
    expect(await card(await d.askId({ door_payment_id: ulid(), order_id: b.order_id, trip_id: b.trip_id }, { mode_id: JC, reference: ref(), seen_minor: 157_500 }))).toMatchObject({ shown_mode_id: null, trip_rider_name: 'Owais', rider_said: 'cash', last_trip: true, ask_whose: false, to: 'rider' });
  });

  it('row 8: no answer → 400; "his own" → Bilal gets the cash; "the customer\'s" → Omar gets what was seen', async () => {
    const a = await bilalsCash();
    const asked = ok(await d.ask({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc }));
    expect(asked.result).toMatchObject({ ask_whose: true, to: null, cash_minor: 0, customer_minor: a.jc, rider_minor: a.cash, rider_name: 'Bilal' });
    const { alert_id } = (asked.result as { pending: { alert_id: string } }).pending;
    const none = await d.answer(alert_id);
    expect(code(none)).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(JSON.stringify(none.error)).toContain('decision_values');
    const wrong = await d.h.call(d.h.who(MANAGER), 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: d.pin, decision_values: { book_as_owed: true } });
    expect(JSON.stringify(wrong.error)).toContain('decision_values');
    ok(await d.answer(alert_id, { whose: 'rider' }));
    expect(d.door(a.id)).toMatchObject({ state: 'closed', to_rider_minor: a.cash });
    const trips = (await d.h.query(d.phone(BILAL), 'my-trips', {})).body.data as { returned: unknown[] };
    expect(trips.returned).toMatchObject([{ cash_minor: a.cash }]);

    const b = await bilalsCash();
    expect(await d.giveBack({ door_payment_id: b.id }, { reference: ref(), seen_minor: b.jc }, { whose: 'customer' })).toMatchObject({ to: 'customer', cash_minor: b.jc, short_used_minor: 0 });
  });

  it('a request that asks nothing takes no answer about the cash', async () => {
    const a = await booked();
    const alert_id = await d.askId({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    expect(code(await d.answer(alert_id, { whose: 'rider' }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    ok(await d.answer(alert_id));
  });

  it('an order\'s cash goes back once: after Bilal\'s, a second real payment is the customer\'s', async () => {
    const a = await d.out();
    const [first, second] = [ulid(), ulid()];
    const [jc, cash] = [d.price(a.order_id, JC), d.price(a.order_id, 'cash')];
    ok(await d.tap(a, { id: first }));
    ok(await d.back(a));
    const trip_id = await d.go([a.order_id], BILAL);
    ok(await d.tap({ order_id: a.order_id, trip_id }, { id: second, who: d.phone(BILAL) }));
    ok(await d.settle([a.order_id], cash, { door_payments_seen: [first, second] }, { rider: BILAL }));
    expect(await d.giveBack({ door_payment_id: second }, { reference: ref(), seen_minor: jc })).toMatchObject({ to: 'rider', rider_staff_id: BILAL, cash_minor: cash });
    expect(await d.giveBack({ door_payment_id: first }, { reference: ref(), seen_minor: jc })).toMatchObject({ to: 'customer', cash_minor: jc });
  });

  async function ticked(): Promise<Tapped> {
    const b = await d.out();
    const id = ulid();
    const [jc, cash] = [d.price(b.order_id, JC), d.price(b.order_id, 'cash')];
    ok(await d.tap(b, { id }));
    ok(await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: ref(), door_payment_id: id }], door_payments_seen: [id] }));
    return { ...b, id, jc, cash };
  }

  it('row 9: a counted payment taken off its bill: nothing paid instead → nothing to give back; paid by a card → the customer\'s; paid in cash → asked, and either answer works', async () => {
    const a = await ticked();
    const { bill_id } = await takeOff(a.order_id);
    expect(d.door(a.id)).toMatchObject({ state: 'unmatched', reason: 'removed', payment_id: null });
    expect(ok(await d.ask({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc })).result).toEqual({ changed: false });
    await payAtDesk(a.order_id, bill_id, CARD);
    expect(await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc })).toMatchObject({ to: 'customer', cash_minor: a.jc });

    // an add-on paid in cash on a bill of its own pays nothing of this one: still nothing to give back
    const c = await ticked();
    await takeOff(c.order_id);
    d.db().prepare("INSERT INTO delivery_bills (bill_id, bill_key) VALUES ('OTHER', ?)").run(`delivery:${c.order_id}`);
    d.db().prepare("INSERT INTO bill_payments (payment_id, bill_id, split_no, mode_id, payment_class, direction, amount_minor, taken_by_staff_id, shift_id, added_at) VALUES ('PX', 'OTHER', 1, 'cash', 'cash', 'in', 500, 'S', 'S', 1)").run();
    expect(ok(await d.ask({ door_payment_id: c.id }, { reference: ref(), seen_minor: c.jc })).result).toEqual({ changed: false });
    d.db().exec("DELETE FROM delivery_bills WHERE bill_id = 'OTHER'; DELETE FROM bill_payments WHERE payment_id = 'PX'");

    for (const whose of ['rider', 'customer'] as const) {
      const b = await ticked();
      const again = await takeOff(b.order_id);
      await payAtDesk(b.order_id, again.bill_id, 'cash');
      const missing = 1_000;
      expect(await d.giveBack({ door_payment_id: b.id }, { reference: ref(), seen_minor: b.jc - missing }, { whose })).toMatchObject(whose === 'rider' ? { to: 'rider', cash_minor: b.cash - missing } : { to: 'customer', cash_minor: b.jc - missing });
    }
  });

  it('v0.10: Rs 200 too much already given back, then the payment is taken off its bill and cash paid instead: the Rs 200 is never paid again', async () => {
    for (const whose of ['customer', 'rider'] as const) {
      const b = await d.out();
      const id = ulid();
      const [jc, cash] = [d.price(b.order_id, JC), d.price(b.order_id, 'cash')];
      ok(await d.tap(b, { id }));
      ok(await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: ref(), door_payment_id: id, seen_minor: jc + 20_000 }], door_payments_seen: [id] }));
      expect(await d.giveBack({ door_payment_id: id })).toMatchObject({ to: 'customer', cash_minor: 20_000 });
      const { bill_id } = await takeOff(b.order_id);
      await payAtDesk(b.order_id, bill_id, 'cash');
      expect(await d.giveBack({ door_payment_id: id }, { reference: ref(), seen_minor: jc + 20_000 }, { whose })).toMatchObject({ to: whose, cash_minor: whose === 'customer' ? jc : cash, owed_after_minor: 0 });
    }
  });

  it('6b after money was already given back: what is left over is paid whole', async () => {
    const b = await d.out();
    const id = ulid();
    const [jc, cash] = [d.price(b.order_id, JC), d.price(b.order_id, 'cash')];
    ok(await d.tap(b, { id }));
    ok(await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: ref(), door_payment_id: id, seen_minor: jc + 20_000 }], door_payments_seen: [id] }));
    await d.giveBack({ door_payment_id: id });
    const { bill_id } = await takeOff(b.order_id);
    await payAtDesk(b.order_id, bill_id, 'cash');
    // the account shows Rs 300 too much, not Rs 200: Rs 100 is still the customer's
    expect(await d.giveBack({ door_payment_id: id }, { reference: ref(), seen_minor: jc + 30_000 }, { whose: 'rider' })).toMatchObject({ to: 'rider', cash_minor: cash, owed_after_minor: 10_000, state_after: 'settled' });
    expect(await d.giveBack({ door_payment_id: id })).toMatchObject({ to: 'customer', cash_minor: 10_000 });
    expect(d.door(id)).toMatchObject({ owed_minor: 0, to_customer_minor: 30_000 });
  });

  it('after his cash went back it stays on the bill: reopened, the payment cannot be taken off, and the drawer does not fall a second time (M-1)', async () => {
    const livePayment = (order_id: string) => d.db().prepare("SELECT p.payment_id, p.bill_id FROM delivery_bills b JOIN bill_payments p ON p.bill_id = b.bill_id WHERE b.bill_key = ? AND p.removed_at IS NULL").get(`delivery:${order_id}`) as { payment_id: string; bill_id: string };
    const reopen = async (bill_id: string) => ok(await d.h.call(d.h.who(MANAGER), 'ReopenBill', { bill_id, reason_code: 'wrong_payment_mode' }));
    const remove = (payment_id: string) => d.h.call(d.counter(), 'RemovePayment', { payment_id, reason_code: 'wrong_mode' });
    const refused = { code: 'DELIVERY_STATE_CHANGED', reason: 'cash_given_back' };
    const a = await booked();
    await d.giveBack({ door_payment_id: a.id }, { reference: 'REAL1', seen_minor: a.jc });
    expect(d.expected()).toBe(0);
    const p = livePayment(a.order_id);
    await reopen(p.bill_id);
    expect(code(await remove(p.payment_id))).toMatchObject(refused);
    expect(d.expected()).toBe(0);
    // the bill closes again as it was
    ok(await d.h.call(d.counter(), 'CloseSplit', { bill_ref: { bill_id: p.bill_id }, split_no: 1, expected_total_minor: a.cash }));

    // asked before the cash went back, approved after it
    const b = await booked();
    const q = livePayment(b.order_id);
    await reopen(q.bill_id);
    const { alert_id } = (ok(await remove(q.payment_id)).result as { pending: { alert_id: string } }).pending;
    await d.giveBack({ door_payment_id: b.id }, { reference: 'REAL2', seen_minor: b.jc });
    expect(code(await d.answer(alert_id))).toMatchObject(refused);
    expect(d.expected()).toBe(0);

    // row 9: the cash that took the payment's place, given back as the rider's own
    const c = await ticked();
    const { bill_id } = await takeOff(c.order_id);
    await payAtDesk(c.order_id, bill_id, 'cash');
    await d.giveBack({ door_payment_id: c.id }, { reference: ref(), seen_minor: c.jc }, { whose: 'rider' });
    expect(code(await remove(livePayment(c.order_id).payment_id))).toMatchObject(refused);
    expect(d.expected()).toBe(0);
    // Rs 0 given back (his short covered it all) is given back too
    const z = await booked({ given: () => 0, owed: true });
    await d.giveBack({ door_payment_id: z.id }, { reference: ref(), seen_minor: z.jc });
    const last = livePayment(z.order_id);
    await reopen(last.bill_id);
    expect(code(await remove(last.payment_id))).toMatchObject(refused);
  });
});

describe('[12r R8] row 10: nobody recorded it', () => {
  it('on a settled, a came-back and a cancelled order: the approval records it and returns it; rejected → no row left', async () => {
    const a = await d.out();
    const [jc, cash] = [d.price(a.order_id, JC), d.price(a.order_id, 'cash')];
    ok(await d.settle([a.order_id], cash));
    const id = ulid();
    const target = { door_payment_id: id, order_id: a.order_id, trip_id: a.trip_id };
    expect(code(await d.ask(target, { reference: ref(), seen_minor: jc }))).toMatchObject({ code: 'VALIDATION_FAILED' }); // its method
    const no = await d.askId(target, { mode_id: JC, reference: ref(), seen_minor: jc });
    ok(await d.answer(no, { decision: 'reject' }));
    expect(d.door(id)).toBeUndefined();
    const yes = await d.askId(target, { mode_id: JC, reference: ref(), seen_minor: jc });
    const r = ok(await d.answer(yes));
    expect(r.events.filter((e) => e.event_type.startsWith('Door'))).toMatchObject([
      { event_type: 'DoorPaymentRecorded', payload: { door_payment_id: id, trip_id: a.trip_id, rider_staff_id: OWAIS, mode_id: JC, shown_minor: jc, state: 'unmatched', reason: 'settled', source: 'cashier', alert_id: yes } },
      { event_type: 'DoorPaymentReturned', payload: { door_payment_id: id, to: 'rider', cash_minor: cash } },
    ]);
    expect(d.door(id)).toMatchObject({ state: 'closed', to_rider_minor: cash });

    const b = await d.out();
    ok(await d.back(b));
    expect(await d.giveBack({ door_payment_id: ulid(), order_id: b.order_id, trip_id: b.trip_id }, { mode_id: JC, reference: ref(), seen_minor: jc })).toMatchObject({ to: 'customer', cash_minor: jc });
    const c = await d.out();
    ok(await d.back(c));
    const charge = d.key(c.order_id)['charge_line_id'] as string;
    ok(await d.h.call(d.h.who(MANAGER), 'VoidItems', { order_id: c.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: c.line, disposition: 'wastage' }, { order_item_id: charge, disposition: 'none' }] }));
    expect(d.key(c.order_id)).toMatchObject({ state: 'cancelled' });
    expect(await d.giveBack({ door_payment_id: ulid(), order_id: c.order_id, trip_id: c.trip_id }, { mode_id: JC, reference: ref(), seen_minor: jc })).toMatchObject({ to: 'customer', cash_minor: jc });
  });

  it('a row exists → its id is named; a trip that never had the order, an unknown order or id → 404', async () => {
    const a = await booked();
    const other = await d.out();
    const found = { mode_id: JC, reference: ref(), seen_minor: a.jc };
    expect(code(await d.ask({ door_payment_id: ulid(), order_id: a.order_id, trip_id: a.trip_id }, found))).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', door_payment_id: a.id });
    expect(code(await d.ask({ door_payment_id: ulid(), order_id: a.order_id, trip_id: other.trip_id }, found))).toMatchObject({ code: 'DOOR_PAYMENT_NOT_FOUND' });
    expect(code(await d.ask({ door_payment_id: ulid(), order_id: ulid(), trip_id: a.trip_id }, found))).toMatchObject({ code: 'DOOR_PAYMENT_NOT_FOUND' });
    expect(code(await d.ask({ door_payment_id: ulid() }, found))).toMatchObject({ code: 'DOOR_PAYMENT_NOT_FOUND' });
    // the id of another delivery's payment
    expect(code(await d.ask({ door_payment_id: a.id, order_id: other.order_id, trip_id: other.trip_id }, found))).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS' });
  });

  it('the late tap arrives between the ask and the approval → refused, nothing written', async () => {
    const a = await d.out();
    const [jc, cash] = [d.price(a.order_id, JC), d.price(a.order_id, 'cash')];
    ok(await d.settle([a.order_id], cash));
    const id = ulid();
    const alert_id = await d.askId({ door_payment_id: id, order_id: a.order_id, trip_id: a.trip_id }, { mode_id: JC, reference: ref(), seen_minor: jc });
    const tapped = ulid();
    ok(await d.tap(a, { id: tapped, shown_minor: jc }));
    expect(code(await d.answer(alert_id))).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', door_payment_id: tapped });
    expect(d.door(id)).toBeUndefined();
  });
});

// ⚠️ v0.12 second round (QA R-29): §3.7a rows 4 and 7 for a payment of the same trip as one that already counts or is closed
describe('[12r R-29] the customer paid a second time on the same trip', () => {
  const rows = (order_id: string) => d.db().prepare('SELECT door_payment_id, state, to_customer_minor, to_rider_minor FROM delivery_door_payments WHERE root_order_id = ? ORDER BY recorded_at, door_payment_id').all(order_id) as Array<{ door_payment_id: string; state: string; to_customer_minor: number; to_rider_minor: number }>;
  /** D123 as QA did it: tapped, in the account, settled by it */
  const counted = async (seen_over = 0): Promise<Bag & { id: string; jc: number; reference: string }> => {
    const b = await d.out();
    const [id, reference, jc] = [ulid(), ref(), d.price(b.order_id, JC)];
    ok(await d.tap(b, { id, reference }));
    ok(await d.done(b));
    ok(await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, door_payment_id: id, mode_id: JC, reference, seen_minor: jc + seen_over }], door_payments_seen: [id] }));
    return { ...b, id, jc, reference };
  };
  const second = (b: Bag, id = ulid()) => ({ door_payment_id: id, order_id: b.order_id, trip_id: b.trip_id });

  it('the first counts: a second one by another wallet goes back to the customer, a row of its own; the drawer; the phone still shows the rider his own tap', async () => {
    const a = await counted();
    const before = d.expected();
    const id = ulid();
    const found = { mode_id: EP, reference: ref(), seen_minor: 157_500 };
    const alert_id = await d.askId(second(a, id), found);
    expect(rows(a.order_id)).toHaveLength(1); // nothing before the approval
    const r = ok(await d.answer(alert_id));
    expect(r.events.filter((e) => e.event_type.startsWith('Door'))).toMatchObject([
      { event_type: 'DoorPaymentRecorded', payload: { door_payment_id: id, trip_id: a.trip_id, mode_id: EP, state: 'unmatched', reason: 'paid', source: 'cashier' } },
      { event_type: 'DoorPaymentReturned', payload: { door_payment_id: id, to: 'customer', cash_minor: 157_500, state_after: 'closed' } },
    ]);
    expect(d.expected()).toBe(before - 157_500);
    expect(d.door(a.id)).toMatchObject({ state: 'settled', owed_minor: 0, to_customer_minor: 0 });
    expect(d.door(id)).toMatchObject({ state: 'closed', to_customer_minor: 157_500, to_rider_minor: 0 });
    // every read that takes one row for an order and a trip takes his own
    const trips = (await d.h.query(d.phone(), 'my-trips', {})).body.data as { trips: Array<{ stops: Array<{ order_id: string; door_payment: { door_payment_id: string } | null }> }> };
    for (const s of trips.trips.flatMap((x) => x.stops).filter((x) => x.order_id === a.order_id)) expect(s.door_payment?.door_payment_id).toBe(a.id);
    expect(ok(await d.tap(a, { id: a.id, shown_minor: a.jc })).result).toMatchObject({ changed: false, door_payment_id: a.id, state: 'settled' });
    expect(ok(await d.tap(a, { shown_minor: a.jc })).result).toMatchObject({ changed: false, door_payment_id: a.id });
    expect(rows(a.order_id)).toHaveLength(2);
  });

  it('B-2 (QA R-51): the manager reads what pays the order already and what he tapped; a payment that never came, or the asked one itself, is not named', async () => {
    const card = async (alert_id: string) => ((await d.h.query(d.h.who(MANAGER), 'requests-to-answer', {})).body.data as { requests: Array<{ alert_id: string; door_return?: unknown }> }).requests.find((r) => r.alert_id === alert_id)!.door_return;
    const a = await counted();
    const found = { mode_id: EP, reference: ref(), seen_minor: 157_500 };
    expect(await card(await d.askId(second(a), found))).toMatchObject({ mode_id: EP, reference: found.reference, shown_minor: null, shown_mode_id: JC, trip_rider_name: 'Owais', paid_by: [{ mode_id: JC, reference: a.reference, amount_minor: a.jc }] });
    // "too much" on the counted one: it is the asked payment
    const b = await counted(5_000);
    expect(await card(await d.askId({ door_payment_id: b.id }, {}))).toMatchObject({ mode_id: JC, paid_by: [] });
    const c = await counted();
    const asked = await d.askId(second(c), { ...found, reference: ref() });
    expect(await card(asked)).toMatchObject({ paid_by: [{ reference: c.reference }] });
    d.db().prepare("INSERT INTO payment_verifications (payment_id, outcome, by_staff_id, at) SELECT payment_id, 'not_received', ?, 1 FROM delivery_door_payments WHERE door_payment_id = ?").run(MANAGER, c.id);
    expect(await card(asked)).toMatchObject({ paid_by: [] });
  });

  it('[R-40] nobody\'s phone showed a price: the window and the manager\'s card get the order\'s own, as the settle priced it, else as its open bill does, else its cash price', async () => {
    const card = async (alert_id: string) => ((await d.h.query(d.h.who(MANAGER), 'requests-to-answer', {})).body.data as { requests: Array<{ alert_id: string; door_return?: unknown }> }).requests.find((r) => r.alert_id === alert_id)!.door_return;
    const prices = async (order_id: string) => (await d.h.query(d.counter(), 'door-payments', { order_id })).body.data as unknown;
    const a = await d.out();
    const [jc, cash] = [d.price(a.order_id, JC), d.price(a.order_id, 'cash')];
    ok(await d.settle([a.order_id], cash));
    expect(await prices(a.order_id)).toEqual({ payments: [], order_prices: expect.objectContaining({ [JC]: jc, cash }) });
    const target = { door_payment_id: ulid(), order_id: a.order_id, trip_id: a.trip_id };
    expect(await card(await d.askId(target, { mode_id: JC, reference: ref(), seen_minor: jc * 3 }))).toMatchObject({ seen_minor: jc * 3, shown_minor: null, price_minor: jc });
    // it came back: its bill is still open
    const b = await d.out();
    ok(await d.back(b));
    expect(await prices(b.order_id)).toMatchObject({ order_prices: { [JC]: jc, cash } });
    // paid at the counter: no settle priced it
    const c = await d.placed({ pay_plan: 'prepaid' });
    const paid = ok(await d.h.call(d.counter(), 'AddPayment', { bill_ref: { order_id: c.order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: cash, expected_due_minor: cash }));
    ok(await d.h.call(d.counter(), 'CloseSplit', { bill_ref: { bill_id: paid.result!['bill_id'] }, split_no: 1, expected_total_minor: cash }));
    expect(await prices(c.order_id)).toMatchObject({ order_prices: { cash } });
    expect(await prices('nothing')).toEqual({ payments: [], order_prices: {} });
    // one a phone showed keeps that price
    const e = await booked({});
    expect(await card(await d.askId({ door_payment_id: e.id }, { mode_id: JC, reference: ref(), seen_minor: jc }))).toMatchObject({ shown_minor: jc, price_minor: null });
  });

  it('asked twice: one request and one row; its number, and the first one\'s, count once', async () => {
    const a = await counted();
    const [id, reference] = [ulid(), ref()];
    const found = { mode_id: EP, reference, seen_minor: 157_500 };
    const alert_id = await d.askId(second(a, id), found);
    expect(ok(await d.ask(second(a, id), found)).result).toEqual({ pending: { alert_id }, already_asked: true });
    expect(ok(await d.ask(second(a), { mode_id: EP, reference: ref(), seen_minor: 100 })).result).toEqual({ pending: { alert_id }, already_asked: true });
    ok(await d.answer(alert_id));
    expect(ok(await d.ask(second(a, id), found)).result).toEqual({ changed: false });
    expect(code(await d.ask(second(a), found))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    expect(code(await d.ask(second(a), { ...found, mode_id: JC, reference: a.reference }))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    expect(rows(a.order_id)).toHaveLength(2);
  });

  it('three payments: each one more goes back to the customer', async () => {
    const a = await counted();
    expect(await d.giveBack(second(a), { mode_id: EP, reference: ref(), seen_minor: 157_500 })).toMatchObject({ to: 'customer', cash_minor: 157_500 });
    expect(await d.giveBack(second(a), { mode_id: JC, reference: ref(), seen_minor: 20_000 })).toMatchObject({ to: 'customer', cash_minor: 20_000 });
    expect(rows(a.order_id).map((x) => [x.state, x.to_customer_minor])).toEqual([['settled', 0], ['closed', 157_500], ['closed', 20_000]]);
  });

  it('the first is closed, its cash went back to the rider: the second is the customer\'s; the first number stays used', async () => {
    const a = await booked();
    const reference = ref();
    expect(await d.giveBack({ door_payment_id: a.id }, { reference, seen_minor: a.jc })).toMatchObject({ to: 'rider', cash_minor: a.cash });
    expect(code(await d.ask(second(a), { mode_id: JC, reference, seen_minor: a.jc }))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    expect(await d.giveBack(second(a), { mode_id: EP, reference: ref(), seen_minor: a.jc })).toMatchObject({ to: 'customer', cash_minor: a.jc, state_after: 'closed' });
    expect(rows(a.order_id).map((x) => [x.state, x.to_rider_minor, x.to_customer_minor])).toEqual([['closed', a.cash, 0], ['closed', 0, a.jc]]);
  });

  it('the order came back and the first was given back: so is the second (row 4)', async () => {
    const b = await d.out();
    const id = ulid();
    ok(await d.tap(b, { id }));
    ok(await d.back(b));
    const jc = d.price(b.order_id, JC);
    expect(code(await d.ask(second(b), { mode_id: EP, reference: ref(), seen_minor: jc }))).toMatchObject({ code: 'DELIVERY_ID_ALREADY_EXISTS', door_payment_id: id }); // still open: that row first
    ok(await d.shift().then(() => d.giveBack({ door_payment_id: id }, { reference: ref(), seen_minor: jc })).then(() => ({ status: 200 }) as Reply));
    expect(await d.giveBack(second(b), { mode_id: EP, reference: ref(), seen_minor: jc })).toMatchObject({ to: 'customer', cash_minor: jc });
  });

  it('"too much" on the first waits for the manager: the second has a request of its own', async () => {
    const a = await counted(20_000);
    const much = await d.askId({ door_payment_id: a.id });
    const more = await d.askId(second(a), { mode_id: EP, reference: ref(), seen_minor: 157_500 });
    expect(more).not.toBe(much);
    expect(ok(await d.ask({ door_payment_id: a.id })).result).toEqual({ pending: { alert_id: much }, already_asked: true });
    ok(await d.answer(more));
    ok(await d.answer(much));
    expect(rows(a.order_id).map((x) => [x.state, x.to_customer_minor])).toEqual([['settled', 20_000], ['closed', 157_500]]);
  });

  it('0065 on a hub with rows from before it: the same rows, the same drawer', async () => {
    await counted(20_000);
    const b = await booked();
    await d.giveBack({ door_payment_id: b.id }, { reference: ref(), seen_minor: b.jc });
    ok(await d.tap(await d.out(), { id: ulid() }));
    const all = () => JSON.stringify(DELIVERY_TABLES.map((t) => [t, d.db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));
    const [before, drawer] = [all(), d.expected()];
    // the table as 0061 made it, with its rows, and 0065 not run yet
    const dir = fileURLToPath(new URL('../../src/db/migrations/', import.meta.url));
    const old = /CREATE TABLE delivery_door_payments [\s\S]*?\n\);/.exec(readFileSync(`${dir}0061_rider_money.sql`, 'utf8'))![0];
    expect(old).toContain('UNIQUE (bill_key, trip_id)');
    const cols = (d.db().pragma('table_info(delivery_door_payments)') as Array<{ name: string }>).map((c) => c.name).join(', ');
    d.db().exec(`CREATE TEMP TABLE keep AS SELECT * FROM delivery_door_payments; DROP TABLE delivery_door_payments; ${old} INSERT INTO delivery_door_payments (${cols}) SELECT ${cols} FROM keep; DROP TABLE keep; ALTER TABLE payment_verifications DROP COLUMN given_back_minor; ALTER TABLE payment_verifications DROP COLUMN cashier_minor; ALTER TABLE door_payment_proofs DROP COLUMN photo_due; DELETE FROM migration_checksums WHERE version >= 65;`);
    undoTakenBack0067(d.db()); // 24 §3: 0067 runs after it (undone first)
    d.db().pragma('user_version = 64');
    expect((await runMigrations(d.db(), { dir, clock: d.h.hub.clock })).applied).toEqual(['0065_door_payments_per_trip.sql', '0066_door_photo_due.sql', '0067_order_lines_taken_back.sql']);
    expect(d.db().prepare('SELECT COUNT(*) FROM delivery_door_payments').pluck().get()).toBe(0);
    d.h.hub.deps.projections.catchUp(d.db(), 'branch-1');
    expect(all()).toBe(before);
    expect(d.expected()).toBe(drawer);
  });
});

describe('[12r R8] the request', () => {
  it('what is needed: the number, the amount, an own open shift; the rider himself → 403', async () => {
    const a = await booked();
    const target = { door_payment_id: a.id };
    expect(code(await d.ask(target, { seen_minor: a.jc }))).toMatchObject({ code: 'PAYMENT_REFERENCE_REQUIRED' });
    expect(code(await d.ask(target, { reference: ref() }))).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(code(await d.ask(target, { mode_id: 'cash', reference: ref(), seen_minor: a.jc }))).toMatchObject({ code: 'PAYMENT_MODE_INVALID' });
    expect(code(await d.ask(target, { mode_id: 'nope', reference: ref(), seen_minor: a.jc }))).toMatchObject({ code: 'PAYMENT_MODE_INVALID' });
    expect(code(await d.ask(target, { reference: ref(), seen_minor: a.jc }, d.counter(ALI)))).toMatchObject({ code: 'SHIFT_NOT_OPEN', reason: 'no_shift' });
    d.db().prepare('UPDATE delivery_trips SET rider_staff_id = ?').run(SANA);
    expect(code(await d.ask(target, { reference: ref(), seen_minor: a.jc }))).toMatchObject({ code: 'PERMISSION_DENIED', reason: 'own_request' });
    d.db().prepare('UPDATE delivery_trips SET rider_staff_id = ?').run(OWAIS);
  });

  it('asked twice → one request; rejected → still owed; withdrawn → asked again; it blocks the day close and the re-send', async () => {
    const a = await d.out();
    const id = ulid();
    const jc = d.price(a.order_id, JC);
    ok(await d.tap(a, { id }));
    ok(await d.back(a));
    const one = await d.askId({ door_payment_id: id }, { reference: 'AB12', seen_minor: jc });
    const again = ok(await d.ask({ door_payment_id: id }, { reference: 'AB12', seen_minor: jc }));
    expect(again).toMatchObject({ events: [], result: { pending: { alert_id: one }, already_asked: true } });
    expect(openRequests()).toEqual([one]);
    ok(await d.h.call(d.counter(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: BILAL, present: true }));
    const send = () => d.h.call(d.counter(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: BILAL, order_ids: [a.order_id] });
    expect((await send()).error).toBeDefined();
    expect(MANAGER_REQUEST_KINDS).toContain('door_payment_return'); // the day close's one list (`requests_open`)
    ok(await d.answer(one, { decision: 'reject' }));
    expect(d.door(id)).toMatchObject({ state: 'unmatched', owed_to: 'customer', to_customer_minor: 0 });
    const two = await d.askId({ door_payment_id: id }, { reference: 'AB12', seen_minor: jc });
    ok(await d.h.call(d.counter(), 'WithdrawRequest', { alert_id: two }));
    ok(await send());
  });

  it('the shift that asked is counted → its request closes obsolete, another shift\'s stays; a new ask on another shift works; the drawer that pays is the asking one', async () => {
    const [a, b] = [await booked(), await booked()];
    await d.shift(ALI);
    const mine = await d.askId({ door_payment_id: a.id }, { reference: 'Q1', seen_minor: a.jc });
    const alis = await d.askId({ door_payment_id: b.id }, { reference: ref(), seen_minor: b.jc }, d.counter(ALI));
    const counted = ok(await d.h.call(d.counter(), 'CountShift', { shift_id: await d.shift(), counted_minor: d.inDrawer() }));
    expect(counted.result).toMatchObject({ closed_requests: [mine] });
    expect(d.db().prepare('SELECT close_reason FROM alerts WHERE alert_id = ?').pluck().get(mine)).toBe('obsolete');
    expect(openRequests()).toEqual([alis]);
    ok(await d.answer(alis));
    expect(d.expected(ALI)).toBe(-b.cash);
    // the obsolete request's number is free
    expect(await d.giveBack({ door_payment_id: a.id }, { reference: 'Q1', seen_minor: a.jc }, { who: d.counter(ALI) })).toMatchObject({ cash_minor: a.cash });
    expect(d.expected(ALI)).toBe(-a.cash - b.cash);
  });

  it('the drawer that would pay is closed: refused, whatever left the request open', async () => {
    const a = await booked();
    const alert_id = await d.askId({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    d.db().prepare("UPDATE shifts SET state = 'closed'").run();
    expect(code(await d.answer(alert_id))).toMatchObject({ code: 'SHIFT_NOT_OPEN' });
    d.db().prepare("UPDATE shifts SET state = 'open'").run();
    ok(await d.answer(alert_id));
  });

  it('[R-40] more than the cash that should be in that drawer: the approval is refused with no figure and pays nothing, the request stays open; once the cash is there it goes', async () => {
    const a = await booked();
    await d.shift(ALI, a.cash - 100);
    const alert_id = await d.askId({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc }, d.counter(ALI));
    const no = await d.answer(alert_id);
    expect(no.error).toMatchObject({ code: 'DROP_OVER_DRAWER' });
    expect(no.error?.details ?? {}).toEqual({});
    expect([d.inDrawer(ALI), d.door(a.id)?.['state'], openRequests()]).toEqual([a.cash - 100, 'not_counted', [alert_id]]);
    const b = await d.out(BILAL);
    const sold = d.price(b.order_id, 'cash');
    ok(await d.settle([b.order_id], sold, {}, { rider: BILAL, who: d.counter(ALI) }));
    ok(await d.answer(alert_id));
    expect(d.inDrawer(ALI)).toBe(sold - 100);
  });

  it('the manager who rode the other trip may not approve it either', async () => {
    const a = await booked();
    const alert_id = await d.askId({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    d.db().prepare('UPDATE delivery_trips SET rider_staff_id = ?').run(MANAGER);
    expect(code(await d.answer(alert_id))).toMatchObject({ code: 'PERMISSION_DENIED', reason: 'own_request' });
    d.db().prepare('UPDATE delivery_trips SET rider_staff_id = ?').run(OWAIS);
  });

  it('B-2: who may answer sees the number, what was seen, the phone\'s price, the picture and both amounts; the one who asked sees none of it', async () => {
    const a = await booked();
    d.db().prepare('INSERT INTO door_payment_proofs (door_payment_id, photo_at) VALUES (?, 5)').run(a.id);
    const alert_id = await d.askId({ door_payment_id: a.id }, { reference: 'SEE-ME', seen_minor: a.jc - 100 });
    const rows = async (who: Parameters<typeof d.h.query>[0]) => ((await d.h.query(who, 'requests-to-answer', {})).body.data as { requests: Array<{ alert_id: string; can_answer: boolean; door_return?: unknown }> }).requests.filter((r) => r.alert_id === alert_id);
    expect(await rows(d.h.who(MANAGER))).toMatchObject([
      {
        can_answer: true,
        door_return: { door_payment_id: a.id, mode_id: JC, reference: 'SEE-ME', seen_minor: a.jc - 100, shown_minor: a.jc, shown_mode_id: JC, photo_at: 5, trip_rider_name: 'Owais', rider_said: null, customer_name: 'Omar', rider_name: 'Owais', ask_whose: false, to: 'rider', cash_minor: a.cash - 100, customer_minor: 0, rider_minor: a.cash - 100, order_cash_minor: a.cash },
      },
    ]);
    expect(JSON.stringify(await rows(d.counter()))).not.toContain('SEE-ME');
    // one who is told of it but may not answer (here: he asked himself) sees the request, never the number
    d.db().prepare('UPDATE alerts SET requester_staff_id = ? WHERE alert_id = ?').run(MANAGER, alert_id);
    const told = await rows(d.h.who(MANAGER));
    expect(told).toMatchObject([{ can_answer: false }]);
    expect(JSON.stringify(told)).not.toContain('SEE-ME');
    d.db().prepare('UPDATE alerts SET requester_staff_id = ? WHERE alert_id = ?').run(SANA, alert_id);
    // the list of the last 30 days shows it once it is given back
    ok(await d.answer(alert_id));
    const list = (await d.h.query(d.counter(), 'door-payments', {})).body.data as { payments: Array<{ reference: string | null }> };
    expect(list.payments[0]).toMatchObject({ reference: 'SEE-ME', returned: { alert_id, to_rider_minor: a.cash - 100 } });
  });
});

describe('[12r DP-10, R9, R17] the number of a return', () => {
  it('used elsewhere → 409 with the order\'s label; while asked, and once approved, it is taken; a rejected one is free', async () => {
    const [a, b] = [await booked(), await booked()];
    const c = await d.out();
    ok(await d.settle([c.order_id], 0, { door_paid: [{ order_id: c.order_id, mode_id: JC, reference: 'TICKED-1' }] }));
    const asks = (id: string, reference: string) => d.ask({ door_payment_id: id }, { reference, seen_minor: a.jc });
    expect(code(await asks(a.id, 'ticked1'))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE', mode_id: JC, identifier: 'DELIVERY D3' });
    const first = (ok(await asks(a.id, 'BACK-1')).result as { pending: { alert_id: string } }).pending.alert_id;
    expect(code(await asks(b.id, 'BACK1'))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE', identifier: 'DELIVERY D1' });
    ok(await d.answer(first, { decision: 'reject' }));
    const second = (ok(await asks(b.id, 'BACK1')).result as { pending: { alert_id: string } }).pending.alert_id;
    ok(await d.answer(second));
    expect(code(await asks(a.id, 'BACK-1'))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE', identifier: 'DELIVERY D2' });
  });

  it('6b: given back twice, the second time without a number: the number still counts, and both lists show it', async () => {
    const [a, b] = [await booked(), await booked()];
    ok(await d.tap({ order_id: a.order_id, trip_id: a.trip_id }, { id: ulid(), shown_minor: a.jc, reference: 'PHONE1' }));
    await d.giveBack({ door_payment_id: a.id }, { reference: 'TID1', seen_minor: a.jc + 20_000 });
    const second = await d.askId({ door_payment_id: a.id });
    const asked = (await d.h.query(d.h.who(MANAGER), 'requests-to-answer', {})).body.data as { requests: Array<{ alert_id: string; door_return?: { reference: string } }> };
    expect(asked.requests.find((r) => r.alert_id === second)!.door_return!.reference).toBe('TID1');
    ok(await d.answer(second));
    expect(code(await d.ask({ door_payment_id: b.id }, { reference: 'tid-1', seen_minor: b.jc }))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE', identifier: 'DELIVERY D1' });
    const list = (await d.h.query(d.counter(), 'door-payments', {})).body.data as { payments: Array<{ door_payment_id: string; reference: string | null }> };
    expect(list.payments.find((x) => x.door_payment_id === a.id)!.reference).toBe('TID1');
  });

  it('a payment of an order with nothing due (no 05 payment): its number counts also after its money was given back', async () => {
    const [a, b] = [await booked(), await booked()];
    d.db().prepare("INSERT INTO door_payment_proofs (door_payment_id, reference, reference_key) VALUES (?, 'FREE1', 'FREE1')").run(a.id);
    const row = d.door(a.id)!;
    d.db().prepare("UPDATE delivery_door_payments SET state = 'settled', seen_minor = 500, owed_minor = 500, owed_to = 'customer' WHERE door_payment_id = ?").run(a.id);
    const ask = () => d.ask({ door_payment_id: b.id }, { reference: 'FREE1', seen_minor: b.jc });
    expect(code(await ask())).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    await d.giveBack({ door_payment_id: a.id });
    expect(code(await ask())).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    // the state set by hand above is not in the events: the rebuild at the end folds the return on the real row
    d.db().prepare('UPDATE delivery_door_payments SET state = ?, owed_to = ? WHERE door_payment_id = ?').run('settled', null, a.id);
    expect(row['state']).toBe('not_counted');
  });

  it('ticked for another order between the ask and the approval → the approval is refused', async () => {
    const a = await booked();
    const alert_id = await d.askId({ door_payment_id: a.id }, { reference: 'RACE1', seen_minor: a.jc });
    // while it is asked the number is taken, so nothing can take it: the row is changed by hand to one ticked since
    const c = await d.out();
    ok(await d.settle([c.order_id], 0, { door_paid: [{ order_id: c.order_id, mode_id: JC, reference: 'RACE2' }] }));
    d.db().prepare("UPDATE door_return_requests SET reference = 'RACE2', reference_key = 'RACE2' WHERE alert_id = ?").run(alert_id);
    expect(code(await d.answer(alert_id))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE' });
    expect(d.door(a.id)).toMatchObject({ state: 'not_counted' });
  });

  it('R17: switched off since the tap: it can still be given back, also a card with the card setting off', async () => {
    const [a, b] = [await booked(), await booked()];
    d.switchOff(JC);
    expect(await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc })).toMatchObject({ cash_minor: a.cash });
    d.cardAtDoor(false);
    expect(await d.giveBack({ door_payment_id: b.id }, { mode_id: CARD, reference: '123456', seen_minor: b.jc })).toMatchObject({ mode_id: CARD, cash_minor: b.cash });
  });

  it('a card code: used for another order today → refused; an older one → a warning, and it is given back', async () => {
    d.cardAtDoor(true);
    const [a, b] = [await booked(), await booked()];
    const c = await d.out();
    ok(await d.settle([c.order_id], 0, { door_paid: [{ order_id: c.order_id, mode_id: CARD, reference: '654321' }] }));
    const found = { mode_id: CARD, reference: '654321', seen_minor: a.jc };
    expect(code(await d.ask({ door_payment_id: a.id }, found))).toMatchObject({ code: 'PAYMENT_REFERENCE_DUPLICATE', mode_id: CARD });
    // the same code was used in an earlier shift's day
    d.db().prepare("UPDATE shifts SET business_date = date(business_date, '-3 days')").run();
    const asked = ok(await d.ask({ door_payment_id: b.id }, found));
    expect(asked.result).toMatchObject({ card_code_used_before: true, cash_minor: b.cash });
    ok(await d.answer((asked.result as { pending: { alert_id: string } }).pending.alert_id));
    d.db().prepare("UPDATE shifts SET business_date = date(business_date, '+3 days')").run();
  });

  it('settled by a rider before this module: how it was booked is not known → 404; a note closes it', async () => {
    const a = await booked();
    const kept = d.db().prepare('SELECT * FROM delivery_settled_orders').get() as Record<string, unknown>;
    d.db().prepare('DELETE FROM delivery_settled_orders').run();
    expect(code(await d.ask({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc }))).toMatchObject({ code: 'DOOR_PAYMENT_NOT_FOUND' });
    ok(await d.h.call(d.h.who(MANAGER), 'ResolveDoorPayment', { door_payment_id: a.id, note: 'old' }));
    d.db().prepare(`INSERT INTO delivery_settled_orders (${Object.keys(kept).join(', ')}) VALUES (${Object.keys(kept).map(() => '?').join(', ')})`).run(...Object.values(kept));
  });

  it('a method the settle had no price for → refused: what is missing cannot be told', async () => {
    const a = await booked();
    const dues = d.db().prepare('SELECT dues_json FROM delivery_settled_orders').pluck().get();
    d.db().prepare("UPDATE delivery_settled_orders SET dues_json = json_remove(dues_json, '$.easypaisa')").run();
    expect(code(await d.ask({ door_payment_id: a.id }, { mode_id: EP, reference: ref(), seen_minor: a.jc }))).toMatchObject({ code: 'PAYMENT_MODE_INVALID', mode_id: EP });
    d.db().prepare('UPDATE delivery_settled_orders SET dues_json = ?').run(dues);
  });

  it('the sweep deletes a number after 31 days, never an open request\'s', async () => {
    const [a, b] = [await booked(), await booked()];
    const one = await d.askId({ door_payment_id: a.id }, { reference: 'OLD1', seen_minor: a.jc });
    const two = await d.askId({ door_payment_id: b.id }, { reference: 'OLD2', seen_minor: b.jc });
    ok(await d.answer(one, { decision: 'reject' }));
    const now = d.h.hub.clock.branchNow();
    expect(purgeReturnRequests(d.h.hub.deps, now + RETURN_REQUEST_KEEP_MS)).toBe(0);
    expect(purgeReturnRequests(d.h.hub.deps, now + RETURN_REQUEST_KEEP_MS + DAY)).toBe(1);
    expect(d.db().prepare('SELECT alert_id FROM door_return_requests').pluck().all()).toEqual([two]);
  });
});

describe('[12r DP-16, DP-12b] extra cash and a lifted charge', () => {
  it('named extra: refused until the order is paid without it; then the manager says whose; given back once', async () => {
    const wrong = await d.out();
    ok(await d.back(wrong));
    const c = await d.out();
    const cash = d.price(c.order_id, 'cash');
    const settlement_id = ulid();
    ok(await d.settle([c.order_id], cash * 2, { settlement_id, extra_for: [{ order_id: wrong.order_id, amount_minor: cash }] }));
    const target = { extra_settlement_id: settlement_id, order_id: wrong.order_id };
    expect(code(await d.ask(target))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', reason: 'not_paid_without_it' });
    // sent again with Bilal, who brings the cash himself
    const trip_id = await d.go([wrong.order_id], BILAL);
    ok(await d.settle([wrong.order_id], cash, {}, { rider: BILAL }));
    expect(trip_id).toBeDefined();
    const before = d.expected();
    const asked = ok(await d.ask(target));
    expect(asked.result).toMatchObject({ ask_whose: true, customer_minor: cash, rider_minor: cash });
    const { alert_id } = (asked.result as { pending: { alert_id: string } }).pending;
    ok(await d.answer(alert_id, { whose: 'customer' }));
    expect(d.expected()).toBe(before - cash);
    expect(d.db().prepare('SELECT used_minor FROM delivery_extra_cash').pluck().get()).toBe(cash);
    expect(ok(await d.ask(target)).result).toEqual({ changed: false });
  });

  it('extra on a ticked payment: only once the manager has seen it; a payment at the door nobody has judged does not count', async () => {
    const a = await d.out();
    const id = ulid();
    const cash = d.price(a.order_id, 'cash');
    ok(await d.tap(a, { id }));
    const settlement_id = ulid();
    ok(await d.settle([a.order_id], cash, { settlement_id, door_paid: [{ order_id: a.order_id, mode_id: JC, reference: ref(), door_payment_id: id }], door_payments_seen: [id], extra_for: [{ order_id: a.order_id, amount_minor: cash }] }));
    const target = { extra_settlement_id: settlement_id, order_id: a.order_id };
    expect(code(await d.ask(target))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED' });
    d.db().prepare("INSERT INTO payment_verifications (payment_id, outcome, by_staff_id, at) VALUES (?, 'verified', 'S_MGR', 1)").run(d.door(id)!['payment_id']);
    expect(await d.giveBack(target, {}, { whose: 'rider' })).toMatchObject({ extra_settlement_id: settlement_id, to: 'rider', rider_staff_id: OWAIS, cash_minor: cash });
  });

  it('DP-12b: what he repaid on a lifted charge goes back to him once; a charge that stands owes nothing', async () => {
    const a = await d.out();
    const id = ulid();
    ok(await d.tap(a, { id }));
    const settlement_id = ulid();
    ok(await d.settle([a.order_id], 0, { settlement_id, door_paid: [{ order_id: a.order_id, mode_id: JC, reference: ref(), door_payment_id: id }], door_payments_seen: [id] }));
    const payment_id = d.door(id)!['payment_id'] as string;
    const { cash } = (JSON.parse(d.db().prepare('SELECT dues_json FROM delivery_settled_orders').pluck().get() as string) as { cash: number });
    const business_date = d.h.hub.deps.state.get().business_day!.business_date;
    const append = (event_type: string, payload: Record<string, unknown>) =>
      d.h.hub.deps.writer.run((tx) => tx.append([{ stream_type: 'delivery', stream_id: a.order_id, event_type, schema_version: 1, payload: { door_payment_id: id, payment_id, order_id: a.order_id, receivable_id: 'RV1', rider_staff_id: OWAIS, business_date, ...payload } as never, occurred_at: d.h.hub.clock.branchNow(), actor_id: MANAGER, device_id: 'D' }]));
    append('DoorPaymentChargedToRider', { settlement_id, amount_minor: cash, extra_used: [] });
    ok(await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id: 'RV1', amount_minor: 70_000, mode_id: 'cash' }));
    expect(ok(await d.ask({ receivable_id: 'RV1' })).result).toEqual({ changed: false });
    append('DoorPaymentChargeLifted', { repaid_minor: 70_000, extra_released: [] });
    // also when the payment was taken off its bill after that
    await takeOff(a.order_id);
    expect(await d.giveBack({ receivable_id: 'RV1' })).toMatchObject({ receivable_id: 'RV1', order_id: a.order_id, to: 'rider', rider_staff_id: OWAIS, cash_minor: 70_000 });
    expect(d.expected()).toBe(0);
    expect(ok(await d.ask({ receivable_id: 'RV1' })).result).toEqual({ changed: false });
    const trips = (await d.h.query(d.phone(), 'my-trips', {})).body.data as { returned: unknown[] };
    expect(trips.returned).toMatchObject([{ cash_minor: 70_000, by_name: 'Sana' }]);
  });
});

describe('[12r §6.4 #19] ResolveDoorPayment', () => {
  it('a manager closes an open payment with a note, no cash; a cashier may not; twice → changed: false; an unknown one → 404; one on the road → 409', async () => {
    const a = await booked();
    const resolve = (door_payment_id: string, who = d.h.who(MANAGER)) => d.h.call(who, 'ResolveDoorPayment', { door_payment_id, note: 'He called, all fine' });
    expect(code(await resolve(a.id, d.counter()))).toMatchObject({ code: 'PERMISSION_DENIED' });
    const r = ok(await resolve(a.id));
    expect(r.result).toEqual({ changed: true });
    expect(JSON.stringify(r.events)).not.toContain('He called');
    expect(d.db().prepare('SELECT note FROM door_payment_proofs WHERE door_payment_id = ?').pluck().get(a.id)).toBe('He called, all fine');
    expect(d.door(a.id)).toMatchObject({ state: 'closed', owed_minor: 0 });
    expect(d.expected()).toBe(a.cash);
    expect(ok(await resolve(a.id)).result).toEqual({ changed: false });
    expect(ok(await d.ask({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc })).result).toEqual({ changed: false });
    expect(code(await resolve(ulid()))).toMatchObject({ code: 'DOOR_PAYMENT_NOT_FOUND' });
    const mine = await booked(); // the manager rode that trip himself
    d.db().prepare('UPDATE delivery_door_payments SET rider_staff_id = ? WHERE door_payment_id = ?').run(MANAGER, mine.id);
    expect(code(await resolve(mine.id))).toMatchObject({ code: 'PERMISSION_DENIED', reason: 'own_request' });
    d.db().prepare('UPDATE delivery_door_payments SET rider_staff_id = ? WHERE door_payment_id = ?').run(OWAIS, mine.id);
    const b = await d.out();
    const live = ulid();
    ok(await d.tap(b, { id: live }));
    expect(code(await resolve(live))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED' });
  });

  it('closed while a return is asked: the approval is refused', async () => {
    const a = await booked();
    const alert_id = await d.askId({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    ok(await d.h.call(d.h.who(MANAGER), 'ResolveDoorPayment', { door_payment_id: a.id, note: 'x' }));
    expect(code(await d.answer(alert_id))).toMatchObject({ code: 'DELIVERY_STATE_CHANGED', reason: 'return_changed' });
  });
});
