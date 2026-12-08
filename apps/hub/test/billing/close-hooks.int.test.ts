// 08 v1.4 Part C §4.5 row Q-1 (05 v1.0.74): the bill-close appender list. `CloseSplit` calls every registered appender
// at the last open split, after `OrdersBilled` / `BillClosed`, in the same `drafts` (one append, one transaction). Not
// at an earlier split, not on `BillClosedEmpty`. The registry mirrors close-business-day's day-close appenders: kept in
// order, a repeat registration ignored, `reset` for tests. Real commands over HTTP; the in-test appender appends a
// schema-valid `OrderCosted` (08c's own appender is task b1).
import { draftOf, OrderCosted, type EventDraft } from '@pos/events';
import { ORDER_COSTED_FIXTURES } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerBillCloseAppender, resetBillCloseAppenders, runBillCloseAppenders, type BillCloseAppender } from '../../src/billing/close-hooks';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import type { CommandCtx, CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, dineInTwoRounds, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

type Call = { bill_id: string; order_ids: string[]; hasTx: boolean };

let hub: TestHub;
let cashier: Who;
const calls: Call[] = [];

/** The in-test appender: records its input and appends one `OrderCosted` on the bill's first order. */
const recorder: BillCloseAppender = (ctx, input) => {
  calls.push({ ...input, hasTx: typeof ctx.tx?.append === 'function' });
  const payload = { ...ORDER_COSTED_FIXTURES.dineInBillClose, order_id: input.order_ids[0]!, bill_id: input.bill_id };
  return [draftOf(OrderCosted, { stream_type: 'order', stream_id: input.order_ids[0]!, payload, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId })];
};

afterEach(async () => {
  resetBillCloseAppenders();
  calls.length = 0;
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

describe('[08c §4.5 Q-1] the bill-close appender registry', () => {
  const ctx = {} as CommandCtx;
  const input = { bill_id: 'B1', order_ids: ['O1'] };
  const draft = (tag: string): EventDraft => ({ event_type: tag }) as unknown as EventDraft;

  it('[08c Q-1] no appender → no drafts', () => {
    expect(runBillCloseAppenders(ctx, input)).toEqual([]);
  });

  it('[08c Q-1] the registration order is kept; a repeat registration is ignored', () => {
    const a: BillCloseAppender = () => [draft('A')];
    const b: BillCloseAppender = () => [draft('B1'), draft('B2')];
    registerBillCloseAppender(a);
    registerBillCloseAppender(b);
    registerBillCloseAppender(a);
    expect(runBillCloseAppenders(ctx, input).map((d) => d.event_type)).toEqual(['A', 'B1', 'B2']);
  });

  it('[08c Q-1] each appender gets the ctx and the input', () => {
    const seen: unknown[] = [];
    registerBillCloseAppender((c, i) => {
      seen.push([c, i]);
      return [];
    });
    runBillCloseAppenders(ctx, input);
    expect(seen).toEqual([[ctx, input]]);
  });

  it('[08c Q-1] reset empties the list', () => {
    registerBillCloseAppender(() => [draft('A')]);
    resetBillCloseAppenders();
    expect(runBillCloseAppenders(ctx, input)).toEqual([]);
  });
});

describe('[08c §4.5 Q-1; 05 v1.0.74 §6.12] CloseSplit calls the appenders at the last open split only', () => {
  beforeEach(async () => {
    registerFiscalAdapter(noneAdapter);
    hub = await startBilling({ open: false });
    openDay(hub, { menu: voidsMenu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
    ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
    // ⚠️ 08c §4.5 Q-2 (run 2 n-11): the test hub registers 08c's bill-close appender (b1) as the boot does; this file
    // tests the 05 list itself with its in-test recorder only
    resetBillCloseAppenders();
    registerBillCloseAppender(recorder);
  });

  function ok(r: Reply): Reply {
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    return r;
  }
  async function splitTotals(seating_id: string): Promise<number[]> {
    const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as { data: BillView }).data.splits.map((s) => s.totals.as_paid.total_minor);
  }
  async function payAndClose(seating_id: string, split_no: number, amount: number): Promise<Reply> {
    const bill_ref = { seating_id };
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: amount }));
    return ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref, split_no, expected_total_minor: amount }));
  }

  it('[08c Q-1] a 2-split bill of 2 orders: split 1 calls nothing; split 2 calls with { bill_id, order_ids }, the drafts after OrdersBilled / BillClosed in the same append', async () => {
    const s = dineInTwoRounds(hub, { prefix: 'QH' });
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id: s.seating_id }, mode: 'equal', n: 2 }));
    const [t1, t2] = await splitTotals(s.seating_id);

    const first = await payAndClose(s.seating_id, 1, t1!);
    expect(first.events.map((e) => e.event_type)).not.toContain('OrdersBilled');
    expect(calls).toEqual([]);
    expect(first.events.map((e) => e.event_type)).not.toContain('OrderCosted');

    const last = await payAndClose(s.seating_id, 2, t2!);
    const bill_id = hub.deps.db.prepare('SELECT bill_id FROM bills WHERE seating_id = ?').pluck().get(s.seating_id) as string;
    expect(calls).toHaveLength(1);
    expect({ ...calls[0]!, order_ids: [...calls[0]!.order_ids].sort() }).toEqual({ bill_id, order_ids: s.rounds.map((r) => r.order_id).sort(), hasTx: true });
    const types = last.events.map((e) => e.event_type);
    expect(types.filter((t) => t === 'OrderCosted')).toHaveLength(1);
    const at = types.indexOf('OrderCosted');
    expect(at).toBeGreaterThan(types.indexOf('OrdersBilled'));
    expect(at).toBeGreaterThan(types.indexOf('BillClosed'));
    expect(types.indexOf('BillClosed')).toBeGreaterThan(-1);
    // one append: the events log's tail is exactly this close's events, the appended one in its place
    const tail = hub.deps.db.prepare('SELECT event_type FROM events ORDER BY seq DESC LIMIT ?').pluck().all(types.length) as string[];
    expect(tail.reverse()).toEqual(types);
    const costed = last.events[at]!;
    expect(costed).toMatchObject({ stream_type: 'order', stream_id: calls[0]!.order_ids[0], payload: { bill_id } });
    expect(hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'OrderCosted'`).pluck().get()).toBe(1);
  });

  it('[08c Q-1] the same transaction: an appender that throws at the last split rolls the whole close back', async () => {
    const s = dineInTwoRounds(hub, { prefix: 'QT' });
    ok(await post(hub, cashier, 'set-splits', 'SetSplits', { bill_ref: { seating_id: s.seating_id }, mode: 'equal', n: 2 }));
    const [t1, t2] = await splitTotals(s.seating_id);
    await payAndClose(s.seating_id, 1, t1!);
    registerBillCloseAppender(() => {
      throw new Error('appender failed');
    });
    const bill_ref = { seating_id: s.seating_id };
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: 2, mode_id: 'cash', direction: 'in', amount_minor: t2! }));
    const count = (type: string) => hub.deps.db.prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type);
    const invoicesBefore = count('InvoiceIssued');
    const r = await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: 2, expected_total_minor: t2! });
    expect(r.status).toBe(500);
    expect(calls).toHaveLength(1); // the recorder ran, then the thrower
    expect({ invoices: count('InvoiceIssued'), billed: count('OrdersBilled'), closed: count('BillClosed'), costed: count('OrderCosted') }).toEqual({ invoices: invoicesBefore, billed: 0, closed: 0, costed: 0 });
  });

  it('[08c Q-1] a takeaway (no seating) last close calls the appender too; the close is exactly one tx.append', async () => {
    const def = commandRegistry(hub.app).byPath('close-split') as CommandDef;
    let appends = 0;
    const original = def.handle;
    def.handle = (ctx, payload, cmd) => {
      const tx = ctx.tx;
      const real = tx.append.bind(tx);
      const counted = (drafts: Parameters<typeof tx.append>[0]) => {
        appends += 1;
        return real(drafts);
      };
      return original.call(def, { ...ctx, tx: new Proxy(tx, { get: (t, k) => (k === 'append' ? counted : Reflect.get(t, k)) }) } as CommandCtx, payload, cmd);
    };
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'QK_N', item_id: FX.naan }] });
    const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    const total = (res.json() as { data: BillView }).data.splits[0]!.totals.as_paid.total_minor;
    ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total }));
    const r = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: total }));
    expect(appends).toBe(1);
    const bill_id = r.events.find((e) => e.event_type === 'InvoiceIssued')!.stream_id;
    expect(calls).toEqual([{ bill_id, order_ids: [order_id], hasTx: true }]);
    const types = r.events.map((e) => e.event_type);
    expect(types.indexOf('OrderCosted')).toBeGreaterThan(types.indexOf('OrdersBilled'));
    expect(types).not.toContain('BillClosed'); // no seating: no 02a BillClosed
  });

  it('[08c Q-1] the empty close (BillClosedEmpty) calls no appender', async () => {
    const seating_id = 'SEAT_QE';
    openSeating(hub, { table_id: VX.tables.T4, seating_id });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'QE_N', item_id: FX.naan }] });
    const p = ok(await post(hub, cashier, 'add-payment', 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 1_000 }));
    const taker = signIn(hub, STAFF.orderTaker);
    ok(await post(hub, taker, 'remove-items', 'RemoveItems', { order_id, seating_id, lines: [{ order_item_id: 'QE_N' }] }));
    ok(await post(hub, cashier, 'remove-payment', 'RemovePayment', { payment_id: p.result!['payment_id'], reason_code: 'wrong_amount' }));
    const r = ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { seating_id }, split_no: 1, expected_total_minor: 0 }));
    expect(r.events.map((e) => e.event_type)).toContain('BillClosedEmpty');
    expect(calls).toEqual([]);
    expect(r.events.map((e) => e.event_type)).not.toContain('OrderCosted');
  });
});
