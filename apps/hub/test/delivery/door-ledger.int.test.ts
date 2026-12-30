// 12r v0.10 DP-12b, DP-16, §3.7a row 6 (05 v1.0.107 rows B-1 (h), B-4): the rider's ledger. §10.1 test R9b's ledger half: a debt closed by a
// return, a payment charged to him, lifted, and what he had repaid given back: the same in every reader of `rider_receivables`.
import type { ReportDocInput } from '@pos/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deliveryReport } from '../../src/billing/queries/delivery-report';
import type { ShiftView } from '../../src/billing/queries/shift';
import type { RiderCashRider } from '../../src/delivery/queries/rider-cash';
import { branchConfig } from '../../src/sync/branch-config-holder';
import { BILAL, JC, MANAGER, ok, OWAIS, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
  await d.shift();
});
afterEach(() => d.stop());

let n = 0;
const ref = () => `DR${(n += 1)}00`;
async function xReport(): Promise<ReportDocInput> {
  const r = await d.h.query(d.h.who(MANAGER), 'x-report', {});
  expect(r.status, r.raw).toBe(200);
  return (r.body.data as { report: ReportDocInput }).report;
}
const countShift = async () => ok(await d.h.call(d.counter(), 'CountShift', { shift_id: await d.shift(), counted_minor: d.expected() }));
async function shiftNow(): Promise<ShiftView> {
  const r = await d.h.query(d.h.who(MANAGER), 'shift', { shift_id: await d.shift() });
  expect(r.status, r.raw).toBe(200);
  return r.body.data as ShiftView;
}
type Tapped = Bag & { id: string; jc: number; cash: number };
async function tapped(rider = OWAIS): Promise<Tapped> {
  const b = await d.out(rider);
  const id = ulid();
  const [jc, cash] = [d.price(b.order_id, JC), d.price(b.order_id, 'cash')];
  ok(await d.tap(b, { id, who: d.phone(rider) }));
  return { ...b, id, jc, cash };
}
const tick = (a: Tapped, seen_minor = a.jc) => ({ door_paid: [{ order_id: a.order_id, mode_id: JC, reference: ref(), door_payment_id: a.id, seen_minor }], door_payments_seen: [a.id] });
/** the manager: not received, and who carries it; the open or last charge on the rider */
async function charge(a: Tapped, who: 'rider' | 'restaurant' = 'rider'): Promise<string> {
  const payment_id = d.door(a.id)!['payment_id'];
  ok(await d.h.call(d.h.who(MANAGER), 'VerifyPayment', { payment_id, outcome: 'not_received', reason_code: 'other', note: 'x', charge: who }));
  return d.db().prepare('SELECT receivable_id FROM rider_receivables WHERE payment_id = ?').pluck().get(payment_id) as string;
}
const riderCash = async (id = OWAIS) => ((await d.h.query(d.counter(), 'rider-cash', {})).body.data as { riders: RiderCashRider[] }).riders.find((r) => r.staff_id === id);

describe('[12r R9b, B-1 (h), B-4] the rider\'s ledger', () => {
  it('a debt closed by a return: "covered" by its name, not owed any more anywhere, nothing left to repay or write off', async () => {
    const a = await tapped();
    ok(await d.settleShort([a.order_id], a.cash - 30_000, true, { door_payments_seen: [a.id] }));
    const receivable_id = d.db().prepare('SELECT receivable_id FROM rider_receivables').pluck().get() as string;
    expect((await riderCash())!.receivables).toMatchObject([{ kind: 'short', open_minor: 30_000 }]);
    await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    expect((await riderCash())?.receivables ?? []).toEqual([]);
    const report = (await xReport()).delivery!;
    expect(report.open.receivables).toEqual([]);
    expect(report.riders).toMatchObject([{ rider_staff_id: OWAIS, short_owed_minor: 30_000, owed_covered_minor: 30_000, owed_written_off_minor: 0 }]);
    // a second business day on the same date: none of it is that day's (R3-19 (3))
    d.h.hub.clock.advance(60_000);
    const now = d.h.hub.clock.branchNow();
    expect(deliveryReport(d.db(), branchConfig()!, { business_date: d.h.hub.deps.state.get().business_day!.business_date, opened_at: now, issued_at: now + 1 })).toEqual({});
    expect((await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id, amount_minor: 1, mode_id: 'cash' })).error).toMatchObject({ code: 'RIDER_RECEIVABLE_CLOSED' });
    expect((await d.h.call(d.h.who(MANAGER), 'WriteOffRiderShort', { write_off_id: ulid(), receivable_id, amount_minor: 1, reason_code: 'left_job' })).error).toMatchObject({ code: 'RIDER_RECEIVABLE_CLOSED' });
  });

  it('a partly covered debt: only the rest can be repaid', async () => {
    const [a, b] = [await tapped(), await tapped()];
    ok(await d.settleShort([a.order_id, b.order_id], a.cash - 20_000, true, { door_payments_seen: [a.id, b.id] }));
    const owed = b.cash + 20_000;
    await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    const receivable_id = d.db().prepare('SELECT receivable_id FROM rider_receivables').pluck().get() as string;
    const pay = (amount_minor: number) => d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id, amount_minor, mode_id: 'cash' });
    expect((await pay(owed)).error).toMatchObject({ code: 'RIDER_RECEIVABLE_EXCEEDED', details: { open_minor: owed - a.cash } });
    expect((await xReport()).delivery!.open.receivables).toMatchObject([{ amount_minor: owed - a.cash }]);
    expect(ok(await pay(owed - a.cash)).result).toMatchObject({ open_minor: 0 });
  });

  it('a payment charged to him: a debt of its own kind, "short today" and the shift\'s written off do not move; repaid; lifted → closed, and what he repaid is his again until it is given back', async () => {
    const a = await tapped();
    ok(await d.settle([a.order_id], 0, tick(a)));
    const receivable_id = await charge(a);
    let r = (await riderCash())!;
    expect(r).toMatchObject({ short_today_minor: 0, receivables: [{ receivable_id, kind: 'door_payment', open_minor: a.cash }], give_back: [] });
    ok(await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id, amount_minor: 70_000, mode_id: 'cash' }));
    ok(await d.h.call(d.h.who(MANAGER), 'WriteOffRiderShort', { write_off_id: ulid(), receivable_id, amount_minor: 5_000, reason_code: 'unrecoverable' }));
    await charge(a, 'restaurant');
    r = (await riderCash())!;
    expect(r).toMatchObject({ receivables: [], give_back: [{ target: { receivable_id }, order_id: a.order_id, token_label: 'D1', amount_minor: 70_000 }] });
    expect((await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id, amount_minor: 1, mode_id: 'cash' })).error).toMatchObject({ code: 'RIDER_RECEIVABLE_CLOSED' });
    expect((await xReport()).delivery!.open.receivables).toEqual([]);
    await d.giveBack(r.give_back[0]!.target);
    expect((await riderCash())?.give_back ?? []).toEqual([]);
    const day = (await xReport()).delivery!;
    // QA R-74: what was charged stands beside what was taken off; what he got back is cash, no debt: his lines end at 0
    expect(day.riders).toMatchObject([{ owed_charged: { count: 1, amount_minor: a.cash }, owed_repaid_minor: 70_000, owed_written_off_minor: 5_000, owed_lifted_minor: a.cash - 75_000, owed_returned_minor: 70_000 }]);
    expect(day.riders[0]!.owed_covered_minor).toBeUndefined();
    await countShift();
    const v = await shiftNow();
    expect(v.rider).toMatchObject({ short_repaid_minor: 70_000, written_off_minor: 0 });
  });

  it('[QA R-74] charged, less his extra cash: only what became a debt is on his line, and his lines end at his debt; a day session started later does not carry it', async () => {
    const a = await tapped();
    ok(await d.settle([a.order_id], 0, tick(a)));
    await charge(a);
    const b = await tapped();
    ok(await d.settle([b.order_id], 20_000, { ...tick(b), extra_for: [{ order_id: b.order_id, amount_minor: 20_000 }] }));
    await charge(b);
    const day = (await xReport()).delivery!;
    const owed = a.cash + b.cash - 20_000;
    expect(day.riders).toMatchObject([{ rider_staff_id: OWAIS, short_owed_minor: 0, owed_charged: { count: 2, amount_minor: owed } }]);
    expect(day.open.receivables.reduce((x, r) => x + r.amount_minor, 0)).toBe(owed);
    const now = Date.now() + 86_400_000;
    const later = deliveryReport(d.db(), branchConfig()!, { business_date: d.h.hub.deps.state.get().business_day!.business_date, opened_at: now, issued_at: now + 1 });
    expect(later.delivery!.riders).toEqual([]);
  });

  it('extra cash of an order that is over is his to get back; of one still open it is not offered; my-trips tells him when he got it', async () => {
    const wrong = await d.out();
    ok(await d.back(wrong));
    const c = await d.out();
    const cash = d.price(c.order_id, 'cash');
    const settlement_id = ulid();
    ok(await d.settle([c.order_id], cash * 2, { settlement_id, extra_for: [{ order_id: wrong.order_id, amount_minor: cash }] }));
    expect((await riderCash())!.give_back).toEqual([]);
    await d.go([wrong.order_id], BILAL);
    ok(await d.settle([wrong.order_id], cash, {}, { rider: BILAL }));
    const { give_back } = (await riderCash())!;
    expect(give_back).toEqual([{ target: { extra_settlement_id: settlement_id, order_id: wrong.order_id }, order_id: wrong.order_id, token_label: 'D1', amount_minor: cash }]);
    await d.giveBack(give_back[0]!.target, {}, { whose: 'rider' });
    const trips = (await d.h.query(d.phone(), 'my-trips', {})).body.data as { returned: unknown[] };
    expect(trips.returned).toMatchObject([{ token_label: 'D1', cash_minor: cash, by_name: 'Sana' }]);
    expect((await riderCash())?.give_back ?? []).toEqual([]);
  });

  it('a charged payment taken off its bill: the charge is lifted, on this day', async () => {
    const a = await tapped();
    ok(await d.settle([a.order_id], 0, tick(a)));
    const receivable_id = await charge(a);
    const p = d.db().prepare('SELECT p.payment_id, p.bill_id FROM bill_payments p JOIN delivery_door_payments x ON x.payment_id = p.payment_id').get() as { payment_id: string; bill_id: string };
    ok(await d.h.call(d.h.who(MANAGER), 'ReopenBill', { bill_id: p.bill_id, reason_code: 'wrong_payment_mode' }));
    const asked = ok(await d.h.call(d.counter(), 'RemovePayment', { payment_id: p.payment_id, reason_code: 'wrong_mode' }));
    const r = ok(await d.answer((asked.result as { pending: { alert_id: string } }).pending.alert_id));
    const { business_date } = d.h.hub.deps.state.get().business_day!;
    expect(r.events.find((e) => e.event_type === 'PaymentRemoved')!.payload).toMatchObject({ business_date });
    expect(d.db().prepare('SELECT lifted_at IS NOT NULL FROM rider_receivables WHERE receivable_id = ?').pluck().get(receivable_id)).toBe(1);
    expect(d.db().prepare('SELECT kind, amount_minor, business_date FROM rider_receivable_moves').all()).toEqual([{ kind: 'lifted', amount_minor: a.cash, business_date }]);
  });
});
