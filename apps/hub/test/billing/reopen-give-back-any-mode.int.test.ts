// ⚠️ 05 v1.0.103 row D-14 (owner D-14, 2026-12-21, follows D-10; QA R3-08): the give-back of a REOPENED bill whose new
// total is lower than what was paid (AddPayment out, §3.5 (7), DB-2 (4)) goes back by ANY active mode the cashier picks —
// each rated mode's refund due is the split's whole over-paid money (compute), not only the mode(s) that paid. A card
// give-back asks the machine's code (DB-3); the books follow the chosen mode (drawer only for cash). The harness is
// refund-any-mode's (D-10): cash 16 % / card 5 % (code required) / Easypaisa, Rs 1 nearest.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, billingDirectory, drawerDevice, FX, post, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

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

let cashier: Who;
let manager: Who;
let taker: Who;
let seatNo = 0;

async function start(): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, await billingDirectory());
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  taker = signIn(hub, STAFF.orderTaker);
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
const expectedCash = () => one('SELECT expected_cash_minor FROM shifts WHERE staff_id = ? AND state = ?', STAFF.cashier, 'open') as number;


async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}
const takingOut = async (mode_id: string) => (await read<{ takings: Array<{ mode_id: string; out_minor: number | null }> }>(cashier, '/queries/shift')).takings.find((t) => t.mode_id === mode_id)?.out_minor ?? 0;
const xOut = async (mode_name: string) =>
  (await read<{ report: { payments_by_mode: Array<{ mode_name: string; out_minor: number }> } }>(manager, '/queries/x-report')).report.payments_by_mode.find((m) => m.mode_name === mode_name)?.out_minor ?? 0;

/** A takeaway of 1 Karahi + 4 Roti paid in full by `mode_id` (its card / wallet code) and closed, then reopened by the
 *  manager and the 4 Roti removed: the reopened bill now costs less than was paid. */
async function reopenedLower(mode_id: string, reference?: string): Promise<{ bill_id: string; paid: number }> {
  seatNo += 1;
  const p = `G${seatNo}`;
  const { order_id } = appendOrder(hub, {
    order_type: 'takeaway',
    placed_by: STAFF.orderTaker,
    lines: [
      { order_item_id: `${p}_KARAHI`, item_id: KARAHI },
      { order_item_id: `${p}_ROTI`, item_id: ROTI, quantity: 4 },
    ],
  });
  const before = await view({ order_id });
  const paid = before.splits[0]!.dues_by_mode.find((d) => d.mode_id === mode_id)!.due_minor;
  ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id, direction: 'in', amount_minor: paid, expected_due_minor: paid, ...(reference === undefined ? {} : { reference }) }));
  ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: paid }));
  const bill_id = one('SELECT bill_id FROM bill_orders WHERE order_id = ? LIMIT 1', order_id) as string;
  ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'customer_returned_item' }));
  ok(await post(hub, taker, 'remove-items', 'RemoveItems', { order_id, lines: [{ order_item_id: `${p}_ROTI` }] }));
  return { bill_id, paid };
}

interface Split {
  split_no: number;
  state: string;
  balance_minor: number;
  totals: { as_paid: { total_minor: number } };
  dues: { card_refund_due_minor: number; cash_refund_due_minor: number };
  dues_by_mode: Array<{ mode_id: string; due_minor: number; refund_due_minor: number }>;
}
const view = (ref: Record<string, string>) => read<{ splits: Split[] }>(cashier, `/queries/bill?${new URLSearchParams(ref).toString()}`);
const openSplitOf = async (bill_id: string) => (await view({ bill_id })).splits.find((s) => s.state === 'open')!;
const refundOf = (s: Split, mode_id: string) => s.dues_by_mode.find((d) => d.mode_id === mode_id)!.refund_due_minor;
const giveBack = (bill_id: string, mode_id: string, amount_minor: number, reference?: string) =>
  post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id, direction: 'out', amount_minor, expected_due_minor: amount_minor, ...(reference === undefined ? {} : { reference }) });

// ================================================================================================= D-14

describe('[05 v1.0.103 D-14, owner D-14 2026-12-21; QA R3-08] a reopened bill gives the difference back by the mode the cashier picks', () => {
  it('card-paid, reopened lower: every rated mode owes the whole difference back (the per-class fields unchanged); given back IN CASH the drawer pays it, the card is untouched, the bill closes again', async () => {
    await start();
    const { bill_id, paid } = await reopenedLower('card', 'AB12CD');
    const s = await openSplitOf(bill_id);
    const back = -s.balance_minor;
    expect(back).toBeGreaterThan(0);
    // D-14 (1): any rated mode — was cash 0 (it paid nothing), so a card-paid reopened bill showed no give-back
    expect([refundOf(s, 'cash'), refundOf(s, 'card'), refundOf(s, 'ep')]).toEqual([back, back, back]);
    expect(s.dues).toMatchObject({ card_refund_due_minor: back, cash_refund_due_minor: 0 });
    const drawer = expectedCash();
    const r = ok(await giveBack(bill_id, 'cash', back));
    expect(ofType(r, 'PaymentAdded').map((e) => [e.payload['mode_id'], e.payload['payment_class'], e.payload['direction'], e.payload['amount_minor'], e.payload['has_reference']])).toEqual([['cash', 'cash', 'out', back, false]]);
    expect(r.result).toMatchObject({ balance_minor: 0, cash_refund_due_minor: 0, card_refund_due_minor: 0 });
    expect(expectedCash()).toBe(drawer - back);
    // the shift view hides cash before the count (B23): the X report shows it under Cash; the card is not reduced
    expect(await xOut('Cash')).toBe(back);
    expect(await xOut('Card')).toBe(0);
    expect(await takingOut('card')).toBe(0);
    ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: paid - back }));
    expect(one('SELECT state FROM bills WHERE bill_id = ?', bill_id)).toBe('closed');
  });

  it('card-paid, given back BY CARD: the machine code is asked (required, then its pattern); the card out lands on the card, the drawer untouched', async () => {
    await start();
    const { bill_id, paid } = await reopenedLower('card', 'AB12CD');
    const back = refundOf(await openSplitOf(bill_id), 'card');
    const drawer = expectedCash();
    refused(await giveBack(bill_id, 'card', back), 422, 'PAYMENT_REFERENCE_REQUIRED', { mode_id: 'card' });
    refused(await giveBack(bill_id, 'card', back, 'AB1'), 422, 'PAYMENT_REFERENCE_INVALID');
    const r = ok(await giveBack(bill_id, 'card', back, ' zz99yy '));
    const outs = ofType(r, 'PaymentAdded').map((e) => e.payload);
    expect(outs.map((o) => [o['mode_id'], o['direction'], o['amount_minor'], o['has_reference'], o['tax_rate_bp']])).toEqual([['card', 'out', back, true, 500]]);
    expect(one('SELECT reference FROM payment_references WHERE payment_id = ?', outs[0]!['payment_id'])).toBe('ZZ99YY');
    expect(expectedCash()).toBe(drawer);
    expect(await takingOut('card')).toBe(back);
    expect(await xOut('Card')).toBe(back);
    expect(await xOut('Cash')).toBe(0);
    ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: paid - back }));
  });

  it('cash-paid, given back by a wallet the bill was never paid by: its reference is asked; the wallet carries the out at its own rate, the drawer untouched', async () => {
    await start();
    const { bill_id, paid } = await reopenedLower('cash');
    const s = await openSplitOf(bill_id);
    const back = refundOf(s, 'ep');
    expect(back).toBe(-s.balance_minor);
    expect(s.dues.card_refund_due_minor).toBe(0); // per class: unchanged
    const drawer = expectedCash();
    refused(await giveBack(bill_id, 'ep', back), 422, 'PAYMENT_REFERENCE_REQUIRED', { mode_id: 'ep' });
    const r = ok(await giveBack(bill_id, 'ep', back, 'TX-445566'));
    expect(ofType(r, 'PaymentAdded').map((e) => [e.payload['mode_id'], e.payload['payment_class'], e.payload['amount_minor']])).toEqual([['ep', 'digital', back]]);
    expect(r.result).toMatchObject({ balance_minor: 0 });
    expect(expectedCash()).toBe(drawer);
    expect(await takingOut('ep')).toBe(back);
    ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: paid - back }));
  });

  it('more than the difference by any mode → PAYMENT_EXCEEDS_BALANCE; a stale figure → BILL_DUE_CHANGED; nothing written', async () => {
    await start();
    const { bill_id } = await reopenedLower('card', 'AB12CD');
    const back = refundOf(await openSplitOf(bill_id), 'cash');
    const over = await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id: 'cash', direction: 'out', amount_minor: back + 100, expected_due_minor: back });
    expect(over.status).toBe(422);
    expect(over.error).toMatchObject({ code: 'PAYMENT_EXCEEDS_BALANCE' });
    refused(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id: 'cash', direction: 'out', amount_minor: back, expected_due_minor: 0 }), 409, 'BILL_DUE_CHANGED');
    expect((await openSplitOf(bill_id)).balance_minor).toBe(-back);
  });
});
