// ⚠️ 03b v1.0.29 KQ14-1, 03c v1.0.26 PQ14-1, 02a v1.1.20 DN-58 (QA14-14 MAJOR): a bill returned in full has nothing
// left to cook. T7 paid and closed before the kitchen served anything → ReturnFromInvoice 'all' → approve: every
// unserved food line closes as `ItemServed { source: 'estimated', reason: 'refunded' }` in the return's own batch; the
// engine drops it; the tile reads `refunded` with nothing coming; the credit is the return's (no amount changes). A
// partial return closes nothing. Real commands over HTTP (the 05 DB-12 harness of desk-build-returns.int.test.ts).
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentDirectory } from '../../src/auth/guards';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { tableMapBody, type MapTile } from '../../src/tables/queries';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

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

const PAYE = 'I_PAYE';
const ROTI = 'I_ROTI';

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
    items: [...m.items, food(PAYE, 'Paye', 145_000, 30), food(ROTI, 'Roti', 26_500, 32)],
    billing: billingDoc(),
  };
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const ofType = (r: Reply, t: string) => r.events.filter((e) => e.event_type === t);
const engine = (): EngineState => hub.deps.state.get() as EngineState;

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
}

/** T7: 1 Paye + 2 Roti (Rs 1,980 + 16 % = Rs 2,297 cash), nothing served; paid and closed. */
async function paidT7(): Promise<{ invoice_id: string; seating_id: string; paye: string; roti: string; order_id: string }> {
  const seating_id = 'SEAT_T7';
  openSeating(hub, { table_id: VX.tables.T7, seating_id });
  const { order_id } = appendOrder(hub, {
    order_type: 'dine_in',
    seating_id,
    placed_by: STAFF.orderTaker,
    lines: [
      { order_item_id: 'L_PAYE', item_id: PAYE },
      { order_item_id: 'L_ROTI', item_id: ROTI, quantity: 2 },
    ],
  });
  const ref = { seating_id };
  const total = 229_700; // Rs 1,980 + 16 % = Rs 2,296.80 → Rs 2,297 (nearest Rs 1)
  ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total }));
  const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: total }));
  return { invoice_id: closed.result!['invoice_id'] as string, seating_id, paye: 'L_PAYE', roti: 'L_ROTI', order_id };
}

/** T7 seated with the two lines, split (equal 2 or items), every split paid and closed → the invoices in split order. */
async function splitT7(
  splits: Record<string, unknown> | null,
  lines: Array<{ order_item_id: string; item_id: string; quantity?: number }> = [
    { order_item_id: 'L_PAYE', item_id: PAYE },
    { order_item_id: 'L_ROTI', item_id: ROTI, quantity: 2 },
  ],
): Promise<{ invoices: string[]; paye: string; roti: string }> {
  const seating_id = 'SEAT_T7';
  openSeating(hub, { table_id: VX.tables.T7, seating_id });
  appendOrder(hub, {
    order_type: 'dine_in',
    seating_id,
    placed_by: STAFF.orderTaker,
    lines,
  });
  const bill_ref = { seating_id };
  if (splits !== null) ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref, ...splits }));
  const view = await hub.app.inject({ method: 'GET', url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  const splitsOf = (view.json() as { data: { splits: Array<{ split_no: number; totals: { cash: { total_minor: number } } }> } }).data.splits;
  const invoices: string[] = [];
  for (const sp of splitsOf) {
    const total = sp.totals.cash.total_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: sp.split_no, mode_id: 'cash', direction: 'in', amount_minor: total }));
    const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: sp.split_no, expected_total_minor: total }));
    invoices.push(closed.result!['invoice_id'] as string);
  }
  return { invoices, paye: 'L_PAYE', roti: 'L_ROTI' };
}

async function approvedReturn(invoice_id: string, lines: unknown): Promise<Reply> {
  const asked = ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines, reason_code: 'cold' }));
  const { alert_id } = asked.result!['pending'] as { alert_id: string };
  return ok(await answer(hub, manager, alert_id, 'approve'));
}

function tileT7(): MapTile {
  const body = tableMapBody(hub.deps.db, { staffId: STAFF.orderTaker, deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: engine(), now: hub.clock.branchNow() } });
  for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === VX.tables.T7) return t;
  throw new Error('no T7');
}

describe('[03b v1.0.29 KQ14-1; 02a v1.1.20 DN-58] QA14-14: a bill refunded in full cancels its unserved food', () => {
  it('return "all" → ItemServed { estimated, reason refunded } per unserved line in the approve batch; the engine closes them (stage served); the tile reads refunded, nothing coming; the credit is the whole bill', async () => {
    await start();
    const b = await paidT7();
    expect(engine().lines[b.paye]).toBeDefined();
    const before = tileT7();
    expect(before.refunded).toBeUndefined();

    const approve = await approvedReturn(b.invoice_id, 'all');
    const served = ofType(approve, 'ItemServed').map((e) => e.payload as { order_item_ids: string[]; source: string; reason?: string; alert_id?: string });
    expect(served.flatMap((p) => p.order_item_ids).sort()).toEqual([b.paye, b.roti]);
    for (const p of served) expect(p).toMatchObject({ source: 'estimated', reason: 'refunded', alert_id: expect.any(String) });
    // no money beyond the return's own credit: one InvoiceCredited, nothing else billed
    expect(ofType(approve, 'InvoiceCredited')).toHaveLength(1);
    expect(ofType(approve, 'PaymentAdded')).toHaveLength(0);

    expect(engine().lines[b.paye]?.stage).toBe('served');
    expect(engine().lines[b.roti]?.stage).toBe('served');
    const served_at = hub.deps.db.prepare('SELECT order_item_id, served_at FROM order_lines WHERE order_id = ? ORDER BY order_item_id').all(b.order_id) as Array<{ served_at: number | null }>;
    expect(served_at).toHaveLength(2);
    for (const r of served_at) expect(r.served_at).not.toBeNull();

    const after = tileT7();
    expect(after.refunded).toBe(true);
    expect(after.unserved_count ?? 0).toBe(0);
  });

  it('a partial return closes nothing: the rest still cooks; the tile is not refunded', async () => {
    await start();
    const b = await paidT7();
    const approve = await approvedReturn(b.invoice_id, [{ order_item_id: b.roti, units: 1 }]);
    expect(ofType(approve, 'ItemServed')).toHaveLength(0);
    expect(engine().lines[b.paye]?.stage).not.toBe('served');
    expect(tileT7().refunded).toBeUndefined();
  });

  // hostile H-1: an equal (or amount) split's invoices each carry every line — returning one guest's half is not the bill
  it('[hostile H-1] equal split in 2: returning invoice 1 in full closes nothing; returning invoice 2 too closes the food', async () => {
    await start();
    const b = await splitT7({ mode: 'equal', n: 2 });
    expect(b.invoices).toHaveLength(2);
    const first = await approvedReturn(b.invoices[0]!, 'all');
    expect(ofType(first, 'ItemServed')).toHaveLength(0);
    expect(engine().lines[b.paye]?.stage).not.toBe('served');
    expect(tileT7().refunded).toBeUndefined();
    const second = await approvedReturn(b.invoices[1]!, 'all');
    expect(ofType(second, 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids).sort()).toEqual([b.paye, b.roti]);
    expect(engine().lines[b.roti]?.stage).toBe('served');
  });

  // hostile H-2: an items split puts one line's units on two invoices — the line closes once both are returned
  // ⚠️ 05 v1.0.84 QA22-1 / 03b v1.0.38 KQ22-1: per line — the Paye (only on invoice 1) closes with invoice 1; the Roti
  // (on both) once invoice 2 is back too (was: invoice 1 back closed nothing)
  it('[hostile H-2] items split (Paye + 1 Roti | 1 Roti): invoice 1 back closes the Paye; invoice 2 back closes the Roti', async () => {
    await start();
    const b = await splitT7({
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'L_PAYE', units: 1 }, { order_item_id: 'L_ROTI', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'L_ROTI', units: 1 }] },
      ],
    });
    const first = await approvedReturn(b.invoices[0]!, 'all');
    expect(ofType(first, 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids)).toEqual([b.paye]);
    const second = await approvedReturn(b.invoices[1]!, 'all');
    expect(ofType(second, 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids).sort()).toEqual([b.roti]);
  });

  it('[hostile H-11] partial, then the rest: the second return (the bill now empty) closes the food', async () => {
    await start();
    const b = await paidT7();
    expect(ofType(await approvedReturn(b.invoice_id, [{ order_item_id: b.roti, units: 1 }]), 'ItemServed')).toHaveLength(0);
    const rest = await approvedReturn(b.invoice_id, [{ order_item_id: b.paye, units: 1 }, { order_item_id: b.roti, units: 1 }]);
    expect(ofType(rest, 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids).sort()).toEqual([b.paye, b.roti]);
    // the two credits round on their own (Rs 307 + Rs 1,989 of Rs 2,297): the units say "nothing left", the tile follows them
    expect(tileT7().refunded).toBe(true);
  });

  // hostile H-3: ItemServed on a line never started would consume its stock (03a §3.7) — a dish never cooked
  it('[hostile H-3] a stock-drawing line never started: its reservation is released (StockReleased reason removed), nothing consumed', async () => {
    await start();
    const b = await splitT7(null, [{ order_item_id: 'L_TN', item_id: VX.stockNaan, quantity: 2 }]);
    expect(engine().lines['L_TN']?.started_at).toBeNull();
    const approve = await approvedReturn(b.invoices[0]!, 'all');
    expect(ofType(approve, 'ItemServed').flatMap((e) => (e.payload as { order_item_ids: string[] }).order_item_ids)).toEqual(['L_TN']);
    expect(ofType(approve, 'StockConsumed')).toHaveLength(0);
    const released = ofType(approve, 'StockReleased').map((e) => e.payload as { order_item_id: string; reason: string; alert_id?: string });
    expect(released.map((p) => p.order_item_id)).toEqual(['L_TN']);
    for (const p of released) expect(p).toMatchObject({ reason: 'removed', alert_id: expect.any(String) });
    // the order of the batch: the release goes ahead of the close
    const types = approve.events.map((e) => e.event_type);
    expect(types.indexOf('StockReleased')).toBeLessThan(types.indexOf('ItemServed'));
  });
});

// ⚠️ 02a v1.1.30 DN-93 (QA22-5, lead: "a refunded line doesn't count as coming"): T9 by items, the Halwa Puri returned
// before the kitchen started it — Needs you read "paid · 2 coming" (one handed over, one refunded). The tile's
// `unserved_count` / `food_pending` leave out every unit no live invoice still holds (05's refunded reader).
describe('[02a v1.1.30 DN-93] QA22-5: a refunded unit is not "coming" on the tile', () => {
  it('items split (Paye | 2 Roti): person 2 returns the Roti → 1 coming (the Paye), was 3', async () => {
    await start();
    const b = await splitT7({
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'L_PAYE', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'L_ROTI', units: 2 }] },
      ],
    });
    expect([tileT7().unserved_count, tileT7().food_pending]).toEqual([3, true]);
    await approvedReturn(b.invoices[1]!, 'all');
    expect([tileT7().unserved_count, tileT7().food_pending, tileT7().refunded]).toEqual([1, true, undefined]);
  });

  it('one bill, 1 of 2 Roti returned: 2 coming (the Paye and the other Roti)', async () => {
    await start();
    const b = await paidT7();
    await approvedReturn(b.invoice_id, [{ order_item_id: b.roti, units: 1 }]);
    expect([tileT7().unserved_count, tileT7().food_pending]).toEqual([2, true]);
  });

  it('equal split in 2: one guest\'s half back leaves everything coming (the other half is still paid for)', async () => {
    await start();
    const b = await splitT7({ mode: 'equal', n: 2 });
    await approvedReturn(b.invoices[0]!, 'all');
    expect(tileT7().unserved_count).toBe(3);
  });

  it('every unit returned and nothing else on the table: nothing coming, "Paid" (not "Paid · n coming")', async () => {
    await start();
    const b = await splitT7({
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'L_PAYE', units: 1 }, { order_item_id: 'L_ROTI', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'L_ROTI', units: 1 }] },
      ],
    });
    await approvedReturn(b.invoices[1]!, 'all');
    expect(tileT7().unserved_count).toBe(2);
    await approvedReturn(b.invoices[0]!, [{ order_item_id: b.paye, units: 1 }]);
    expect([tileT7().unserved_count, tileT7().food_pending]).toEqual([1, true]);
  });
});
