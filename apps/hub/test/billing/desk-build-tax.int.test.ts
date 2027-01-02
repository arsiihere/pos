import { undoDelivery0049, undoDeliveryDesign0050, undoOrdersDelivery0048 } from '../db/orders-delivery-0048';
import { undoOwnerView0045 } from '../db/owner-view-0045';
import { undoCustomers0047 } from '../db/customers-0047';
import { INVOICE_FLOORS_MIGRATION, undoInvoiceFloors0046 } from '../db/invoice-floors-0046';
import { undoSaleCost0042 } from '../db/sale-cost-0042';
import { undoInventory0043 } from '../db/inventory-0043';
import { undoServedRefunded0044 } from '../db/served-refunded-0044';
import { undoOrderLinesServedBy0041 } from '../db/served-by-0041';
// ⚠️ 05 v1.0.41 DB-2 (TAX RULE, owner) — tests #65c – #65h, hub half: the rate per payment mode in the bill view
// (`totals_by_mode[]`, `splits[].dues_by_mode[]`), `AddPayment` held to its own mode's due, `409
// PAYMENT_MODE_TAX_NOT_SET` before every money check, and the pro rata invoice of a mixed payment (one tax row per
// (profile, tax, group) with `mode_ids`). Real commands over HTTP through the hub's writer and the real folds.
// Table 7 (karahi 1,200 + naan 30 + naan 30 = 1,260.00 net): cash 16 % → 1,462.00, card 5 % → 1,323.00, JazzCash 4 %
// → 1,310.00 (Rs 1 nearest, all).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';

import { runMigrations } from '../../src/db/migrate';

import { fixedClock, T } from '../../src/lib/clock';
import type { BillView } from '../../src/billing/queries/bill';
import type { CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { INVOICE_TAXES_MIGRATION, undoInvoiceTaxes0033 } from '../db/invoice-taxes-0033';
import { BILL_PRINT_TOTAL_MIGRATION, undoBillPrintTotal0034 } from '../db/bill-print-total-0034';
import { CARD_METHODS_MIGRATION, undoCardMethods0035 } from '../db/card-methods-0035';
import { BILL_HOLDS_MIGRATION, undoBillHolds0037 } from '../db/bill-holds-0037';
import { ORDERS_HELD_MIGRATION, undoOrdersHeld0038 } from '../db/orders-held-0038';
import { undoOrdersReadyAt0039 } from '../db/orders-ready-at-0039';
import { undoConfigApplied0040 } from '../db/config-applied-0040';
import { statementCounter } from '../helpers/statement-counter';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, post, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';
import { bootProvisioned } from '../helpers/provisioned-db';
import { createDb } from '../helpers/db';

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

/** The PK built-in document with Cash 16 %, Card 5 %, JazzCash 4 % and Bank / Raast (no rate set). */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = (mode_id: string, name: string, sort_order: number, tax_rate_bp?: number) => ({
    mode_id,
    name,
    kind: mode_id === 'card' ? ('card' as const) : ('wallet' as const),
    payment_class: 'digital' as const,
    reference_required: false,
    is_active: true,
    sort_order,
    authority_codes: [],
    ...(tax_rate_bp === undefined ? {} : { tax_rate_bp }),
  });
  return {
    ...pk.settings,
    payment_modes: [{ ...cash, tax_rate_bp: 1_600 }, digital('card', 'Card', 1, 500), digital('jazzcash', 'JazzCash', 2, 400), digital('bank', 'Bank / Raast', 3)],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [{ tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }] }],
  } as SnapshotBilling;
}

function menu(billing: SnapshotBilling): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => (i.item_id === FX.piece || i.item_id === FX.naan ? { ...i, tax_class_id: 'tc-food' } : i)),
    billing,
  };
}

const handled: Record<string, number> = {};
function countHandle(path: string): void {
  const def = commandRegistry(hub.app).byPath(path) as CommandDef;
  const counter = statementCounter(hub.deps.db);
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    try {
      return original.call(def, ctx, payload, cmd);
    } finally {
      handled[path] = counter.count;
    }
  };
}

/** The branch's payment modes, changed in place (a new snapshot, same version). */
function swapModes(change: (m: SnapshotBilling['payment_modes'][number]) => SnapshotBilling['payment_modes'][number]): void {
  const cfg = branchConfig()!;
  const billing = cfg.billing!;
  swapBranchConfig({ config: { ...cfg, billing: { ...billing, payment_modes: billing.payment_modes.map(change) } }, snapshotHash: 'e'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
}

async function start(): Promise<Who> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  // the shared fixture gives every mode a rate (DB-24); Bank / Raast here has none
  swapModes((m) => {
    if (m.mode_id !== 'bank') return m;
    const rest = { ...m };
    delete rest.tax_rate_bp;
    return rest;
  });
  countHandle('add-payment');
  const who = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Kiosk A'));
  const shift = await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true });
  expect(shift.status, JSON.stringify(shift.error)).toBe(200);
  return who;
}

let seatNo = 0;
function table7(table_id: string = VX.tables.T4): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_T${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, {
    order_type: 'dine_in',
    seating_id,
    placed_by: STAFF.orderTaker,
    lines: [
      { order_item_id: `K${seatNo}`, item_id: FX.piece },
      { order_item_id: `N${seatNo}a`, item_id: FX.naan },
      { order_item_id: `N${seatNo}b`, item_id: FX.naan },
    ],
  });
  return { seating_id };
}

async function view(who: Who, seating_id: string): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const paymentsCount = (): number => hub.deps.db.prepare('SELECT COUNT(*) FROM bill_payments').pluck().get() as number;

describe('[05 v1.0.41 DB-2 (4)] the bill view per mode', () => {
  it('[05 #65d] totals_by_mode: each active mode its own total; a mode with no rate → null; splits[].dues_by_mode lists the rated modes', async () => {
    const who = await start();
    const t = table7();
    const v = await view(who, t.seating_id);
    expect(v.totals_by_mode).toEqual([
      { mode_id: 'cash', class: 'cash', tax_rate_bp: 1_600, total_minor: 146_200 },
      { mode_id: 'card', class: 'digital', tax_rate_bp: 500, total_minor: 132_300 },
      { mode_id: 'jazzcash', class: 'digital', tax_rate_bp: 400, total_minor: 131_000 },
      { mode_id: 'bank', class: 'digital', tax_rate_bp: null, total_minor: null },
    ]);
    expect(v.splits[0]!.dues_by_mode).toEqual([
      { mode_id: 'cash', due_minor: 146_200, refund_due_minor: 0 },
      { mode_id: 'card', due_minor: 132_300, refund_due_minor: 0 },
      { mode_id: 'jazzcash', due_minor: 131_000, refund_due_minor: 0 },
    ]);
    // the class dues stay: the cash mode's and the first card mode's (DB-2 (4))
    expect(v.splits[0]!.dues).toMatchObject({ cash_due_minor: 146_200, card_due_minor: 132_300 });
  });
});

describe('[05 v1.0.41 DB-2 (5)] PAYMENT_MODE_TAX_NOT_SET', () => {
  it('[05 #65g] a mode with no rate takes no payment, in or out — after the mode lookup, before every money check; nothing written', async () => {
    const who = await start();
    const t = table7();
    const before = paymentsCount();
    // an amount far above every due and a stale expected due: still the tax refusal (it comes first)
    for (const direction of ['in', 'out'] as const) {
      const r = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'bank', direction, amount_minor: 99_999_999, expected_due_minor: 1 });
      expect(r.status).toBe(409);
      expect(r.error).toEqual({ code: 'PAYMENT_MODE_TAX_NOT_SET', details: { mode_id: 'bank' } });
      expect(r.events).toEqual([]);
    }
    expect(paymentsCount()).toBe(before);
    // an unknown mode is still PAYMENT_MODE_NOT_FOUND (the lookup comes before)
    const unknown = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'nope', amount_minor: 100, expected_due_minor: 0 });
    expect(unknown.error).toMatchObject({ code: 'PAYMENT_MODE_NOT_FOUND' });
  });

  it('[05 #65g] the rate set later (a new snapshot) → the same mode takes the payment at its own rate', async () => {
    const who = await start();
    const t = table7();
    swapModes((m) => (m.mode_id === 'bank' ? { ...m, tax_rate_bp: 500 } : m));
    const r = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'bank', amount_minor: 132_300, expected_due_minor: 132_300 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result!['balance_minor']).toBe(0);
  });
});

describe('[05 v1.0.41 DB-2 (3), (4)] AddPayment against its mode’s due; the pro rata invoice', () => {
  it('[05 #65e] expected_due_minor is the mode’s own due: JazzCash 4 % sent with the card due → BILL_DUE_CHANGED with the JazzCash due', async () => {
    const who = await start();
    const t = table7();
    const r = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'jazzcash', amount_minor: 1_000, expected_due_minor: 132_300 });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'BILL_DUE_CHANGED', details: { split_no: 1, expected_minor: 132_300, due_minor: 131_000 } });
    const over = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'jazzcash', amount_minor: 131_001, expected_due_minor: 131_000 });
    expect(over.error).toEqual({ code: 'PAYMENT_EXCEEDS_BALANCE', details: { balance_minor: 131_000 } });
  });

  it('[05 #65e, #65h] card 600 then cash: the cash due is the unpaid fraction of the cash total (799.00); paid → closes at Σ payments with one tax row per group and its modes; AddPayment ≤ 7 statements', async () => {
    const who = await start();
    const t = table7();
    const card = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 60_000, expected_due_minor: 132_300 });
    expect(card.status, JSON.stringify(card.error)).toBe(200);
    expect(handled['add-payment']).toBeLessThanOrEqual(7);
    // (1 − 600 / 1,323) × 1,462 = 798.96 → 799.00; JazzCash (its own group): (1 − 600 / 1,323) × 1,310 = 715.90 → 716.00
    expect(card.result!['dues_by_mode']).toEqual([
      { mode_id: 'cash', due_minor: 79_900, refund_due_minor: 0 },
      { mode_id: 'card', due_minor: 72_300, refund_due_minor: 0 },
      { mode_id: 'jazzcash', due_minor: 71_600, refund_due_minor: 0 },
    ]);
    const v = await view(who, t.seating_id);
    expect(v.splits[0]!.dues_by_mode).toEqual(card.result!['dues_by_mode']);
    expect(v.totals_by_mode.map((x) => x.total_minor)).toEqual([79_900, 72_300, 71_600, null]);

    const cash = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 79_900, expected_due_minor: 79_900 });
    expect(cash.status, JSON.stringify(cash.error)).toBe(200);
    expect(cash.result!['balance_minor']).toBe(0);

    const close = await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 139_900 });
    expect(close.status, JSON.stringify(close.error)).toBe(200);
    const inv = close.events.find((e) => e.event_type === 'InvoiceIssued')!.payload as {
      total_minor: number;
      rounding_minor: number;
      payment_class: string;
      taxes: Array<{ payment_class: string; rate_bp: number; base_minor: number; tax_minor: number; mode_ids?: string[] }>;
      lines: Array<{ taxes: Array<{ payment_class: string; rate_bp: number; tax_minor: number }> }>;
    };
    // w_cash = 799 / 1,462, w_card = 600 / 1,323: the net 1,260.00 apportioned 688.59 / 571.41
    expect(inv.taxes.map((x) => [x.payment_class, x.rate_bp, x.base_minor, x.tax_minor, x.mode_ids])).toEqual([
      ['cash', 1_600, 68_859, 11_017, ['cash']],
      ['digital', 500, 57_141, 2_857, ['card']],
    ]);
    expect(inv.total_minor).toBe(139_900);
    expect(inv.rounding_minor).toBe(139_900 - (126_000 + 11_017 + 2_857));
    expect(inv.payment_class).toBe('mixed');
    // the lines carry one entry per group; Σ per (class, rate) = the invoice row
    for (const row of inv.taxes) {
      const sum = inv.lines.flatMap((l) => l.taxes).filter((x) => x.payment_class === row.payment_class && x.rate_bp === row.rate_bp).reduce((a, x) => a + x.tax_minor, 0);
      expect(sum).toBe(row.tax_minor);
    }
    const stored = hub.deps.db.prepare('SELECT payment_class, rate_bp, base_minor, tax_minor FROM invoice_taxes ORDER BY payment_class').all();
    expect(stored).toEqual([
      { payment_class: 'cash', rate_bp: 1_600, base_minor: 68_859, tax_minor: 11_017 },
      { payment_class: 'digital', rate_bp: 500, base_minor: 57_141, tax_minor: 2_857 },
    ]);
  });

  it('[05 #65d] one mode = today: card 1,323.00 → one card row at 5 %, no mode_ids, total 1,323.00', async () => {
    const who = await start();
    const t = table7();
    const r = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 132_300, expected_due_minor: 132_300 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const close = await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 132_300 });
    expect(close.status, JSON.stringify(close.error)).toBe(200);
    const inv = close.events.find((e) => e.event_type === 'InvoiceIssued')!.payload as { taxes: Array<Record<string, unknown>>; total_minor: number; rounding_minor: number };
    expect(inv.taxes).toEqual([{ tax_profile_id: 'tc-food', tax_code: 'TAX', label: 'Sales tax', seq: 1, compound: false, payment_class: 'digital', rate_bp: 500, base_minor: 126_000, tax_minor: 6_300, rate_ref: null }]);
    expect(inv.total_minor).toBe(132_300);
    expect(inv.rounding_minor).toBe(0);
  });
});

type IssuedTaxes = { total_minor: number; taxes: Array<{ payment_class: string; rate_bp: number; base_minor: number; tax_minor: number; mode_ids?: string[] }> };
const storedTaxes = () =>
  hub.deps.db.prepare('SELECT payment_class, mode_group, rate_bp, base_minor, tax_minor FROM invoice_taxes ORDER BY mode_group, rate_bp').all() as Array<{ payment_class: string; mode_group: string; rate_bp: number; base_minor: number; tax_minor: number }>;

describe('[05 v1.0.41 DB-26] invoice_taxes keyed per payment mode group', () => {
  it('[05 #65ap] card 5 % + JazzCash 4 % on one bill → two digital rows (card / jazzcash), never summed; the stored rows = the event rows', async () => {
    const who = await start();
    const t = table7();
    const card = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 60_000, expected_due_minor: 132_300 });
    expect(card.status, JSON.stringify(card.error)).toBe(200);
    // (1 − 600 / 1,323) × 1,310 = 715.90 → 716.00
    const jazz = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'jazzcash', amount_minor: 71_600, expected_due_minor: 71_600 });
    expect(jazz.status, JSON.stringify(jazz.error)).toBe(200);
    expect(jazz.result!['balance_minor']).toBe(0);
    const close = await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 131_600 });
    expect(close.status, JSON.stringify(close.error)).toBe(200);
    const inv = close.events.find((e) => e.event_type === 'InvoiceIssued')!.payload as IssuedTaxes;
    expect(inv.taxes.map((x) => [x.payment_class, x.rate_bp, x.mode_ids])).toEqual([
      ['digital', 400, ['jazzcash']],
      ['digital', 500, ['card']],
    ]);
    const stored = storedTaxes();
    expect(stored.map((r) => [r.payment_class, r.mode_group, r.rate_bp])).toEqual([
      ['digital', 'card', 500],
      ['digital', 'jazzcash', 400],
    ]);
    for (const row of inv.taxes) {
      expect(stored.find((r) => r.mode_group === row.mode_ids!.join(',') && r.rate_bp === row.rate_bp)).toMatchObject({ base_minor: row.base_minor, tax_minor: row.tax_minor });
    }
  });

  it('[05 #65ap] a one-rate invoice (no mode_ids) is keyed by its class', async () => {
    const who = await start();
    const t = table7();
    expect((await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 132_300, expected_due_minor: 132_300 })).status).toBe(200);
    expect((await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 132_300 })).status).toBe(200);
    expect(storedTaxes()).toEqual([{ payment_class: 'digital', mode_group: 'digital', rate_bp: 500, base_minor: 126_000, tax_minor: 6_300 }]);
  });
});

describe('[05 v1.0.41 DB-27] the rate frozen per payment', () => {
  it('[05 #65aq] card 600 at 5 %, then the card rate set to 4 %: the earlier payment keeps 5 % (its tax and the other dues do not move); the next card payment is at 4 %', async () => {
    const who = await start();
    const t = table7();
    const card = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 60_000, expected_due_minor: 132_300 });
    expect(card.status, JSON.stringify(card.error)).toBe(200);
    expect((card.events.find((e) => e.event_type === 'PaymentAdded')!.payload as { tax_rate_bp?: number }).tax_rate_bp).toBe(500);
    expect(hub.deps.db.prepare('SELECT tax_rate_bp FROM bill_payments').pluck().all()).toEqual([500]);
    const before = await view(who, t.seating_id);

    swapModes((m) => (m.mode_id === 'card' ? { ...m, tax_rate_bp: 400 } : m));
    const after = await view(who, t.seating_id);
    const dueOf = (v: BillView, mode_id: string) => v.splits[0]!.dues_by_mode.find((d) => d.mode_id === mode_id);
    expect(dueOf(after, 'cash')).toEqual(dueOf(before, 'cash')); // 799.00, still from 600 at 5 %
    expect(dueOf(after, 'jazzcash')).toEqual(dueOf(before, 'jazzcash')); // 716.00
    expect(after.splits[0]!.balance_minor).toBe(before.splits[0]!.balance_minor);
    // the card's own due is now at 4 %: (1 − 600 / 1,323) × 1,310 → 716.00
    expect(dueOf(after, 'card')).toEqual({ mode_id: 'card', due_minor: 71_600, refund_due_minor: 0 });

    const next = await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 71_600, expected_due_minor: 71_600 });
    expect(next.status, JSON.stringify(next.error)).toBe(200);
    expect((next.events.find((e) => e.event_type === 'PaymentAdded')!.payload as { tax_rate_bp?: number }).tax_rate_bp).toBe(400);
    expect(next.result!['balance_minor']).toBe(0);
    const close = await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 131_600 });
    expect(close.status, JSON.stringify(close.error)).toBe(200);
    const inv = close.events.find((e) => e.event_type === 'InvoiceIssued')!.payload as IssuedTaxes;
    expect(inv.taxes.map((x) => [x.payment_class, x.rate_bp, x.mode_ids])).toEqual([
      ['digital', 400, ['card']],
      ['digital', 500, ['card']],
    ]);
    // the 5 % group is the earlier payment's: the net 1,260.00 apportioned by 600 / 1,323 : 716 / 1,310 → 571.38 at 5 %
    // (28.57) and 688.62 at 4 % (27.54); re-priced at 4 % it would be one 4 % row
    expect(inv.taxes.map((x) => [x.rate_bp, x.base_minor, x.tax_minor])).toEqual([
      [400, 68_862, 2_754],
      [500, 57_138, 2_857],
    ]);
    // one mode at two rates: two rows (DB-26 key carries the rate)
    expect(storedTaxes().map((r) => [r.mode_group, r.rate_bp])).toEqual([
      ['card', 400],
      ['card', 500],
    ]);
  });

  it('[05 #65aq] an older payment with no stored rate is priced at the mode’s current rate', async () => {
    const who = await start();
    const t = table7();
    expect((await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 60_000, expected_due_minor: 132_300 })).status).toBe(200);
    hub.deps.db.prepare('UPDATE bill_payments SET tax_rate_bp = NULL').run(); // as a pre-v1.0.41 payment folds
    swapModes((m) => (m.mode_id === 'card' ? { ...m, tax_rate_bp: 400 } : m));
    const v = await view(who, t.seating_id);
    // 600 now read at 4 % (1,310.00): the card due is 1,310 − 600 = 710.00
    expect(v.splits[0]!.dues_by_mode.find((d) => d.mode_id === 'card')).toEqual({ mode_id: 'card', due_minor: 71_000, refund_due_minor: 0 });
  });
});

describe('[05 v1.0.41 DB-26, DB-27] migration 0033 refolds billing', () => {
  const cleanups: Array<() => void | Promise<void>> = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0).reverse()) await c();
  });

  it('[05 #65ap, #65aq] a real boot() over a pre-0033 database (rows summed by class, no payment rate) refolds billing from seq 0: invoice_taxes per mode group and rate, bill_payments.tax_rate_bp from PaymentAdded — equal to the live fold', async () => {
    const who = await start();
    const t = table7();
    const t2 = table7(VX.tables.T5);
    for (const seating_id of [t.seating_id, t2.seating_id]) {
      expect((await pay(who, { bill_ref: { seating_id }, mode_id: 'card', amount_minor: 60_000, expected_due_minor: 132_300 })).status).toBe(200);
    }
    swapModes((m) => (m.mode_id === 'card' ? { ...m, tax_rate_bp: 400 } : m));
    expect((await pay(who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 71_600, expected_due_minor: 71_600 })).status).toBe(200);
    const jazz = await pay(who, { bill_ref: { seating_id: t2.seating_id }, mode_id: 'jazzcash', amount_minor: 71_600, expected_due_minor: 71_600 });
    expect(jazz.status, JSON.stringify(jazz.error)).toBe(200);
    for (const seating_id of [t.seating_id, t2.seating_id]) {
      const close = await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: 131_600 });
      expect(close.status, JSON.stringify(close.error)).toBe(200);
    }
    const TAXES = 'SELECT * FROM invoice_taxes ORDER BY invoice_id, mode_group, rate_bp';
    const PAYMENTS = 'SELECT payment_id, mode_id, tax_rate_bp FROM bill_payments ORDER BY payment_id';
    const liveTaxes = hub.deps.db.prepare(TAXES).all() as Array<{ mode_group: string; rate_bp: number }>;
    const livePayments = hub.deps.db.prepare(PAYMENTS).all();
    expect(liveTaxes.map((r) => [r.mode_group, r.rate_bp]).sort()).toEqual([['card', 400], ['card', 500], ['card', 500], ['jazzcash', 400]].sort());
    expect((livePayments as Array<{ tax_rate_bp: number }>).map((p) => p.tax_rate_bp).sort()).toEqual([400, 400, 500, 500]);
    const lastRecordedAt = hub.deps.db.prepare('SELECT MAX(recorded_at) FROM events').pluck().get() as number;

    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    const file = join(cfg.dataDir, 'hub.sqlite');
    hub.deps.db.prepare('VACUUM INTO ?').run(file);
    const copy = createDb(file); // 10 A3g (lane-10): openDb no longer creates
    undoDeliveryDesign0050(copy); // ⚠️ 12 v1.5 §5: 0050 first
    undoDelivery0049(copy); // ⚠️ 12 v1.3 §5: 0049 first
    undoOrdersDelivery0048(copy); // ⚠️ 12 v1.3 Q-1 (a): 0048 first
    undoCustomers0047(copy); // ⚠️ 13 v1.1 §5: 0047 runs after it (undone first)
    undoInvoiceFloors0046(copy); // 05 v1.0.97 B-1: 0046 runs after it (undone first)
    undoOwnerView0045(copy); // 07 §5.1: 0045 runs after it (undone first)
    undoServedRefunded0044(copy); // ⚠️ 02b v1.0.58 DN-B78: 0044 runs after it (undone first)
    undoInventory0043(copy); // 08d §5.2: 0043 runs after it (undone first)
    undoSaleCost0042(copy); // ⚠️ 08c §5.1 (O-3): 0042 runs after it (undone first)
    undoOrderLinesServedBy0041(copy); // ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): 0041 runs after it (undone first)
    undoConfigApplied0040(copy); // ⚠️ 05 v1.0.57 P1: 0040 runs after it (undone first)
    undoOrdersReadyAt0039(copy); // ⚠️ 05 v1.0.56 L1: 0039 runs after it (undone first)
    undoOrdersHeld0038(copy); // ⚠️ 02b v1.0.38 S6b: 0038 runs after it (undone first)
    undoBillHolds0037(copy); // ⚠️ 05 v1.0.50 S2: 0037 runs after it (undone first; 0036 is a rebuild that re-runs as is)
    undoCardMethods0035(copy); // ⚠️ 05 v1.0.50 S1: 0035 runs after it (undone first)
    undoBillPrintTotal0034(copy); // ⚠️ 05 v1.0.49 QC-5: 0034 runs after it (undone first)
    undoInvoiceTaxes0033(copy);
    copy.prepare('DELETE FROM migration_checksums WHERE version >= 33').run(); // ⚠️ at merge: 0033 (was 0030 on lane A2)
    copy.pragma('user_version = 32');
    expect(copy.prepare('SELECT COUNT(*) FROM invoice_taxes').pluck().get(), 'the old key summed each invoice’s two digital rows into one').toBe(2);
    expect((await runMigrations(copy, { dir: migrations, clock: fixedClock(T) })).applied).toEqual([INVOICE_TAXES_MIGRATION, BILL_PRINT_TOTAL_MIGRATION, CARD_METHODS_MIGRATION, '0036_payment_not_received.sql', BILL_HOLDS_MIGRATION, ORDERS_HELD_MIGRATION, '0039_orders_ready_at.sql', '0040_config_applied.sql', '0041_order_lines_served_by.sql', '0042_sale_cost.sql', '0043_inventory.sql', '0044_order_lines_served_refunded.sql', '0045_owner_view.sql', INVOICE_FLOORS_MIGRATION, '0047_customers.sql', '0048_orders_delivery.sql', '0049_delivery.sql', '0050_delivery_design.sql', '0051_inventory_reach.sql', '0052_inventory_bills.sql', '0053_suppliers.sql', '0054_purchase_orders.sql', '0055_purchase_goods.sql', '0056_petty_joins.sql', '0057_table_qr.sql', '0058_guest_suggestions.sql', '0059_rider_device.sql', '0060_rider_outcomes.sql', '0061_rider_money.sql', '0062_rider_relay_keys.sql', '0063_rider_track.sql', '0064_door_returns.sql', '0065_door_payments_per_trip.sql', '0066_door_photo_due.sql', '0067_order_lines_taken_back.sql']); // ⚠️ 02b v1.0.38 S6b: + 0038; // ⚠️ 05 v1.0.50 S2: + 0037; ⚠️ 05 v1.0.50 S5: + 0036 (a rebuild, re-runs as is); ⚠️ 05 v1.0.50 S1: + 0035; // ⚠️ 05 v1.0.49 QC-5: + 0034 // ⚠️ 05 v1.0.97 B-1 (lane-10 a7c4424e): + 0046
    copy.close();

    const booted = await bootProvisioned({ configPath: cfg.path, wallNow: () => lastRecordedAt + 60_000, monoNow: () => 0, configClient: stubConfigCloud(), cloudClient: offlineCloud(), logStream: quiet() });
    cleanups.push(() => booted.stop());
    expect(booted.deps.db.prepare(TAXES).all()).toEqual(liveTaxes);
    expect(booted.deps.db.prepare(PAYMENTS).all()).toEqual(livePayments);
  });
});

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const quiet = (): Writable => new Writable({ write: (_chunk, _enc, done) => done() });

function writeConfig(): { path: string; dataDir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'pos-0030-'));
  const dataDir = join(dir, 'data');
  const backupDir = join(dir, 'backup');
  mkdirSync(dataDir);
  mkdirSync(backupDir);
  const path = join(dir, 'config.json');
  writeFileSync(
    path,
    JSON.stringify({
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: dataDir,
      backup_dir: backupDir,
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
      advertised_host: '192.168.10.2',
      provisioned: { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'test-branch-api-key' },
    }),
  );
  return { path, dataDir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
