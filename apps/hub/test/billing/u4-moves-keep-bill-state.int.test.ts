// ⚠️ 02a v1.1.16 / 02b v1.0.44 (desk lead 2026-12-05, after qa10-fix 05 v1.0.65 QA10-1): split / move / join from
// the U4 More sheet keep the ask, "+ new items" and the printed-ack state ("Check bill printed" only from the printer's
// ack) on the right bill. Harness of open-bills-new-items (05 v1.0.64 D2): The open-bills row of a dine-in seating
// that asked keeps its asked_at (02a v1.1.15 DN-5d) and carries `new_items` while a live line was added after
// max(the ask, the bill's own check bill); a check bill clears it; same 3 statements. Real events through the hub's
// writer, the real folds, open-bills over HTTP as the desk calls it.
import { CheckBillPrinted, draftOf, type EventDraft } from '@pos/events';
import { aCheckBillPrinted } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BillRef, ensureBill } from '../../src/billing/commands/ensure-bill';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { OpenBillRow } from '../../src/billing/queries/open-bills';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { ackCheckPrint } from '../helpers/check-ack';
import type { TestHub } from '../helpers/test-hub';
import { appendOrder, FX, openSeating, post, signIn, STAFF, startBilling, VX, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let tablet: Who;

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
  registerFiscalAdapter(noneAdapter);
  hub = await startBilling({ stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  commandRegistry(hub.app).register(TestEnsureBill);
  cashier = signIn(hub, STAFF.cashier);
  tablet = signIn(hub, STAFF.manager);
}

afterEach(async () => {
  resetFiscalAdapters();
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

async function openBills(): Promise<{ rows: OpenBillRow[]; statements: number }> {
  const counter = statementCounter(hub.deps.readDb);
  const res = await hub.app.inject({ method: 'GET', url: '/queries/open-bills', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return { rows: (res.json() as { data: { bills: OpenBillRow[] } }).data.bills, statements: counter.count };
}
const rowOf = async (seating_id: string) => (await openBills()).rows.find((r) => r.seating_id === seating_id)!;

function append(drafts: Array<Omit<EventDraft, 'occurred_at' | 'actor_id' | 'device_id' | 'schema_version'>>): void {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  hub.deps.writer.run((tx) => tx.append(drafts.map((d) => ({ schema_version: 1, ...d, occurred_at: now, actor_id: STAFF.cashier, device_id: 'D_FIXTURE' }) as EventDraft)));
}
const requestBill = (table_id: string, seating_id: string) =>
  append([{ stream_type: 'table', stream_id: table_id, event_type: 'BillRequested', payload: { seating_id, table_id, by_staff_id: STAFF.orderTaker } }]);

async function ensure(ref: Record<string, string>): Promise<string> {
  const r = await post(hub, cashier, 'test-ensure-bill', 'TestEnsureBill', { bill_ref: ref });
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r.result!.bill_id as string;
}
function printCheck(bill_id: string): void {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  const payload = CheckBillPrinted.payload.parse({ ...(aCheckBillPrinted().payload as object), bill_id });
  hub.deps.writer.run((tx) => tx.append([draftOf(CheckBillPrinted, { stream_type: 'bill', stream_id: bill_id, payload, occurred_at: now, actor_id: STAFF.cashier, device_id: 'D_FIXTURE' })]));
  // ⚠️ 05 v1.0.65 QA10-1: "a check bill prints it" = the printer's ack (check-printed.ts), so the paper is acked here
  ackCheckPrint(hub.deps.db, bill_id, now);
}

const T = VX.tables;
const ok = async (p: Promise<{ status: number; error?: unknown; result?: Record<string, unknown> | null }>) => {
  const r = await p;
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const roundBy = (seating_id: string, order_id: string, line: string) => {
  hub.clock.advance(1_000);
  return appendOrder(hub, { order_type: 'dine_in', seating_id, order_id, placed_by: STAFF.manager, lines: [{ order_item_id: line, item_id: FX.naan }] }).order_id;
};
const state = (r: OpenBillRow | undefined) => (r === undefined ? undefined : { bill_id: r.bill_id, asked_at: r.asked_at, check_printed_at: r.check_printed_at, new_items: r.new_items });

/** S7 on T7: round 1, asked, its bill printed (acked), then round 2 → "+ new items". */
async function asked7(): Promise<{ bill_id: string; askedAt: number; printedAt: number }> {
  openSeating(hub, { table_id: T.T7, seating_id: 'S7', holder_staff_id: STAFF.manager });
  roundBy('S7', 'R1', 'L1');
  requestBill(T.T7, 'S7');
  const askedAt = hub.clock.branchNow();
  const bill_id = await ensure({ seating_id: 'S7' });
  printCheck(bill_id);
  const printedAt = hub.clock.branchNow();
  roundBy('S7', 'R2', 'L2');
  expect(state(await rowOf('S7'))).toEqual({ bill_id, asked_at: askedAt, check_printed_at: printedAt, new_items: true });
  return { bill_id, askedAt, printedAt };
}

describe('[02a v1.1.16 U4; 05 v1.0.65 QA10-1] split / move / join keep the ask, + new items and the printed ack on the right bill', () => {
  it('Move T7 → T6: the same bill keeps its ask, its acked print and + new items', async () => {
    await start();
    const s = await asked7();
    await ok(post(hub, tablet, 'move-table', 'MoveTable', { from_table_id: T.T7, seating_id: 'S7', to_table_id: T.T6 }));
    const row = (await openBills()).rows.find((r) => r.seating_id === 'S7');
    expect(state(row)).toEqual({ bill_id: s.bill_id, asked_at: s.askedAt, check_printed_at: s.printedAt, new_items: true });
  });

  it('Split round 1 to T4: S7 keeps the ask, the acked print and + new items (round 2); the split-off has none of them', async () => {
    await start();
    const s = await asked7();
    roundBy('S7', 'R3', 'L3');
    const split = await ok(post(hub, tablet, 'split-seating', 'SplitSeating', { from_table_id: T.T7, seating_id: 'S7', to_table_id: T.T4, order_ids: ['R1'] }));
    const off = split.result!['new_seating_id'] as string;
    const rows = (await openBills()).rows;
    expect(state(rows.find((r) => r.seating_id === 'S7'))).toEqual({ bill_id: s.bill_id, asked_at: s.askedAt, check_printed_at: s.printedAt, new_items: true });
    expect(rows.find((r) => r.seating_id === off)).toMatchObject({ asked_at: null, check_printed_at: null, new_items: false });
  });

  it('Join S4 (T4, not asked) into S7: one row, S7\'s bill, its ask, its acked print and + new items; S4 has no row', async () => {
    await start();
    openSeating(hub, { table_id: T.T4, seating_id: 'S4', holder_staff_id: STAFF.manager });
    roundBy('S4', 'R4', 'L4');
    const s = await asked7();
    await ok(post(hub, tablet, 'merge-tables', 'MergeTables', { into_table_id: T.T7, into_seating_id: 'S7', table_id: T.T4, table_seating_id: 'S4' }));
    const rows = (await openBills()).rows;
    expect(rows.find((r) => r.seating_id === 'S4')).toBeUndefined();
    expect(state(rows.find((r) => r.seating_id === 'S7'))).toEqual({ bill_id: s.bill_id, asked_at: s.askedAt, check_printed_at: s.printedAt, new_items: true });
  });

  it('a check bill printed after the move clears + new items on the same bill (the ack, never the tap)', async () => {
    await start();
    const s = await asked7();
    await ok(post(hub, tablet, 'move-table', 'MoveTable', { from_table_id: T.T7, seating_id: 'S7', to_table_id: T.T6 }));
    printCheck(s.bill_id);
    expect(state(await rowOf('S7'))).toEqual({ bill_id: s.bill_id, asked_at: s.askedAt, check_printed_at: hub.clock.branchNow(), new_items: false });
  });
});
