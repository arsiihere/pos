// 12r v0.10 §12.1, 12r-plan 5.2 (the automated half): one busy evening on the real commands. Five riders, 40 orders, two cashiers;
// taps at once and taps that waited on the phone, came-backs, orders sent again, a wrong Came back with its cash, payments by
// JazzCash and card, too much, not found, found later, never received; the hub is stopped and booted again while riders are
// out, taps wait on the phones and a manager's request is open; then both drawers are counted and the day is closed.
// The `Book` is kept by hand beside the hub: prices are worked out here, and every rupee is written down when it changes
// hands. Nothing in it is read from the hub. The drawers are counted from the book, so a wrong rupee is a difference.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { InjectOptions } from 'fastify';
import { expect, it } from 'vitest';
import type { ReportDocInput } from '@pos/domain';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { signInOn } from '../billing/fixtures';
import type { Reply, Who } from '../customers/fixtures';
import { bootProvisioned } from '../helpers/provisioned-db';
import { sendQueued } from '../helpers/rider-device';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { unreachableOwnerCloud } from '../helpers/stub-owner-cloud';
import { pairDevice } from '../helpers/test-hub';
import { rebuildDiffers } from './door-evenings';
import { ALI, BILAL, CARD, JC, MANAGER, MIN, ok, OWAIS, SANA, startDoor, ulid, type DoorHub } from './door-fixtures';

const KASHIF = 'S_KASHIF';
const HAMZA = 'S_HAMZA';
const FAISAL = 'S_FAISAL';
const RIDERS = [OWAIS, BILAL, KASHIF, HAMZA, FAISAL];
const RS = 100;

/** Rs 1,500 a food; 16 % in cash, 5 % by JazzCash or card; Rs 100 delivery */
const price = (foods: number, mode: string) => foods * 1_500 * RS + (foods * 1_500 * RS * (mode === 'cash' ? 16 : 5)) / 100 + 100 * RS;

class Book {
  readonly drawer: Record<string, number> = { [SANA]: 0, [ALI]: 0 };
  /** what the bills were paid with */
  readonly sales: Record<string, number> = { cash: 0, [JC]: 0, [CARD]: 0 };
  /** cash given back for payments at the door */
  returned = 0;
  readonly owes: Record<string, number> = {};
}

/** The service stops, and starts again on the same files. */
async function restart(d: DoorHub): Promise<() => Promise<void>> {
  const { hub } = d.h;
  const config = branchConfig()!;
  await hub.app.close();
  hub.deps.db.pragma('wal_checkpoint(TRUNCATE)');
  const dir = mkdtempSync(join(tmpdir(), 'pos-evening-'));
  const data_dir = join(dir, 'data');
  mkdirSync(data_dir);
  copyFileSync(join(hub.deps.config.data_dir, 'hub.sqlite'), join(data_dir, 'hub.sqlite'));
  const configPath = join(dir, 'config.json');
  const c = hub.deps.config;
  writeFileSync(configPath, JSON.stringify({ cloud_base_url: c.cloud_base_url, http_port: c.http_port, data_dir, backup_dir: dir, min_client_version: c.min_client_version, backup_encryption_key: c.backup_encryption_key, advertised_host: c.advertised_host, provisioned: { ...c.provisioned, confirmed_at: 1 } }));
  registerEngineBootSteps();
  registerRestaurantBootSteps();
  swapBranchConfig(null);
  const now = () => hub.clock.branchNow();
  const booted = await bootProvisioned({ configPath, wallNow: now, monoNow: now, ifaces: ['192.168.10.2'], configClient: stubConfigCloud(), ownerSyncClient: unreachableOwnerCloud() });
  // the fixtures' menu was never stored by a config sync: it is put in place again
  swapBranchConfig({ config, snapshotHash: 'd'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: now() });
  const inject = booted.app.inject.bind(booted.app);
  booted.app.inject = ((o: InjectOptions) => inject({ ...o, headers: { host: '192.168.10.2:3000', ...o.headers } })) as typeof booted.app.inject;
  hub.app = booted.app;
  hub.deps = booted.deps;
  return async () => {
    swapBranchConfig(null);
    await booted.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}

interface Bag {
  order_id: string;
  trip_id: string;
  foods: number;
}

it('[12r-plan 5.2] five riders, 40 orders, a restart in the middle, the day close: every total is what was handed over', { timeout: 240_000 }, async () => {
  const d = await startDoor({ more_riders: [[KASHIF, 'Kashif'], [HAMZA, 'Hamza'], [FAISAL, 'Faisal']] });
  const h = d.h;
  const book = new Book();
  let stop: () => Promise<void> = async () => {
    swapBranchConfig(null);
  };
  try {
    d.cardAtDoor(true);
    for (const who of [SANA, ALI]) await d.shift(who);
    const opened = h.hub.clock.branchNow();
    const manager = () => h.who(MANAGER);

    // ---- what people do
    let n = 0;
    const tid = () => `TID${(n += 1)}77`;
    const code = () => `AB${String((n += 1)).padStart(4, '0')}`;
    /** a tap that was made at `at`, sent now */
    const tap = async (rider: string, path: string, type: string, p: Record<string, unknown>, at = h.hub.clock.branchNow()) => {
      const r = await sendQueued(h.hub, d.phone(rider), path, type, p, at, `evening-${ulid()}`);
      expect(r.status, `${type} ${JSON.stringify(r.error)}`).toBe(200);
      return r.result!;
    };
    const delivered = (rider: string, b: Bag, rider_said?: 'cash' | 'already_paid', at?: number) => tap(rider, 'mark-delivery-delivered', 'MarkDeliveryDelivered', { order_id: b.order_id, trip_id: b.trip_id, ...(rider_said === undefined ? {} : { rider_said }) }, at);
    const cameBack = (rider: string, b: Bag) => tap(rider, 'mark-delivery-came-back', 'MarkDeliveryCameBack', { order_id: b.order_id, trip_id: b.trip_id, came_back_id: ulid(), reason: 'customer_not_found' });
    const paid = async (rider: string, b: Bag, mode_id: string, reference?: string, at?: number): Promise<string> => {
      const id = ulid();
      const r = await tap(rider, 'record-door-payment', 'RecordDoorPayment', { door_payment_id: id, order_id: b.order_id, trip_id: b.trip_id, mode_id, shown_minor: price(b.foods, mode_id), ...(reference === undefined ? {} : { reference }) }, at);
      return r['door_payment_id'] as string;
    };
    interface Tick {
      b: Bag;
      mode_id: string;
      id?: string;
      reference: string;
      more?: number;
    }
    /** the settle: `cash` = the orders he brings cash for; the book gets what is counted on the table */
    const settle = async (cashier: string, rider: string, o: { cash?: Bag[]; ticks?: Tick[]; seen?: string[]; given: number; extra_for?: Array<{ order_id: string; amount_minor: number }>; trips?: string[]; floats?: number; short?: boolean; brought?: number }) => {
      const cash = o.cash ?? [];
      const ticks = o.ticks ?? [];
      const extra = {
        trip_ids: o.trips ?? [],
        door_paid: ticks.map((t) => ({ order_id: t.b.order_id, mode_id: t.mode_id, reference: t.reference, seen_minor: price(t.b.foods, t.mode_id) + (t.more ?? 0), ...(t.id === undefined ? {} : { door_payment_id: t.id }) })),
        door_payments_seen: [...ticks.flatMap((t) => (t.id === undefined ? [] : [t.id])), ...(o.seen ?? [])],
        ...(o.extra_for === undefined ? {} : { extra_for: o.extra_for }),
      };
      const orders = [...cash, ...ticks.map((t) => t.b)].map((b) => b.order_id);
      const who = { rider, who: d.counter(cashier) };
      ok(o.short === true ? await d.settleShort(orders, o.given, true, extra, who) : await d.settle(orders, o.given, extra, who));
      // the change money he had taken from this drawer comes back with it
      book.drawer[cashier]! += o.given;
      for (const b of cash) book.sales['cash']! += price(b.foods, 'cash');
      for (const t of ticks) book.sales[t.mode_id]! += price(t.b.foods, t.mode_id);
    };
    const giveBack = async (cashier: string, target: Record<string, unknown>, found: { mode_id?: string; reference?: string; seen_minor?: number }, to: 'rider' | 'customer', cash_minor: number) => {
      expect(await d.giveBack(target, found, { who: d.counter(cashier) })).toMatchObject({ to, cash_minor });
      book.drawer[cashier]! -= cash_minor;
      book.returned += cash_minor;
    };

    // ---- 40 orders: eight a rider, 1 to 3 foods
    const orders: Array<{ order_id: string; foods: number }> = [];
    for (let i = 0; i < 40; i++) {
      const foods = 1 + (i % 3);
      const p = await d.placed({ quantity: foods });
      d.ready(p.order_id);
      expect([d.price(p.order_id, 'cash'), d.price(p.order_id, JC), d.price(p.order_id, CARD)]).toEqual([price(foods, 'cash'), price(foods, JC), price(foods, CARD)]);
      orders.push({ order_id: p.order_id, foods });
    }
    const mine = (r: number, from: number) => orders.slice(r * 8 + from, r * 8 + from + 4);
    const send = async (r: number, list: Array<{ order_id: string; foods: number }>, float = 0): Promise<Bag[]> => {
      const trip_id = await d.go(list.map((o) => o.order_id), RIDERS[r], float);
      book.drawer[SANA]! -= float; // the counter that sends him gives the change money
      return list.map((o) => ({ ...o, trip_id }));
    };

    // ---- the first round: cash, JazzCash, card, one comes back
    const first: Bag[][] = [];
    for (let r = 0; r < 5; r++) first.push(await send(r, mine(r, 0)));
    h.hub.clock.advance(20 * MIN);
    const jc1: Array<{ id: string; reference: string }> = [];
    const card1: Array<{ id: string; reference: string }> = [];
    let faisalPaid = '';
    const faisalTid = tid();
    await Promise.all(
      RIDERS.map(async (rider, r) => {
        const [a, b, c, e] = first[r]! as [Bag, Bag, Bag, Bag];
        const [t, k] = [tid(), code()];
        await delivered(rider, a, 'cash');
        jc1[r] = { id: await paid(rider, b, JC, t), reference: t };
        await delivered(rider, b);
        card1[r] = { id: await paid(rider, c, CARD), reference: k }; // no number: the cashier reads it on the slip
        await delivered(rider, c);
        if (r === 4) faisalPaid = await paid(rider, e, JC, faisalTid); // he paid, then sent the food back
        await cameBack(rider, e);
      }),
    );
    h.hub.clock.advance(15 * MIN);

    // no settle while a bag is not looked for
    expect((await d.settle([first[0]![0]!.order_id], price(first[0]![0]!.foods, 'cash'))).error?.details).toMatchObject({ blocker: 'bag_not_checked' });
    for (const r of [0, 1, 2, 4]) ok(await h.call(d.counter(), 'ConfirmBag', { order_id: first[r]![3]!.order_id, trip_id: first[r]![3]!.trip_id, here: true }));
    ok(await h.call(manager(), 'ConfirmBag', { order_id: first[3]![3]!.order_id, trip_id: first[3]![3]!.trip_id, here: false, note: 'Hamza says the customer has it' }));

    const tick = (r: number, i: 1 | 2, more = 0): Tick => ({ b: first[r]![i]!, mode_id: i === 1 ? JC : CARD, ...(i === 1 ? jc1 : card1)[r]!, more });
    const cash1 = (r: number) => price(first[r]![0]!.foods, 'cash');
    await settle(SANA, OWAIS, { cash: [first[0]![0]!], ticks: [tick(0, 1), tick(0, 2)], given: cash1(0) });
    await settle(SANA, BILAL, { cash: [first[1]![0]!], ticks: [tick(1, 1), tick(1, 2)], given: cash1(1) - 500 * RS, short: true });
    book.owes[BILAL] = 500 * RS;
    // Kashif's JazzCash is not in the account yet: check later
    await settle(SANA, KASHIF, { cash: [first[2]![0]!], ticks: [tick(2, 2)], given: cash1(2) });
    // Hamza tapped Came back by mistake: the cash he hands in for it is named, and counts when it is put right
    const wrong = first[3]![3]!;
    await settle(ALI, HAMZA, { cash: [first[3]![0]!], ticks: [tick(3, 1), tick(3, 2)], given: cash1(3) + price(wrong.foods, 'cash'), extra_for: [{ order_id: wrong.order_id, amount_minor: price(wrong.foods, 'cash') }] });
    ok(await d.done(wrong, d.counter(), { after_came_back: true }));
    await settle(ALI, HAMZA, { cash: [wrong], given: 0 });
    await settle(ALI, FAISAL, { cash: [first[4]![0]!], ticks: [tick(4, 1), tick(4, 2)], given: cash1(4) });
    // Faisal's customer is not coming back for his food
    const gone = first[4]![3]!;
    const lines = d.db().prepare('SELECT order_item_id, item_id FROM order_lines WHERE order_id = ?').all(gone.order_id) as Array<{ order_item_id: string; item_id: string }>;
    ok(await h.call(manager(), 'VoidItems', { order_id: gone.order_id, reason_code: 'customer_changed_mind', lines: lines.map((l) => ({ order_item_id: l.order_item_id, disposition: l.item_id === 'IT_DELIVERY' ? 'none' : 'wastage' })) }));

    // ---- the second round: each takes four of his own, and the first three came-backs go out with the next rider
    const second: Bag[][] = [];
    for (let r = 0; r < 5; r++) second.push(await send(r, [...mine(r, 4), ...(r >= 1 && r <= 3 ? [first[r - 1]![3]!] : [])], r === 3 ? 500 * RS : 0));
    h.hub.clock.advance(25 * MIN);
    const atTheDoor = h.hub.clock.branchNow();
    const g2: Array<{ id: string; reference: string }> = [];
    const h2: Array<{ id: string; reference: string }> = [];
    await Promise.all(
      RIDERS.map(async (rider, r) => {
        const [, g, hh] = second[r]! as Bag[];
        const [t, u] = [tid(), tid()];
        g2[r] = { id: await paid(rider, g!, JC, t), reference: t };
        await delivered(rider, g!);
        h2[r] = { id: await paid(rider, hh!, JC), reference: u };
        await delivered(rider, hh!);
      }),
    );
    // the customer who sent his food back wants his money: asked, not answered yet
    const refund = await d.askId({ door_payment_id: faisalPaid }, { reference: faisalTid, seen_minor: price(gone.foods, JC) }, d.counter(ALI));

    // ---- the hub is stopped and started; the riders are out, and their other taps are on their phones
    const tables = () => JSON.stringify(['delivery_keys', 'delivery_door_payments', 'rider_settlements', 'rider_receivables', 'bill_payments', 'shifts', 'alerts'].map((t) => d.db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()));
    const before = [tables(), JSON.stringify(h.hub.deps.state.get())];
    stop = await restart(d);
    expect(tables()).toBe(before[0]);
    expect(JSON.stringify(h.hub.deps.state.get())).toBe(before[1]);
    h.hub.clock.advance(5 * MIN);

    // ---- the taps that waited, all five phones at once; the time is the door's, not the counter's
    await Promise.all(
      RIDERS.map(async (rider, r) => {
        await delivered(rider, second[r]![0]!, 'cash', atTheDoor);
        if (second[r]![4] !== undefined) await delivered(rider, second[r]![4]!, 'cash', atTheDoor);
      }),
    );
    expect(d.key(second[0]![0]!.order_id)['delivered_at']).toBe(atTheDoor);

    ok(await d.answer(refund));
    book.drawer[ALI]! -= price(gone.foods, JC);
    book.returned += price(gone.foods, JC);

    // ---- the second settles, by the other cashier
    const late: Array<Promise<void>> = [];
    for (let r = 0; r < 5; r++) {
      const [f, g, hh, k, again] = second[r]! as Bag[];
      const cashier = r < 3 ? ALI : SANA;
      // the last one is still on his phone: the cashier marks it from the slip and types his number by hand
      ok(await d.done(k!));
      const typed = tid();
      const cash = [f!, hh!, ...(again === undefined ? [] : [again])]; // `hh`: she cannot find it, he brings the cash
      const floats = r === 3 ? 500 * RS : 0;
      const kashif = r === 2 ? [tick(2, 1)] : []; // it has come by now
      await settle(cashier, RIDERS[r]!, {
        cash,
        ticks: [{ b: g!, mode_id: JC, ...g2[r]!, more: 200 * RS }, { b: k!, mode_id: JC, reference: typed }, ...kashif],
        seen: [h2[r]!.id],
        given: cash.reduce((a, b) => a + price(b.foods, 'cash'), 0) + floats,
        ...(floats === 0 ? {} : { trips: [f!.trip_id] }),
      });
      // his tap comes after the settle: the same payment, not a second one
      late.push(
        (async () => {
          const id = await paid(RIDERS[r]!, k!, JC, typed, atTheDoor);
          expect(d.door(id)).toMatchObject({ source: 'cashier', state: 'settled' });
          await delivered(RIDERS[r]!, k!, undefined, atTheDoor);
        })(),
      );
    }
    await Promise.all(late);

    // ---- cash back: Rs 200 too much to five customers; five payments nobody could find are there after all
    for (let r = 0; r < 5; r++) {
      const cashier = r % 2 === 0 ? SANA : ALI;
      const hh = second[r]![2]!;
      await giveBack(cashier, { door_payment_id: g2[r]!.id }, {}, 'customer', 200 * RS);
      await giveBack(cashier, { door_payment_id: h2[r]!.id }, { reference: h2[r]!.reference, seen_minor: price(hh.foods, JC) }, 'rider', price(hh.foods, 'cash'));
    }
    const debt = (rider: string) => d.db().prepare('SELECT receivable_id FROM rider_receivables WHERE rider_staff_id = ? AND lifted_at IS NULL ORDER BY rowid DESC').pluck().get(rider) as string;
    const repay = async (cashier: string, rider: string, amount_minor: number) => {
      ok(await h.call(d.counter(cashier), 'RepayRiderShort', { repayment_id: ulid(), receivable_id: debt(rider), amount_minor, mode_id: 'cash' }));
      book.drawer[cashier]! += amount_minor;
      book.owes[rider]! -= amount_minor;
    };
    await repay(ALI, BILAL, 500 * RS);

    // ---- the manager looks at the account: 20 payments; Owais's first never came (his), Bilal's card neither (the restaurant's)
    const toVerify = ((await h.query(manager(), 'to-verify', {})).body.data as { payments: Array<{ payment_id: string; amount_minor: number; door: { door_payment_id: string } }> }).payments;
    expect(toVerify).toHaveLength(20); // ten of the first round, ten of the second
    for (const p of toVerify) {
      const charge = p.door.door_payment_id === jc1[0]!.id ? 'rider' : p.door.door_payment_id === card1[1]!.id ? 'restaurant' : null;
      ok(await h.call(manager(), 'VerifyPayment', { payment_id: p.payment_id, ...(charge === null ? { outcome: 'verified' } : { outcome: 'not_received', reason_code: 'not_in_account', charge }) }));
    }
    book.owes[OWAIS] = price(first[0]![1]!.foods, 'cash');
    await repay(SANA, OWAIS, 1_000 * RS);

    // ---- the counter's own page agrees with the book
    const page = (await h.query(d.counter(), 'rider-cash', {})).body.data as { riders: Array<{ staff_id: string; orders?: unknown[] }> };
    const open = d.db().prepare("SELECT root_order_id, state FROM delivery_keys WHERE state NOT IN ('settled', 'cancelled')").all();
    expect(open).toEqual([]);
    expect(page.riders.flatMap((x) => x.orders ?? [])).toEqual([]);
    for (const rider of RIDERS) {
      const owes = d.db().prepare('SELECT COALESCE(SUM(amount_minor - repaid_minor - written_off_minor - covered_minor), 0) FROM rider_receivables WHERE rider_staff_id = ? AND lifted_at IS NULL').pluck().get(rider);
      expect([rider, owes]).toEqual([rider, book.owes[rider] ?? 0]);
    }
    expect(d.db().prepare("SELECT COUNT(*) FROM delivery_door_payments WHERE state IN ('live', 'unmatched') OR owed_minor > 0").pluck().get()).toBe(0);
    expect(rebuildDiffers(d)).toEqual([]);

    // ---- both drawers are counted: the cash on the table is the book's
    for (const cashier of [SANA, ALI]) {
      const r = ok(await h.call(d.counter(cashier), 'CountShift', { shift_id: await d.shift(cashier), counted_minor: book.drawer[cashier]! }));
      expect(r.result).toMatchObject({ variance_minor: 0 });
    }
    // ---- the day
    h.hub.clock.advance(opened + 6 * 60 * MIN - h.hub.clock.branchNow());
    const office = signInOn(h.hub, MANAGER, pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Office', profile: { access: 'everyone', screens: ['cashier', 'manager'] } })) as unknown as Who;
    // the card machine's own slip: every card payment but the one that never came
    const machine = book.sales[CARD]! - price(first[1]![2]!.foods, CARD);
    ok(await h.call(office, 'RecordCardSettlement', { mode_id: CARD, typed_total_minor: machine }));
    const closed: Reply = ok(await h.call(office, 'CloseBusinessDay', {}));
    expect(closed.result).toMatchObject({ changed: true });
    const z = JSON.parse(d.db().prepare('SELECT report_json FROM z_reports ORDER BY z_no DESC LIMIT 1').pluck().get() as string) as ReportDocInput;
    expect(z.sales.invoice_count).toBe(39);
    expect(z.sales.total_minor).toBe(book.sales['cash']! + book.sales[JC]! + book.sales[CARD]!);
    expect(Object.fromEntries(z.payments_by_mode.map((m) => [m.mode_name, m.in_minor - m.out_minor - m.change_minor]))).toMatchObject({ Cash: book.sales['cash'], JazzCash: book.sales[JC], Card: book.sales[CARD] });
    expect(z.shifts.map((s) => [s.staff_id, s.expected_minor, s.variance_minor]).sort()).toEqual([[ALI, book.drawer[ALI], 0], [SANA, book.drawer[SANA], 0]]);
    // the cash of the bills, less what went back, less what is still owed, is in the drawers
    expect(book.drawer[SANA]! + book.drawer[ALI]!).toBe(book.sales['cash']! - book.returned + 1_000 * RS);
  } finally {
    await stop();
    await d.h.hub.close().catch(() => undefined);
  }
});
