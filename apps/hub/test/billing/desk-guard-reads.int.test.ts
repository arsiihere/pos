// 05 v1.0.40 (owner 2026-11-29 DESK-QA) lane D reads: DG-10 (#64j, B6 split by items with split-line parts),
// DG-12 (#64l, B10 X open bills from §6.2's one source), DG-14 (#64n, B22 request details carry the identifier).
import { afterEach, describe, expect, it } from 'vitest';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, drawerDevice, FX, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: voidsMenu(), stock: { [FX.stock]: 0, [VX.naanStock]: 0 } });
  cashier = signIn(hub, STAFF.cashier);
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

async function view(qs: Record<string, string>): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?${new URLSearchParams(qs).toString()}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode).toBe(200);
  return (res.json() as { data: BillView }).data;
}

const setSplits = (payload: Record<string, unknown>): Promise<Reply> => post(hub, cashier, 'set-splits', 'SetSplits', payload);

/** QA B6: a takeaway with 2 × Roghni naan (two one-unit parts of one split line), a karahi and a second naan line ×2. */
function b6Bill(prefix: string): { order_id: string; naan: [string, string]; karahi: string; other: string } {
  const naan: [string, string] = [`${prefix}N`, `${prefix}N-p2`];
  const karahi = `${prefix}K`;
  const other = `${prefix}M`;
  const o = appendOrder(hub, {
    order_type: 'takeaway',
    placed_by: STAFF.orderTaker,
    lines: [
      ...naan.map((order_item_id) => ({ order_item_id, item_id: FX.naan, item: { part_of: naan[0] } })),
      { order_item_id: karahi, item_id: FX.piece },
      { order_item_id: other, item_id: FX.naan, quantity: 2 },
    ],
  });
  return { order_id: o.order_id, naan, karahi, other };
}

describe('[05 v1.0.40 DG-10, #64j] B6 split by items with a split line (2 × Roghni naan)', () => {
  it('[05 #64j] 1+1, 2+0 and 0+2 of the naan parts all save', async () => {
    await start();
    const b = b6Bill('B6');
    const v = await view({ order_id: b.order_id });
    const units = new Map(v.lines.map((l) => [l.order_item_id, l.units]));
    expect([units.get(b.naan[0]), units.get(b.naan[1]), units.get(b.other)]).toEqual([1, 1, 2]);
    const plans: Array<[string[], string[]]> = [
      [[b.naan[0], b.karahi], [b.naan[1], b.other]],
      [[b.naan[0], b.naan[1], b.karahi], [b.other]],
      [[b.karahi], [b.naan[0], b.naan[1], b.other]],
    ];
    for (const [one, two] of plans) {
      const lines = (ids: string[]) => ids.map((order_item_id) => ({ order_item_id, units: units.get(order_item_id)! }));
      const r = await setSplits({ bill_ref: { order_id: b.order_id }, mode: 'items', splits: [{ split_no: 1, lines: lines(one) }, { split_no: 2, lines: lines(two) }] });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
    }
  });

  it('[05 #64j] part-paid (equal split, split 1 closed): an item plan naming every unit again is refused', async () => {
    await start();
    const device = drawerDevice(hub, 'Counter kiosk');
    const who = signInOn(hub, STAFF.cashier, device);
    expect((await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true })).status).toBe(200);
    const b = b6Bill('PP');
    const ref = { order_id: b.order_id };
    expect((await post(hub, who, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 })).status).toBe(200);
    const v0 = await view(ref);
    const due = v0.splits[0]!.totals.cash.total_minor;
    expect((await post(hub, who, 'add-payment', 'AddPayment', { bill_ref: ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due })).status).toBe(200);
    const c = await post(hub, who, 'close-split', 'CloseSplit', { bill_ref: ref, split_no: 1, expected_total_minor: due });
    expect(c.status, JSON.stringify(c.error)).toBe(200);
    const v = await view(ref);
    // an equal close invoices a share of every unit: nothing is left for an item plan (the QA "placed more than once")
    expect(v.lines.map((l) => [l.order_item_id, l.units, l.closed_units])).toEqual([
      [b.naan[0], 1, 1],
      [b.naan[1], 1, 1],
      [b.karahi, 1, 1],
      [b.other, 2, 2],
    ]);
    const r = await setSplits({ bill_ref: ref, mode: 'items', splits: [{ split_no: 2, lines: [{ order_item_id: b.karahi, units: 1 }] }, { split_no: 3, lines: [{ order_item_id: b.naan[0], units: 1 }] }] });
    expect(r.status).toBe(422);
    expect(r.error).toMatchObject({ code: 'BILL_SPLIT_INVALID', details: { reason: 'units_exceed' } });
  });
});

describe('[05 v1.0.40 DG-12, #64l] B10: the X lists the open bills of §6.2, one source with the Cash desk', () => {
  it('[05 #64l] paid-and-closed tokens are not "open now"; an open token and a reopened token are; count = rows = the Cash desk rows', async () => {
    registerFiscalAdapter(noneAdapter);
    try {
      hub = await startBilling({ stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
      const kiosk = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter kiosk'));
      const manager = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Office'));
      const ok = (r: Reply): Reply => {
        expect(r.status, JSON.stringify(r.error)).toBe(200);
        return r;
      };
      ok(await post(hub, kiosk, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
      const token = (line: string) => appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.cashier, lines: [{ order_item_id: line, item_id: VX.drink, quantity: 1 }] }).order_id;
      const read = async <T,>(who: Who, url: string): Promise<T> => {
        const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
        expect(res.statusCode, res.body).toBe(200);
        return (res.json() as { data: T }).data;
      };
      const payAndClose = async (order_id: string): Promise<string> => {
        const v = await read<BillView>(kiosk, `/queries/bill?order_id=${order_id}`);
        const due = v.splits[0]!.totals.cash.total_minor;
        ok(await post(hub, kiosk, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due }));
        ok(await post(hub, kiosk, 'close-split', 'CloseSplit', { bill_ref: { order_id }, split_no: 1, expected_total_minor: due }));
        return hub.deps.db.prepare('SELECT bill_id FROM bill_orders WHERE order_id = ?').pluck().get(order_id) as string;
      };
      const paid1 = token('X1');
      const paid2 = token('X2');
      const open = token('X3');
      const reopened = token('X4');
      await payAndClose(paid1);
      await payAndClose(paid2);
      const bill4 = await payAndClose(reopened);
      ok(await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id: bill4, reason_code: 'wrong_payment_mode' }));

      const desk = (await read<{ bills: Array<{ identifier: string }> }>(manager, '/queries/open-bills')).bills.map((b) => b.identifier).sort();
      const x = await read<{ report: { open_bills: Array<{ identifier: string }> } }>(manager, '/queries/x-report');
      const tokenOf = (id: string) => `#${hub.deps.db.prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(id) as number}`;
      expect(desk).toEqual([tokenOf(open), tokenOf(reopened)].sort());
      expect(x.report.open_bills.map((b) => b.identifier).sort()).toEqual(desk);
    } finally {
      resetFiscalAdapters();
    }
  });
});

describe('[05 v1.0.40 DG-14, #64n] B22: a 05 request on a token names the token', () => {
  it('[05 #64n] a Cashier\'s discount request on takeaway #N carries identifier "#N" (the card shows the bill / token number); the lock has no table', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.cashier, lines: [{ order_item_id: 'DN1', item_id: FX.piece }] });
    const r = await post(hub, cashier, 'apply-discount', 'ApplyDiscount', { bill_ref: { order_id }, kind: 'percent', value: 1_000, reason_code: 'regular_customer' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const alert_id = (r.result!['pending'] as { alert_id: string }).alert_id;
    const raised = r.events.find((e) => e.event_type === 'AlertRaised' && (e.payload as { alert_id: string }).alert_id === alert_id)!.payload as { details: Record<string, unknown>; display: { table_code: string | null } };
    const token = hub.deps.db.prepare('SELECT token FROM orders WHERE order_id = ?').pluck().get(order_id) as number;
    expect(raised.details).toMatchObject({ reason: 'regular_customer', identifier: `#${token}` });
    expect(raised.display.table_code).toBeNull();
  });
});
