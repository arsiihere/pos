// 05 v1.0.64 row D2 (desk lead D2; GAPS DN-G5): "+ new items" after a kept ask. The open-bills row of a dine-in seating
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
const round = (seating_id: string, line: string) => {
  hub.clock.advance(1_000);
  return appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan }] }).order_id;
};

describe('[05 v1.0.64 D2] "+ new items" after a kept ask', () => {
  it('[D2-1] ask at t1 → round 2 → the row keeps t1 and its place, new_items; the round before the ask alone → false', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_A', holder_staff_id: STAFF.orderTaker });
    round('SEAT_A', 'A1');
    expect((await rowOf('SEAT_A')).new_items).toBe(false);
    requestBill(VX.tables.T5, 'SEAT_A');
    const askedAt = hub.clock.branchNow();
    expect(await rowOf('SEAT_A')).toMatchObject({ asked_at: askedAt, new_items: false });
    round('SEAT_A', 'A2');
    expect(await rowOf('SEAT_A')).toMatchObject({ asked_at: askedAt, new_items: true });
  });

  it('[D2-2] a bill row (ensure bill) carries it too; a check bill printed after the new round clears it; a later round sets it again', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_B', holder_staff_id: STAFF.orderTaker });
    round('SEAT_B', 'B1');
    requestBill(VX.tables.T5, 'SEAT_B');
    const bill_id = await ensure({ seating_id: 'SEAT_B' });
    round('SEAT_B', 'B2');
    expect(await rowOf('SEAT_B')).toMatchObject({ bill_id, new_items: true });
    printCheck(bill_id);
    expect((await rowOf('SEAT_B')).new_items).toBe(false);
    round('SEAT_B', 'B3');
    expect((await rowOf('SEAT_B')).new_items).toBe(true);
  });

  it('[D2-3] a seating that never asked: never new_items, whatever rounds come', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_C', holder_staff_id: STAFF.orderTaker });
    round('SEAT_C', 'C1');
    round('SEAT_C', 'C2');
    expect(await rowOf('SEAT_C')).toMatchObject({ asked_at: null, new_items: false });
  });

  it('[D2-4] a cancelled round after the ask is not a new item', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_D', holder_staff_id: STAFF.orderTaker });
    round('SEAT_D', 'D1');
    requestBill(VX.tables.T5, 'SEAT_D');
    const o2 = round('SEAT_D', 'D2');
    expect((await rowOf('SEAT_D')).new_items).toBe(true);
    append([{ stream_type: 'order', stream_id: o2, event_type: 'OrderCancelled', payload: { order_id: o2 } }]);
    expect((await rowOf('SEAT_D')).new_items).toBe(false);
  });

  it('[D2-5] takeaway rows are never new_items; open-bills stays 5 statements (⚠️ 05 v1.0.70 QA12-3: + the give-backs; ⚠️ 05 v1.0.76 QA17-8: + the open day DR)', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_E', holder_staff_id: STAFF.orderTaker });
    round('SEAT_E', 'E1');
    requestBill(VX.tables.T5, 'SEAT_E');
    round('SEAT_E', 'E2');
    appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.cashier, lines: [{ order_item_id: 'TK1', item_id: VX.drink, quantity: 1 }] });
    const { rows } = await openBills();
    expect(rows.filter((r) => r.seating_id === null).every((r) => r.new_items === false)).toBe(true);
    expect(rows.find((r) => r.seating_id === 'SEAT_E')?.new_items).toBe(true);
    const probe = statementCounter(hub.deps.readDb);
    await hub.app.inject({ method: 'GET', url: '/queries/open-bills?__zod_fail=1', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    const base = probe.count;
    const { statements } = await openBills();
    expect(statements - base).toBe(5); // ⚠️ 05 v1.0.70 QA12-3: + the give-backs (3 → 4); ⚠️ 05 v1.0.76 QA17-8: + the day's DR (4 → 5)
  });

  it('[D2-6] a merge keeps the earliest ask (02a DN-5d): S2 asked at t1, S1 at t2, S2 absorbed into S1 → the row asks at t1; a round between t1 and t2 on S1 is new against t1', async () => {
    await start();
    openSeating(hub, { table_id: VX.tables.T5, seating_id: 'SEAT_F1', holder_staff_id: STAFF.orderTaker });
    openSeating(hub, { table_id: VX.tables.T6, seating_id: 'SEAT_F2', holder_staff_id: STAFF.orderTaker });
    round('SEAT_F1', 'F1');
    const o2 = round('SEAT_F2', 'F2');
    requestBill(VX.tables.T6, 'SEAT_F2');
    const t1 = hub.clock.branchNow();
    round('SEAT_F1', 'F3'); // after t1, before S1's own ask
    requestBill(VX.tables.T5, 'SEAT_F1');
    expect((await rowOf('SEAT_F1')).new_items).toBe(false); // against its own (later) ask
    append([
      {
        stream_type: 'table',
        stream_id: VX.tables.T5,
        event_type: 'TablesMerged',
        payload: { into_seating_id: 'SEAT_F1', into_table_id: VX.tables.T5, table_ids: [VX.tables.T6], absorbed_seating_id: 'SEAT_F2', order_ids: [o2], by_staff_id: STAFF.orderTaker },
      },
    ]);
    expect(await rowOf('SEAT_F1')).toMatchObject({ asked_at: t1, new_items: true });
    expect((await openBills()).rows.some((r) => r.seating_id === 'SEAT_F2')).toBe(false);
  });
});
