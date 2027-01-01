// 12r v0.10 §6.6, §6.7, §6.7a: the door payments on the phone (`my-trips`), on the counter (`rider-cash`) and in the list of
// the last 30 days (`door-payments`). §10.1 tests R11 and R8 (the reads).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeliveryBoard } from '../../src/delivery/queries/board';
import type { DoorPaymentList } from '../../src/delivery/queries/door-payments';
import type { MyTrips } from '../../src/delivery/queries/my-trips';
import type { RiderCashRider } from '../../src/delivery/queries/rider-cash';
import { NO_TAPS, settleCount } from '../../../client/src/features/staff/orders/delivery/cash/door-settle-model';
import { queryRegistry } from '../../src/queries/registry';
import type { Who } from '../customers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { BILAL, EP, JC, ok, OWAIS, SANA, startDoor, ulid, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
});
afterEach(() => d.stop());

const DAY = 86_400_000;
async function read<T>(who: Who, resource: string, params: Record<string, string | number> = {}): Promise<T> {
  const r = await d.h.query(who, resource, params);
  expect(r.status, r.raw).toBe(200);
  return r.body.data as T;
}
const myTrips = (rider = OWAIS) => read<MyTrips>(d.phone(rider), 'my-trips');
const riderOf = async (id = OWAIS) => (await read<{ riders: RiderCashRider[] }>(d.counter(), 'rider-cash')).riders.find((r) => r.staff_id === id)!;
/** the statements of each call's own handler */
function meter(resource: string): () => number {
  const def = queryRegistry(d.h.hub.app).byResource(resource)!;
  const original = def.handle;
  let last = -1;
  def.handle = (ctx, q) => {
    const counter = statementCounter(ctx.db);
    const body = original.call(def, ctx, q);
    last = counter.count;
    return body;
  };
  return () => last;
}
/** an approved return, as phase 4's #17 will append it */
function returned(payload: Record<string, unknown>, alert_id = ulid(), requester = SANA): string {
  const cols = (d.db().pragma('table_info(alerts)') as Array<{ name: string; notnull: number; dflt_value: unknown; type: string }>).filter((c) => c.notnull === 1 && c.dflt_value === null && !['alert_id', 'state'].includes(c.name));
  d.db().pragma('ignore_check_constraints = 1');
  d.db().prepare(`INSERT INTO alerts (alert_id, state, requester_staff_id, ${cols.map((c) => c.name).join(', ')}) VALUES (?, 'closed', ?, ${cols.map((c) => (c.type === 'INTEGER' ? '1' : "'{}'")).join(', ')})`).run(alert_id, requester);
  d.db().pragma('ignore_check_constraints = 0');
  const base = { short_used_minor: 0, covered_minor: 0, owed_after_minor: 0, cash_mode_id: 'cash', shift_id: (d.db().prepare('SELECT shift_id FROM shifts LIMIT 1').pluck().get() as string | undefined) ?? 'SH', alert_id, business_date: d.h.hub.deps.state.get().business_day!.business_date };
  d.h.hub.deps.writer.run((tx) =>
    tx.append([{ stream_type: 'delivery', stream_id: payload['order_id'] as string, event_type: 'DoorPaymentReturned', schema_version: 1, payload: { ...base, ...payload } as never, occurred_at: d.h.hub.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D' }]),
  );
  return alert_id;
}

describe('[12r R11] my-trips with door payments', () => {
  it('a stop carries the payment of its own trip: recorded by him, or typed by the counter; never the number itself', async () => {
    const a = await d.out();
    expect((await myTrips()).trips[0]!.stops[0]!.door_payment).toBeNull();
    const id = ulid();
    ok(await d.tap(a, { id, reference: 'SECRET1' }));
    const jc = d.price(a.order_id, JC);
    const body = await myTrips();
    expect(body.trips[0]!.stops[0]!.door_payment).toEqual({ door_payment_id: id, state: 'live', mode_id: JC, shown_minor: jc, has_reference: true, has_photo: false });
    expect(JSON.stringify(body)).not.toContain('SECRET1');
    d.db().prepare('UPDATE door_payment_proofs SET photo_at = 5').run();
    expect((await myTrips()).trips[0]!.stops[0]!.door_payment).toMatchObject({ has_photo: true });
    // sent again with Bilal: he sees that it was sent again, not Owais's payment
    ok(await d.back(a));
    await d.go([a.order_id], BILAL);
    expect((await myTrips(BILAL)).trips[0]!.stops[0]).toMatchObject({ sent_again: true, door_payment: null });
  });

  it('sent again with the same rider while his first trip is still open: the stop of the new trip has no payment yet', async () => {
    const [a, b] = [await d.placed(), await d.placed()];
    for (const o of [a, b]) d.ready(o.order_id);
    const trip_id = await d.go([a.order_id, b.order_id]);
    ok(await d.tap({ order_id: a.order_id, trip_id }));
    ok(await d.back({ order_id: a.order_id, trip_id }));
    const again = await d.go([a.order_id]);
    const trips = (await myTrips()).trips;
    expect(trips.map((t) => [t.trip_id, t.stops.map((s) => [s.order_id, s.door_payment])])).toEqual([[trip_id, [[b.order_id, null]]], [again, [[a.order_id, null]]]]);
  });

  it('cash returned to him in the last 7 days, with the cashier who asked: a door payment, also when another rider rode that trip, and a lifted charge; not the customer\'s, not Rs 0, not another rider\'s', async () => {
    await d.shift();
    const a = await d.out();
    const id = ulid();
    ok(await d.tap(a, { id }));
    const cash = d.price(a.order_id, 'cash');
    const settlement_id = ulid();
    ok(await d.settle([a.order_id], cash, { settlement_id, door_payments_seen: [id] }));
    const at = d.h.hub.clock.branchNow();
    const door = { door_payment_id: id, order_id: a.order_id, mode_id: JC, seen_minor: 1, state_after: 'closed', settlement_id };
    returned({ ...door, to: 'rider', rider_staff_id: OWAIS, cash_minor: cash });
    expect((await myTrips()).returned).toEqual([{ token_label: 'D1', cash_minor: cash, at, by_name: 'Sana' }]);
    expect((await myTrips(BILAL)).returned).toEqual([]);

    // row 8: Owais's first trip had the wallet payment, Bilal's own cash paid the order: the cash is Bilal's
    const b = await d.out();
    const first = ulid();
    ok(await d.tap(b, { id: first }));
    ok(await d.back(b));
    const second = await d.go([b.order_id], BILAL);
    ok(await d.done({ order_id: b.order_id, trip_id: second }));
    const bilals = ulid();
    ok(await d.settle([b.order_id], cash, { settlement_id: bilals, door_payments_seen: [first] }, { rider: BILAL }));
    returned({ ...door, door_payment_id: first, order_id: b.order_id, settlement_id: bilals, to: 'rider', rider_staff_id: BILAL, cash_minor: cash });
    expect((await myTrips(BILAL)).returned).toMatchObject([{ token_label: 'D2', cash_minor: cash }]);
    expect((await myTrips()).returned).toHaveLength(1);

    // to the customer, and Rs 0: not shown
    const c = await d.out();
    const third = ulid();
    ok(await d.tap(c, { id: third }));
    const s3 = ulid();
    ok(await d.settle([c.order_id], cash, { settlement_id: s3, door_payments_seen: [third] }));
    returned({ ...door, door_payment_id: third, order_id: c.order_id, settlement_id: s3, to: 'customer', cash_minor: 5 });
    expect((await myTrips()).returned).toHaveLength(1);

    const z = await d.out();
    const zero = ulid();
    ok(await d.tap(z, { id: zero }));
    const s4 = ulid();
    ok(await d.settle([z.order_id], cash, { settlement_id: s4, door_payments_seen: [zero] }));
    returned({ ...door, door_payment_id: zero, order_id: z.order_id, settlement_id: s4, to: 'rider', rider_staff_id: OWAIS, cash_minor: 0 }); // it only closed his debt
    expect((await myTrips()).returned).toHaveLength(1);

    // DP-12b: repaid money of a lifted charge
    const e = await d.out();
    const fourth = ulid();
    ok(await d.tap(e, { id: fourth }));
    ok(await d.settle([e.order_id], 0, { door_paid: [{ order_id: e.order_id, mode_id: JC, reference: 'N4', door_payment_id: fourth }], door_payments_seen: [fourth] }));
    const payment_id = d.door(fourth)!['payment_id'] as string;
    d.db().prepare("INSERT INTO rider_receivables (receivable_id, kind, payment_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, lifted_at, business_date) VALUES ('V1', 'door_payment', ?, ?, ?, 900, 700, 1, '2026-01-01')").run(payment_id, OWAIS, d.db().prepare('SELECT settlement_id FROM delivery_settled_orders WHERE payment_id = ?').pluck().get(payment_id));
    const shift_id = await d.shift();
    returned({ receivable_id: 'V1', order_id: e.order_id, to: 'rider', rider_staff_id: OWAIS, cash_minor: 700, shift_id });
    expect((await myTrips()).returned).toMatchObject([{ token_label: 'D5', cash_minor: 700, by_name: 'Sana' }, { token_label: 'D1' }]);

    d.db().prepare('UPDATE delivery_door_returns SET at = at - ? WHERE receivable_id IS NULL').run(7 * DAY + 60_000);
    expect((await myTrips()).returned).toMatchObject([{ token_label: 'D5' }]);
  });

  it('6 statements, whatever the number of stops and payments', async () => {
    const statements = meter('my-trips');
    const seen: number[] = [];
    for (const count of [1, 4]) {
      for (let i = 0; i < count; i += 1) ok(await d.tap(await d.out(), {}));
      await myTrips();
      await myTrips();
      seen.push(statements());
    }
    expect(seen).toEqual([6, 6]);
  });
});

describe('[12r R7, R8, §6.7] rider-cash with door payments', () => {
  it('each delivery shows its open payments, of every trip, with number and picture; the free extra is taken off what he should bring', async () => {
    await d.shift();
    const [a, b] = [await d.out(), await d.out()];
    const cash = d.price(a.order_id, 'cash');
    const id = ulid();
    ok(await d.tap(a, { id, reference: 'N1' }));
    ok(await d.back(a));
    const trip_id = await d.go([a.order_id], BILAL);
    const again = ulid();
    ok(await d.tap({ order_id: a.order_id, trip_id }, { id: again, mode_id: EP, who: d.phone(BILAL) }));
    d.db().prepare('INSERT INTO door_payment_proofs (door_payment_id, photo_at) VALUES (?, 5)').run(again);
    const jc = d.price(a.order_id, JC);
    const bilal = await riderOf(BILAL);
    expect(bilal.deliveries[0]!.door_payments).toEqual([
      { door_payment_id: id, trip_id: a.trip_id, state: 'unmatched', mode_id: JC, shown_minor: jc, reference: 'N1', has_photo: false },
      { door_payment_id: again, trip_id, state: 'live', mode_id: EP, shown_minor: jc, reference: null, has_photo: true },
    ]);
    // Owais brought cash for b, tapped Came back by mistake: it is named, then corrected
    ok(await d.back(b));
    const c = await d.out();
    ok(await d.done(c));
    ok(await d.settle([c.order_id], cash + 30_000, { extra_for: [{ order_id: b.order_id, amount_minor: 30_000 }] }));
    ok(await d.done(b, d.counter(), { after_came_back: true }));
    const owais = await riderOf();
    expect(owais.deliveries).toMatchObject([{ order_id: b.order_id, cash_due_minor: cash, extra_minor: 30_000, door_payments: [] }]);
    expect(owais.should_bring_minor).toBe(cash - 30_000);
    expect(bilal.should_bring_minor).toBe(0); // its payments wait for the cashier's answer, as in the settle
    // the same order with Bilal: Owais's cash is not his
    d.db().prepare("UPDATE delivery_keys SET rider_staff_id = ? WHERE root_order_id = ?").run(BILAL, b.order_id);
    const both = await riderOf(BILAL);
    expect(both.deliveries.find((x) => x.order_id === b.order_id)).toMatchObject({ extra_minor: 0 });
    expect(both.should_bring_minor).toBe(cash);
  });

  it("[D-2, R-02] the board's \"to hand in\" is the Cash desk's should-bring, for every rider: change money, cash, a wallet, \"already paid\", an earlier trip's payment, extra cash", async () => {
    await d.shift();
    const same = async (): Promise<Record<string, number>> => {
      const board = await read<DeliveryBoard>(d.counter(), 'delivery-board');
      const cash = (await read<{ riders: RiderCashRider[] }>(d.counter(), 'rider-cash')).riders;
      const sums = Object.fromEntries(board.riders.map((r) => [r.staff_id, r.to_hand_in_minor!]));
      for (const id of [OWAIS, BILAL]) expect(sums[id], id).toBe(cash.find((r) => r.staff_id === id)?.should_bring_minor ?? 0);
      return sums;
    };
    const a = await d.placed();
    d.ready(a.order_id);
    const cash = d.price(a.order_id, 'cash');
    const trip_id = await d.go([a.order_id], OWAIS, 50_000);
    expect(await same()).toMatchObject({ [OWAIS]: cash + 50_000, [BILAL]: 0 });
    ok(await d.done({ order_id: a.order_id, trip_id }, d.phone(), { rider_said: 'cash' }));
    const paid = await d.out();
    expect(await same()).toMatchObject({ [OWAIS]: cash * 2 + 50_000 });
    ok(await d.tap(paid)); // JazzCash: the cashier must look first
    expect(await same()).toMatchObject({ [OWAIS]: cash + 50_000 });
    const said = await d.out();
    ok(await d.done(said, d.phone(), { rider_said: 'already_paid' }));
    expect(await same()).toMatchObject({ [OWAIS]: cash + 50_000 });
    // sent again with Bilal: the first trip's payment must be answered, unless he says cash
    ok(await d.back(paid));
    const second = await d.go([paid.order_id], BILAL);
    expect(await same()).toMatchObject({ [OWAIS]: cash + 50_000, [BILAL]: 0 });
    ok(await d.done({ order_id: paid.order_id, trip_id: second }, d.phone(BILAL), { rider_said: 'cash' }));
    expect(await same()).toMatchObject({ [BILAL]: cash });
    // extra cash he already handed in for an order that is still open
    const [b, c] = [await d.out(), await d.out()];
    ok(await d.back(b));
    ok(await d.done(c));
    ok(await d.settle([c.order_id], cash + 30_000, { extra_for: [{ order_id: b.order_id, amount_minor: 30_000 }] }));
    ok(await d.done(b, d.counter(), { after_came_back: true }));
    expect(await same()).toMatchObject({ [OWAIS]: cash * 2 - 30_000 + 50_000 });
  });

  it('the list says what the settle opens with: an order whose door payment must be answered first adds nothing; a came-back order carries its cash price', async () => {
    // the client's own settle model, opened with nothing tapped
    const opens = async (rider = OWAIS) => {
      const r = await riderOf(rider);
      expect(r.should_bring_minor).toBe(settleCount(r as never, NO_TAPS, 0).should_minor);
      return r.should_bring_minor;
    };
    const plain = await d.out();
    const cash = d.price(plain.order_id, 'cash');
    expect(await opens()).toBe(cash);
    const paid = await d.out();
    ok(await d.tap(paid));
    expect(await opens()).toBe(cash);
    ok(await d.done(plain, d.phone(), { rider_said: 'already_paid' })); // he says so, nothing is recorded: she must look
    expect(await opens()).toBe(0);
    // an earlier trip's payment: to be answered, unless this trip's rider said cash
    ok(await d.back(paid));
    const second = await d.go([paid.order_id], BILAL);
    expect(await opens(BILAL)).toBe(0);
    ok(await d.done({ order_id: paid.order_id, trip_id: second }, d.phone(BILAL), { rider_said: 'cash' }));
    expect(await opens(BILAL)).toBe(cash);
    const back = await d.out(BILAL);
    ok(await d.back(back));
    expect((await riderOf(BILAL)).came_back).toMatchObject([{ order_id: back.order_id, cash_due_minor: cash }]);
    expect(await opens(BILAL)).toBe(cash);
  });

  it('what is owed for a payment nobody used: per rider, with the order\'s state, why and to whom; the phone\'s price until somebody looked, then what was seen; "too much" after a tick', async () => {
    await d.shift();
    const a = await d.out();
    const [id, too] = [ulid(), ulid()];
    ok(await d.tap(a, { id }));
    ok(await d.back(a));
    const jc = d.price(a.order_id, JC);
    const b = await d.out();
    ok(await d.tap(b, { id: too }));
    ok(await d.settle([b.order_id], 0, { door_paid: [{ order_id: b.order_id, mode_id: JC, reference: 'N9', door_payment_id: too, seen_minor: jc + 20_000 }], door_payments_seen: [too] }));
    const r = await riderOf();
    expect(r.owed).toEqual([
      { door_payment_id: id, order_id: a.order_id, trip_id: a.trip_id, token_label: 'D1', order_state: 'came_back', state: 'unmatched', reason: 'came_back', to: 'customer', mode_id: JC, amount_minor: jc, checked: false },
      { door_payment_id: too, order_id: b.order_id, trip_id: b.trip_id, token_label: 'D2', order_state: 'settled', state: 'settled', reason: null, to: 'customer', mode_id: JC, amount_minor: 20_000, checked: true },
    ]);
    // the only thing left of him is what is owed: he is still on the page
    d.db().prepare("UPDATE delivery_keys SET state = 'cancelled' WHERE root_order_id = ?").run(a.order_id);
    expect((await riderOf()).owed).toHaveLength(2);
  });

  it('6 statements; the debts: a charge and a short by name, less what was covered; a lifted one is no debt', async () => {
    await d.shift();
    const a = await d.out();
    ok(await d.tap(a));
    const add = d.db().prepare('INSERT INTO rider_receivables (receivable_id, kind, payment_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, covered_minor, lifted_at, business_date) VALUES (?, ?, ?, ?, ?, 1000, 100, ?, ?, ?)');
    add.run('V1', 'short', null, OWAIS, 'X1', 200, null, '2026-01-01');
    add.run('V2', 'door_payment', 'P2', OWAIS, 'X1', 0, null, '2026-01-02');
    add.run('V3', 'door_payment', 'P3', OWAIS, 'X1', 0, 5, '2026-01-03');
    add.run('V4', 'short', null, OWAIS, 'X4', 900, null, '2026-01-04');
    const statements = meter('rider-cash');
    await riderOf();
    const r = await riderOf();
    expect(statements()).toBe(6);
    expect(r.receivables).toEqual([
      { receivable_id: 'V1', kind: 'short', open_minor: 700, business_date: '2026-01-01' },
      { receivable_id: 'V2', kind: 'door_payment', open_minor: 900, business_date: '2026-01-02' },
    ]);
  });

  it('[B-4] a charge on the same settle never changes what became of its short', async () => {
    await d.shift();
    const a = await d.out();
    await d.settleShort([a.order_id], d.price(a.order_id, 'cash') - 5_000, true);
    const settlement_id = d.db().prepare('SELECT settlement_id FROM rider_settlements').pluck().get();
    d.db().prepare("INSERT INTO rider_receivables (receivable_id, kind, payment_id, rider_staff_id, settlement_id, amount_minor, repaid_minor, business_date) VALUES ('V9', 'door_payment', 'P9', ?, ?, 1000, 1000, '2026-01-02')").run(OWAIS, settlement_id);
    expect(await riderOf()).toMatchObject({ short_today_minor: 5_000, short_today_outcome: 'owed' });
  });
});

describe('[12r R8, §6.7a] door-payments', () => {
  const list = (who: Who, params: Record<string, string | number> = {}) => d.h.query(who, 'door-payments', params);

  it('the last 30 days, newest first, 50 a page; every state; 1 statement', async () => {
    const a = await d.out();
    const id = ulid();
    ok(await d.tap(a, { id, reference: 'N1' }));
    const jc = d.price(a.order_id, JC);
    const now = d.h.hub.clock.branchNow();
    const insert = d.db().prepare("INSERT INTO delivery_door_payments (door_payment_id, bill_key, root_order_id, trip_id, rider_staff_id, mode_id, shown_minor, state, reason, owed_to, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, 7, 'unmatched', 'came_back', 'customer', 'rider', ?)");
    for (let i = 1; i <= 60; i += 1) insert.run(`P${String(i).padStart(2, '0')}`, `delivery:${a.order_id}`, a.order_id, `T${i}`, BILAL, EP, now - Math.ceil(i / 2) * 1_000); // two share each time
    insert.run('OLD', `delivery:${a.order_id}`, a.order_id, 'T-OLD', BILAL, EP, now - 30 * DAY - 1);
    const statements = meter('door-payments');
    const one = await list(d.counter());
    expect(statements()).toBe(1);
    const rows = (one.body.data as DoorPaymentList).payments;
    expect(rows).toHaveLength(50);
    expect(rows[0]).toEqual({
      door_payment_id: id, order_id: a.order_id, trip_id: a.trip_id, token_label: 'D1', business_date: d.h.hub.deps.state.get().business_day!.business_date, recorded_at: now, rider: { staff_id: OWAIS, name: 'Owais' }, mode_id: JC, shown_minor: jc, seen_minor: null,
      state: 'live', reason: null, owed_to: null, owed_minor: 0, source: 'rider', order_state: 'out', reference: 'N1', customer_name: 'Omar', has_photo: false, returned: null, asked_alert_id: null,
    });
    const two = await list(d.counter(), { cursor: one.body.meta!.next_cursor! });
    const rest = (two.body.data as DoorPaymentList).payments;
    expect(rest).toHaveLength(11);
    expect(two.body.meta!.next_cursor).toBeNull();
    const all = [...rows, ...rest].map((r) => r.door_payment_id);
    expect(new Set(all).size).toBe(61);
    expect(all).not.toContain('OLD');
    expect((await list(d.counter(), { cursor: 'x' })).body.error).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('a return says when, how much and to whom, for the slip printed again', async () => {
    await d.shift();
    const a = await d.out();
    const id = ulid();
    ok(await d.tap(a, { id }));
    ok(await d.back(a));
    const alert_id = returned({ door_payment_id: id, order_id: a.order_id, mode_id: JC, seen_minor: 900, state_after: 'closed', to: 'customer', cash_minor: 900 });
    const [row] = ((await list(d.counter())).body.data as DoorPaymentList).payments;
    expect(row).toMatchObject({ state: 'closed', seen_minor: 900, returned: { at: d.h.hub.clock.branchNow(), alert_id, to_customer_minor: 900, to_rider_minor: 0 } });
  });

  // ⚠️ v0.12 second round (QA R-25): "Waiting for Hamza" at the right row, on every desk
  it('the open request of a payment stands on its row, until it is answered', async () => {
    await d.shift();
    const [a, b] = [await d.out(), await d.out()];
    const [one, two] = [ulid(), ulid()];
    ok(await d.tap(a, { id: one, reference: 'N1' }));
    ok(await d.tap(b, { id: two, reference: 'N2' }));
    ok(await d.back(a));
    ok(await d.back(b));
    const asked = ok(await d.h.call(d.counter(), 'CloseDoorPayment', { target: { door_payment_id: one }, mode_id: JC, reference: 'N1', seen_minor: d.price(a.order_id, JC) })).result as { pending: { alert_id: string } };
    const statements = meter('door-payments');
    const now = async () => Object.fromEntries(((await list(d.counter())).body.data as DoorPaymentList).payments.map((x) => [x.door_payment_id, x.asked_alert_id]));
    expect(await now()).toEqual({ [one]: asked.pending.alert_id, [two]: null });
    expect(statements()).toBe(1);
    ok(await d.h.call(d.counter(), 'WithdrawRequest', { alert_id: asked.pending.alert_id }));
    expect(await now()).toEqual({ [one]: null, [two]: null });
  });

  it('settle-rider-cash or close-shift-for-others; a taker without either, and a rider phone → 403', async () => {
    expect((await list(d.counter())).status).toBe(200);
    expect((await list(d.h.who('S_MGR'))).status).toBe(200);
    expect((await list(d.h.who('S_C_WAIT'))).body.error).toMatchObject({ code: 'PERMISSION_DENIED' });
    expect((await list(d.phone())).body.error).toMatchObject({ code: 'DEVICE_TYPE_NOT_ALLOWED' });
  });
});
