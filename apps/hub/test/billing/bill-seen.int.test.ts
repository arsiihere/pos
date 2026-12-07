// ⚠️ 02b v1.0.39 S6b-5 / 05 v1.0.54 R5-1 (QA5 BLOCKER, lead ruling "S6b extended"): a round is tied to the bill the
// tablet saw. QA: Owais starts a round on T4 + T5 → the desk pays T4 + T5 → Owais taps Send → "Sent" and a NEW bill
// (QAS000019 Halwa Puri Rs 548; again QAS000031 Paye Rs 792). Now the round carries `bill_order_id` (an order of the
// open bill on the tablet's screen); if that bill was paid when the round arrives — Send, Hold, or a queued offline
// submit — the hub refuses it with 409 BILL_NOT_OPEN { state: 'closed' } and no second bill is opened. Only an
// explicit "Start a new bill" (a SubmitOrder without `bill_order_id`) opens one.
// (The fixture menu's prices stand in for QA's Rs 548 / Rs 792; the assertions are on the same relations.)
import { SnapshotBillingSchema, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, voidsPost, type Reply, type Who } from './fixtures';

let hub: TestHub;
let desk: Who;
let tablet: Who;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  return SnapshotBillingSchema.parse({ ...pk.settings, payment_modes: [cash], jurisdiction: pk.jurisdiction, tax_profiles: [] });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  desk = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, desk, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  tablet = signIn(hub, STAFF.manager);
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
type View = { bill_id: string | null; state: string; totals_by_mode: Array<{ mode_id: string; total_minor: number }> };
const cashTotal = (v: View) => v.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
const SEAT = 'SEAT_T4T5';

/** a round from the tablet: `bill_order_id` = the open bill's order on its screen (absent = "Start a new bill") */
function round(order_id: string, line: string, o: { bill_order_id?: string; hold?: true; queuedAt?: number } = {}): Promise<Reply> {
  const payload = {
    order_id,
    order_type: 'dine_in',
    table_id: VX.tables.T4,
    seating_id: SEAT,
    ...(o.hold === undefined ? {} : { hold: o.hold }),
    ...(o.bill_order_id === undefined ? {} : { bill_order_id: o.bill_order_id }),
    lines: [{ order_item_id: line, item_id: FX.naan, quantity: 1 }],
  };
  if (o.queuedAt === undefined) return post(hub, tablet, 'submit-order', 'SubmitOrder', payload);
  return queuedPost(tablet, payload, o.queuedAt);
}
let seq = 0;
async function queuedPost(who: Who, payload: object, queuedAt: number): Promise<Reply> {
  const res = await hub.app.inject({
    method: 'POST',
    url: '/commands/submit-order',
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken, 'x-queued-at': String(queuedAt) },
    payload: { command_id: `q-${(seq += 1)}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'SubmitOrder', payload, occurred_at: queuedAt, actor_id: who.staffId, device_id: who.deviceId },
  });
  const body = res.json() as { data?: { result?: Reply['result'] }; error?: Reply['error'] };
  return { status: res.statusCode, events: [], result: body.data?.result, ...(body.error === undefined ? {} : { error: body.error }) };
}

/** T4 + T5 with its first round; the desk pays and closes it. Returns the first round's order id (the bill the tablet saw). */
async function t4t5Paid(): Promise<string> {
  openSeating(hub, { table_id: VX.tables.T4, seating_id: SEAT });
  const first = appendOrder(hub, { order_type: 'dine_in', seating_id: SEAT, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'KARAHI_1', item_id: FX.piece, quantity: 2 }] }).order_id;
  const total = cashTotal(await read<View>(desk, `/queries/bill?seating_id=${SEAT}`));
  const paid = ok(await voidsPost(hub, desk, 'add-payment', 'AddPayment', { bill_ref: { seating_id: SEAT }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total, expected_due_minor: total }));
  ok(await voidsPost(hub, desk, 'close-split', 'CloseSplit', { bill_ref: { bill_id: paid.result!['bill_id'] as string }, split_no: 1, expected_total_minor: total }));
  return first;
}
const ordersOfSeat = () => hub.deps.db.prepare('SELECT COUNT(*) FROM seating_orders WHERE seating_id = ?').pluck().get(SEAT) as number;
const invoices = () => hub.deps.db.prepare("SELECT COUNT(*) FROM invoices WHERE series = 'sale'").pluck().get() as number;

describe('[02b v1.0.39 S6b-5; 05 v1.0.54 R5-1] a round is tied to the bill the tablet saw', () => {
  it('QA (Halwa Puri, QAS000019): round started on T4 + T5 → the desk pays → Send → 409 BILL_NOT_OPEN closed; no new order, no new bill', async () => {
    await start();
    const seen = await t4t5Paid();
    const orders = ordersOfSeat();
    const inv = invoices();
    const r = await round('HALWA_ROUND', 'HALWA_1', { bill_order_id: seen });
    expect([r.status, r.error?.code, r.error?.details['state']]).toEqual([409, 'BILL_NOT_OPEN', 'closed']);
    expect(ordersOfSeat()).toBe(orders);
    expect(invoices()).toBe(inv);
    expect((await read<{ bills: Array<{ seating_id: string | null }> }>(desk, '/queries/open-bills')).bills.filter((b) => b.seating_id === SEAT)).toEqual([]);
  });

  it('QA (Paye, QAS000031): the same round queued offline, applied after Paid → 409; Hold after Paid → 409; no new bill', async () => {
    await start();
    const seen = await t4t5Paid();
    const orders = ordersOfSeat();
    const queued = await round('PAYE_ROUND', 'PAYE_1', { bill_order_id: seen, queuedAt: hub.clock.branchNow() - 60_000 });
    expect([queued.status, queued.error?.code, queued.error?.details['state']]).toEqual([409, 'BILL_NOT_OPEN', 'closed']);
    const held = await round('PAYE_HOLD', 'PAYE_2', { bill_order_id: seen, hold: true });
    expect([held.status, held.error?.code, held.error?.details['state']]).toEqual([409, 'BILL_NOT_OPEN', 'closed']);
    expect(ordersOfSeat()).toBe(orders);
    expect((await read<{ bills: Array<{ seating_id: string | null }> }>(desk, '/queries/open-bills')).bills.filter((b) => b.seating_id === SEAT)).toEqual([]);
  });

  it('the bill still open → the round joins it (one bill); "Start a new bill" (no bill_order_id) after Paid opens one, explicitly', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T4, seating_id: SEAT });
    const first = appendOrder(hub, { order_type: 'dine_in', seating_id: SEAT, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'KARAHI_1', item_id: FX.piece, quantity: 2 }] }).order_id;
    ok(await round('ROUND_2', 'NAAN_2', { bill_order_id: first }));
    const rows = (await read<{ bills: Array<{ seating_id: string | null }> }>(desk, '/queries/open-bills')).bills.filter((b) => b.seating_id === SEAT);
    expect(rows).toHaveLength(1);
    const total = cashTotal(await read<View>(desk, `/queries/bill?seating_id=${SEAT}`));
    const paid = ok(await voidsPost(hub, desk, 'add-payment', 'AddPayment', { bill_ref: { seating_id: SEAT }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total, expected_due_minor: total }));
    ok(await voidsPost(hub, desk, 'close-split', 'CloseSplit', { bill_ref: { bill_id: paid.result!['bill_id'] as string }, split_no: 1, expected_total_minor: total }));
    ok(await round('NEW_BILL', 'NAAN_3'));
    expect((await read<{ bills: Array<{ seating_id: string | null }> }>(desk, '/queries/open-bills')).bills.filter((b) => b.seating_id === SEAT)).toHaveLength(1);
  });

  it('bill_order_id is dine-in / parking only (400 on a takeaway)', async () => {
    await start();
    const tk = await post(hub, tablet, 'submit-order', 'SubmitOrder', { order_id: 'TK1', order_type: 'takeaway', bill_order_id: 'X', lines: [{ order_item_id: 'TK1_N', item_id: FX.naan, quantity: 1 }] });
    expect([tk.status, tk.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
  });
});
