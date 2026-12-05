import type { EventDraft, PosEvent } from '@pos/events';
import { aBillOpened, aBillReopened, aCheckBillPrinted, anInvoiceIssued } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { billingProjection } from '../../src/billing/projections/billing';
import { billTileMarks } from '../../src/billing/tile-marks';
import { createProjectionRegistry } from '../../src/projections/registry';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { statementCounter } from '../helpers/statement-counter';
import { ackCheckPrint } from '../helpers/check-ack';

// 05 §6.4a (R-30, row T-4), #6b reader half: billTileMarks(db, seating_ids) → per seating { reopened, check_printed_at }
// in 1 statement (seatings ⋈ json_each LEFT JOIN bills, open and not absorbed). Real events: 02a TableOpened /
// BillRequested / TablesMerged and the 05 events, folded by the hub's projections.

let hub: TestHub;

beforeEach(async () => {
  hub = await createTestHub();
});

afterEach(async () => {
  await hub.close();
});

type Draft = Omit<EventDraft, 'occurred_at' | 'actor_id' | 'device_id'>;

function append(...drafts: Draft[]): number {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  hub.deps.writer.run((tx) => tx.append(drafts.map((x) => ({ ...x, occurred_at: now, actor_id: 'S_CASH', device_id: 'D_FIXTURE' }))));
  return now;
}

const d = (built: PosEvent, payload: Record<string, unknown>): Draft => ({
  stream_type: built.stream_type,
  stream_id: (payload['bill_id'] as string | undefined) ?? built.stream_id,
  event_type: built.event_type,
  schema_version: built.schema_version,
  payload: { ...(built.payload as Record<string, unknown>), ...payload },
});
const table = (table_id: string, event_type: string, payload: Record<string, unknown>): Draft => ({
  stream_type: 'table',
  stream_id: table_id,
  event_type,
  schema_version: 1,
  payload,
});

const seat = (n: number) => `SEAT${n}`;
const openSeat = (n: number): Draft => table(`T${n}`, 'TableOpened', { table_id: `T${n}`, seating_id: seat(n), holder_staff_id: 'S_WAIT', party_size: null });
const opened = (bill_id: string, seating_id: string) => d(aBillOpened(), { bill_id, seating_id });
let invoiceNo = 0;
const close = (bill_id: string) => {
  invoiceNo += 1;
  return d(anInvoiceIssued(), {
    invoice_id: `I${invoiceNo}`,
    number: invoiceNo,
    invoice_ref: `AC1-S${invoiceNo}`,
    bill_id,
    split_no: 1,
    payment_ids: [],
    discount_line_ids: null,
  });
};

/** ⚠️ 05 v1.0.65 QA10-1: a real print = the CheckBillPrinted tap and the printer's ack of its job (the chip's time) */
function printed(bill_id: string): number {
  const at = append(d(aCheckBillPrinted(), { bill_id }));
  ackCheckPrint(hub.deps.db, bill_id, at);
  return at;
}

const marks = (ids: string[]) => Object.fromEntries(billTileMarks(hub.deps.db, ids));

describe('[05 #6b reader half] billTileMarks', () => {
  // ⚠️ 05 v1.0.65 QA10-1 (R10-1): a tap whose print never acked (printer off) → no chip
  it('[05 v1.0.65 QA10-1 R10-1] CheckBillPrinted with no ack (printer off) → no chip; the ack → the chip at the PRINT time', () => {
    append(openSeat(8), opened('B8', seat(8)));
    append(d(aCheckBillPrinted(), { bill_id: 'B8' }));
    expect(marks([seat(8)])[seat(8)]?.check_printed_at ?? null).toBeNull();
    hub.clock.advance(60_000);
    const ackAt = hub.clock.branchNow();
    ackCheckPrint(hub.deps.db, 'B8', ackAt);
    expect(marks([seat(8)])[seat(8)]).toEqual({ reopened: false, check_printed_at: ackAt });
  });

  it('[05 #6b; 02a v1.1.14 DN-20] reopened while the reopened bill is open; check_printed_at = CheckBillPrinted only (an ask is no print, R7-4 / R8-14); absorbed / closed bills give no mark', () => {
    for (const n of [1, 2, 3, 4, 5, 6]) append(openSeat(n));
    // 1: printed check bill
    append(opened('B1', seat(1)));
    const printedAt = printed('B1');
    // 2: RequestBill alone (02a's bill_requested_at)
    const requestedAt = append(table('T2', 'BillRequested', { seating_id: seat(2), table_id: 'T2', by_staff_id: 'S_WAIT' }));
    // 3: reopened (PARTLY_PAID-like: closed then reopened corrections on an open seating), open again
    append(opened('B3', seat(3)));
    append(close('B3'));
    append(d(aBillReopened(), { bill_id: 'B3', mode: 'corrections' }));
    // 4: reopened, then closed again → cleared
    append(opened('B4', seat(4)));
    append(close('B4'));
    append(d(aBillReopened(), { bill_id: 'B4', mode: 'full' }));
    append(close('B4'));
    // 5: printed, then absorbed into 6 → no mark on 5 from the absorbed bill
    append(opened('B5', seat(5)));
    printed('B5');
    append(opened('B6', seat(6)));
    append(table('T6', 'TablesMerged', { into_seating_id: seat(6), into_table_id: 'T6', table_ids: ['T5'], absorbed_seating_id: seat(5), order_ids: [], by_staff_id: 'S_MGR' }));
    // ⚠️ 02a v1.1.14 DN-20 (R8-14): a later ask on seating 1 does not move its print time
    const laterRequest = append(table('T1', 'BillRequested', { seating_id: seat(1), table_id: 'T1', by_staff_id: 'S_WAIT' }));

    const ids = [1, 2, 3, 4, 5, 6].map(seat);
    const got = marks(ids);
    const at = (id: string) => got[id] ?? { reopened: false, check_printed_at: null };
    expect(at(seat(1))).toEqual({ reopened: false, check_printed_at: printedAt });
    expect(at(seat(2))).toEqual({ reopened: false, check_printed_at: null });
    expect(requestedAt).toBeGreaterThan(0);
    expect(at(seat(3))).toEqual({ reopened: true, check_printed_at: null });
    expect(at(seat(4))).toEqual({ reopened: false, check_printed_at: null });
    expect(at(seat(5))).toEqual({ reopened: false, check_printed_at: null });
    expect(at(seat(6))).toEqual({ reopened: false, check_printed_at: null });
    expect(printedAt).toBeLessThan(laterRequest);
    // a seating with neither mark may be left out, never answered with other keys
    for (const v of Object.values(got)) expect(Object.keys(v).sort()).toEqual(['check_printed_at', 'reopened']);
    expect(marks([])).toEqual({});

    // a rebuild of billing gives the same marks
    hub.deps.db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'billing'`).run();
    const registry = createProjectionRegistry();
    registry.register(billingProjection());
    registry.catchUp(hub.deps.db, hub.deps.config.provisioned!.branch_id);
    expect(marks(ids)).toEqual(got);
  });

  it('[05 #6b, #91] 1 statement for 1 and for 40 open seatings', () => {
    const drafts: Draft[] = [];
    for (let n = 1; n <= 40; n += 1) drafts.push(openSeat(n), opened(`B${n}`, seat(n)), d(aCheckBillPrinted(), { bill_id: `B${n}` }));
    const at = append(...drafts);
    for (let n = 1; n <= 40; n += 1) ackCheckPrint(hub.deps.db, `B${n}`, at);
    const counter = statementCounter(hub.deps.db);
    counter.reset();
    expect(billTileMarks(hub.deps.db, [seat(1)]).size).toBe(1);
    expect(counter.count).toBe(1);
    counter.reset();
    const all = billTileMarks(hub.deps.db, Array.from({ length: 40 }, (_, i) => seat(i + 1)));
    expect(counter.count).toBe(1);
    expect(all.size).toBe(40);
    for (const m of all.values()) expect(m.check_printed_at).toEqual(expect.any(Number));
  });

  // ⚠️ 02a v1.1.14 §6.17 DN-20 (desk QA8 R8-14; tests 104 – 106, was DN-T37 – DN-T39): the chip only from a real Check bill
  // print of the table's CURRENT seating. Paid, an ask, a reopen, a new seating or a join never set it.
  describe('[02a DN-20, R8-14] check_printed_at only from a real print of the current seating', () => {
    const closed = (n: number) => table(`T${n}`, 'BillClosed', { seating_id: seat(n) });
    const asked = (n: number) => table(`T${n}`, 'BillRequested', { seating_id: seat(n), table_id: `T${n}`, by_staff_id: 'S_WAIT' });
    const at = (id: string) => marks([id])[id] ?? { reopened: false, check_printed_at: null };

    it('[R8-14 after Paid] asked, then Paid (no print) → no chip; T2 / T14 right after Paid', () => {
      append(openSeat(2), opened('B2', seat(2)));
      append(asked(2));
      append(close('B2'), closed(2));
      expect(at(seat(2)).check_printed_at).toBeNull();
    });

    it('[R8-14 ask without print] an ask alone (T11, T12) → no chip; a second ask → still none', () => {
      append(openSeat(11), opened('B11', seat(11)));
      append(asked(11));
      append(asked(11));
      expect(at(seat(11)).check_printed_at).toBeNull();
    });

    it('[R8-14 new seating] printed and paid on G5, then a new seating on the same table → no chip on the new one', () => {
      append(openSeat(5), opened('B5', seat(5)));
      printed('B5');
      append(close('B5'), closed(5));
      append(table('T5', 'TableCleaned', { seating_id: seat(5), table_ids: ['T5'], reason: 'cleaned', by_staff_id: 'S_WAIT' }));
      append(table('T5', 'TableOpened', { table_id: 'T5', seating_id: 'SEAT5b', holder_staff_id: 'S_WAIT', party_size: 2 }));
      append(opened('B5b', 'SEAT5b'));
      expect(at('SEAT5b').check_printed_at).toBeNull();
    });

    it('[R8-14 reopen] Paid, then reopened, with no print ever → no chip', () => {
      append(openSeat(7), opened('B7', seat(7)));
      append(asked(7));
      append(close('B7'), closed(7));
      append(d(aBillReopened(), { bill_id: 'B7', mode: 'full' }));
      expect(at(seat(7)).check_printed_at).toBeNull();
    });

    it('[R8-14 joined] G5 printed joined into G6 (not printed, asked) → no chip on the merged seating; a print on it → chip', () => {
      append(openSeat(4), openSeat(6), opened('B4', seat(4)), opened('B6', seat(6)));
      printed('B4');
      append(asked(6));
      append(table('T6', 'TablesMerged', { into_seating_id: seat(6), into_table_id: 'T6', table_ids: ['T4'], absorbed_seating_id: seat(4), order_ids: [], by_staff_id: 'S_MGR' }));
      expect(at(seat(6)).check_printed_at).toBeNull();
      const at6 = printed('B6');
      expect(at(seat(6)).check_printed_at).toBe(at6);
    });

    it('[R8-14 real print] a Check bill print on the current seating → the chip time', () => {
      append(openSeat(9), opened('B9', seat(9)));
      const at9 = printed('B9');
      expect(at(seat(9))).toEqual({ reopened: false, check_printed_at: at9 });
    });
  });
});
