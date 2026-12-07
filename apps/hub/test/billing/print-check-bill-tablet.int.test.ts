// 05 v1.0.64 row D3 (GAPS DN-G19; R7-4): the tablet's "Print check bill" sends the desk's bill_ref — `PrintCheckBill
// { bill_ref: { seating_id } }` from the order taker's tablet resolves through ensure bill to the SAME open bill the desk
// prints by `{ seating_id }` / `{ bill_id }`; one bill, the CheckBillPrinted of both on it; a paid (closed) bill → 409
// BILL_NOT_OPEN. Real commands over HTTP through the hub's writer and folds, 03c's real print_config fold.
import { BillRouteSet, PrinterSaved, type EventDef, type EventDraft, type PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { OpenBillRow } from '../../src/billing/queries/open-bills';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { ackCheckJobs } from '../helpers/check-ack';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { appendOrder, FX, openSeating, post, signIn, STAFF, startBilling, VX, type Who } from './fixtures';

let hub: TestHub;
let cashier: Who;
let tablet: Who;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

type HubDraft = Omit<EventDraft, 'occurred_at' | 'actor_id' | 'device_id'>;
function hubAppend(drafts: HubDraft[]): PosEvent[] {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  return hub.deps.writer.run((tx) => tx.append(drafts.map((x) => ({ ...x, occurred_at: now, actor_id: STAFF.manager, device_id: 'D_FIXTURE' })))).appended;
}
function onHub<S extends z.ZodType>(def: EventDef<S>, payload: unknown): HubDraft {
  return { stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: def.eventType, schema_version: def.version, payload: def.payload.parse(payload) as PosEvent['payload'] };
}

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: voidsMenu(), stock: { [FX.stock]: 0, [VX.naanStock]: 0 } });
  hubAppend([
    onHub(PrinterSaved, { printer_id: 'P_COUNTER', name: 'Counter printer', connection: 'lan', address: '192.168.1.30:9100', paper_width_mm: 80, archived: false }),
    onHub(BillRouteSet, { scope: 'default', ref_id: '', printer_id: 'P_COUNTER' }),
  ]);
  cashier = signIn(hub, STAFF.cashier);
  tablet = signIn(hub, STAFF.orderTaker);
}

function seating(seating_id: string, table_id: string): void {
  openSeating(hub, { table_id, seating_id, holder_staff_id: STAFF.orderTaker });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `${seating_id}_N1`, item_id: FX.naan }] });
}
const print = (who: Who, bill_ref: Record<string, string>) => post(hub, who, 'print-check-bill', 'PrintCheckBill', { bill_ref });
const db = () => hub.deps.db;
const checkPrintedBills = (): string[] =>
  db().prepare(`SELECT stream_id FROM events WHERE event_type = 'CheckBillPrinted' ORDER BY seq`).pluck().all() as string[];

async function openBills(): Promise<OpenBillRow[]> {
  const res = await hub.app.inject({ method: 'GET', url: '/queries/open-bills', headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { bills: OpenBillRow[] } }).data.bills;
}

describe('[05 v1.0.64 D3] the tablet prints the desk\'s bill', () => {
  it('[D3-1] tablet { seating_id } and desk { seating_id } / { bill_id } → one bill; every CheckBillPrinted on it; the result names the printer', async () => {
    await start();
    seating('SEAT_T', VX.tables.T5);
    const fromTablet = await print(tablet, { seating_id: 'SEAT_T' });
    expect(fromTablet.status, JSON.stringify(fromTablet.error)).toBe(200);
    expect(fromTablet.result).toMatchObject({ printed: true, printer_name: 'Counter printer' });
    const bill_id = db().prepare('SELECT bill_id FROM bills WHERE seating_id = ?').pluck().get('SEAT_T') as string;
    expect((await print(cashier, { seating_id: 'SEAT_T' })).status).toBe(200);
    expect((await print(cashier, { bill_id })).status).toBe(200);
    expect(db().prepare('SELECT COUNT(*) FROM bills WHERE seating_id = ?').pluck().get('SEAT_T')).toBe(1);
    expect(checkPrintedBills()).toEqual([bill_id, bill_id, bill_id]);
  });

  it('[D3-2] after an ask and a new round, the tablet\'s print clears "+ new items" on the desk row and moves check_printed_at to the print', async () => {
    await start();
    seating('SEAT_N', VX.tables.T5);
    expect((await post(hub, tablet, 'request-bill', 'RequestBill', { table_id: VX.tables.T5, seating_id: 'SEAT_N' })).status).toBe(200);
    hub.clock.advance(1_000);
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_N', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'SEAT_N_N2', item_id: FX.naan }] });
    // ⚠️ 05 v1.0.65 QA10-1 (R10-1; H6-9's max(print, ask) removed): an ask is not a print — no check_printed_at yet
    const before = (await openBills()).find((r) => r.seating_id === 'SEAT_N')!;
    expect(before.new_items).toBe(true);
    expect(before.check_printed_at).toBeNull();
    hub.clock.advance(1_000);
    const printed = await print(tablet, { seating_id: 'SEAT_N' });
    expect(printed.status).toBe(200);
    // queued, not acked: nothing printed yet — the round is still new, no "Check bill printed"
    const queued = (await openBills()).find((r) => r.seating_id === 'SEAT_N')!;
    expect(queued).toMatchObject({ new_items: true, check_printed_at: null });
    // the printer acks → the stamp is the print time and "+ new items" clears
    hub.clock.advance(2_000);
    ackCheckJobs(db(), (printed.result as { bill_id: string }).bill_id, hub.clock.branchNow());
    const row = (await openBills()).find((r) => r.seating_id === 'SEAT_N')!;
    expect(row.new_items).toBe(false);
    expect(row.check_printed_at).toBe(hub.clock.branchNow());
  });

  // ⚠️ 05 v1.0.71 QA13-7 (MAJOR, the ONE ask rule): printing a check bill from ANY device marks the bill asked everywhere
  // — the hub appends 02a's own BillRequested (the fact the tablet tile, its "Bill asked" count, the phone and the desk
  // all read), once; QA13: the desk said "Bill asked 1:04", the tablet "Ordered · bill not asked", count 0
  for (const [who, label] of [['tablet', 'the tablet'], ['cashier', 'the desk']] as const) {
    it(`[QA13-7] a check bill printed from ${label} (printer off: only queued) → the seating is BILL_REQUESTED, asked once`, async () => {
      await start();
      seating('SEAT_A', VX.tables.T5);
      const r = await print(who === 'tablet' ? tablet : cashier, { seating_id: 'SEAT_A' });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      const s = db().prepare('SELECT state, bill_requested_at FROM seatings WHERE seating_id = ?').get('SEAT_A') as { state: string; bill_requested_at: number | null };
      expect(s.state).toBe('BILL_REQUESTED');
      expect(s.bill_requested_at).toBe(hub.clock.branchNow());
      const row = (await openBills()).find((x) => x.seating_id === 'SEAT_A')!;
      expect(row.asked_at).toBe(s.bill_requested_at);
      hub.clock.advance(1_000);
      expect((await print(cashier, { seating_id: 'SEAT_A' })).status).toBe(200);
      const asks = db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'BillRequested'`).pluck().get();
      expect(asks, 'asked once: a second print keeps the first ask').toBe(1);
    });
  }

  it('[D3-3] the bill paid meanwhile (closed) → the tablet gets 409 BILL_NOT_OPEN, nothing printed', async () => {
    await start();
    seating('SEAT_P', VX.tables.T5);
    expect((await print(cashier, { seating_id: 'SEAT_P' })).status).toBe(200);
    const bill_id = db().prepare('SELECT bill_id FROM bills WHERE seating_id = ?').pluck().get('SEAT_P') as string;
    db().prepare(`UPDATE bills SET state = 'closed' WHERE bill_id = ?`).run(bill_id); // as print-check-bill.int.test's closed bill
    const before = checkPrintedBills().length;
    const r = await print(tablet, { bill_id });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed' } });
    expect(checkPrintedBills().length).toBe(before);
  });
});
