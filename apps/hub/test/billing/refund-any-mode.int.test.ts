// ⚠️ 05 v1.0.103 row D-10 (owner D-10, 2026-12-21; replaces owner ruling R-1 and 05 v1.0.50 S8's "always cash"; QA
// R3-08: a card-paid delivery cancelled after payment was refunded in cash from the drawer, the card total not reduced).
// RecordReturnRefund { return_id, mode_id?, reference? }: the money goes back by ANY active mode the cashier picks; a card
// refund asks for the machine's code (AddPayment's DB-3 rule); the books follow the chosen mode — a cash refund reduces
// the drawer, a card / wallet refund that mode's takings (shift view, X by mode, money flags), never the drawer.
import { renderText, type Doc } from '@pos/domain';
import { rateBpRates, type BranchConfig, type EventDraft, type PosEvent, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { CommandCtx, CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import type { BillView } from '../../src/billing/queries/bill';
import { openDay, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, billingDirectory, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

const PAYE = 'I_PAYE';
const KARAHI = 'I_KARAHI7';
const ROTI = 'I_ROTI';

/** desk-build-returns' T7 config (cash 16 % / card 5 %, Rs 1 nearest) + a card that needs its code, a wallet, an inactive mode. */
function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = { payment_class: 'digital' as const, is_active: true, authority_codes: [] };
  const card = { ...digital, mode_id: 'card', name: 'Card', kind: 'card' as const, reference_required: true, sort_order: 1 };
  const ep = { ...digital, mode_id: 'ep', name: 'Easypaisa', kind: 'static_qr' as const, wallet: 'easypaisa' as const, reference_required: true, sort_order: 2 };
  const old = { ...digital, mode_id: 'old', name: 'Old card', kind: 'card' as const, reference_required: false, sort_order: 3, is_active: false };
  return {
    ...pk.settings,
    payment_modes: [cash, card, ep, old],
    service_charge_bp: 0,
    service_charge_tax_profile_id: null,
    receipt: { ...pk.settings.receipt, invoice_prefix: '' },
    jurisdiction: {
      ...pk.jurisdiction,
      rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest' as const, rounding_applies_to: 'all' as const })),
    },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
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
    items: [...m.items, food(PAYE, 'Paye', 145_000, 30), food(KARAHI, 'Karahi', 320_000, 31), food(ROTI, 'Roti', 26_500, 32)],
    billing: billingDoc(),
  };
}

// ------------------------------------------------------------------------------------------------ harness

let refundStatements = 0;

/** RecordReturnRefund's own statements (the append and 01d's raise excluded), as desk-build-returns counts them. */
function countRefund(): void {
  const def = commandRegistry(hub.app).byPath('record-return-refund') as CommandDef;
  const counter = statementCounter(hub.deps.db);
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    let appendCost = 0;
    const tx = ctx.tx;
    const realAppend = tx.append.bind(tx);
    const counted = (drafts: Parameters<typeof tx.append>[0]) => {
      const before = counter.count;
      try {
        return realAppend(drafts);
      } finally {
        appendCost += counter.count - before;
      }
    };
    const wrapped = new Proxy(tx, { get: (t, k) => (k === 'append' ? counted : Reflect.get(t, k)) });
    const realRaise = alerts.raise;
    alerts.raise = (...args: Parameters<typeof alerts.raise>) => {
      const before = counter.count;
      try {
        return realRaise(...args);
      } finally {
        appendCost += counter.count - before;
      }
    };
    try {
      return original.call(def, { ...ctx, tx: wrapped } as CommandCtx, payload, cmd);
    } finally {
      alerts.raise = realRaise;
      refundStatements = counter.count - appendCost;
    }
  };
}

let cashier: Who;
let manager: Who;
let seatNo = 0;

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  countRefund();
  const device = drawerDevice(hub, 'Counter kiosk');
  cashier = signInOn(hub, STAFF.cashier, device);
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 1_000_000, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
  ok(await post(hub, manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }));
}

const db = () => hub.deps.db;
const one = (sql: string, ...args: unknown[]) => db().prepare(sql).pluck().get(...args);
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const refused = (r: Reply, status: number, code: string, details?: Record<string, unknown>): void => {
  expect(r.status, JSON.stringify(r.error)).toBe(status);
  expect(r.error).toMatchObject({ code, ...(details === undefined ? {} : { details }) });
};
const ofType = (r: Reply, t: string) => r.events.filter((e) => e.event_type === t);

/** T7: 1 Paye, 1 Karahi, 4 Roti on a dine-in seating, paid by the given modes and closed: the sale invoice. */
async function closedT7(payments: Array<[string, number, string?]>): Promise<{ invoice_id: string; bill_id: string; paye: string }> {
  seatNo += 1;
  const seating_id = `SEAT_D10_${seatNo}`;
  const tables = [VX.tables.T7, VX.tables.T8, VX.tables.T5, VX.tables.T6, VX.tables.T12];
  openSeating(hub, { table_id: tables[seatNo % tables.length]!, seating_id });
  const p = `D${seatNo}`;
  appendOrder(hub, {
    order_type: 'dine_in',
    seating_id,
    placed_by: STAFF.orderTaker,
    lines: [
      { order_item_id: `${p}_PAYE`, item_id: PAYE },
      { order_item_id: `${p}_KARAHI`, item_id: KARAHI },
      { order_item_id: `${p}_ROTI`, item_id: ROTI, quantity: 4 },
    ],
  });
  const ref = { seating_id };
  for (const [mode_id, amount_minor, reference] of payments)
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id, direction: 'in', amount_minor, ...(reference === undefined ? {} : { reference }) }));
  const total = payments.reduce((a, [, x]) => a + x, 0);
  const closed = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: total }));
  return { invoice_id: closed.result!['invoice_id'] as string, bill_id: one('SELECT bill_id FROM bills WHERE seating_id = ?', seating_id) as string, paye: `${p}_PAYE` };
}

/** The cashier asks to return 1 Paye, the manager approves with the PIN: the return id. */
async function returnPaye(b: { invoice_id: string; paye: string }): Promise<string> {
  const asked = ok(await post(hub, cashier, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: b.invoice_id, lines: [{ order_item_id: b.paye, units: 1 }], reason_code: 'cold' }));
  ok(await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
  return asked.result!['return_id'] as string;
}

const refund = (payload: Record<string, unknown>) => post(hub, cashier, 'record-return-refund', 'RecordReturnRefund', payload);
const expectedCash = () => one('SELECT expected_cash_minor FROM shifts WHERE staff_id = ? AND state = ?', STAFF.cashier, 'open') as number;
const refunded = (return_id: string) => one('SELECT refunded_at FROM bill_returns WHERE return_id = ?', return_id) !== null;

async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
const takingOut = async (mode_id: string) => (await read<{ takings: Array<{ mode_id: string; out_minor: number | null }> }>(cashier, '/queries/shift')).takings.find((t) => t.mode_id === mode_id)?.out_minor ?? 0;
const xOut = async (mode_name: string) =>
  (await read<{ report: { payments_by_mode: Array<{ mode_name: string; out_minor: number }> } }>(manager, '/queries/x-report')).report.payments_by_mode.find((m) => m.mode_name === mode_name)?.out_minor ?? 0;
const refundFlags = async () => (await read<Array<{ flag: string; amount_minor: number | null; detail: unknown }>>(manager, '/queries/money-flags')).filter((f) => f.flag === 'refund');

// ================================================================================================= D-10

describe('[05 v1.0.103 D-10, owner D-10 2026-12-21; QA R3-08] a return goes back by the mode the cashier picks', () => {
  it('card-paid Rs 5,996, refunded BY CARD: the machine code is asked (required, then its pattern); the card out lands on the card mode, the drawer untouched; shift, X and money flags show it under Card', async () => {
    await start();
    const b = await closedT7([['card', 599_600, 'AB12CD']]);
    const return_id = await returnPaye(b);
    const drawer = expectedCash();
    // the code is asked like a card payment's (DB-3): none → REQUIRED; a bad one → INVALID; nothing written
    refused(await refund({ return_id, mode_id: 'card' }), 422, 'PAYMENT_REFERENCE_REQUIRED', { mode_id: 'card' });
    refused(await refund({ return_id, mode_id: 'card', reference: '   ' }), 422, 'PAYMENT_REFERENCE_REQUIRED', { mode_id: 'card' });
    refused(await refund({ return_id, mode_id: 'card', reference: 'AB1' }), 422, 'PAYMENT_REFERENCE_INVALID');
    expect(refunded(return_id)).toBe(false);

    const r = ok(await refund({ return_id, mode_id: 'card', reference: ' zz99yy ' }));
    expect(refundStatements, 'D-10 (4): ≤ 5, + 1 for the reference row').toBeLessThanOrEqual(6);
    const outs = ofType(r, 'PaymentAdded').map((e) => e.payload);
    expect(outs.map((o) => [o['mode_id'], o['payment_class'], o['direction'], o['has_reference'], o['return_id']])).toEqual([['card', 'digital', 'out', true, return_id]]);
    expect(outs[0]!['amount_minor']).toBe(152_300);
    expect(outs[0]!['tax_rate_bp'], 'DB-34: the card in\'s own rate').toBe(500);
    // H1-20: the code is in the hub-only payment_references, never in the event or the reply
    expect(one('SELECT reference FROM payment_references WHERE payment_id = ?', outs[0]!['payment_id'])).toBe('ZZ99YY');
    expect(JSON.stringify(r.events)).not.toContain('ZZ99YY');
    expect(JSON.stringify(r.result)).not.toContain('ZZ99YY');
    expect(r.result).toMatchObject({ return_id, payments: [{ mode_id: 'card', amount_minor: 152_300 }] });
    // the books follow the card: the drawer is untouched; the card takings, X and flags show the refund under Card
    expect(expectedCash()).toBe(drawer);
    expect(await takingOut('card')).toBe(152_300);
    expect(await takingOut('cash')).toBe(0);
    expect(await xOut('Card')).toBe(152_300);
    expect(await xOut('Cash')).toBe(0);
    expect(await refundFlags()).toEqual([expect.objectContaining({ amount_minor: 152_300, detail: 'card' })]);
    expect(refunded(return_id)).toBe(true);
    refused(await refund({ return_id, mode_id: 'card', reference: 'ZZ99YY' }), 409, 'RETURN_REFUNDED', { return_id });
  });

  it('card-paid, refunded IN CASH (the customer asks for cash): the drawer gives it; the card takings are not reduced', async () => {
    await start();
    const b = await closedT7([['card', 599_600, 'AB12CD']]);
    const return_id = await returnPaye(b);
    const drawer = expectedCash();
    const r = ok(await refund({ return_id, mode_id: 'cash' }));
    expect(refundStatements).toBeLessThanOrEqual(5);
    expect(ofType(r, 'PaymentAdded').map((e) => [e.payload['mode_id'], e.payload['payment_class'], e.payload['has_reference']])).toEqual([['cash', 'cash', false]]);
    expect(expectedCash()).toBe(drawer - 152_300);
    expect(await takingOut('card')).toBe(0);
    expect(await xOut('Cash')).toBe(152_300);
    expect(await xOut('Card')).toBe(0);
    expect(await refundFlags()).toEqual([expect.objectContaining({ amount_minor: 152_300, detail: 'cash' })]);
  });

  it('cash-paid, refunded by ANOTHER active mode (a wallet): its transaction id is asked; the wallet takings carry the out, the drawer is untouched', async () => {
    await start();
    const b = await closedT7([['cash', 662_400]]);
    const return_id = await returnPaye(b);
    const drawer = expectedCash();
    refused(await refund({ return_id, mode_id: 'ep' }), 422, 'PAYMENT_REFERENCE_REQUIRED', { mode_id: 'ep' });
    const r = ok(await refund({ return_id, mode_id: 'ep', reference: 'TX-778899' }));
    const outs = ofType(r, 'PaymentAdded').map((e) => e.payload);
    expect(outs.map((o) => [o['mode_id'], o['payment_class'], o['direction'], o['has_reference']])).toEqual([['ep', 'digital', 'out', true]]);
    expect(outs[0]!['amount_minor']).toBe(168_200);
    expect(outs[0]!['verify_state'], 'an out is never To verify (DB-4 is an in\'s)').toBeUndefined();
    expect(expectedCash()).toBe(drawer);
    expect(await takingOut('ep')).toBe(168_200);
    expect(await takingOut('cash')).toBe(0);
  });

  it('an unknown or inactive mode → 404 PAYMENT_MODE_NOT_FOUND, nothing written; no mode_id → cash from the drawer, as before (an older client)', async () => {
    await start();
    const b = await closedT7([['card', 599_600, 'AB12CD']]);
    const return_id = await returnPaye(b);
    refused(await refund({ return_id, mode_id: 'nope' }), 404, 'PAYMENT_MODE_NOT_FOUND', { mode_id: 'nope' });
    refused(await refund({ return_id, mode_id: 'old' }), 404, 'PAYMENT_MODE_NOT_FOUND', { mode_id: 'old' });
    refused(await refund({ return_id, mode_id: 'cash', reference: 'x'.repeat(61) }), 400, 'VALIDATION_FAILED');
    expect(refunded(return_id)).toBe(false);
    const drawer = expectedCash();
    const r = ok(await refund({ return_id }));
    expect(ofType(r, 'PaymentAdded').map((e) => e.payload['mode_id'])).toEqual(['cash']);
    expect(expectedCash()).toBe(drawer - 152_300);
  });
});

// ================================================================================================= D-10b

const PRINTER = 'PR_COUNTER';
/** The counter's printer and its bill route (the give-back prints the credit note there, QA15-19). */
function withPrinter(): void {
  const branch_id = hub.deps.config.provisioned!.branch_id;
  const drafts: Array<Pick<EventDraft, 'stream_type' | 'stream_id' | 'event_type'> & { payload: unknown }> = [
    { stream_type: 'hub', stream_id: branch_id, event_type: 'PrinterSaved', payload: { printer_id: PRINTER, name: 'Counter', connection: 'lan', address: '192.168.1.20:9100', paper_width_mm: 80, archived: false } },
    { stream_type: 'hub', stream_id: branch_id, event_type: 'BillRouteSet', payload: { scope: 'device', ref_id: cashier.deviceId, printer_id: PRINTER } },
  ];
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  hub.deps.writer.run((tx) => tx.append(drafts.map((d) => ({ ...d, schema_version: 1, payload: d.payload as PosEvent['payload'], occurred_at: now, actor_id: STAFF.manager, device_id: 'D_FIXTURE' }))));
}
const billView = (bill_id: string) => read<BillView>(cashier, `/queries/bill?seating_id=${one('SELECT seating_id FROM bills WHERE bill_id = ?', bill_id) as string}`);
const creditTexts = (credit_invoice_id: string): string[] =>
  (db().prepare(`SELECT p.payload FROM bill_print_jobs b JOIN print_jobs p ON p.job_id = b.job_id WHERE b.doc_kind = 'credit' AND b.ref_id = ? ORDER BY p.rowid`).pluck().all(credit_invoice_id) as string[]).map((x) => {
    const d = (JSON.parse(x) as { doc: Doc }).doc;
    return renderText(d, d.width_cols ?? 48);
  });

describe('[05 v1.0.103 D-10b, owner correction 2026-12-21; QA R3-08 leftover (b)] how the refund went back: on the bill view, never the code on paper', () => {
  it('a card refund with its code: returns[].refunded_by names Card, the amount and (full view) the code; the credit note and its reprint print "Refunded - Card  Rs 1,523", never the code', async () => {
    await start();
    withPrinter();
    const b = await closedT7([['card', 599_600, 'AB12CD']]);
    const return_id = await returnPaye(b);
    const before = (await billView(b.bill_id)).returns[0]!;
    expect(before.refunded).toBe(false);
    expect(before).not.toHaveProperty('refunded_by');
    ok(await refund({ return_id, mode_id: 'card', reference: 'ZZ99YY' }));
    const after = (await billView(b.bill_id)).returns[0]!;
    expect(after.refunded_by).toEqual([{ mode_id: 'card', mode_name: 'Card', amount_minor: 152_300, reference: 'ZZ99YY' }]);
    // the paper: the give-back's credit note, then a Reprint — the mode and amount, never the approval code
    ok(await post(hub, cashier, 'print-bill-document', 'PrintBillDocument', { doc: 'credit_note', ref_id: after.credit_invoice_id }));
    const texts = creditTexts(after.credit_invoice_id);
    expect(texts).toHaveLength(2);
    for (const text of texts) {
      expect(text).toMatch(/Refunded - Card\s+Rs 1,523/);
      expect(text).not.toContain('ZZ99YY');
      expect(text).not.toContain('AB12CD');
      expect(text).not.toContain('Given back in cash');
    }
  });

  it('a card-paid bill refunded in cash: refunded_by names the cash mode (no code); the paper "Refunded - Cash"', async () => {
    await start();
    withPrinter();
    const b = await closedT7([['card', 599_600, 'AB12CD']]);
    const return_id = await returnPaye(b);
    ok(await refund({ return_id, mode_id: 'cash' }));
    const r = (await billView(b.bill_id)).returns[0]!;
    const cashName = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined }).settings.payment_modes[0]!.name;
    expect(r.refunded_by).toEqual([{ mode_id: 'cash', mode_name: cashName, amount_minor: 152_300, reference: null }]);
    expect(creditTexts(r.credit_invoice_id)[0]).toMatch(new RegExp(`Refunded - ${cashName}\\s+Rs 1,523`));
  });
});

// ================================================================================================= R3-28

type CardRow = { mode_id: string; pos_total_minor: number; typed_total_minor: number | null; difference_minor: number | null; flagged: boolean; pos_sales_minor?: number; pos_refunds_minor?: number; typed_sales_minor?: number | null; typed_refunds_minor?: number | null };
const cardRow = async (): Promise<CardRow | undefined> => (await read<CardRow[]>(manager, '/queries/card-settlement')).find((c) => c.mode_id === 'card');
const settle = (payload: Record<string, unknown>) => post(hub, manager, 'record-card-settlement', 'RecordCardSettlement', payload);

describe('[12 v1.6 R3-28 note, owner ruling 2026-12-21 21:20; amends 05 DB-5 / DB-28 / S1] the card check: Card sales (slip) and Card refunds (slip), two positive amounts matched each', () => {
  it("QA's DR-0003: card refunds only (POS −Rs 1,682): the read splits sales 0 / refunds 1,682; sales 0 + refunds 1,682 typed match with no reason, the row reads typed −1,682, difference 0", async () => {
    await start();
    const b = await closedT7([['cash', 662_400]]);
    ok(await refund({ return_id: await returnPaye(b), mode_id: 'card', reference: 'AB1234' }));
    expect(await cardRow()).toMatchObject({ pos_total_minor: -168_200, pos_sales_minor: 0, pos_refunds_minor: 168_200, typed_total_minor: null, typed_sales_minor: null, typed_refunds_minor: null });
    const r = ok(await settle({ mode_id: 'card', typed_total_minor: 0, typed_refunds_minor: 168_200 }));
    expect(ofType(r, 'CardMethodSettlementRecorded').map((e) => e.payload)).toEqual([
      expect.objectContaining({ pos_total_minor: -168_200, typed_total_minor: 0, typed_refunds_minor: 168_200, difference_minor: 0, note_id: null }),
    ]);
    expect(r.result).toMatchObject({ pos_total_minor: -168_200, typed_total_minor: -168_200, difference_minor: 0, flagged: false });
    expect(await cardRow()).toMatchObject({ pos_total_minor: -168_200, typed_total_minor: -168_200, difference_minor: 0, flagged: false, pos_sales_minor: 0, pos_refunds_minor: 168_200, typed_sales_minor: 0, typed_refunds_minor: 168_200 });
    // the X's card_methods row carries the slip's net total (no false difference)
    const x = await read<{ report: { card_methods: Array<{ mode_id: string; typed_total_minor: number | null; difference_minor: number | null }> } }>(manager, '/queries/x-report');
    expect(x.report.card_methods.find((c) => c.mode_id === 'card')).toMatchObject({ typed_total_minor: -168_200, difference_minor: 0 });
  });

  it('a line that differs needs a reason (even when the net would match); with it the difference is the net and the row is flagged', async () => {
    await start();
    const b = await closedT7([['cash', 662_400]]);
    ok(await refund({ return_id: await returnPaye(b), mode_id: 'card', reference: 'AB1234' }));
    refused(await settle({ mode_id: 'card', typed_total_minor: 0, typed_refunds_minor: 160_000 }), 400, 'VALIDATION_FAILED');
    refused(await settle({ mode_id: 'card', typed_total_minor: 10_000, typed_refunds_minor: 178_200 }), 400, 'VALIDATION_FAILED');
    ok(await settle({ mode_id: 'card', typed_total_minor: 0, typed_refunds_minor: 160_000, note: 'slip short' }));
    expect(await cardRow()).toMatchObject({ typed_total_minor: -160_000, difference_minor: 8_200, flagged: true, typed_sales_minor: 0, typed_refunds_minor: 160_000 });
  });

  it('card sales and a card refund on one day: each line is matched (sales 5,996 / refunds 1,523); an older client (no refunds field) still types the net total', async () => {
    await start();
    const b = await closedT7([['card', 599_600, 'AB12CD']]);
    ok(await refund({ return_id: await returnPaye(b), mode_id: 'card', reference: 'CD5678' }));
    expect(await cardRow()).toMatchObject({ pos_total_minor: 447_300, pos_sales_minor: 599_600, pos_refunds_minor: 152_300 });
    ok(await settle({ mode_id: 'card', typed_total_minor: 599_600, typed_refunds_minor: 152_300 }));
    expect(await cardRow()).toMatchObject({ typed_total_minor: 447_300, difference_minor: 0, flagged: false, typed_sales_minor: 599_600, typed_refunds_minor: 152_300 });
    // an older client's one slip total: as before (refunds 0, the total is the sales line)
    const old = ok(await settle({ mode_id: 'card', typed_total_minor: 447_300 }));
    expect(ofType(old, 'CardMethodSettlementRecorded')[0]!.payload).not.toHaveProperty('typed_refunds_minor');
    expect(await cardRow()).toMatchObject({ typed_total_minor: 447_300, difference_minor: 0, typed_sales_minor: 447_300, typed_refunds_minor: 0 });
  });
});

// ⚠️ 12 v1.6 (QA 23:44 on 695a1f9cc, owner R3-25 minor): a shift row with money in and refunds out read "2 payments";
// the takings row gains the optional `out_count` (live payments out), in the same takings statement (+0), sent only when
// > 0 and the row's amounts are shown (B23 / R-51: a cash row before the count shows only payments_count)
describe('[12 v1.6 R3-25 minor note] the shift takings row counts its refunds: optional out_count, +0 statements', () => {
  type Row = { mode_id: string; payments_count: number; out_count?: number };
  const takings = async (qs = '') => (await read<{ shift_id: string; takings: Row[] }>(cashier, `/queries/shift${qs}`));
  const rowOf = (v: { takings: Row[] }, mode_id: string) => v.takings.find((t) => t.mode_id === mode_id)!;

  it('card in + card refund out: the card row reads payments_count 2, out_count 1 (shown at once, digital); an in-only row carries no out_count', async () => {
    await start();
    const b = await closedT7([['card', 599_600, 'AB12CD']]);
    const before = await takings();
    expect(rowOf(before, 'card')).not.toHaveProperty('out_count');
    ok(await refund({ return_id: await returnPaye(b), mode_id: 'card', reference: 'CD5678' }));
    const after = await takings();
    expect(rowOf(after, 'card')).toMatchObject({ payments_count: 2, out_count: 1 });
  });

  it("QA's cash row (1 in, 1 refund out): blind before the count (no out_count); after the count payments_count 2, out_count 1", async () => {
    await start();
    const b = await closedT7([['cash', 662_400]]);
    ok(await refund({ return_id: await returnPaye(b), mode_id: 'cash' }));
    const open = await takings();
    expect(rowOf(open, 'cash')).toMatchObject({ payments_count: 2 });
    expect(rowOf(open, 'cash')).not.toHaveProperty('out_count');
    ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id: open.shift_id, counted_minor: expectedCash() }));
    const counted = await takings(`?shift_id=${open.shift_id}`);
    expect(rowOf(counted, 'cash')).toMatchObject({ payments_count: 2, out_count: 1 });
  });
});
