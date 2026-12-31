// 12r v0.12 §3.1a SW-5 (12-Q72): with the rider app off, a wallet payment that is no door payment is answered as on `main`: "Not
// received" before the count, "Matched" after the close takes it off the closed shift's figure. 05 v1.0.57 P8 says a closed shift
// never changes: an old fault of `main`, not repaired by 12r (docs/plans/12r-off-list.md). A door payment: verify-door.int.test.ts.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = { payment_class: 'digital' as const, reference_required: true, is_active: true, authority_codes: [], qr_image: null, tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [
      { ...cash, qr_image: null, tax_rate_bp: 1_600 },
      { ...digital, mode_id: 'card', name: 'Card', kind: 'card', sort_order: 1 },
      { ...digital, mode_id: 'ep', name: 'Easypaisa', kind: 'static_qr', wallet: 'easypaisa', sort_order: 3 },
      { ...digital, mode_id: 'jc', name: 'JazzCash', kind: 'static_qr', wallet: 'jazzcash', sort_order: 2 },
    ],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest', rounding_applies_to: 'all', buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as unknown as SnapshotBilling;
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

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}

async function drawer(staffId: string, name: string): Promise<{ who: Who; shift_id: string }> {
  const who = signInOn(hub, staffId, drawerDevice(hub, name));
  const r = ok(await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  return { who, shift_id: r.result!['shift_id'] as string };
}

let seatNo = 0;
/** Four karahis on a table: 5,040.00 by a digital mode. */
function fourKarahi(table_id: string = VX.tables.T4): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_QA1_${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ1_${seatNo}`, item_id: FX.piece, quantity: 4 }] });
  return { seating_id };
}

const DIGITAL_TOTAL = 504_000;
const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const verify = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'verify-payment', 'VerifyPayment', payload);
const db = () => hub.deps.db;

describe('[12r SW-5] an ordinary wallet payment answered after the shift closed: as on main', () => {
  it('Not received, shift counted and closed, then Matched: the figure is 0 again, no after-close line', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Counter 1');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const paid = ok(await pay(a.who, { bill_ref: { seating_id: t.seating_id }, mode_id: 'ep', amount_minor: DIGITAL_TOTAL, reference: 'TXDEMO01' }));
    const payment_id = paid.result!['payment_id'] as string;
    const bill_id = db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;
    ok(await post(hub, a.who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
    ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'not_in_account' }));
    hub.clock.advance(60_000);
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    const figures = async () => {
      const v = await read<{ not_received_minor: number; after_close: Array<{ amount_minor: number }> }>(m, `/queries/shift?shift_id=${a.shift_id}`);
      return [v.not_received_minor, v.after_close.map((x) => x.amount_minor)];
    };
    expect(await figures()).toEqual([DIGITAL_TOTAL, []]);
    hub.clock.advance(60_000);
    ok(await verify(m, { payment_id, outcome: 'verified' }));
    expect(await figures()).toEqual([0, []]);
  });
});
