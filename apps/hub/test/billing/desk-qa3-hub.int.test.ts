// 05 v1.0.50 (lead 2026-11-30 DESK QA round 3, docs/reviews/05-desk-qa3.md): the hub rows that stand after the owner's
// card-machine removal (QD-4, QD-7, QD-12, QD-13), each replaying QA's steps (owner rule: every regression test failed before its fix). The
// same set-up as desk-qa2-hub (the PK document: cash 16 %, card / Easypaisa / JazzCash 5 %; four karahis = 5,040.00 by a
// digital mode, 5,568.00 cash; Counter 1 = the Cashier's drawer, Counter 2 = the Manager's drawer, the Manager's phone).
import { BillRouteSet, type BranchConfig, PrinterSaved, rateBpRates, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { hubBilling } from '../../src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, toStage, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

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
    service_charge_bp: 500, // ⚠️ 05 v1.0.50 S7: one rate (the setting off); S1: no card machines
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

let c1: Who;
let c2: Who;
let mgrPhone: Who;

/** Counter 1: the Cashier's drawer; Counter 2: the Manager's drawer; the Manager's phone (no shift) for answers. */
async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc()), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  c1 = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  ok(await post(hub, c1, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  c2 = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Counter 2'));
  ok(await post(hub, c2, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  mgrPhone = signIn(hub, STAFF.manager);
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

let seatNo = 0;
/** Four karahis on a table: 5,040.00 by a digital mode, 5,568.00 cash. */
function fourKarahi(table_id: string): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_QA3_${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ3_${seatNo}`, item_id: FX.piece, quantity: 4 }] });
  return { seating_id };
}

const DIGITAL_TOTAL = 504_000;
const CASH_TOTAL = 556_800;
const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const db = () => hub.deps.db;

/** 03c's printer and the P-1 default bill route, by their real events (desk-qa2-hub's helper). */
function defaultPrinter(): void {
  hub.clock.advance(1_000);
  const at = hub.clock.branchNow();
  const branch = hub.deps.config.provisioned!.branch_id;
  const env = { stream_type: 'hub' as const, stream_id: branch, occurred_at: at, actor_id: STAFF.manager, device_id: 'D_FIXTURE' };
  hub.deps.writer.run((tx) =>
    tx.append([
      { ...env, event_type: PrinterSaved.eventType, schema_version: PrinterSaved.version, payload: PrinterSaved.payload.parse({ printer_id: 'P_BILL', name: 'Bill printer', connection: 'lan', address: '192.168.1.40:9100', paper_width_mm: 80, archived: false }) },
      { ...env, event_type: BillRouteSet.eventType, schema_version: BillRouteSet.version, payload: BillRouteSet.payload.parse({ scope: 'default', ref_id: '', printer_id: 'P_BILL' }) },
    ]),
  );
}

// ================================================================================================= QD-12 regressions

type Entry = { action: string; device_id: string; device_name: string | null; actor_staff_id: string | null; approver_staff_id: string | null; reason: string | null; amount_minor: number | null; bill_identifier: string | null; detail_json: string; subject_type: string };
const auditLog = async (from: number) => {
  hub.clock.advance(1_000);
  return (await read<{ entries: Entry[] }>(mgrPhone, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`)).entries;
};


describe('[05 v1.0.50 QD-12, F17, R2-13] the trail names the REQUESTING device for voids too', () => {
  it('[05 v1.0.50 QD-12, F17, R2-13] "void on T12 asked by Sana on Counter 1, approved on Imran\'s phone → the item_voided row says Counter 1"', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    seatNo += 1;
    const seating_id = `SEAT_QA3_V${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T12, seating_id });
    const line = `KQ3_V${seatNo}`;
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.piece, quantity: 4 }] });
    toStage(hub, order_id, [line], 'cooking'); // a line the kitchen is making asks a manager
    const asked = ok(await post(hub, c1, 'void-items', 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: line, units: 1, disposition: 'wastage' }] }));
    const alert_id = ((asked.result as { pending?: Array<{ alert_id: string }> }).pending ?? [])[0]?.alert_id ?? db().prepare(`SELECT alert_id FROM alerts WHERE kind = 'void_approval'`).pluck().get() as string;
    ok(await answer(hub, mgrPhone, alert_id, 'approve'));
    const row = (await auditLog(from)).find((e) => e.action === 'item_voided')!;
    expect(row.approver_staff_id).toBe(STAFF.manager);
    expect([row.device_id, row.device_name]).toEqual([c1.deviceId, 'Counter 1']);
  });
});

// ⚠️ 05 v1.0.54 QA5-9 (R5-9): QA's day close said "Void requests ✓ None waiting" while the T12 void waited — the X
// view the check reads now lists every waiting void and money request, before Close is tried.
describe('[05 v1.0.54 QA5-9 R5-9] the day-close check sees the waiting T12 void', () => {
  it('a void waiting on T12 → x-report `waiting` lists it (kind void_approval, its table / item); answered → gone', async () => {
    await start();
    seatNo += 1;
    const seating_id = `SEAT_QA5_V${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T12, seating_id });
    const line = `KQ5_V${seatNo}`;
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.piece, quantity: 4 }] });
    toStage(hub, order_id, [line], 'cooking');
    ok(await post(hub, c1, 'void-items', 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: line, units: 1, disposition: 'wastage' }] }));
    const xr = async () => {
      const res = await hub.app.inject({ method: 'GET', url: '/queries/x-report', headers: { authorization: `Bearer ${mgrPhone.token}`, 'x-session-token': mgrPhone.sessionToken } });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as { data: { waiting: Array<{ alert_id: string; kind: string }> } }).data;
    };
    const waiting = (await xr()).waiting.filter((w) => w.kind === 'void_approval');
    expect(waiting).toHaveLength(1);
    ok(await answer(hub, mgrPhone, waiting[0]!.alert_id, 'approve'));
    expect((await xr()).waiting.filter((w) => w.kind === 'void_approval')).toEqual([]);
  });
});

// ================================================================================================= QD-4 / R3-Q2

describe('[05 v1.0.50 QD-4, R3-4] the petty limit counts the shift total of cash out without approval', () => {
  const petty = (payload: Record<string, unknown>) => post(hub, c1, 'record-petty-cash', 'RecordPettyCash', payload);
  it('[05 v1.0.50 QD-4, R3-4] "limit 5,000: Supplies 5,000 then Rickshaw 5,000" → the first is taken, the second asks a manager; every recorded entry is a trail row (kind, amount, who, device)', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const first = ok(await petty({ kind: 'out', amount_minor: 500_000, category_id: 'supplies' }));
    expect(first.result!['pending']).toBeUndefined();
    const second = ok(await petty({ kind: 'out', amount_minor: 500_000, category_id: 'transport', paid_to: 'Rickshaw' }));
    expect(second.result!['pending']).toMatchObject({ alert_id: expect.any(String) });
    expect(second.events.map((e) => e.event_type)).not.toContain('PettyCashOut');
    // cash in does not lift the limit; after the approved one, a small out still asks (5,000 already out unapproved)
    ok(await petty({ kind: 'in', amount_minor: 100_000, category_id: 'other' }));
    ok(await answer(hub, mgrPhone, (second.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    const small = ok(await petty({ kind: 'out', amount_minor: 1_000, category_id: 'supplies' }));
    expect(small.result!['pending']).toMatchObject({ alert_id: expect.any(String) });

    const rows = (await auditLog(from)).filter((e) => e.action === 'petty_cash');
    const facts = rows.map((e) => ({ kind: (JSON.parse(e.detail_json) as { kind: string }).kind, amount: e.amount_minor, who: e.actor_staff_id, device: e.device_name }));
    expect(facts.sort((a, b) => `${a.kind}${a.amount}`.localeCompare(`${b.kind}${b.amount}`))).toEqual([
      { kind: 'in', amount: 100_000, who: STAFF.cashier, device: 'Counter 1' },
      { kind: 'out', amount: 500_000, who: STAFF.cashier, device: 'Counter 1' },
      { kind: 'out', amount: 500_000, who: STAFF.cashier, device: 'Counter 1' }, // the approved one: asked on Counter 1
    ]);
    // ⚠️ 05 v1.0.81 QA21-31: each row names its category (the trail's reason was blank)
    expect(rows.map((e) => (e as { category_name?: string | null }).category_name).sort()).toEqual(['Other', 'Supplies', 'Transport']);
  });
});

// ================================================================================================= QD-7 / R3-7

describe('[05 v1.0.50 QD-7, R3-7] the credit note prints after every return refund', () => {
  it('[05 v1.0.50 QD-7, R3-7] "record the give-back for Family 2 → print the credit note": the bill view return and the refund result carry credit_invoice_id; PrintBillDocument credit_note with it → printed, one credit_note job (the printed ref CN-… is not an id: 404, what the desk sent)', async () => {
    await start();
    defaultPrinter();
    const t = fourKarahi(VX.tables.T4);
    const line = `KQ3_${seatNo}`;
    const paid = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
    const bill_id = paid.result!['bill_id'] as string;
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL }));
    const invoice_id = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id) as string;
    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: line, units: 1 }], reason_code: 'cold' }));
    ok(await answer(hub, mgrPhone, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    const return_id = asked.result!['return_id'] as string;
    const refunded = ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id }));
    type Ret = { return_id: string; credit_invoice_ref: string; credit_invoice_id: string };
    const ret = (await read<{ returns: Ret[] }>(c1, `/queries/bill?bill_id=${bill_id}`)).returns.find((r) => r.return_id === return_id)!;
    const credit = db().prepare(`SELECT invoice_id, invoice_ref FROM invoices WHERE bill_id = ? AND series = 'credit'`).get(bill_id) as { invoice_id: string; invoice_ref: string };
    expect(ret).toMatchObject({ credit_invoice_id: credit.invoice_id, credit_invoice_ref: credit.invoice_ref });
    expect(refunded.result!['credit_invoice_id']).toBe(credit.invoice_id);
    // the desk sent the printed ref: not an invoice id
    expect((await post(hub, c1, 'print-bill-document', 'PrintBillDocument', { doc: 'credit_note', ref_id: ret.credit_invoice_ref })).status).toBe(404);
    const printed = ok(await post(hub, c1, 'print-bill-document', 'PrintBillDocument', { doc: 'credit_note', ref_id: ret.credit_invoice_id }));
    expect(printed.result).toMatchObject({ printed: true, job_id: expect.any(String) });
    expect(db().prepare(`SELECT doc_kind FROM bill_print_jobs WHERE job_id = ?`).pluck().get(printed.result!['job_id'])).toBe('credit'); // §6.22 DOC_KIND: credit_note → 'credit'
  });
});

// ================================================================================================= QD-12 F24 (the close half)

describe('[05 v1.0.50 QD-12, F24, R2-24] a paid table\'s Running late closes with the bill', () => {
  it('[05 v1.0.50 QD-12, F24, R2-24] "T12 Running late open, T12 paid at 10:27": the close of the last split closes the slip_warning (obsolete, bill_closed); a takeaway\'s stays open', async () => {
    await start();
    seatNo += 1;
    const seating_id = `SEAT_QA3_L${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T12, seating_id });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ3_L${seatNo}`, item_id: FX.piece, quantity: 4 }] });
    // the fires_alerts tick's raise (03a §3.8), as it builds it
    const slip = (oid: string, key: string): string => {
      let id = '';
      hub.deps.writer.run((tx) => {
        const r = alerts.raiseMany(alerts.tickCtx(tx, hub.clock.branchNow()), [
          {
            kind: 'slip_warning',
            subject: { stream_type: 'order', stream_id: oid },
            target: { kind: 'person', staff_id: STAFF.orderTaker },
            values: { table_key: key, order_ids: [oid], escalate_ms: 0 },
            display: { kind_label_key: 'alert.slip_warning.lock', table_code: 'T12' },
            details: { minutes_late: 2, lines: [{ name: 'Karahi', quantity: 4, state: 'cooking' }] },
            dedupe_key: `slip:${key}`,
            request: { receiver_staff_id: STAFF.orderTaker },
          },
        ]);
        id = r[0]!.alert_id;
        return tx.append(r[0]!.events);
      });
      return id;
    };
    const t12 = slip(order_id, `dine_in:${seating_id}`);
    const ta = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KQ3_TA${seatNo}`, item_id: FX.piece, quantity: 1 }] });
    const taSlip = slip(ta.order_id, `takeaway:${ta.order_id}`);

    const paid = ok(await pay(c1, { bill_ref: { seating_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id: paid.result!['bill_id'] }, split_no: 1, expected_total_minor: CASH_TOTAL }));
    expect(db().prepare('SELECT state, close_reason FROM alerts WHERE alert_id = ?').get(t12)).toEqual({ state: 'closed', close_reason: 'obsolete' });
    expect(db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(taSlip)).toBe('open');
  });
});

// ================================================================================================= QD-12 R2-17

describe('[05 v1.0.50 QD-12, R2-17] the average bill recomputes after returns', () => {
  it('[05 v1.0.50 QD-12, R2-17] "47,453 ÷ 22 = 2,157, screen 2,393": two bills paid, one return refunded → the average = (sales − the refunded return) ÷ bills; the count stays', async () => {
    await start();
    const close = async (table: string) => {
      const t = fourKarahi(table);
      const paid = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: CASH_TOTAL, expected_due_minor: CASH_TOTAL }));
      const bill_id = paid.result!['bill_id'] as string;
      ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL }));
      return { bill_id, line: `KQ3_${seatNo}` };
    };
    const a = await close(VX.tables.T4);
    await close(VX.tables.T5);
    type XR = { report: { bills: { count: number; average_minor: number }; credits: { value_minor: number } } };
    expect((await read<XR>(mgrPhone, '/queries/x-report')).report.bills).toEqual({ count: 2, average_minor: CASH_TOTAL });
    const invoice_id = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(a.bill_id) as string;
    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: a.line, units: 1 }], reason_code: 'cold' }));
    ok(await answer(hub, mgrPhone, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] }));
    const x = (await read<XR>(mgrPhone, '/queries/x-report')).report;
    const credit = asked.result!['credit_minor'] as number;
    expect(x.credits.value_minor).toBe(credit);
    expect(x.bills).toEqual({ count: 2, average_minor: Math.round((2 * CASH_TOTAL - credit) / 2) });
  });
});

// ================================================================================================= QD-13 R3-25

describe('[05 v1.0.50 QD-13, R3-25] Closed days name who closed the day', () => {
  it('[05 v1.0.50 QD-13, R3-25] "Closed by —" after the manager closed the day: the z-reports row carries closed_by_name', async () => {
    await start();
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
    for (const who of [c1, c2]) {
      const shift_id = db().prepare(`SELECT shift_id FROM shifts WHERE staff_id = ? AND state = 'open'`).pluck().get(who.staffId) as string;
      ok(await post(hub, who, 'count-shift', 'CountShift', { shift_id, counted_minor: 0 }));
    }
    // ⚠️ 05 v1.0.50 S1: the day-close card check is one typed total per card method
    ok(await post(hub, mgrPhone, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: 0 }));
    expect(ok(await post(hub, mgrPhone, 'close-business-day', 'CloseBusinessDay', {})).events.map((e) => e.event_type)).toContain('BusinessDayClosed');
    const z = await read<{ reports: Array<{ z_no: number; closed_by_name: string | null }> }>(mgrPhone, '/queries/z-reports?limit=5');
    expect(z.reports[0]).toMatchObject({ z_no: 1, closed_by_name: 'Manager' });
  });
});

// ================================================================================================= QD-13 R3-29

describe('[05 v1.0.50 QD-13, R3-29] activity-log payment rows carry the payment method', () => {
  it('[05 v1.0.50 QD-13, R3-29] "payment rows without method": a JazzCash and a cash payment → payment_added rows with payment_mode_name JazzCash / Cash; a non-payment row has none', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const t = fourKarahi(VX.tables.T6);
    const jc = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'jc', amount_minor: 100_000, expected_due_minor: DIGITAL_TOTAL, reference: 'JC6' }));
    const bill_id = jc.result!['bill_id'] as string;
    const cashDue = (jc.result!['dues_by_mode'] as Array<{ mode_id: string; due_minor: number }>).find((d) => d.mode_id === 'cash')!.due_minor;
    ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: cashDue, expected_due_minor: cashDue }));
    const rows = (await auditLog(from)) as Array<Entry & { payment_mode_name?: string | null }>;
    expect(rows.filter((e) => e.action === 'payment_added').map((e) => e.payment_mode_name).sort()).toEqual(['Cash', 'JazzCash']);
    expect(rows.filter((e) => e.action !== 'payment_added').every((e) => e.payment_mode_name === null)).toBe(true);
  });
});

// ================================================================================================= QD-13 R3-21

describe('[05 v1.0.50 QD-13, R3-21] the advance trail row names its recipient', () => {
  it('[05 v1.0.50 QD-13, R3-21] "Advances — Rs 2,000" with no name: an approved advance\'s petty_cash row carries advance_staff_name', async () => {
    await start();
    const from = hub.clock.branchNow() - 1;
    const r = ok(await post(hub, c1, 'record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: 200_000, category_id: 'staff_advance', advance_staff_id: STAFF.orderTaker }));
    ok(await answer(hub, mgrPhone, (r.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    const name = db().prepare('SELECT display_name FROM staff_names WHERE staff_id = ?').pluck().get(STAFF.orderTaker) as string;
    const rows = (await auditLog(from)) as Array<Entry & { advance_staff_name?: string | null }>;
    const adv = rows.find((e) => e.action === 'petty_cash' && (JSON.parse(e.detail_json) as { kind: string }).kind === 'advance')!;
    expect(adv.advance_staff_name).toBe(name);
    expect(adv.amount_minor).toBe(200_000);
  });
});

// ================================================================================================= QD-13 R3-13

describe('[05 v1.0.50 QD-13, R3-13] the shift Bills counts bills', () => {
  it('[05 v1.0.50 QD-13, R3-13] "part-pay, returns → 21→22→23→25": a bill paid in two parts then a refunded return is ONE bill in the shift bills_count and the X bills count', async () => {
    await start();
    const t = fourKarahi(VX.tables.T4);
    const line = `KQ3_${seatNo}`;
    const part = ok(await pay(c1, { bill_ref: { seating_id: t.seating_id }, mode_id: 'cash', amount_minor: 200_000, expected_due_minor: CASH_TOTAL }));
    const bill_id = part.result!['bill_id'] as string;
    ok(await pay(c1, { bill_ref: { bill_id }, mode_id: 'cash', amount_minor: CASH_TOTAL - 200_000, expected_due_minor: CASH_TOTAL - 200_000 }));
    ok(await post(hub, c1, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: CASH_TOTAL }));
    const invoice_id = db().prepare(`SELECT invoice_id FROM invoices WHERE bill_id = ? AND series = 'sale'`).pluck().get(bill_id) as string;
    const asked = ok(await post(hub, c1, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id, lines: [{ order_item_id: line, units: 1 }], reason_code: 'cold' }));
    ok(await answer(hub, mgrPhone, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve'));
    ok(await post(hub, c1, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] }));
    expect((await read<{ bills_count: number }>(c1, '/queries/shift')).bills_count).toBe(1);
    expect((await read<{ report: { bills: { count: number } } }>(mgrPhone, '/queries/x-report')).report.bills.count).toBe(1);
  });
});
