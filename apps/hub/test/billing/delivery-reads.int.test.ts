// ⚠️ 12 v1.3 §11 task 7a — 05 v1.0.98 row BL-0: the pre-gate reads 12 takes from 05 (`billing/delivery-reads.ts`), the
// delivery key label and `WaiveBuyerId { order_id }`. `closeBlockers` is pinned against `CloseSplit` itself: each code
// is read on a key, then the real close of that key's split (paid in full where the rule comes after the balance)
// refuses with the same code (12 S-5, D4-m17). Takeaway keys stand in for delivery keys: the reads are per key, and a
// delivery submit lands in 12 task 7b. Naan = Rs 30.00 under 'tc-food' (16 % cash / 5 % card); Lassi = Rs 250.00 untaxed.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { currentDirectory } from '../../src/auth/guards';
import { openBillOf } from '../../src/billing/commands/ensure-bill';
import { hubBilling } from '../../src/billing/defaults';
import { branchCanCredit, closeBlockers, deliveryChargeLocked, keyCashDue, type CloseBlocker } from '../../src/billing/delivery-reads';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import type { CommandCtx } from '../../src/commands/registry';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { withModeTaxRates } from '../orders/fixtures';
import { openDay, voidsMenu } from '../voids/fixtures';
import { fakeAdapter } from './fiscal/fake-adapter';
import { appendOrder, billingDirectory, buyerSkipAsks, drawerDevice, FX, pendingWeight, post, raiseVoid, signIn, signInOn, STAFF, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
const fake = fakeAdapter({ key: 'FAKE', ordering: 'strict_per_pos_id', credentialNames: ['token'] });
const noCredit = fakeAdapter({ key: 'NOCREDIT', ordering: 'strict_per_pos_id', credentialNames: ['token'], credit: false });

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  registerFiscalAdapter(fake);
  registerFiscalAdapter(noCredit);
});

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

interface DocOptions {
  adapter_key?: 'none' | 'FAKE' | 'NOCREDIT';
  switched_at?: string | null;
  threshold?: number | null;
  /** the drink taxed under a class with no tax profile in the document (its profile never resolves) */
  unresolved_drink?: boolean;
}

/** close-split.int.test's document: PK rule, Rs 1 nearest, cash / card / voucher (no authority code), 'tc-food'. */
function billingDoc(o: DocOptions = {}): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const adapter = o.adapter_key ?? 'none';
  const code = (c: string) => (adapter === 'none' ? [] : [{ adapter_key: adapter, code: c }]);
  const cash = pk.settings.payment_modes[0]!;
  const digital = (mode_id: string, name: string, sort_order: number, codes: Array<{ adapter_key: string; code: string }>) => ({
    mode_id,
    name,
    kind: 'card' as const,
    payment_class: 'digital' as const,
    reference_required: false,
    is_active: true,
    sort_order,
    authority_codes: codes,
  });
  const jurisdiction_id = adapter === 'none' ? pk.jurisdiction.jurisdiction_id : 'TEST-J';
  return {
    ...pk.settings,
    jurisdiction_id,
    payment_modes: [{ ...cash, authority_codes: code('1') }, digital('card', 'Card', 1, code('2')), digital('voucher', 'Voucher', 2, [])],
    service_charge_bp: 0,
    service_charge_on: true,
    service_charge_tax_profile_id: null,
    receipt: { ...pk.settings.receipt, tax_registrations: adapter === 'none' ? [] : [{ code: 'NTN', number: '1234567' }] },
    fiscal: {
      ...pk.settings.fiscal,
      pos_ids: adapter === 'none' ? [] : [{ pos_id: 'POS-1', label: 'Counter' }],
      default_pos_id: adapter === 'none' ? null : 'POS-1',
      switched_at: o.switched_at ?? null,
    },
    jurisdiction: {
      ...pk.jurisdiction,
      jurisdiction_id,
      adapter_key: adapter,
      rules: pk.jurisdiction.rules.map((r) => ({
        ...r,
        rounding_step_minor: 100,
        rounding_mode: 'nearest' as const,
        rounding_applies_to: 'all' as const,
        buyer_id: { threshold_minor: o.threshold ?? null, accepted_types: [{ type: 'CNIC', label: 'CNIC', pattern: '^[0-9]{13}$', strip: '-' }] },
        receipt:
          adapter === 'none'
            ? r.receipt
            : { fiscal_number_label: 'TEST fiscal no.', tax_reg_labels: [{ code: 'NTN', label: 'NTN' }], show_qr: false, qr_url_template: null, buyer_id_on_receipt: true },
      })),
    },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as SnapshotBilling;
}

function menu(billing: SnapshotBilling, o: DocOptions = {}): BranchConfig {
  const m = voidsMenu();
  const missing = { tax_class_id: 'tc-missing', name: 'Missing', rate_bp: 500, is_archived: false, fiscal_category: null };
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }, ...(o.unresolved_drink === true ? [missing] : [])],
    items: m.items.map((i) =>
      i.item_id === FX.piece || i.item_id === FX.naan ? { ...i, tax_class_id: 'tc-food' } : o.unresolved_drink === true && i.item_id === VX.drink ? { ...i, tax_class_id: 'tc-missing' } : i,
    ),
    billing,
  };
}

function reconfigure(o: DocOptions): void {
  const cur = currentConfigEntry()!;
  swapBranchConfig({ ...cur, config: withModeTaxRates({ ...cur.config, billing: billingDoc(o) }) });
}

let cashier: Who;
let manager: Who;
let taker: Who;

async function start(o: DocOptions = {}): Promise<void> {
  hub = await createTestHub();
  await seedDirectory(hub, buyerSkipAsks(await billingDirectory())); // ⚠️ 05 v1.0.114 BD-3: a Cashier role set to ask
  openDay(hub, { menu: menu(billingDoc(o), o), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  manager = signIn(hub, STAFF.manager);
  taker = signIn(hub, STAFF.orderTaker);
}

const db = () => hub.deps.db;
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const keyOf = (order_id: string) => db().prepare('SELECT bill_key FROM orders WHERE order_id = ?').pluck().get(order_id) as string;
const billOf = (order_id: string) => db().prepare('SELECT bill_id FROM bills WHERE table_key = ? ORDER BY opened_at DESC LIMIT 1').pluck().get(keyOf(order_id)) as string | undefined;

let seq = 0;
function takeaway(item_id: string, quantity: number): { order_id: string; line: string; key: string } {
  seq += 1;
  const line = `DR${seq}_L`;
  const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id, quantity }] });
  return { order_id, line, key: keyOf(order_id) };
}

async function view(order_id: string): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

const pay = (order_id: string, amount_minor: number, mode_id = 'cash', split_no = 1) =>
  post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no, mode_id, direction: 'in', amount_minor }).then(ok);

const blockerOf = (key: string, buyer_keys: string[] = []): CloseBlocker | null | undefined =>
  closeBlockers(db(), [key], { device_id: cashier.deviceId, now: hub.clock.branchNow(), buyer_keys }).get(key);

/** The real close of split `split_no` at the total its screen shows, mapped to a blocker (200 → null). */
async function closeAs(order_id: string, split_no = 1): Promise<CloseBlocker | null | string> {
  const v = await view(order_id);
  const s = v.splits.find((x) => x.split_no === split_no);
  const r = await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: s?.totals.as_paid.total_minor ?? 0 });
  if (r.status === 200) return null;
  const e = r.error!;
  if (e.code === 'BILL_CLOSE_BLOCKED') return (e.details as { reason: string }).reason;
  if (e.code === 'BILL_HELD_ELSEWHERE') return 'held_elsewhere';
  return e.code;
}

/** keyCashDue of one key, then the cash that pays it. */
const cashDue = (key: string) => keyCashDue(db(), [key]).get(key)!;

function raiseDiscount(bill_id: string): string {
  const directory = currentDirectory(hub.app);
  return hub.deps.writer.run((tx) => {
    const ctx = {
      tx,
      state: tx.state,
      clock: tx.clock,
      ids: tx.ids,
      actor: { kind: 'device', staffId: manager.staffId, stationId: null, sessionId: manager.sessionId, deviceId: manager.deviceId },
      branch: { tenantId: 'tenant-a', branchId: 'branch-1' },
      directory,
      permission: directory.resolve(manager.staffId, 'take-payment'),
      queuedAt: null,
    } as unknown as CommandCtx;
    const [res] = alerts.raiseMany(ctx, [
      {
        kind: 'discount',
        subject: { stream_type: 'bill', stream_id: bill_id },
        target: { kind: 'answerers' },
        values: { bill_id, kind: 'percent', value: 500, reason_code: 'regular', note_id: null, has_note: false },
        details: { amount: 0 },
        display: { kind_label_key: 'alert.discount.lock', table_code: null, point_code: null, requester_name: null, device_name: null },
        dedupe_key: `discount:${bill_id}`,
        requester_staff_id: manager.staffId,
        request: { approver_role_ids: [] },
      },
    ]);
    tx.append(res!.events);
    return res!.alert_id;
  }).result as unknown as string;
}

describe('[05 v1.0.98 BL-0 (a)] the delivery key label', () => {
  it('a delivery key reads "DELIVERY D12"; on another business day + its date', async () => {
    await start();
    const t = takeaway(FX.naan, 1);
    db().prepare("UPDATE orders SET order_type = 'delivery', token = 12 WHERE order_id = ?").run(t.order_id);
    const day = db().prepare('SELECT business_date FROM orders WHERE order_id = ?').pluck().get(t.order_id) as string;
    expect(openBillOf(db(), { order_id: t.order_id }, day).head).toMatchObject({ key_label: 'DELIVERY D12', order_type: 'delivery', scope: 'key' });
    expect(openBillOf(db(), { order_id: t.order_id }, '2099-01-01').head.key_label).toBe(`DELIVERY D12 ${day}`);
  });
});

describe('[05 v1.0.98 BL-0 (b), (c)] keyCashDue, deliveryChargeLocked', () => {
  it('the cash due pays the key exactly; a part payment lowers it; per-mode dues; nothing billed → 0; 1 statement for many keys, 0 for []', async () => {
    await start();
    const a = takeaway(FX.naan, 2); // 60.00 + 16 % = 69.60 → Rs 70
    const b = takeaway(VX.drink, 2); // 500.00 untaxed
    const due = keyCashDue(db(), [a.key, b.key, 'takeaway:none']);
    expect(due.get(a.key)).toMatchObject({ bill_id: null, cash_due_minor: 7_000 });
    expect(due.get(a.key)!.dues_by_mode.map((d) => d.mode_id)).toEqual(['cash', 'card', 'voucher']);
    expect(due.get(a.key)!.dues_by_mode.find((d) => d.mode_id === 'card')!.due_minor).toBe(6_300); // 60.00 + 5 %
    expect(due.get(b.key)).toMatchObject({ cash_due_minor: 50_000 });
    // ⚠️ 12 v1.6 S-2, S-4 (#8): + total_minor (the inner close's expected total) and open (something unbilled)
    expect(due.get(a.key)).toMatchObject({ open: true, total_minor: 7_000 });
    expect(due.get('takeaway:none')).toEqual({ bill_id: null, cash_due_minor: 0, dues_by_mode: [], total_minor: 0, open: false });

    expect(deliveryChargeLocked(db(), a.key)).toBe(false);
    await pay(a.order_id, 2_000);
    expect(deliveryChargeLocked(db(), a.key)).toBe(true);
    expect(deliveryChargeLocked(db(), b.key)).toBe(false);
    expect(cashDue(a.key)).toMatchObject({ bill_id: billOf(a.order_id), cash_due_minor: 5_000 });
    await pay(a.order_id, 5_000);
    expect(await closeAs(a.order_id)).toBeNull();
    expect(deliveryChargeLocked(db(), a.key)).toBe(true); // billed
    expect(cashDue(a.key)).toMatchObject({ cash_due_minor: 0, dues_by_mode: [] });

    const counter = statementCounter(db());
    keyCashDue(db(), [a.key, b.key]); // warms the pricing cache (≤ 1, as keyBalances)
    counter.reset();
    keyCashDue(db(), [a.key, b.key, 'takeaway:x']);
    expect(counter.count).toBe(1);
    counter.reset();
    deliveryChargeLocked(db(), b.key);
    expect(counter.count).toBe(1);
    counter.reset();
    expect(keyCashDue(db(), []).size).toBe(0);
    expect(closeBlockers(db(), [], { device_id: 'D', now: 0, buyer_keys: [] }).size).toBe(0);
    expect(counter.count).toBe(0);
  });
});

describe('[05 v1.0.98 BL-0 (d), 12 S-5, D4-m17] closeBlockers = CloseSplit refusal (parity)', () => {
  it('a payable key → null and it closes; then nothing unbilled → BILL_NOT_OPEN on both', async () => {
    await start();
    const t = takeaway(FX.naan, 1);
    await pay(t.order_id, cashDue(t.key).cash_due_minor);
    expect(blockerOf(t.key)).toBeNull();
    expect(await closeAs(t.order_id)).toBeNull();
    expect(blockerOf(t.key)).toBe('BILL_NOT_OPEN');
    expect(await closeAs(t.order_id)).toBe('BILL_NOT_OPEN');
  });

  it('a pending void → void_pending', async () => {
    await start();
    const t = takeaway(FX.naan, 2);
    raiseVoid(hub, { requester: taker, order_id: t.order_id, order_item_id: t.line });
    expect(blockerOf(t.key)).toBe('void_pending');
    expect(await closeAs(t.order_id)).toBe('void_pending');
  });

  it('a pending weight → weight_pending', async () => {
    await start();
    const w = pendingWeight(hub, { prefix: 'DW' });
    const key = keyOf(w.order_id);
    expect(blockerOf(key)).toBe('weight_pending');
    expect(await closeAs(w.order_id)).toBe('weight_pending');
  });

  it('a line whose tax profile does not resolve → tax_unresolved', async () => {
    await start({ unresolved_drink: true });
    const t = takeaway(VX.drink, 1);
    expect(blockerOf(t.key)).toBe('tax_unresolved');
    expect(await closeAs(t.order_id)).toBe('tax_unresolved');
  });

  it('an open discount request on the bill → DISCOUNT_PENDING', async () => {
    await start();
    const t = takeaway(VX.drink, 1);
    await pay(t.order_id, 25_000);
    raiseDiscount(billOf(t.order_id)!);
    expect(blockerOf(t.key)).toBe('DISCOUNT_PENDING');
    expect(await closeAs(t.order_id)).toBe('DISCOUNT_PENDING');
  });

  it('net above the threshold → BUYER_ID_REQUIRED, not for a key in buyer_keys; a waived bill passes', async () => {
    await start({ threshold: 10_000 });
    const t = takeaway(VX.drink, 1);
    await pay(t.order_id, 25_000);
    expect(blockerOf(t.key)).toBe('BUYER_ID_REQUIRED');
    expect(blockerOf(t.key, [t.key])).toBeNull();
    expect(await closeAs(t.order_id)).toBe('BUYER_ID_REQUIRED');
    ok(await post(hub, manager, 'waive-buyer-id', 'WaiveBuyerId', { bill_id: billOf(t.order_id)! }));
    expect(blockerOf(t.key)).toBeNull();
    expect(await closeAs(t.order_id)).toBeNull();
  });

  it('an amount plan whose last share fell below 1 → BILL_SPLIT_INVALID', async () => {
    await start();
    const t = takeaway(VX.drink, 4); // 1,000.00
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { order_id: t.order_id }, mode: 'amount', splits: [{ split_no: 1, share_minor: 99_000 }, { split_no: 2, share_minor: 1_000 }] }));
    ok(await post(hub, manager, 'remove-items', 'RemoveItems', { order_id: t.order_id, lines: [{ order_item_id: t.line, units: 1 }] }));
    const s1 = (await view(t.order_id)).splits.find((s) => s.split_no === 1)!;
    await pay(t.order_id, s1.balance_minor);
    expect(blockerOf(t.key)).toBe('BILL_SPLIT_INVALID');
    expect(await closeAs(t.order_id, 1)).toBe('BILL_SPLIT_INVALID');
  });

  it('a live payment in a mode with no code for the fiscal adapter → PAYMENT_MODE_NOT_FISCAL', async () => {
    await start({ adapter_key: 'FAKE', switched_at: new Date(Date.now() + 10 * 365 * 86_400_000).toISOString() });
    const t = takeaway(VX.drink, 1);
    await pay(t.order_id, 25_000, 'voucher');
    expect(blockerOf(t.key)).toBeNull(); // not fiscalized yet
    reconfigure({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z' });
    expect(blockerOf(t.key)).toBe('PAYMENT_MODE_NOT_FISCAL');
    expect(await closeAs(t.order_id)).toBe('PAYMENT_MODE_NOT_FISCAL');
  });

  it('another counter holds the bill → held_elsewhere; the holder itself is not blocked', async () => {
    await start();
    const t = takeaway(VX.drink, 1);
    await pay(t.order_id, 25_000);
    const c2 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
    ok(await post(hub, c2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
    ok(await post(hub, c2, 'take-over-bill', 'TakeOverBill', { bill_id: billOf(t.order_id)! }));
    expect(blockerOf(t.key)).toBe('held_elsewhere');
    expect(closeBlockers(db(), [t.key], { device_id: c2.deviceId, now: hub.clock.branchNow(), buyer_keys: [] }).get(t.key)).toBeNull();
    expect(await closeAs(t.order_id)).toBe('held_elsewhere');
  });

  it('many keys, one statement (pricing cached)', async () => {
    await start();
    const keys = [takeaway(VX.drink, 1).key, takeaway(FX.naan, 2).key, 'takeaway:none'];
    closeBlockers(db(), keys, { device_id: cashier.deviceId, now: hub.clock.branchNow(), buyer_keys: [] });
    const counter = statementCounter(db());
    const out = closeBlockers(db(), keys, { device_id: cashier.deviceId, now: hub.clock.branchNow(), buyer_keys: [] });
    expect(counter.count).toBe(1);
    expect([...out.values()]).toEqual([null, null, 'BILL_NOT_OPEN']);
  });
});

describe('[05 v1.0.98 BL-0 (e)] branchCanCredit', () => {
  it('none → true; an adapter that credits under credit_invoice → canCredit; one that cannot → false; 1 statement', async () => {
    await start();
    expect(branchCanCredit(db())).toBe(true);
    const rule = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined }).jurisdiction.rules[0]!;
    reconfigure({ adapter_key: 'FAKE' });
    expect(branchCanCredit(db())).toBe(rule.credit_support === 'credit_invoice');
    reconfigure({ adapter_key: 'NOCREDIT' });
    expect(branchCanCredit(db())).toBe(false);
    const counter = statementCounter(db());
    branchCanCredit(db());
    expect(counter.count).toBe(1);
  });
});

describe('[05 v1.0.98 BL-0 (f), D6-M1, D7-m1] WaiveBuyerId { order_id }', () => {
  const opened = () => db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'BillOpened'").pluck().get() as number;

  it('a key with no bill: BillOpened before BuyerIdWaived, no hold, no payment; the key then closes without a buyer', async () => {
    await start({ threshold: 10_000 });
    const t = takeaway(VX.drink, 1);
    const r = ok(await post(hub, manager, 'waive-buyer-id', 'WaiveBuyerId', { order_id: t.order_id }));
    expect(r.events.map((e) => e.event_type)).toEqual(['BillOpened', 'BuyerIdWaived']);
    const bill_id = billOf(t.order_id)!;
    expect(r.result).toEqual({ bill_id, changed: true });
    expect(db().prepare('SELECT buyer_waived FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe(1);
    expect(db().prepare('SELECT COUNT(*) FROM bill_holds').pluck().get()).toBe(0);
    expect(db().prepare('SELECT COUNT(*) FROM bill_payments').pluck().get()).toBe(0);
    // a second ask by order_id: the bill exists now, nothing opened again
    expect(ok(await post(hub, manager, 'waive-buyer-id', 'WaiveBuyerId', { order_id: t.order_id })).result).toEqual({ bill_id, changed: false });
    expect(opened()).toBe(1);
    await pay(t.order_id, 25_000);
    expect(blockerOf(t.key)).toBeNull();
    expect(await closeAs(t.order_id)).toBeNull();
  });

  it('a Cashier asks: BillOpened before the request; the manager approves → waived', async () => {
    await start({ threshold: 10_000 });
    const t = takeaway(VX.drink, 1);
    const r = ok(await post(hub, cashier, 'waive-buyer-id', 'WaiveBuyerId', { order_id: t.order_id }));
    expect(r.events[0]!.event_type).toBe('BillOpened');
    expect(r.events.map((e) => e.event_type)).toContain('AlertRaised');
    const alert_id = (r.result as { pending: { alert_id: string } }).pending.alert_id;
    expect(db().prepare('SELECT subject_stream_id FROM alerts WHERE alert_id = ?').pluck().get(alert_id)).toBe(billOf(t.order_id));
  });

  it('not required → nothing written, no bill opened; bill_id and order_id together, or neither → 400', async () => {
    await start({ threshold: 10_000_000 });
    const t = takeaway(VX.drink, 1);
    const r = ok(await post(hub, manager, 'waive-buyer-id', 'WaiveBuyerId', { order_id: t.order_id }));
    expect(r.result).toEqual({ bill_id: null, changed: false, reason: 'not_required' });
    expect(r.events).toEqual([]);
    expect(opened()).toBe(0);
    expect((await post(hub, manager, 'waive-buyer-id', 'WaiveBuyerId', { order_id: t.order_id, bill_id: 'B1' })).status).toBe(400);
    expect((await post(hub, manager, 'waive-buyer-id', 'WaiveBuyerId', {})).status).toBe(400);
    expect((await post(hub, manager, 'waive-buyer-id', 'WaiveBuyerId', { order_id: 'NOPE' })).error!.code).toBe('ORDER_NOT_FOUND');
  });
});
