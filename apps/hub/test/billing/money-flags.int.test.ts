// ⚠️ 05 v1.0.41 DB-15 (owner R13, G-27; #65ah, #65ai): `GET /queries/money-flags?business_date?` — after_print,
// many_reopens, large_tender, payment_removed (refund: lane D2's seam, wired at merge). Real commands where they are
// built (SetServiceCharge, ApplyDiscount, AddPayment, RemovePayment); the check-bill print, reopens and a 04 void are
// stood in for by their folded events (the task-10 pattern). The audit projection folds every act as live.
import { BillReopened, CheckBillPrinted, draftOf, SnapshotBillingSchema, type BranchConfig, type EventDef, type SnapshotBilling } from '@pos/events';
import { aBillReopened, aCheckBillPrinted } from '@pos/events/testing';
import { MANY_REOPENS, TENDER_FLAG_MULTIPLE } from '@pos/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BillRef, ensureBill } from '../../src/billing/commands/ensure-bill';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { hubBilling } from '../../src/billing/defaults';
import type { MoneyFlagRow } from '../../src/billing/queries/money-flags';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { voidLine } from '../kds/fixtures';
import { openDay, voidsMenu } from '../voids/fixtures';
import { dineInTwoRounds, drawerDevice, FX, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let manager: Who;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  return SnapshotBillingSchema.parse({
    ...pk.settings,
    service_charge_bp: 1_000,
    service_charge_on: true, // ⚠️ 05 v1.0.50 S7: the branch's one setting (was DB-6's automatic dine-in charge)
    jurisdiction: pk.jurisdiction,
    tax_profiles: [],
  });
}

const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

// ⚠️ 05 v1.0.50 S7: the bill is opened by a test-only ensure-bill command (the one-tap SetServiceCharge that opened it is gone)
const TestEnsureBill = defineCommand({
  commandType: 'TestEnsureBill',
  payloadSchema: z.object({ bill_ref: BillRef }).strict(),
  sessionKind: 'device',
  permission: 'take-payment',
  handle(ctx, p) {
    const { head, events } = ensureBill(ctx, p.bill_ref);
    return { events, result: { bill_id: head.bill_id } };
  },
});

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  commandRegistry(hub.app).register(TestEnsureBill);
  cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Kiosk A'));
  const shift = await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true });
  expect(shift.status, JSON.stringify(shift.error)).toBe(200);
  manager = signIn(hub, STAFF.manager);
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

async function flags(who: Who, qs: Record<string, string> = {}): Promise<{ status: number; data: MoneyFlagRow[]; error?: { code: string } }> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/money-flags?${new URLSearchParams(qs).toString()}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { data: MoneyFlagRow[]; error?: { code: string } };
  return { status: res.statusCode, data: body.data, ...(body.error === undefined ? {} : { error: body.error }) };
}

function appendBill(bill_id: string, def: EventDef<z.ZodType>, payload: unknown): void {
  hub.clock.advance(1_000);
  const draft = draftOf(def, { stream_type: 'bill', stream_id: bill_id, payload: def.payload.parse(payload), occurred_at: hub.clock.branchNow(), actor_id: STAFF.manager, device_id: 'D_FIXTURE' });
  hub.deps.writer.run((tx) => tx.append([draft]));
}

// ⚠️ 05 v1.0.50 S7: the manager's removal of the service charge from one bill (the cashier's one tap is gone)
const removeSc = (who: Who, bill_id: string): Promise<Reply> => post(hub, who, 'remove-service-charge', 'RemoveServiceCharge', { bill_ref: { bill_id }, reason_code: 'staff_meal' });
const nameOf = (staff_id: string) => hub.deps.db.prepare('SELECT display_name FROM staff_names WHERE staff_id = ?').pluck().get(staff_id) as string | undefined;

async function openedBill(): Promise<{ seating_id: string; bill_id: string; order_id: string }> {
  const { seating_id, rounds } = dineInTwoRounds(hub);
  const opened = await post(hub, cashier, 'test-ensure-bill', 'TestEnsureBill', { bill_ref: { seating_id } });
  expect(opened.status, JSON.stringify(opened.error)).toBe(200);
  return { seating_id, bill_id: opened.result!['bill_id'] as string, order_id: rounds[0].order_id };
}

const printCheck = (bill_id: string) => appendBill(bill_id, CheckBillPrinted as unknown as EventDef<z.ZodType>, { ...(aCheckBillPrinted().payload as object), bill_id });

describe('[05 v1.0.41 DB-15 #65ah] after_print', () => {
  // ⚠️ 05 v1.0.50 S7: the service charge's after-print case is removed — a manager's removal is never flagged
  it('[05 v1.0.50 S7] a discount, a void and a reopen BEFORE the check bill print raise nothing; the same acts AFTER it are flagged with who, amount and the act; a manager\'s service charge removal is never flagged', async () => {
    await start();
    const { bill_id, order_id } = await openedBill();
    expect((await flags(manager)).data).toEqual([]);

    printCheck(bill_id);
    hub.clock.advance(1_000);
    const off = await removeSc(manager, bill_id);
    expect(off.status, JSON.stringify(off.error)).toBe(200);
    expect(off.result).toMatchObject({ changed: true });
    const disc = await post(hub, manager, 'apply-discount', 'ApplyDiscount', { bill_ref: { bill_id }, kind: 'amount', value: 10_000, reason_code: 'regular_customer' });
    expect(disc.status, JSON.stringify(disc.error)).toBe(200);
    voidLine(hub, order_id, 'DI1_N', 1);
    appendBill(bill_id, BillReopened as unknown as EventDef<z.ZodType>, { ...(aBillReopened().payload as object), bill_id, order_ids: [order_id], requester_staff_id: STAFF.manager });

    const r = await flags(manager);
    expect(r.status).toBe(200);
    const after = r.data.filter((f) => f.flag === 'after_print');
    expect(after.map((f) => f.detail)).toEqual(['discount', 'void', 'reopen']);
    expect(after[0]).toEqual({ flag: 'after_print', at: expect.any(Number), bill_id, identifier: 'T4', staff_id: STAFF.manager, staff_name: nameOf(STAFF.manager) ?? null, amount_minor: 10_000, detail: 'discount' });
    expect(after[1]).toMatchObject({ bill_id, identifier: 'T4' });
    expect(after[2]).toMatchObject({ bill_id, staff_id: STAFF.manager, amount_minor: null });
  });
});

describe('[05 v1.0.41 DB-15 #65ai] payment_removed, large_tender, many_reopens', () => {
  it('every PaymentRemoved of the day (mode in detail), and after_print too when the bill was printed', async () => {
    await start();
    const { bill_id } = await openedBill();
    const p = await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 10_000 });
    expect(p.status, JSON.stringify(p.error)).toBe(200);
    expect((await post(hub, cashier, 'remove-payment', 'RemovePayment', { payment_id: p.result!['payment_id'], reason_code: 'wrong_amount' })).status).toBe(200);
    printCheck(bill_id);
    const q = await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 20_000 });
    expect((await post(hub, cashier, 'remove-payment', 'RemovePayment', { payment_id: q.result!['payment_id'], reason_code: 'wrong_amount' })).status).toBe(200);
    const rows = (await flags(manager)).data;
    expect(rows.filter((f) => f.flag === 'payment_removed').map((f) => [f.amount_minor, f.detail, f.staff_id])).toEqual([
      [10_000, 'cash', STAFF.cashier],
      [20_000, 'cash', STAFF.cashier],
    ]);
    expect(rows.filter((f) => f.flag === 'after_print').map((f) => [f.detail, f.amount_minor])).toEqual([['payment_removed', 20_000]]);
  });

  it(`a cash in with change above the largest note (DG-8 confirmed) or cash given ≥ ${TENDER_FLAG_MULTIPLE}× the amount; an ordinary tender is not flagged`, async () => {
    await start();
    const { bill_id } = await openedBill();
    const pay = (amount_minor: number, tendered_minor: number) =>
      post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor, tendered_minor, tender_confirmed: true });
    expect((await pay(10_000, 20_000)).status).toBe(200); // ordinary
    expect((await pay(10_000, 610_000)).status).toBe(200); // change 6,000 > Rs 5,000
    expect((await pay(1_000, 10_000)).status).toBe(200); // 10 × the amount
    const rows = (await flags(manager)).data.filter((f) => f.flag === 'large_tender');
    expect(rows.map((f) => [f.amount_minor, f.detail])).toEqual([
      [610_000, 'change_over_largest_note'],
      [10_000, 'tender_multiple'],
    ]);
    expect(rows[0]).toMatchObject({ bill_id, identifier: 'T4', staff_id: STAFF.cashier });
  });

  it(`one person's reopens of the day ≥ ${MANY_REOPENS}: one row with the count; fewer: none`, async () => {
    await start();
    const { bill_id, order_id } = await openedBill();
    const reopen = (who: string) => appendBill(bill_id, BillReopened as unknown as EventDef<z.ZodType>, { ...(aBillReopened().payload as object), bill_id, order_ids: [order_id], requester_staff_id: who });
    reopen(STAFF.manager);
    reopen(STAFF.manager);
    reopen(STAFF.cashier);
    expect((await flags(manager)).data.filter((f) => f.flag === 'many_reopens')).toEqual([]);
    reopen(STAFF.manager);
    const rows = (await flags(manager)).data.filter((f) => f.flag === 'many_reopens');
    expect(rows).toEqual([{ flag: 'many_reopens', at: hub.clock.branchNow(), bill_id: null, identifier: null, staff_id: STAFF.manager, staff_name: nameOf(STAFF.manager) ?? null, amount_minor: null, detail: 3 }]);
  });
});

describe('[05 v1.0.41 DB-15] the query', () => {
  it('≤ 5 statements whatever the rows (4: acts, tenders, names, refunds — DB-15 wired at merge); another date → []; view-reports only', async () => {
    await start();
    const { bill_id } = await openedBill();
    printCheck(bill_id);
    // ⚠️ 05 v1.0.50 S7: three removed payments after the print (the one-tap service charge acts are gone)
    for (let i = 0; i < 3; i += 1) {
      const p = await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { bill_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 1_000 * (i + 1) });
      expect((await post(hub, cashier, 'remove-payment', 'RemovePayment', { payment_id: p.result!['payment_id'], reason_code: 'wrong_amount' })).status).toBe(200);
    }
    const counter = statementCounter(hub.deps.readDb); // queries read through readDb (bill-query pattern)
    const r = await flags(manager);
    expect(r.data.filter((f) => f.flag === 'after_print').length).toBe(3);
    expect(counter.count).toBeLessThanOrEqual(5);
    expect(counter.count).toBe(4);
    const day = hub.deps.db.prepare('SELECT business_date FROM billing_day').pluck().get() as string;
    expect((await flags(manager, { business_date: day })).data).toHaveLength(6); // 3 after_print + 3 payment_removed
    expect((await flags(manager, { business_date: '2001-01-01' })).data).toEqual([]);
    expect((await flags(manager, { business_date: 'today' })).status).toBe(400);
    // the Order taker holds no view-reports
    const waiter = signIn(hub, STAFF.orderTaker);
    const denied = await flags(waiter);
    expect(denied.status).toBe(403);
    expect(denied.error?.code).toBe('PERMISSION_DENIED');
  });
});
