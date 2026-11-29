// ⚠️ 05 v1.0.41 DB-15 (owner R13, G-27; #65ah, #65ai): `GET /queries/money-flags?business_date?` — after_print,
// many_reopens, large_tender, payment_removed (refund: lane D2's seam, wired at merge). Real commands where they are
// built (SetServiceCharge, ApplyDiscount, AddPayment, RemovePayment); the check-bill print, reopens and a 04 void are
// stood in for by their folded events (the task-10 pattern). The audit projection folds every act as live.
import { BillReopened, CheckBillPrinted, draftOf, SnapshotBillingSchema, type BranchConfig, type EventDef, type SnapshotBilling } from '@pos/events';
import { aBillReopened, aCheckBillPrinted } from '@pos/events/testing';
import { MANY_REOPENS, TENDER_FLAG_MULTIPLE } from '@pos/domain';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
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
    service_charge_bp: { ...pk.settings.service_charge_bp, dine_in: 1_000 },
    service_charge_default: 'on_dine_in',
    jurisdiction: pk.jurisdiction,
    tax_profiles: [],
  });
}

const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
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

const tap = (who: Who, bill_id: string, on: boolean): Promise<Reply> => post(hub, who, 'set-service-charge', 'SetServiceCharge', { bill_ref: { bill_id }, on });
const nameOf = (staff_id: string) => hub.deps.db.prepare('SELECT display_name FROM staff_names WHERE staff_id = ?').pluck().get(staff_id) as string | undefined;

async function openedBill(): Promise<{ seating_id: string; bill_id: string; order_id: string }> {
  const { seating_id, rounds } = dineInTwoRounds(hub);
  const opened = await post(hub, cashier, 'set-service-charge', 'SetServiceCharge', { bill_ref: { seating_id }, on: true });
  expect(opened.status, JSON.stringify(opened.error)).toBe(200);
  return { seating_id, bill_id: opened.result!['bill_id'] as string, order_id: rounds[0].order_id };
}

const printCheck = (bill_id: string) => appendBill(bill_id, CheckBillPrinted as unknown as EventDef<z.ZodType>, { ...(aCheckBillPrinted().payload as object), bill_id });

describe('[05 v1.0.41 DB-15 #65ah] after_print', () => {
  it('a service charge off, a discount, a void and a reopen BEFORE the check bill print raise nothing; the same acts AFTER it are flagged with who, amount and the act', async () => {
    await start();
    const { bill_id, order_id } = await openedBill();
    // before the print
    expect((await tap(cashier, bill_id, false)).status).toBe(200);
    expect((await tap(cashier, bill_id, true)).status).toBe(200);
    expect((await flags(manager)).data).toEqual([]);

    printCheck(bill_id);
    hub.clock.advance(1_000);
    // ⚠️ 05 v1.0.47 R-Q2 (QA-5): after the check bill a Cashier's removal asks a manager; the Manager (holds
    // remove-service-charge) removes directly — that one-tap removal is the flagged act
    const off = await tap(manager, bill_id, false);
    expect(off.status).toBe(200);
    expect(off.result).toMatchObject({ changed: true });
    const disc = await post(hub, manager, 'apply-discount', 'ApplyDiscount', { bill_ref: { bill_id }, kind: 'amount', value: 10_000, reason_code: 'regular_customer' });
    expect(disc.status, JSON.stringify(disc.error)).toBe(200);
    voidLine(hub, order_id, 'DI1_N', 1);
    appendBill(bill_id, BillReopened as unknown as EventDef<z.ZodType>, { ...(aBillReopened().payload as object), bill_id, order_ids: [order_id], requester_staff_id: STAFF.manager });

    const r = await flags(manager);
    expect(r.status).toBe(200);
    const after = r.data.filter((f) => f.flag === 'after_print');
    expect(after.map((f) => f.detail)).toEqual(['service_charge_off', 'discount', 'void', 'reopen']);
    expect(after[0]).toEqual({ flag: 'after_print', at: expect.any(Number), bill_id, identifier: 'T4', staff_id: STAFF.manager, staff_name: nameOf(STAFF.manager) ?? null, amount_minor: 12_600, detail: 'service_charge_off' });
    expect(after[1]).toMatchObject({ bill_id, staff_id: STAFF.manager, amount_minor: 10_000 });
    expect(after[2]).toMatchObject({ bill_id, identifier: 'T4' });
    expect(after[3]).toMatchObject({ bill_id, staff_id: STAFF.manager, amount_minor: null });
    // an "on" tap is never flagged
    expect((await tap(cashier, bill_id, true)).status).toBe(200);
    expect((await flags(manager)).data.filter((f) => f.flag === 'after_print')).toHaveLength(4);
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
    for (let i = 0; i < 3; i += 1) {
      await tap(manager, bill_id, false); // ⚠️ 05 v1.0.47 R-Q2: after the check bill the holder removes directly
      await tap(cashier, bill_id, true);
    }
    const counter = statementCounter(hub.deps.readDb); // queries read through readDb (bill-query pattern)
    const r = await flags(manager);
    expect(r.data.length).toBe(3);
    expect(counter.count).toBeLessThanOrEqual(5);
    expect(counter.count).toBe(4);
    const day = hub.deps.db.prepare('SELECT business_date FROM billing_day').pluck().get() as string;
    expect((await flags(manager, { business_date: day })).data).toHaveLength(3);
    expect((await flags(manager, { business_date: '2001-01-01' })).data).toEqual([]);
    expect((await flags(manager, { business_date: 'today' })).status).toBe(400);
    // the Order taker holds no view-reports
    const waiter = signIn(hub, STAFF.orderTaker);
    const denied = await flags(waiter);
    expect(denied.status).toBe(403);
    expect(denied.error?.code).toBe('PERMISSION_DENIED');
  });
});
