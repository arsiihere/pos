// ⚠️ 05 v1.0.41 DB-2 (TAX RULE, owner) — tests #65c – #65h, hub half: the rate per payment mode in the bill view
// (`totals_by_mode[]`, `splits[].dues_by_mode[]`), `AddPayment` held to its own mode's due, `409
// PAYMENT_MODE_TAX_NOT_SET` before every money check, and the pro rata invoice of a mixed payment (one tax row per
// (profile, tax, group) with `mode_ids`). Real commands over HTTP through the hub's writer and the real folds.
// Table 7 (karahi 1,200 + naan 30 + naan 30 = 1,260.00 net): cash 16 % → 1,462.00, card 5 % → 1,323.00, JazzCash 4 %
// → 1,310.00 (Rs 1 nearest, all).
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import type { BillView } from '../../src/billing/queries/bill';
import type { CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, post, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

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
function table7(): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_T${seatNo}`;
  openSeating(hub, { table_id: VX.tables.T4, seating_id });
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
