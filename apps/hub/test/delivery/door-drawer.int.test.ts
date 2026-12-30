// 12r v0.10 §3.7a, §11.1, DP-11, DP-12b (05 v1.0.111 rows B-1 (e) – (g)): what a return does to the drawer, the shift's paper, the X and
// Z and the day-close warning. §10.1 tests R8 (drawer, Z lines) and R9b (X / Z lines). The identity checked
// everywhere: opening cash + every line = expected cash, with nothing left over as "Advances returned".
import { buildReportDoc, buildShiftReportDoc, paperProblems, renderText, shiftCashLines, type Doc, type ReportDocInput } from '@pos/domain';
import { ZReportIssuedPayload } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deliveryReport } from '../../src/billing/queries/delivery-report';
import type { ShiftView } from '../../src/billing/queries/shift';
import { branchConfig } from '../../src/sync/branch-config-holder';
import { JC, MANAGER, ok, OWAIS, SANA, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async (t) => {
  d = await startDoor();
  // starting cash where more goes out than came in: a return is never more than the drawer holds (12r §6.4, QA R-40)
  await d.shift(SANA, t.task.name.startsWith('the day-close warnings') ? 1_000_000 : 0);
});
afterEach(() => d.stop());

let n = 0;
const ref = () => `DR${(n += 1)}00`;
const text = (doc: { blocks: ReadonlyArray<unknown> }) => JSON.stringify(doc.blocks);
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
/** the lines add up to the expected cash by themselves */
function balances(v: ShiftView): void {
  const lines = shiftCashLines({ takings: v.takings, float_minor: v.float_minor, petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: v.expected_minor, rider: v.rider });
  expect(lines.advances_returned_minor).toBe(0);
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
const verify = async (a: Tapped, charge?: 'cashier' | 'rider' | 'restaurant') =>
  ok(await d.h.call(d.h.who(MANAGER), 'VerifyPayment', { payment_id: d.door(a.id)!['payment_id'], ...(charge === undefined ? { outcome: 'verified' } : { outcome: 'not_received', reason_code: 'other', note: 'x', charge }) }));

// QA R-34 (lead 2026-12-30): one report for the screen and the paper
describe('[12r R-34] the printed "Today so far" is the screen\'s report', () => {
  const printer = (width: 58 | 80) => {
    d.db().prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, updated_at) VALUES ('PR1', 'Counter', 'lan', '192.168.1.50:9100', ?, 1)").run(width);
    d.db().prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('default', '', 'PR1')").run();
  };
  /** the paper line by line, without the time it was printed at (its third line) */
  const lines = (doc: Doc, cols: 32 | 48) => renderText(doc, cols).split('\n').map((l) => l.trimEnd()).filter((_l, i) => i !== 2);
  async function both(cols: 32 | 48): Promise<{ paper: string[]; screen: string[] }> {
    const r = await d.h.query(d.h.who(MANAGER), 'x-report', {});
    const { report, staff_names } = r.body.data as { report: ReportDocInput; staff_names: Record<string, string> };
    const printed = ok(await d.h.call(d.h.who(MANAGER), 'PrintReport', { doc: 'x_report' })).result as { job_id: string };
    const { doc } = JSON.parse(d.db().prepare('SELECT payload FROM print_jobs WHERE job_id = ?').pluck().get(printed.job_id) as string) as { doc: Doc };
    return { paper: lines(doc, cols), screen: lines(buildReportDoc(report, staff_names, { width_cols: cols, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 }), cols) };
  }

  const GOLDEN = {
    48: [
      'Wallet not received (1) marked by Manager  1,675',
      '  By restaurant (1)                        1,675',
      'WALLETS TO VERIFY',
      'To verify JazzCash Sana                    1,675',
      'PETTY CASH',
      'RIDERS',
      'Owais',
      '  COD collected                            1,840',
      '  Trips 3 - delivered 3 - came back 0',
      '  Avg to door                              0 min',
      'DOOR PAYMENTS',
      'Door payment returned (1)                 -1,840',
      'JazzCash proved later                      1,675',
    ],
    32: [
      'Wallet not received (1) marked',
      'by Manager',
      '                           1,675',
      '  By restaurant (1)        1,675',
      'WALLETS TO VERIFY',
      'To verify JazzCash Sana    1,675',
      'PETTY CASH',
      'RIDERS',
      'Owais',
      '  COD collected            1,840',
      '  Trips 3 - delivered 3 - came',
      'back 0',
      '  Avg to door              0 min',
      'DOOR PAYMENTS',
      'Door payment returned (1) -1,840',
      'JazzCash proved later      1,675',
    ],
  };
  it.each<[32 | 48, 58 | 80]>([[48, 80], [32, 58]])('at %i columns: riders, money back for door payments, wallets to verify, not received by who carries it', async (cols, width) => {
    printer(width);
    const a = await tapped();
    ok(await d.settle([a.order_id], a.cash, { door_payments_seen: [a.id] }));
    await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    const b = await tapped();
    ok(await d.settle([b.order_id], 0, tick(b)));
    await verify(b, 'restaurant');
    const c = await tapped();
    ok(await d.settle([c.order_id], 0, tick(c)));
    const { paper, screen } = await both(cols);
    expect(paper).toEqual(screen);
    const from = paper.findIndex((l) => l.startsWith('Wallet not received'));
    const upTo = paper.findIndex((l) => l.startsWith('JazzCash proved later'));
    expect(paper.slice(from, upTo + 1).filter((l) => !/^-+$/.test(l))).toEqual(GOLDEN[cols]);
  });

  it('a day without a delivery prints no new part', async () => {
    printer(80);
    const { paper, screen } = await both(48);
    expect(paper).toEqual(screen);
    expect(paper.join('\n')).not.toMatch(/RIDERS|DOOR PAYMENTS|DELIVERY OPEN|WALLETS|not received/);
  });
});

describe('[12r R8] the drawer, the shift paper, the X and Z', () => {
  it('row 6: his cash is a line of its own, "JazzCash proved later" shows what it was for, so the restaurant\'s Rs 160 is visible; the paper adds up', async () => {
    const a = await tapped();
    ok(await d.settle([a.order_id], a.cash, { door_payments_seen: [a.id] }));
    await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    expect(d.expected()).toBe(0);
    const report = await xReport();
    expect(report.delivery!.door).toEqual({ returned: { count: 1, amount_minor: a.cash }, proved_later: [{ mode_name: 'JazzCash', amount_minor: a.jc }] });
    const paper = buildReportDoc(report, {}, { width_cols: 48, currency_exponent: 2, utc_offset_ms: 0 });
    expect(text(paper)).toContain('Door payment returned (1)');
    expect(text(paper)).toContain('JazzCash proved later');
    await countShift();
    const v = await shiftNow();
    expect(v.rider).toMatchObject({ door_returned_minor: a.cash, proved_later: [{ mode_name: 'JazzCash', amount_minor: a.jc }] });
    balances(v);
    const slip = buildShiftReportDoc(
      { staff_name: 'Sana', drawer_name: 'C1', opened_at: 1, closed_at: 2, float_minor: v.float_minor, cash_taken_minor: a.cash, methods: [], petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: v.expected_minor, counted_minor: v.counted_minor, variance_minor: v.variance_minor, not_received_minor: 0, rider: v.rider },
      { width_cols: 48, currency_exponent: 2, utc_offset_ms: 0 },
    );
    expect(paperProblems('shift_report', slip)).toEqual([]);
    // the Z's own schema takes the report as it is
    expect(() => ZReportIssuedPayload.shape.report.parse({ ...report, kind: 'z', z_no: 1, open_bills: [] })).not.toThrow();
  });

  it('to the customer: cash out, and nothing "proved later"; a return of Rs 0 is no line', async () => {
    const bills = await d.out(); // cash in the drawer to give back from
    ok(await d.settle([bills.order_id], d.price(bills.order_id, 'cash')));
    const a = await tapped();
    ok(await d.back(a));
    await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    expect((await xReport()).delivery!.door).toEqual({ returned: { count: 1, amount_minor: a.jc }, proved_later: [] });
    const b = await tapped();
    ok(await d.settleShort([b.order_id], 0, true, { door_payments_seen: [b.id] }));
    await d.giveBack({ door_payment_id: b.id }, { reference: ref(), seen_minor: b.jc });
    expect((await xReport()).delivery!.door).toEqual({ returned: { count: 1, amount_minor: a.jc }, proved_later: [{ mode_name: 'JazzCash', amount_minor: b.jc }] });
    await countShift();
    balances(await shiftNow());
  });

  it('extra cash he had brought before is a line too: the shift that settles with it still adds up', async () => {
    const wrong = await d.out();
    ok(await d.back(wrong));
    const c = await d.out();
    const cash = d.price(c.order_id, 'cash');
    ok(await d.settle([c.order_id], cash * 2, { extra_for: [{ order_id: wrong.order_id, amount_minor: cash }] }));
    ok(await d.done(wrong, d.counter(), { after_came_back: true }));
    ok(await d.settle([wrong.order_id], 0));
    expect(d.expected()).toBe(cash * 2);
    await countShift();
    const v = await shiftNow();
    expect(v.rider).toMatchObject({ handed_in_minor: cash * 2, extra_minor: cash, extra_used_minor: cash, cash_back_minor: 0 });
    balances(v);
  });

  it('the day-close warnings: money to give back, and "Not checked at the door"; gone once given back or closed', async () => {
    const [a, b, c, e] = [await tapped(), await tapped(), await tapped(), await tapped()];
    ok(await d.back(a)); // the customer's
    ok(await d.settle([b.order_id], 0, tick(b, b.jc + 20_000))); // Rs 200 too much
    ok(await d.settle([c.order_id, e.order_id], c.cash * 2, { door_payments_seen: [c.id, e.id] })); // not found
    expect((await xReport()).delivery!.open).toMatchObject({ door_open: { count: 2, amount_minor: a.jc + 20_000 }, door_not_checked: { count: 2, amount_minor: c.jc * 2 } });
    await d.giveBack({ door_payment_id: a.id }, { reference: ref(), seen_minor: a.jc });
    await d.giveBack({ door_payment_id: b.id });
    ok(await d.h.call(d.h.who(MANAGER), 'ResolveDoorPayment', { door_payment_id: c.id, note: 'He never sent it' }));
    await d.giveBack({ door_payment_id: e.id }, { reference: ref(), seen_minor: e.jc });
    const open = (await xReport()).delivery!.open;
    expect(open.door_open).toBeUndefined();
    expect(open.door_not_checked).toBeUndefined();
  });

  it('what he had repaid on a lifted charge, given back: out of the drawer, not "proved later"; none of it is another session\'s', async () => {
    const a = await tapped();
    ok(await d.settle([a.order_id], 0, tick(a)));
    await verify(a, 'rider');
    const receivable_id = d.db().prepare('SELECT receivable_id FROM rider_receivables').pluck().get() as string;
    ok(await d.h.call(d.counter(), 'RepayRiderShort', { repayment_id: ulid(), receivable_id, amount_minor: 70_000, mode_id: 'cash' }));
    await verify(a);
    await d.giveBack({ receivable_id });
    expect((await xReport()).delivery!.door).toEqual({ returned: { count: 1, amount_minor: 70_000 }, proved_later: [] });
    await countShift();
    const v = await shiftNow();
    expect(v.rider).toMatchObject({ short_repaid_minor: 70_000, door_returned_minor: 70_000 });
    balances(v);
    d.h.hub.clock.advance(60_000);
    const now = d.h.hub.clock.branchNow();
    expect(deliveryReport(d.db(), branchConfig()!, { business_date: d.h.hub.deps.state.get().business_day!.business_date, opened_at: now, issued_at: now + 1 })).toEqual({});
  });
});

describe('[12r R9b, DP-12, DP-12b] "Not received" on the X and Z', () => {
  it('one line per choice; without a payment made at the door the report is as before', async () => {
    const [a, b, c] = [await tapped(), await tapped(), await tapped()];
    for (const x of [a, b, c]) ok(await d.settle([x.order_id], 0, tick(x)));
    expect((await xReport()).not_received).toEqual({ count: 0, amount_minor: 0 });
    await verify(a, 'cashier');
    await verify(b, 'rider');
    await verify(c, 'rider');
    const report = await xReport();
    expect(report.not_received).toEqual({ count: 3, amount_minor: a.jc * 3, marked_by: [MANAGER], by_charge: [{ charge: 'cashier', count: 1, amount_minor: a.jc }, { charge: 'rider', count: 2, amount_minor: a.jc * 2 }] });
    const paper = text(buildReportDoc(report, {}, { width_cols: 48, currency_exponent: 2, utc_offset_ms: 0 }));
    expect(paper).toContain('By cashier (1)');
    expect(paper).toContain('By rider (2)');
    expect(paper).not.toContain('By restaurant (');
    expect(() => ZReportIssuedPayload.shape.report.parse({ ...report, kind: 'z', z_no: 1, open_bills: [] })).not.toThrow();
  });

  it('taken off the cashier after her shift closed: a line with a plus, "taken off by"', async () => {
    const a = await tapped();
    ok(await d.settle([a.order_id], 0, tick(a)));
    await verify(a, 'cashier');
    d.h.hub.clock.advance(1_000);
    await countShift();
    d.h.hub.clock.advance(1_000);
    await verify(a, 'restaurant');
    const report = await xReport();
    expect(report.shifts.find((s) => s.staff_id === SANA)).toMatchObject({ not_received_minor: a.jc, after_close: [{ mode_name: 'JazzCash', amount_minor: -a.jc, by_staff_id: MANAGER }] });
    const paper = buildReportDoc(report, { [SANA]: 'Sana', [MANAGER]: 'Tariq' }, { width_cols: 48, currency_exponent: 2, utc_offset_ms: 0 });
    expect(text(paper)).toMatch(/taken off by/);
    expect(text(paper)).toContain(`+${(a.jc / 100).toLocaleString('en-US')}`);
  });
});
