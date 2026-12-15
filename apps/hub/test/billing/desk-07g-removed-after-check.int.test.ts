// ⚠️ 05 v1.0.94 D7G-2 (owner ruling 2026-12-15): "Removed after check bill" — a free removal (02b RemoveItems,
// ItemRemoved) made visible on the desk Money trail. The audit log's additive `after_check` on `item_removed` rows is
// true when the line showed on a printed (acked) check bill of its order before the removal AND the bill was not already
// paid (no reopen of its bills before it); false otherwise; null on every other row. Fixture data through the hub's real
// commands (the check bill's printer ack is written as a working printer would: helpers/check-ack.ts).
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { resetPricingCache } from '../../src/billing/pricing';
import type { BillView } from '../../src/billing/queries/bill';
import { heldItems, kitchenOpen } from '../../src/billing/lanes/day-close';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { ackCheckPrint } from '../helpers/check-ack';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  resetPricingCache();
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const NAAN42 = 'I_NAAN42';

/** The QA kit (qa-local RUSH): Cash 16 %, Card · HBL 5 %; Rs 1 nearest on CASH only (`applies_to: 'cash'`). */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const card = { mode_id: 'card', name: 'Card · HBL', kind: 'card' as const, payment_class: 'digital' as const, reference_required: false, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, card],
    service_charge_bp: 0,
    service_charge_tax_profile_id: null,
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null }, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'cash' as const })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

/** voidsMenu + a Rs 42 naan ('tc-food'): at card 5 % one is Rs 44.10 before rounding — QA8's Rs 44.10 credit. */
function menu(): BranchConfig {
  const m = voidsMenu();
  const naan = m.items.find((i) => i.item_id === FX.naan)!;
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: [...m.items.map((i) => ({ ...i, tax_class_id: 'tc-food' })), { ...naan, item_id: NAAN42, name: 'Naan', price_minor: 4_200, sort_order: 40, tax_class_id: 'tc-food' }],
    billing: billingDoc(),
    day_min_gap_hours: 0,
  };
}


async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 1'));
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
async function view(order_id: string): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}
interface Entry {
  action: string;
  seq: number;
  item_name: string | null;
  amount_minor: number | null;
  after_check: boolean | null;
  item_qty: { sale_unit: string | null; quantity: number | null } | null;
  detail_json: string;
  bill_identifier: string | null;
  table_name: string | null;
}
async function log(): Promise<Entry[]> {
  const now = hub.clock.branchNow();
  const res = await hub.app.inject({ method: 'GET', url: `/queries/audit-log?from=${now - 86_400_000}&to=${now + 1}&limit=200`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { entries: Entry[] } }).data.entries;
}
const removedRows = async (line: string) => (await log()).filter((e) => e.action === 'item_removed' && (JSON.parse(e.detail_json) as { order_item_id: string }).order_item_id === line);

/** a takeaway token with 2 naan lines; its bill made (the check bill tap) and its check bill printed and acked */
async function token(prefix: string, printed: boolean): Promise<{ order_id: string; a: string; b: string; bill_id: string }> {
  const a = `${prefix}_A`;
  const b = `${prefix}_B`;
  const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: a, item_id: FX.naan, quantity: 2 }, { order_item_id: b, item_id: FX.naan, quantity: 1 }] });
  hub.clock.advance(1_000);
  ok(await post(hub, cashier, 'print-check-bill', 'PrintCheckBill', { bill_ref: { order_id } }));
  const bill_id = (await view(order_id)).bill_id!;
  expect(bill_id).toBeTruthy();
  if (printed) ackCheckPrint(hub.deps.db, bill_id, hub.clock.branchNow());
  hub.clock.advance(1_000);
  return { order_id, a, b, bill_id };
}

describe('[05 v1.0.94 D7G-2] Removed after check bill (audit-log `after_check`)', () => {
  it('a removal after the check bill printed counts; the row names the item, its units and amount', async () => {
    await start();
    const t = await token('G1', true);
    ok(await post(hub, cashier, 'remove-items', 'RemoveItems', { order_id: t.order_id, lines: [{ order_item_id: t.a, units: 1 }] }));
    const [row] = await removedRows(t.a);
    expect(row?.after_check).toBe(true);
    expect(row?.amount_minor).toBeGreaterThan(0);
    expect(row?.item_name).toBeTruthy();
    expect(row?.bill_identifier, 'the token names the row').toMatch(/\d/);
    // every other row: null
    expect((await log()).filter((e) => e.action !== 'item_removed').every((e) => e.after_check === null)).toBe(true);
  });

  it('a removal before any check bill printed does not count — nor one whose check bill tap never printed (no ack)', async () => {
    await start();
    const t = await token('G2', false);
    ok(await post(hub, cashier, 'remove-items', 'RemoveItems', { order_id: t.order_id, lines: [{ order_item_id: t.a, units: 1 }] }));
    // printed later: the earlier removal stays "before the print"
    hub.clock.advance(1_000);
    ackCheckPrint(hub.deps.db, t.bill_id, hub.clock.branchNow());
    expect((await removedRows(t.a)).map((r) => r.after_check)).toEqual([false]);
  });

  it('dine-in: a line on the printed check counts; a line of a round added after the print does not (it never showed on the paper)', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T12, seating_id: 'SEAT_G3' });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_G3', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'G3_A', item_id: FX.naan, quantity: 2 }] });
    hub.clock.advance(1_000);
    ok(await post(hub, manager, 'print-check-bill', 'PrintCheckBill', { bill_ref: { seating_id: 'SEAT_G3' } }));
    const bill_id = hub.deps.db.prepare('SELECT bill_id FROM bills WHERE seating_id = ?').pluck().get('SEAT_G3') as string;
    ackCheckPrint(hub.deps.db, bill_id, hub.clock.branchNow());
    hub.clock.advance(1_000);
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_G3', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'G3_C', item_id: FX.naan, quantity: 1 }] });
    hub.clock.advance(1_000);
    ok(await post(hub, manager, 'remove-items', 'RemoveItems', { order_id, seating_id: 'SEAT_G3', lines: [{ order_item_id: 'G3_C', units: 1 }] }));
    const first = hub.deps.db.prepare('SELECT order_id FROM order_lines WHERE order_item_id = ?').pluck().get('G3_A') as string;
    ok(await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: first, seating_id: 'SEAT_G3', lines: [{ order_item_id: 'G3_A', units: 1 }] }));
    expect((await removedRows('G3_C')).map((r) => r.after_check)).toEqual([false]);
    expect((await removedRows('G3_A')).map((r) => r.after_check)).toEqual([true]);
    expect((await removedRows('G3_A'))[0]?.table_name, 'the table names the row').toBeTruthy();
  });

  it('a removal during a reopen of a paid bill does not count (part of the refund / reopen)', async () => {
    await start();
    const t = await token('G4', true);
    const due = (await view(t.order_id)).totals_by_mode.find((x) => x.mode_id === 'card')!.total_minor!;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id: t.order_id }, split_no: 1, mode_id: 'card', direction: 'in', amount_minor: due }));
    ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id: t.order_id }, split_no: 1, expected_total_minor: due }));
    hub.clock.advance(1_000);
    const asked = ok(await post(hub, cashier, 'reopen-bill', 'ReopenBill', { bill_id: t.bill_id, reason_code: 'wrong_item_billed' }));
    ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    hub.clock.advance(1_000);
    ok(await post(hub, cashier, 'remove-items', 'RemoveItems', { order_id: t.order_id, lines: [{ order_item_id: t.a, units: 1 }] }));
    expect((await removedRows(t.a)).map((r) => r.after_check)).toEqual([false]);
  });

  it('a cancelled order whose check bill printed counts (every line it removed)', async () => {
    await start();
    const t = await token('G5', true);
    ok(await post(hub, cashier, 'remove-items', 'RemoveItems', { order_id: t.order_id, lines: [{ order_item_id: t.a, units: 2 }, { order_item_id: t.b, units: 1 }], reason: { reason_code: 'customer_changed_mind' } }));
    expect(hub.deps.db.prepare('SELECT cancelled_at FROM orders WHERE order_id = ?').pluck().get(t.order_id)).not.toBeNull();
    expect([...(await removedRows(t.a)), ...(await removedRows(t.b))].map((r) => r.after_check)).toEqual([true, true]);
  });
});

// ⚠️ 05 v1.0.94 D7G-1: a weighed line's weight on the audit row (Money trail / Activity log) and Close the day's lists
describe('[05 v1.0.94 D7G-1] a weighed line carries its weight to the audit log and Close the day', () => {
  it('a removed 1.25 kg Fish: the audit row\'s item_qty { g, 1250 }; held: its line { sale_unit: g, quantity: 1250 }, never summed by name', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'WF1', item_id: FX.gram, quantity: 1_250 }, { order_item_id: 'WF2', item_id: FX.gram, quantity: 800 }, { order_item_id: 'WN', item_id: FX.naan, quantity: 2 }] });
    hub.deps.db.prepare('UPDATE orders SET held = 1 WHERE order_id = ?').run(order_id);
    const held = heldItems(hub.deps.db, hub.deps.state.get() as never)!;
    const lines = held.details.orders.find((o) => o.order_id === order_id)!.lines;
    expect(lines.filter((l) => l.sale_unit === 'g').map((l) => l.quantity)).toEqual([1_250, 800]);
    expect(lines.find((l) => l.name !== lines[0]!.name || l.sale_unit !== 'g')).toMatchObject({ units: 2 });
    void kitchenOpen;
    hub.deps.db.prepare('UPDATE orders SET held = 0 WHERE order_id = ?').run(order_id);
    hub.clock.advance(1_000);
    ok(await post(hub, cashier, 'remove-items', 'RemoveItems', { order_id, lines: [{ order_item_id: 'WF1', units: 1 }] }));
    const [row] = await removedRows('WF1');
    expect(row?.item_qty).toEqual({ sale_unit: 'g', quantity: 1_250 });
  });
});
