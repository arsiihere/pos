// ⚠️ 12 v1.3 §3.2 (the state table), §5, §10 test 23, §11 task 6: the `delivery` projection folds, reset + replay gives
// identical tables, `delivery_texts` is never touched, `eraseCustomerDeliveryTexts` deletes only that customer's root
// address / landmark rows in 1 statement. Folded on a migrated database with the events the fold reads (only the
// fields it reads are filled: the projection is tested, not the writers).
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';
import type { PosEvent } from '@pos/events';
import { beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { DELIVERY_EVENT_TYPES, DELIVERY_TABLES, deliveryProjection } from '../../src/delivery/projection';
import { eraseCustomerDeliveryTexts } from '../../src/delivery/exports';
import { fixedClock, T } from '../../src/lib/clock';
import { statementCounter } from '../helpers/statement-counter';

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
let db: Database.Database;
let seq = 0;
const log: PosEvent[] = [];
const projection = deliveryProjection();

beforeEach(async () => {
  db = new Database(':memory:');
  await runMigrations(db, { dir: migrations, clock: fixedClock(T) });
  seq = 0;
  log.length = 0;
});

function fold(event_type: string, payload: Record<string, unknown>, at = T + seq * 1000): void {
  seq += 1;
  const e = { event_type, payload, recorded_at: at, seq, stream_type: 'delivery', stream_id: 'x', schema_version: 1 } as unknown as PosEvent;
  log.push(e);
  projection.apply(db, e, 'live');
}
const placed = (order_id: string, root: string, adds?: string) => fold('OrderPlaced', { order_id, table_key: `delivery:${root}`, ...(adds === undefined ? {} : { adds_to_order_id: adds }) });
const details = (order_id: string, customer_id = 'C1', pay_plan = 'cod') =>
  fold('DeliveryDetailsSet', { order_id, customer_id, address_id: null, area_id: 'A1', area_name: 'Lake City', pay_plan, charge_line_id: `${order_id}-chg`, charge_minor: 15_000, promised_at: T + 2_700_000, has_landmark: false, has_note: false, cod_override_alert_id: null, business_date: '2026-12-19' });
const key = (root: string) => db.prepare('SELECT state, settled_via, trip_id, rider_staff_id, settlement_id, came_back_reason FROM delivery_keys WHERE root_order_id = ?').get(root);
const dump = () => Object.fromEntries(DELIVERY_TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()]));

describe('[12 §3.2] delivery fold', () => {
  it('WAITING → OUT → DELIVERED → (close) SETTLED via desk → RiderSettled → via rider; the trip float settled; a takeaway order ignored', () => {
    fold('OrderPlaced', { order_id: 'TK1', table_key: 'takeaway:TK1' });
    placed('O1', 'O1');
    details('O1');
    placed('O2', 'O1', 'O1'); // an addition: same key
    expect(db.prepare('SELECT order_id, bill_key, is_root FROM delivery_orders ORDER BY order_id').all()).toEqual([
      { order_id: 'O1', bill_key: 'delivery:O1', is_root: 1 },
      { order_id: 'O2', bill_key: 'delivery:O1', is_root: 0 },
    ]);
    expect(key('O1')).toMatchObject({ state: 'waiting' });
    fold('TripDispatched', { trip_id: 'T1', rider_staff_id: 'R1', order_ids: ['O1'], float_minor: 200_000, shift_id: 'SH1' });
    expect(key('O1')).toMatchObject({ state: 'out', trip_id: 'T1', rider_staff_id: 'R1' });
    fold('DeliveryDelivered', { order_id: 'O1', trip_id: 'T1', delivered_at: T + 99 });
    expect(key('O1')).toMatchObject({ state: 'delivered' });
    fold('OrdersBilled', { order_ids: ['O1', 'O2'], bill_id: 'B1' });
    expect(key('O1')).toMatchObject({ state: 'settled', settled_via: 'desk' });
    fold('RiderSettled', { settlement_id: 'X1', rider_staff_id: 'R1', shift_id: 'SH1', order_ids: ['O1'], trip_ids: ['T1'], should_minor: 1, given_minor: 1, float_minor: 200_000, drawer_delta_minor: 0, short_minor: 0, extra_minor: 0, short_reason_code: null, has_note: false, approval_alert_id: null, business_date: '2026-12-19' });
    expect(key('O1')).toMatchObject({ state: 'settled', settled_via: 'rider', settlement_id: 'X1' });
    expect(db.prepare('SELECT float_settlement_id FROM delivery_trips').pluck().get()).toBe('X1');
    fold('OrdersUnbilled', { order_ids: ['O1', 'O2'], bill_id: 'B1' }); // stays SETTLED
    expect(key('O1')).toMatchObject({ state: 'settled', settled_via: 'rider' });
  });

  it('paid before delivery → SETTLED via prepaid; came back → CAME_BACK → re-dispatch; every order cancelled → CANCELLED', () => {
    placed('O1', 'O1');
    details('O1', 'C1', 'prepaid');
    fold('OrdersBilled', { order_ids: ['O1'], bill_id: 'B1' });
    fold('TripDispatched', { trip_id: 'T1', rider_staff_id: 'R1', order_ids: ['O1'], float_minor: 0 });
    fold('DeliveryDelivered', { order_id: 'O1', trip_id: 'T1', delivered_at: T });
    expect(key('O1')).toMatchObject({ state: 'settled', settled_via: 'prepaid' });
    placed('O3', 'O3');
    details('O3');
    fold('TripDispatched', { trip_id: 'T2', rider_staff_id: 'R1', order_ids: ['O3'], float_minor: 0 });
    fold('DeliveryCameBack', { order_id: 'O3', trip_id: 'T2', came_back_id: 'K1', reason: 'refused', has_note: false, came_back_at: T });
    expect(key('O3')).toMatchObject({ state: 'came_back', came_back_reason: 'refused' });
    fold('TripDispatched', { trip_id: 'T3', rider_staff_id: 'R2', order_ids: ['O3'], float_minor: 0 });
    expect(key('O3')).toMatchObject({ state: 'out', trip_id: 'T3', came_back_reason: null });
    placed('O4', 'O4');
    details('O4');
    placed('O5', 'O4', 'O4');
    fold('OrderCancelled', { order_id: 'O4' });
    expect(key('O4')).toMatchObject({ state: 'waiting' });
    fold('OrderCancelled', { order_id: 'O5' });
    expect(key('O4')).toMatchObject({ state: 'cancelled' });
  });

  it('[H4-m3] paid and every live sale invoice fully returned by units → CANCELLED; a reopened (dead) invoice is not counted', () => {
    placed('O1', 'O1');
    details('O1');
    fold('BillOpened', { bill_id: 'B1', bill_key: 'delivery:O1' });
    fold('OrdersBilled', { order_ids: ['O1'], bill_id: 'B1' });
    fold('InvoiceIssued', { invoice_id: 'I1', bill_id: 'B1', total_minor: 300_000, lines: [{ units: 2 }, { units: 1 }] });
    fold('InvoiceCredited', { ref_invoice_id: 'I1' }); // a reopen: I1 is dead
    fold('InvoiceIssued', { invoice_id: 'I2', bill_id: 'B1', total_minor: 300_000, lines: [{ units: 2 }, { units: 1 }] });
    fold('ItemsReturned', { invoice_id: 'I2', credit_minor: 200_000, lines: [{ units: 2 }] });
    expect(key('O1')).toMatchObject({ state: 'waiting' });
    fold('ItemsReturned', { invoice_id: 'I2', credit_minor: 100_000, lines: [{ units: 1 }] });
    expect(key('O1')).toMatchObject({ state: 'cancelled' });
    expect(db.prepare('SELECT invoice_id, dead, units_returned, returned_minor FROM delivery_invoices ORDER BY invoice_id').all()).toEqual([
      { invoice_id: 'I1', dead: 1, units_returned: 0, returned_minor: 0 },
      { invoice_id: 'I2', dead: 0, units_returned: 3, returned_minor: 300_000 },
    ]);
  });

  // ⚠️ 12 v1.3 test 19c (task 7a, 05 v1.0.98 BL-0; H4-n8): the 05 / 02b events of a reopen appended directly (a delivery
  // submit lands in 7b)
  it('[19c] reopen of a paid WAITING key (InvoiceCredited without return_id) → state unchanged, that invoice dead', () => {
    placed('O1', 'O1');
    details('O1', 'C1', 'prepaid');
    fold('BillOpened', { bill_id: 'B1', bill_key: 'delivery:O1' });
    fold('OrdersBilled', { order_ids: ['O1'], bill_id: 'B1' });
    fold('InvoiceIssued', { invoice_id: 'I1', bill_id: 'B1', total_minor: 300_000, lines: [{ units: 2 }, { units: 1 }] });
    const before = key('O1');
    expect(before).toMatchObject({ state: 'waiting' });
    fold('BillReopened', { bill_id: 'B1', mode: 'full' });
    fold('InvoiceCredited', { ref_invoice_id: 'I1', bill_id: 'B1' });
    fold('OrdersUnbilled', { order_ids: ['O1'], bill_id: 'B1' });
    expect(key('O1')).toEqual(before);
    expect(db.prepare('SELECT invoice_id, dead, units_returned FROM delivery_invoices').all()).toEqual([{ invoice_id: 'I1', dead: 1, units_returned: 0 }]);
  });

  it('the short ledger and permits: booked, repaid, written off; a used permit', () => {
    fold('RiderShortApproved', { alert_id: 'AL1', rider_staff_id: 'R1', requester_id: 'S1', shift_id: 'SH1', order_ids: [], trip_ids: [], given_minor: 0, should_minor: 0, short_minor: 10_000, book_as_owed: true, business_date: '2026-12-19' });
    fold('RiderSettled', { settlement_id: 'X1', rider_staff_id: 'R1', shift_id: 'SH1', order_ids: [], trip_ids: [], should_minor: 10_000, given_minor: 0, float_minor: 0, drawer_delta_minor: 0, short_minor: 10_000, extra_minor: 0, short_reason_code: 'lost', has_note: false, approval_alert_id: 'AL1', business_date: '2026-12-19' });
    fold('RiderShortBooked', { receivable_id: 'V1', settlement_id: 'X1', rider_staff_id: 'R1', shift_id: 'SH1', amount_minor: 10_000, alert_id: 'AL1', business_date: '2026-12-19' });
    fold('RiderShortRepaid', { receivable_id: 'V1', repayment_id: 'P1', rider_staff_id: 'R1', amount_minor: 4_000, mode_id: 'cash', shift_id: 'SH2', business_date: '2026-12-20' });
    fold('RiderShortWrittenOff', { receivable_id: 'V1', write_off_id: 'W1', rider_staff_id: 'R1', amount_minor: 6_000, reason_code: 'left_job', has_note: false, business_date: '2026-12-21' });
    fold('BlacklistedCodApproved', { alert_id: 'AL2', customer_id: 'C1', requester_id: 'S1', business_date: '2026-12-19' });
    fold('BlacklistedCodUsed', { alert_id: 'AL2', order_id: 'O9' });
    expect(db.prepare('SELECT amount_minor, repaid_minor, written_off_minor FROM rider_receivables').get()).toEqual({ amount_minor: 10_000, repaid_minor: 4_000, written_off_minor: 6_000 });
    expect(db.prepare('SELECT booked_as_owed FROM rider_settlements').pluck().get()).toBe(1);
    expect(db.prepare('SELECT alert_id, kind, used_by FROM delivery_permits ORDER BY alert_id').all()).toEqual([
      { alert_id: 'AL1', kind: 'rider_short', used_by: 'X1' },
      { alert_id: 'AL2', kind: 'blacklisted_cod', used_by: 'O9' },
    ]);
    expect(db.prepare('SELECT move_id, kind FROM rider_receivable_moves ORDER BY move_id').all()).toEqual([
      { move_id: 'P1', kind: 'repaid' },
      { move_id: 'W1', kind: 'written_off' },
    ]);
  });

  it('[12 #23] reset + replay → identical tables; delivery_texts untouched; the projection reads only its event list', () => {
    db.prepare("INSERT INTO delivery_texts (subject_id, field, text) VALUES ('O1', 'address_text', 'House 12')").run();
    placed('O1', 'O1');
    details('O1');
    fold('TripDispatched', { trip_id: 'T1', rider_staff_id: 'R1', order_ids: ['O1'], float_minor: 100, shift_id: 'SH1' });
    fold('DeliveryCameBack', { order_id: 'O1', trip_id: 'T1', came_back_id: 'K1', reason: 'wrong_address', has_note: true, came_back_at: T });
    fold('DeliveryAddressSet', { order_id: 'O1', area_id: 'A2', area_name: 'DHA', address_id: null, promised_at: T + 1 });
    const before = dump();
    projection.reset!(db);
    for (const table of DELIVERY_TABLES) expect(db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(), table).toBe(0);
    for (const e of log) projection.apply(db, e, 'catchup');
    expect(dump()).toEqual(before);
    expect(db.prepare('SELECT text FROM delivery_texts').pluck().all()).toEqual(['House 12']);
    expect([...projection.eventTypes]).toEqual([...DELIVERY_EVENT_TYPES]);
  });

  // 12r v0.9 §5 fold table, RC-6 – RC-9
  const outcome = (root: string) => db.prepare('SELECT state, trip_id, rider_said, bag, came_back_reason, came_back_id, came_back_at, delivered_at FROM delivery_keys WHERE root_order_id = ?').get(root);
  const cameBack = (order_id: string, trip_id: string, came_back_id: string, by?: 'rider' | 'desk') =>
    fold('DeliveryCameBack', { order_id, trip_id, came_back_id, reason: 'refused', has_note: false, came_back_at: T + 50, ...(by === undefined ? {} : { by }) });
  const trip = (trip_id: string, ...order_ids: string[]) => fold('TripDispatched', { trip_id, rider_staff_id: 'R1', order_ids, float_minor: 0 });

  it('[12r RC-8] Came back: by the rider → bag waiting; by the desk or an old event without `by` → here; DeliveryBagChecked → missing, then here; a re-send clears it', () => {
    for (const o of ['O1', 'O2', 'O3']) {
      placed(o, o);
      details(o);
    }
    trip('T1', 'O1', 'O2', 'O3');
    cameBack('O1', 'T1', 'K1', 'rider');
    cameBack('O2', 'T1', 'K2', 'desk');
    cameBack('O3', 'T1', 'K3');
    expect(['O1', 'O2', 'O3'].map((o) => (outcome(o) as { bag: string }).bag)).toEqual(['waiting', 'here', 'here']);
    fold('DeliveryBagChecked', { order_id: 'O1', trip_id: 'T1', here: false, has_note: true });
    expect(outcome('O1')).toMatchObject({ state: 'came_back', bag: 'missing' });
    fold('DeliveryBagChecked', { order_id: 'O1', trip_id: 'T1', here: true, has_note: false });
    expect(outcome('O1')).toMatchObject({ bag: 'here' });
    trip('T2', 'O1');
    expect(outcome('O1')).toMatchObject({ state: 'out', trip_id: 'T2', bag: null });
  });

  it('[12r RC-7, RC-9] rider_said kept with Delivered; after_came_back: CAME_BACK → DELIVERED, or SETTLED when paid, bag and came-back fields cleared; without it a came-back key does not move', () => {
    for (const o of ['O1', 'O2']) {
      placed(o, o);
      details(o);
    }
    trip('T1', 'O1', 'O2');
    fold('DeliveryDelivered', { order_id: 'O1', trip_id: 'T1', delivered_at: T + 9, by: 'rider', rider_said: 'cash' });
    expect(outcome('O1')).toMatchObject({ state: 'delivered', rider_said: 'cash', bag: null });
    cameBack('O2', 'T1', 'K2', 'rider');
    fold('DeliveryDelivered', { order_id: 'O2', trip_id: 'T1', delivered_at: T + 50 });
    expect(outcome('O2')).toMatchObject({ state: 'came_back', bag: 'waiting' });
    fold('DeliveryDelivered', { order_id: 'O2', trip_id: 'T1', delivered_at: T + 50, by: 'desk', after_came_back: true });
    expect(outcome('O2')).toEqual({ state: 'delivered', trip_id: 'T1', rider_said: null, bag: null, came_back_reason: null, came_back_id: null, came_back_at: null, delivered_at: T + 50 });
    placed('O3', 'O3');
    details('O3', 'C1', 'prepaid');
    fold('OrdersBilled', { order_ids: ['O3'], bill_id: 'B3' });
    trip('T3', 'O3');
    cameBack('O3', 'T3', 'K3', 'rider');
    fold('DeliveryDelivered', { order_id: 'O3', trip_id: 'T3', delivered_at: T + 50, by: 'desk', after_came_back: true });
    expect(outcome('O3')).toMatchObject({ state: 'settled', bag: null });
    expect(key('O3')).toMatchObject({ settled_via: 'prepaid' });
  });

  it('[12r R15 trips] delivery_trip_orders keeps every trip of an order, in dispatch order; a rebuild from the events = live, trips of before the build (no `by`) too', () => {
    for (const o of ['O1', 'O2']) {
      placed(o, o);
      details(o);
    }
    trip('T1', 'O2', 'O1');
    cameBack('O1', 'T1', 'K1'); // an event of before this build
    trip('T2', 'O1');
    cameBack('O1', 'T2', 'K4', 'rider');
    fold('DeliveryBagChecked', { order_id: 'O1', trip_id: 'T2', here: false, has_note: true });
    fold('DeliveryDelivered', { order_id: 'O2', trip_id: 'T1', delivered_at: T, by: 'rider', rider_said: 'already_paid' });
    const trips = () => db.prepare('SELECT trip_id, root_order_id FROM delivery_trip_orders ORDER BY rowid').all();
    expect(trips()).toEqual([
      { trip_id: 'T1', root_order_id: 'O2' },
      { trip_id: 'T1', root_order_id: 'O1' },
      { trip_id: 'T2', root_order_id: 'O1' },
    ]);
    const before = [dump(), trips()];
    projection.reset!(db);
    expect(trips()).toEqual([]);
    for (const e of log) projection.apply(db, e, 'catchup');
    expect([dump(), trips()]).toEqual(before);
  });

  it('[12 tests 52, 55] RiderSettled over a key SETTLED via desk in the same batch → via rider; a reopen of a rider- or desk-settled key stays SETTLED; replay gives the same', () => {
    // 55: a desk close of a DELIVERED key (SETTLED via desk), then the settle lists it → via rider
    placed('O1', 'O1');
    details('O1');
    fold('TripDispatched', { trip_id: 'T1', rider_staff_id: 'R1', order_ids: ['O1'], float_minor: 0, shift_id: 'SH1' });
    fold('DeliveryDelivered', { order_id: 'O1', trip_id: 'T1', delivered_at: T + 1 });
    fold('OrdersBilled', { order_ids: ['O1'], bill_id: 'B1' });
    expect(key('O1')).toMatchObject({ state: 'settled', settled_via: 'desk', settlement_id: null });
    fold('RiderSettled', { settlement_id: 'X1', rider_staff_id: 'R1', shift_id: 'SH1', order_ids: ['O1'], trip_ids: ['T1'], should_minor: 0, given_minor: 0, float_minor: 0, drawer_delta_minor: 0, short_minor: 0, extra_minor: 0, short_reason_code: null, has_note: false, approval_alert_id: null, business_date: '2026-12-19' });
    expect(key('O1')).toMatchObject({ state: 'settled', settled_via: 'rider', settlement_id: 'X1' });
    // 52: the rider-settled key reopened → stays SETTLED via rider
    fold('OrdersUnbilled', { order_ids: ['O1'], bill_id: 'B1' });
    expect(key('O1')).toMatchObject({ state: 'settled', settled_via: 'rider' });
    // 52: a desk-settled key (never on a settle) reopened → stays SETTLED via desk
    placed('O2', 'O2');
    details('O2');
    fold('TripDispatched', { trip_id: 'T2', rider_staff_id: 'R1', order_ids: ['O2'], float_minor: 0, shift_id: 'SH1' });
    fold('DeliveryDelivered', { order_id: 'O2', trip_id: 'T2', delivered_at: T + 2 });
    fold('OrdersBilled', { order_ids: ['O2'], bill_id: 'B2' });
    fold('OrdersUnbilled', { order_ids: ['O2'], bill_id: 'B2' });
    expect(key('O2')).toMatchObject({ state: 'settled', settled_via: 'desk', settlement_id: null });
    // 55: replay gives the same
    const before = dump();
    projection.reset!(db);
    for (const e of log) projection.apply(db, e, 'catchup');
    expect(dump()).toEqual(before);
  });

  it('[12 #23, D6-n7] eraseCustomerDeliveryTexts: only that customer\'s roots: address, landmark, notes (12r v0.10 §6.8), not a staff reason; 1 statement', () => {
    placed('O1', 'O1');
    details('O1', 'C1');
    placed('O2', 'O2');
    details('O2', 'C2');
    const text = db.prepare('INSERT INTO delivery_texts (subject_id, field, text) VALUES (?, ?, ?)');
    for (const [s, f] of [['O1', 'address_text'], ['O1', 'landmark'], ['O1', 'note'], ['O1', 'bag_note'], ['N1', 'charge_reason'], ['O2', 'note'], ['O2', 'address_text']]) text.run(s, f, 'x');
    const counter = statementCounter(db);
    expect(eraseCustomerDeliveryTexts({ tx: { db } } as never, 'C1')).toBe(4);
    expect(counter.count).toBe(1);
    expect(db.prepare('SELECT subject_id, field FROM delivery_texts ORDER BY 1, 2').all()).toEqual([
      { subject_id: 'N1', field: 'charge_reason' },
      { subject_id: 'O2', field: 'address_text' },
      { subject_id: 'O2', field: 'note' },
    ]);
  });

  it('[12 v1.5 DR-3, DR-1, DR-5, DR-7, DR-15] pays_with, came_back_at, pay plan, area pause (lift deletes), rider attendance; reset + replay identical', () => {
    placed('O1', 'O1');
    fold('DeliveryDetailsSet', { order_id: 'O1', customer_id: 'C1', address_id: null, area_id: 'A1', area_name: 'Lake City', pay_plan: 'prepaid', charge_line_id: 'O1-chg', charge_minor: 0, promised_at: T, has_landmark: false, has_note: false, cod_override_alert_id: null, business_date: '2026-12-19' });
    fold('DeliveryPayPlanSet', { order_id: 'O1', pay_plan: 'cod', pays_with_minor: 500_000 });
    expect(db.prepare('SELECT pay_plan, pays_with_minor FROM delivery_keys').get()).toEqual({ pay_plan: 'cod', pays_with_minor: 500_000 });
    fold('TripDispatched', { trip_id: 'T1', rider_staff_id: 'R1', order_ids: ['O1'], float_minor: 0 });
    fold('DeliveryCameBack', { order_id: 'O1', trip_id: 'T1', came_back_id: 'K1', reason: 'refused', has_note: false, came_back_at: T + 77 });
    expect(db.prepare('SELECT came_back_at FROM delivery_keys').pluck().get()).toBe(T + 77);
    fold('TripDispatched', { trip_id: 'T2', rider_staff_id: 'R1', order_ids: ['O1'], float_minor: 0 });
    expect(db.prepare('SELECT came_back_at FROM delivery_keys').pluck().get()).toBeNull();
    fold('DeliveryAreaPauseSet', { area_id: 'A1', until_ms: T + 3_600_000 }, T + 5);
    fold('DeliveryAreaPauseSet', { area_id: 'A2', until_ms: T + 60_000 }, T + 6);
    fold('DeliveryAreaPauseSet', { area_id: 'A2', until_ms: null }, T + 7);
    expect(db.prepare('SELECT area_id, until_ms, set_at FROM delivery_area_pauses').all()).toEqual([{ area_id: 'A1', until_ms: T + 3_600_000, set_at: T + 5 }]);
    fold('RiderMarkedIn', { rider_staff_id: 'R1', business_date: '2026-12-19' }, T + 10);
    fold('RiderMarkedOut', { rider_staff_id: 'R1', business_date: '2026-12-19' }, T + 20);
    expect(db.prepare('SELECT in_since, out_at FROM rider_attendance').get()).toEqual({ in_since: T + 10, out_at: T + 20 });
    fold('RiderMarkedIn', { rider_staff_id: 'R1', business_date: '2026-12-19' }, T + 30);
    expect(db.prepare('SELECT in_since, out_at FROM rider_attendance').get()).toEqual({ in_since: T + 30, out_at: null });
    const before = dump();
    projection.reset!(db);
    for (const e of log) projection.apply(db, e, 'catchup');
    expect(dump()).toEqual(before);
  });
});
