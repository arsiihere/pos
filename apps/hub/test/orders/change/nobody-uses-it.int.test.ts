// 21 v0.5 §8 "Nobody uses it" (plan A2, task 0): a working day with the four order types, the kitchen, the Pass, money and the
// day close, and nobody changes an order's type, moves a dish or packs. The events, bills, papers and answers are those of
// `main` before this step, kept in `nobody-uses-it.main.json`. What may differ stands in ALLOWED with its reason.
//
// To take the picture again: copy THIS file and helpers/same-bytes.ts into a checkout of the commit to compare with and run
// it there with A2_WRITE=<this folder>/nobody-uses-it.main.json
import type { EngineState } from '@pos/engine';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { registeredTicks } from '../../../src/alerts/tick';
import { firesAlertsPriorityTick, firesAlertsTick } from '../../../src/engine-host/fires-alerts-tick';
import { firesTick } from '../../../src/engine-host/fires-tick';
import { notStartedTick } from '../../../src/engine-host/not-started-tick';
import { swapBranchConfig } from '../../../src/sync/branch-config-holder';
import { billingDirectory, drawerDevice, FX, signIn, signInOn, STAFF, voidsPost, VX, type Who } from '../../billing/fixtures';
import { differences, named } from '../../helpers/same-bytes';
import { openSession } from '../../helpers/test-hub';
import { append, COOK, cookDirectory, pairKds, pairPassTablet } from '../../kds/fixtures';
import { seenDue, startVoids } from '../../voids/fixtures';

interface Day {
  events: unknown[];
  lines: unknown[];
  orders: unknown[];
  bills: unknown[];
  papers: unknown[];
  z: unknown[];
  steps: Array<{ step: string; status: number; result?: unknown; error?: unknown }>;
}

async function day(): Promise<Day> {
  const people = await billingDirectory();
  const withCook = await cookDirectory();
  const roles = [...people.roles, withCook.roles.find((r) => r.role_id === COOK.role)!];
  const staff = [...people.staff, withCook.staff.find((x) => x.staff_id === COOK.staff)!];
  const hub = await startVoids({ stock: { [FX.stock]: 100_000 }, directory: { ...people, staff, roles: roles.map((r) => ({ ...r, session_idle_ttl_ms: 36_000_000 })) } });
  try {
    const db = hub.deps.db;
    const engine = () => hub.deps.state.get() as EngineState;
    const waiter = signIn(hub, STAFF.orderTaker);
    const manager = signIn(hub, STAFF.manager);
    const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub));
    const cookAt = (stationId: string): Who => {
      const screen = pairKds(hub, { stationId });
      const s = openSession(hub, { kind: 'station', stationId, deviceId: screen.deviceId });
      return { staffId: null as unknown as string, deviceId: screen.deviceId, token: screen.token, sessionId: s.sessionId, sessionToken: s.token };
    };
    const cook: Record<string, Who> = { [FX.station]: cookAt(FX.station), [FX.zoneStation]: cookAt(FX.zoneStation) };
    const tablet = pairPassTablet(hub, { pointId: 'P1' });
    const atPass = openSession(hub, { kind: 'staff', staffId: COOK.staff, deviceId: tablet.deviceId });
    const passBy: Who = { staffId: COOK.staff, deviceId: tablet.deviceId, token: tablet.token, sessionId: atPass.sessionId, sessionToken: atPass.token };
    const branch = hub.deps.config.provisioned!.branch_id;
    append(
      hub,
      [
        { stream_type: 'hub', stream_id: branch, event_type: 'PrinterSaved', payload: { printer_id: 'PR1', name: 'Kitchen', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false } },
        ...Object.keys(cook).map((station_id) => ({ stream_type: 'hub' as const, stream_id: branch, event_type: 'StationOutputSet', payload: { station_id, mode: 'both', printer_id: 'PR1', show_taker: true, show_order_id: true } })),
        { stream_type: 'hub', stream_id: branch, event_type: 'BillRouteSet', payload: { scope: 'default', ref_id: '', printer_id: 'PR1' } },
      ],
      { actor: null },
    );

    const steps: Day['steps'] = [];
    const call = async (who: Who, type: string, payload: Record<string, unknown>) => {
      hub.clock.advance(1_000);
      const r = await voidsPost(hub, who, type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(), type, payload);
      steps.push({ step: type, status: r.status, ...(r.result === undefined ? {} : { result: r.result }), ...(r.error === undefined ? {} : { error: r.error }) });
      return r.result as Record<string, unknown>;
    };
    const ask = async (who: Who, resource: string, params: Record<string, string> = {}) => {
      const res = await hub.app.inject({ method: 'GET', url: `/queries/${resource}?${new URLSearchParams(params).toString()}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
      const body = res.json() as { data?: unknown; error?: unknown };
      steps.push({ step: `GET ${resource}`, status: res.statusCode, result: body.data, error: body.error });
      return body.data;
    };
    /** the hub's own clock work, each second (the engine's ticks are registered at a real boot only) */
    const engineTicks = [firesTick, firesAlertsTick, firesAlertsPriorityTick, notStartedTick];
    const ticks = [...engineTicks, ...registeredTicks().filter((t) => !engineTicks.some((e) => e.name === t.name))];
    const pass = (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        hub.clock.advance(1_000);
        for (const t of ticks) {
          const now = hub.clock.branchNow();
          if (t.due(db, engine(), now)) hub.deps.writer.run((tx) => void tx.append(t.intents(tx, engine(), now)));
        }
      }
    };
    const fired = (order_id: string) => Object.values(engine().lines).filter((l) => l.order_id === order_id && l.fired_at !== null && l.units > 0);
    /** `minutes` of work: each minute what was fired is started, and what was started the minute before is done */
    const kitchen = async (order_ids: string[], minutes: number) => {
      for (let m = 0; m < minutes; m++) {
        pass(60);
        for (const l of order_ids.flatMap(fired).sort((a, b) => (a.order_item_id < b.order_item_id ? -1 : 1))) {
          const stage = engine().lines[l.order_item_id]?.stage; // a batch may have taken it along
          if (stage === 'added') await call(cook[l.station_id]!, 'StartItem', { order_item_id: l.order_item_id });
          if (stage === 'cooking') await call(cook[l.station_id]!, 'DoneItem', { order_item_id: l.order_item_id, confirm: true });
        }
      }
    };
    const live = (order_id: string) => db.prepare('SELECT order_item_id FROM order_lines WHERE order_id = ? AND units > 0 AND line_kind <> \'deal\' ORDER BY rowid').pluck().all(order_id) as string[];
    const serve = (order_id: string, ids = live(order_id)) => call(waiter, 'MarkServed', { lines: [{ order_id, order_item_ids: ids }] });
    const pay = async (bill_ref: Record<string, string>, split_no = 1) => {
      await ask(cashier, 'bill', bill_ref);
      const payment = { bill_ref, split_no, mode_id: 'cash', direction: 'in' };
      const total = await seenDue(hub, cashier, payment);
      await call(cashier, 'AddPayment', { ...payment, amount_minor: total, expected_due_minor: total });
      await call(cashier, 'CloseSplit', { bill_ref, split_no, expected_total_minor: total });
    };

    await call(cashier, 'OpenShift', { float_minor: 500_000, as_drawer: true });

    // dine-in: an order with an extra, a deal, a weighed dish; a second round on hold; sent back, comped, removed; split in two
    const { seating_id: t4 } = await call(waiter, 'OpenTable', { table_id: VX.tables.T4, party_size: 4 });
    await call(waiter, 'SubmitOrder', { order_id: 'A1', order_type: 'dine_in', table_id: VX.tables.T4, seating_id: t4, lines: [
      { order_item_id: 'A1_K', item_id: FX.piece, quantity: 2, options: [{ option_id: FX.option, quantity: 1, order_item_id: 'A1_R' }] },
      { order_item_id: 'A1_N', item_id: FX.naan, quantity: 5 },
      { order_item_id: 'A1_F', item_id: FX.gram },
      { order_item_id: 'A1_D', deal_id: FX.deal, quantity: 1, deal_choices: [{ deal_part_id: FX.dealParts[0], item_id: FX.piece, order_item_id: 'A1_DK' }, { deal_part_id: FX.dealParts[1], item_id: FX.naan, order_item_id: 'A1_DN' }] },
    ] });
    await call(waiter, 'SubmitOrder', { order_id: 'A2', order_type: 'dine_in', table_id: VX.tables.T4, seating_id: t4, hold: true, lines: [{ order_item_id: 'A2_N', item_id: FX.naan, quantity: 2 }] });
    pass(60);
    await call(manager, 'SetLineWeight', { order_item_id: 'A1_F', quantity: 750 });

    // takeaway with an addition, a car, a second table that moves to a third as today (the whole table)
    await call(cashier, 'SubmitOrder', { order_id: 'B1', order_type: 'takeaway', takeaway: { customer_name: 'Guest B', phone: '03001234567' }, lines: [{ order_item_id: 'B1_K', item_id: FX.piece, quantity: 1 }, { order_item_id: 'B1_W', item_id: FX.ready, quantity: 2 }] });
    await call(cashier, 'SubmitOrder', { order_id: 'B2', order_type: 'takeaway', adds_to_order_id: 'B1', lines: [{ order_item_id: 'B2_N', item_id: FX.naan, quantity: 3 }] });
    await call(cashier, 'SubmitOrder', { order_id: 'C1', order_type: 'parking', parking: { car_number: 'ABC-12', car_type: 'sedan' }, lines: [{ order_item_id: 'C1_K', item_id: FX.piece, quantity: 1 }] });
    const { seating_id: t5 } = await call(waiter, 'OpenTable', { table_id: VX.tables.T5, party_size: 2 });
    await call(waiter, 'SubmitOrder', { order_id: 'E1', order_type: 'dine_in', table_id: VX.tables.T5, seating_id: t5, lines: [{ order_item_id: 'E1_K', item_id: FX.piece, quantity: 1 }, { order_item_id: 'E1_N', item_id: FX.naan, quantity: 2 }] });
    await kitchen(['A1', 'B1', 'B2', 'C1', 'E1'], 10);
    await call(waiter, 'SendHeldOrder', { order_id: 'A2' });
    await kitchen(['A1', 'A2', 'B1', 'B2', 'C1', 'E1'], 40);
    await ask(manager, 'table-map');
    await ask(cashier, 'open-orders');
    for (const order_id of ['B1', 'B2', 'C1']) await call(passBy, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    await call(passBy, 'Handover', { order_id: 'C1', point_id: 'P1', receiver_staff_id: STAFF.orderTaker });
    for (const id of ['A1', 'A2', 'E1', 'C1']) await serve(id);
    await call(waiter, 'ReturnToKitchen', { order_item_id: live('E1')[0]!, return_order_item_id: 'E1_AGAIN', mode: 'remake' });
    await kitchen(['E1'], 25);
    await serve('E1', ['E1_AGAIN']);
    await call(manager, 'CompLine', { order_item_id: live('A2')[0]!, units: 1, reason_code: 'complaint' });
    await call(cashier, 'PrintCheckBill', { bill_ref: { seating_id: t4 as string } });
    await call(manager, 'ApplyDiscount', { bill_ref: { seating_id: t5 as string }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' });
    await call(cashier, 'SetSplits', { bill_ref: { seating_id: t4 as string }, mode: 'equal', n: 2 });
    await ask(manager, 'order-view', { order_id: 'A1' });
    await ask(manager, 'order-view', { order_id: 'B1' });

    await pay({ seating_id: t4 as string }, 1);
    await pay({ seating_id: t4 as string }, 2);
    await pay({ seating_id: t5 as string });
    await pay({ order_id: 'B1' });
    await pay({ order_id: 'C1' });
    for (const [table_id, seating_id] of [[VX.tables.T4, t4], [VX.tables.T5, t5]]) await call(waiter, 'CleanTable', { table_id, seating_id });

    // one that is taken off before the kitchen starts
    await call(cashier, 'SubmitOrder', { order_id: 'G1', order_type: 'takeaway', lines: [{ order_item_id: 'G1_N', item_id: FX.naan, quantity: 2 }] });
    await call(cashier, 'RemoveItems', { order_id: 'G1', reason: { reason_code: 'customer_changed_mind' }, lines: live('G1').map((order_item_id) => ({ order_item_id })) });
    await ask(manager, 'x-report');
    const shift = db.prepare("SELECT shift_id, expected_cash_minor FROM shifts WHERE state = 'open'").get() as { shift_id: string; expected_cash_minor: number };
    await call(cashier, 'CountShift', { shift_id: shift.shift_id, counted_minor: shift.expected_cash_minor });
    hub.clock.advance(6 * 3_600_000);
    await call(signIn(hub, STAFF.manager), 'CloseBusinessDay', {});

    const all = (sql: string) => db.prepare(sql).all();
    return named({
      events: (all('SELECT event_type, schema_version, stream_type, stream_id, occurred_at, actor_id, payload FROM events ORDER BY seq') as Array<{ payload: string }>).map((e) => ({ ...e, payload: JSON.parse(e.payload) as unknown })),
      lines: all('SELECT * FROM order_lines ORDER BY order_id, order_item_id'),
      orders: all('SELECT * FROM orders ORDER BY order_id'),
      bills: all('SELECT * FROM bills ORDER BY rowid'),
      papers: (all('SELECT kind, order_id, payload FROM print_jobs ORDER BY rowid') as Array<{ payload: string }>).map((j) => ({ ...j, payload: JSON.parse(j.payload) as unknown })),
      z: (db.prepare('SELECT report_json FROM z_reports ORDER BY z_no').pluck().all() as string[]).map((x) => JSON.parse(x) as unknown),
      steps,
    });
  } finally {
    swapBranchConfig(null);
    await hub.close();
  }
}

const MAIN = join(import.meta.dirname, 'nobody-uses-it.main.json');

/** what may differ, and why */
const ALLOWED: ReadonlyArray<readonly [RegExp, string]> = [
  // migration 0067 (21 §4): columns that did not exist. Not packed, not moved: every other value here is a difference.
  [/^day\.lines\.\d+\.(added_order_id|added_order_item_id|extra_price_minor|allocated_price_minor|option_prices_json): undefined → /, '21 §4: where a dish was added, its price in force'],
  [/^day\.lines\.\d+\.price_minor: undefined → \d+$/, '21 §4: the price in force'],
  [/^day\.lines\.\d+\.pack: undefined → 0$/, '21 R-2: no dish has the pack mark'],
  [/^day\.lines\.\d+\.served_as: undefined → (null|"(dine_in|takeaway|parking)")$/, '21 R-25: the type a dish was served as'],
  [/^day\.orders\.\d+\.first_placed_at: undefined → \d+$/, '21 §4: first placed'],
  [/^day\.orders\.\d+\.(moved_to_order_id|moved_from_order_id): undefined → null$/, '21 §4: no order moved'],
];

it('[21 §8] a day on which nobody changes an order: the events, lines, bills, papers, Z and answers of `main`', { timeout: 180_000 }, async () => {
  const here = await day();
  expect(here.steps.filter((x) => x.status !== 200).map((x) => [x.step, x.error])).toEqual([]);
  const write = process.env['A2_WRITE'];
  if (write !== undefined) {
    const rows = (v: readonly unknown[]) => `[\n${v.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
    return writeFileSync(write, `{${Object.entries(here).map(([k, v]) => `${JSON.stringify(k)}: ${rows(v as unknown[])}`).join(',\n')}}\n`);
  }
  const out = differences(JSON.parse(readFileSync(MAIN, 'utf8')), here, 'day');
  expect(out.filter((x) => !ALLOWED.some(([rx]) => rx.test(x)))).toEqual([]);
  // and what stands in the new columns is what they say
  const rows = (v: readonly unknown[]) => v as Array<Record<string, unknown>>;
  expect(rows(here.lines).filter((l) => l.added_order_id !== l.order_id || l.added_order_item_id !== l.order_item_id)).toEqual([]);
  expect(rows(here.orders).filter((o) => o.first_placed_at !== o.placed_at)).toEqual([]);
  // no reason stands here for nothing
  expect(ALLOWED.filter(([rx]) => !out.some((x) => rx.test(x))).map(([rx]) => String(rx))).toEqual([]);
});
