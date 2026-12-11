// ⚠️ 05 v1.0.84 QA22-1 (MAJOR), 03b v1.0.38 KQ22-1, 02b v1.0.58 DN-B78: a line-level return of units not yet served
// cancels them in the kitchen, exactly as a whole-bill return does (03b KQ14-1): each line that every live sale invoice
// carrying it has returned in full closes in the return's own batch (`ItemServed { estimated, reason refunded }`), the
// engine drops it (no fire, no "not started", nothing coming or late, nothing carried into a close), the station's paper
// gets REFUNDED - DON'T COOK, the tablet line reads refunded. Real commands over HTTP (the qa14-refund-cancel harness).
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentDirectory } from '../../src/auth/guards';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { sweepRefundedLines } from '../../src/billing/refund-sweep';
import { statementCounter } from '../helpers/statement-counter';
import { seatingOrdersBody } from '../../src/orders/queries/seating-orders';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { tableMapBody, type MapTile } from '../../src/tables/queries';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { append, openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

// The one-off sweep's test makes a line stuck as a build before QA22-1 left it: the return's close switched off (seam).
const seam = vi.hoisted(() => ({ off: false }));
vi.mock('../../src/orders/refund-cancel', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/orders/refund-cancel')>();
  return { ...real, refundCancelDrafts: (...a: Parameters<typeof real.refundCancelDrafts>) => (seam.off ? [] : real.refundCancelDrafts(...a)) };
});

let hub: TestHub;
let cashier: Who;
let manager: Who;

beforeEach(() => registerFiscalAdapter(noneAdapter));
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const NIHARI = 'I_NIHARI';
const HALWA = 'I_HALWA';

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  return {
    ...pk.settings,
    payment_modes: [pk.settings.payment_modes[0]!],
    service_charge_bp: 0,
    service_charge_tax_profile_id: null,
    receipt: { ...pk.settings.receipt, invoice_prefix: '' },
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: rateBpRates(1_600) }] }],
  } as SnapshotBilling;
}

function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  const food = (item_id: string, name: string, price_minor: number, sort_order: number) => ({ ...naan, item_id, name, price_minor, sort_order, tax_class_id: 'tc-food' });
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [...m.items, food(NIHARI, 'Beef Nihari', 75_000, 30), food(HALWA, 'Halwa Puri', 45_000, 32)],
    billing: billingDoc(),
  };
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const ofType = (r: Reply, t: string) => r.events.filter((e) => e.event_type === t);
const closedIds = (r: Reply) => ofType(r, 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids).sort();
const engine = (): EngineState => hub.deps.state.get() as EngineState;
const SEATING = 'SEAT_T9';

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
}

/** The table's printer at the fixture station (03c §3.3: a cancel slip needs a printed kitchen ticket). */
function printerAtStation(): void {
  const branch = hub.deps.config.provisioned!.branch_id;
  append(
    hub,
    [
      { stream_type: 'hub', stream_id: branch, event_type: 'PrinterSaved', payload: { printer_id: 'PR1', name: 'PR1', connection: 'lan', address: '192.168.1.50:9100', paper_width_mm: 80, archived: false } },
      { stream_type: 'hub', stream_id: branch, event_type: 'StationOutputSet', payload: { station_id: FX.station, mode: 'both', printer_id: 'PR1', show_taker: true, show_order_id: true } },
    ],
    { actor: null },
  );
}

/** T9 seated with the lines, split as asked, every split paid by cash and closed → the invoices in split order. */
async function paidT9(
  splits: Record<string, unknown> | null,
  lines: Array<{ order_item_id: string; item_id: string; quantity?: number }>,
): Promise<{ invoices: string[]; order_id: string }> {
  openSeating(hub, { table_id: VX.tables.T7, seating_id: SEATING });
  const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: SEATING, placed_by: STAFF.orderTaker, lines });
  const bill_ref = { seating_id: SEATING };
  if (splits !== null) ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref, ...splits }));
  const view = await hub.app.inject({ method: 'GET', url: `/queries/bill?seating_id=${SEATING}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  const splitsOf = (view.json() as { data: { splits: Array<{ split_no: number; totals: { cash: { total_minor: number } } }> } }).data.splits;
  const invoices: string[] = [];
  for (const sp of splitsOf) {
    const total = sp.totals.cash.total_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: sp.split_no, mode_id: 'cash', direction: 'in', amount_minor: total }));
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: sp.split_no, expected_total_minor: total }));
    invoices.push(closed.result!['invoice_id'] as string);
  }
  return { invoices, order_id };
}

const T9_LINES = [
  { order_item_id: 'L_NIHARI', item_id: NIHARI },
  { order_item_id: 'L_HALWA', item_id: HALWA },
];
const T9_BY_ITEMS = {
  mode: 'items',
  splits: [
    { split_no: 1, lines: [{ order_item_id: 'L_NIHARI', units: 1 }] },
    { split_no: 2, lines: [{ order_item_id: 'L_HALWA', units: 1 }] },
  ],
};

async function approvedReturn(invoice_id: string, lines: unknown): Promise<Reply> {
  const asked = ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines, reason_code: 'cold' }));
  const { alert_id } = asked.result!['pending'] as { alert_id: string };
  return ok(await answer(hub, manager, alert_id, 'approve'));
}

function tileT9(): MapTile {
  const body = tableMapBody(hub.deps.db, { staffId: STAFF.orderTaker, deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: engine(), now: hub.clock.branchNow() } });
  for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === VX.tables.T7) return t;
  throw new Error('no T9');
}

function sheetLine(order_item_id: string): { refunded?: true; served_at: number | null; stage: unknown } {
  const body = seatingOrdersBody(hub.deps.db, engine(), currentDirectory(hub.app), SEATING, hub.clock.branchNow(), { warn: () => {} });
  for (const o of body.orders) for (const l of o.lines) if (l.order_item_id === order_item_id) return l;
  throw new Error(`no line ${order_item_id}`);
}

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });

describe('[05 v1.0.84 QA22-1; 03b v1.0.38 KQ22-1; 02b v1.0.58 DN-B78] a line-level return of unserved units cancels them in the kitchen', () => {
  it('by items (T9): Halwa Puri returned from QAS000006 before the kitchen starts it → closed refunded in the batch, the engine drops it, the Nihari still cooks; the tablet line reads refunded; the tile is not "refunded"', async () => {
    await start();
    const b = await paidT9(T9_BY_ITEMS, T9_LINES);
    expect(b.invoices).toHaveLength(2);
    expect(engine().lines['L_HALWA']?.started_at).toBeNull();

    const approve = await approvedReturn(b.invoices[1]!, 'all');
    expect(closedIds(approve)).toEqual(['L_HALWA']);
    for (const e of ofType(approve, 'ItemServed')) expect(e.payload).toMatchObject({ source: 'estimated', reason: 'refunded', alert_id: expect.any(String) });
    expect(ofType(approve, 'InvoiceCredited')).toHaveLength(1);
    expect(ofType(approve, 'PaymentAdded')).toHaveLength(0);

    expect(engine().lines['L_HALWA']?.stage).toBe('served');
    expect(engine().lines['L_NIHARI']?.stage).not.toBe('served');
    expect(sheetLine('L_HALWA')).toMatchObject({ refunded: true });
    expect(sheetLine('L_NIHARI').refunded).toBeUndefined();
    expect(tileT9().refunded).toBeUndefined();
  });

  it('by items: the other receipt returned instead (QAS000005, Nihari) closes the Nihari only', async () => {
    await start();
    const b = await paidT9(T9_BY_ITEMS, T9_LINES);
    expect(closedIds(await approvedReturn(b.invoices[0]!, [{ order_item_id: 'L_NIHARI', units: 1 }]))).toEqual(['L_NIHARI']);
    expect(engine().lines['L_HALWA']?.stage).not.toBe('served');
  });

  it('equal split (T7): half of the Halwa Puri returned closes nothing; both halves returned → it closes, the Nihari still cooks', async () => {
    await start();
    const b = await paidT9({ mode: 'equal', n: 2 }, T9_LINES);
    expect(closedIds(await approvedReturn(b.invoices[0]!, [{ order_item_id: 'L_HALWA', units: 1 }]))).toEqual([]);
    expect(engine().lines['L_HALWA']?.stage).not.toBe('served');
    expect(closedIds(await approvedReturn(b.invoices[1]!, [{ order_item_id: 'L_HALWA', units: 1 }]))).toEqual(['L_HALWA']);
    expect(engine().lines['L_HALWA']?.stage).toBe('served');
    expect(engine().lines['L_NIHARI']?.stage).not.toBe('served');
    expect(sheetLine('L_HALWA')).toMatchObject({ refunded: true });
  });

  it('started: the cooking Halwa Puri returned → closed refunded; its printed ticket gets the REFUNDED cancel slip', async () => {
    await start();
    printerAtStation();
    const b = await paidT9(T9_BY_ITEMS, T9_LINES);
    const ticket_id = hub.deps.db.prepare('SELECT ticket_id FROM ticket_lines WHERE order_item_id = ?').pluck().get('L_HALWA') as string;
    const at = hub.clock.branchNow();
    expect(hub.deps.db.prepare(`UPDATE print_jobs SET sent_at = ?, sent_printer_id = 'PR1', acked_at = ? WHERE ticket_id = ? AND kind = 'kitchen'`).run(at, at, ticket_id).changes).toBe(1);
    append(hub, [on(b.order_id, 'ItemStarted', { order_item_id: 'L_HALWA', started_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
    expect(engine().lines['L_HALWA']?.stage).toBe('cooking');

    expect(closedIds(await approvedReturn(b.invoices[1]!, 'all'))).toEqual(['L_HALWA']);
    expect(engine().lines['L_HALWA']?.stage).toBe('served');
    const cancels = (hub.deps.db.prepare(`SELECT payload FROM print_jobs WHERE kind = 'cancel'`).pluck().all() as string[]).map((p) => JSON.parse(p) as Record<string, unknown>);
    expect(cancels).toEqual([{ ticket_id, order_item_id: 'L_HALWA', units: null, slip: 'refunded' }]);
  });

  it('done, not served (waiting at the Pass): returned → closed refunded, it leaves the Pass (stage served, not done)', async () => {
    await start();
    const b = await paidT9(T9_BY_ITEMS, T9_LINES);
    append(hub, [on(b.order_id, 'ItemStarted', { order_item_id: 'L_HALWA', started_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
    append(hub, [on(b.order_id, 'ItemDone', { order_item_id: 'L_HALWA', done_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
    expect(engine().lines['L_HALWA']?.stage).toBe('done');
    expect(closedIds(await approvedReturn(b.invoices[1]!, 'all'))).toEqual(['L_HALWA']);
    expect(engine().lines['L_HALWA']?.stage).toBe('served');
  });

  // ⚠️ 03b v1.0.40 KQ23-5: the screens read "Refunded · don't serve · set aside" for a dish already done (refundedGroups);
  // the paper agrees: no REFUNDED - DON'T COOK slip for a printed line that is done
  it('[03b v1.0.40 KQ23-5] done and printed, then returned → no REFUNDED - DON\'T COOK slip (the screens say set aside)', async () => {
    await start();
    printerAtStation();
    const b = await paidT9(T9_BY_ITEMS, T9_LINES);
    const ticket_id = hub.deps.db.prepare('SELECT ticket_id FROM ticket_lines WHERE order_item_id = ?').pluck().get('L_HALWA') as string;
    const at = hub.clock.branchNow();
    expect(hub.deps.db.prepare(`UPDATE print_jobs SET sent_at = ?, sent_printer_id = 'PR1', acked_at = ? WHERE ticket_id = ? AND kind = 'kitchen'`).run(at, at, ticket_id).changes).toBe(1);
    append(hub, [on(b.order_id, 'ItemStarted', { order_item_id: 'L_HALWA', started_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
    append(hub, [on(b.order_id, 'ItemDone', { order_item_id: 'L_HALWA', done_at: hub.clock.branchNow() + 1_000, source: 'tap' })]);
    expect(closedIds(await approvedReturn(b.invoices[1]!, 'all'))).toEqual(['L_HALWA']);
    expect(hub.deps.db.prepare(`SELECT payload FROM print_jobs WHERE kind = 'cancel'`).pluck().all()).toEqual([]);
  });

  it('some units of a 2-unit line returned close nothing; the last unit returned closes it', async () => {
    await start();
    const b = await paidT9(null, [
      { order_item_id: 'L_NIHARI', item_id: NIHARI },
      { order_item_id: 'L_HALWA', item_id: HALWA, quantity: 2 },
    ]);
    expect(closedIds(await approvedReturn(b.invoices[0]!, [{ order_item_id: 'L_HALWA', units: 1 }]))).toEqual([]);
    expect(engine().lines['L_HALWA']?.stage).not.toBe('served');
    expect(closedIds(await approvedReturn(b.invoices[0]!, [{ order_item_id: 'L_HALWA', units: 1 }]))).toEqual(['L_HALWA']);
    expect(engine().lines['L_NIHARI']?.stage).not.toBe('served');
  });
});

describe('[05 v1.0.84 QA22-1] the one-off sweep of lines a return left cooking (QA22 T9, T7)', () => {
  it('nothing stuck: 1 statement, no transaction, nothing appended', async () => {
    await start();
    const counter = statementCounter(hub.deps.db);
    const run = vi.spyOn(hub.deps.writer, 'run');
    expect(sweepRefundedLines(hub.deps)).toEqual([]);
    expect(counter.count).toBe(1);
    expect(run).not.toHaveBeenCalled();
    run.mockRestore();
  });

  it('a stuck T9 Halwa Puri (returned by items, never closed) is closed refunded by the one-off sweep, with its return\'s alert_id, by the hub; the Nihari and a partly returned line are left alone', async () => {
    await start();
    const b = await paidT9(
      { mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: 'L_NIHARI', units: 1 }, { order_item_id: 'L_NAAN', units: 2 }] }, { split_no: 2, lines: [{ order_item_id: 'L_HALWA', units: 1 }] }] },
      [...T9_LINES, { order_item_id: 'L_NAAN', item_id: FX.naan, quantity: 2 }],
    );
    seam.off = true;
    const ret = await approvedReturn(b.invoices[1]!, [{ order_item_id: 'L_HALWA', units: 1 }]);
    const partial = await approvedReturn(b.invoices[0]!, [{ order_item_id: 'L_NAAN', units: 1 }]);
    seam.off = false;
    expect(closedIds(ret)).toEqual([]);
    expect(closedIds(partial)).toEqual([]);
    expect(engine().lines['L_HALWA']?.stage).not.toBe('served'); // stuck, as QA22 found it

    // the hub starts: boot runs the sweep once (its wiring: qa22-refund-sweep-boot.int.test.ts)
    const appended = sweepRefundedLines(hub.deps);
    const served = appended.filter((e) => e.event_type === 'ItemServed');
    expect(served.flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids)).toEqual(['L_HALWA']);
    // the bill's latest return (the Naan's, after the Halwa Puri's)
    const alert_id = hub.deps.db.prepare('SELECT alert_id FROM bill_returns ORDER BY returned_at DESC, return_id DESC LIMIT 1').pluck().get() as string;
    for (const e of served) {
      expect(e.payload).toMatchObject({ source: 'estimated', reason: 'refunded', alert_id });
      expect(e).toMatchObject({ actor_id: null, device_id: 'hub' });
    }
    expect(engine().lines['L_HALWA']?.stage).toBe('served');
    expect(engine().lines['L_NIHARI']?.stage).not.toBe('served');
    expect(engine().lines['L_NAAN']?.stage).not.toBe('served');
    expect(sheetLine('L_HALWA')).toMatchObject({ refunded: true });
    // a second start finds nothing more to close (the partly returned Naan stays): no transaction
    expect(sweepRefundedLines(hub.deps)).toEqual([]);
  });
});
