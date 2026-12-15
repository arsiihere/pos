// 07 v0.9.2 §7.5 (R8), C-8; test T24b: a day full of private text — void, comp, waste and item-removed (02b, typed) notes; a parking plate (raw
// and normalised); an open phone takeaway with a customer name (so it is in the X's `open_bill_rows`, C-8); a buyer ID —
// and the decoded doc (open, then closed) contains none of it. Plus the T4 fold half: a note given as a reason code never
// becomes a reason key.
import { aBillOpened } from '@pos/events/testing';
import { OwnerDaySchemaV1 } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { loadReportInput } from '../../src/billing/queries/reports';
import { branchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, parkingOrder, takeawayOrder } from '../billing/fixtures';
import type { TestHub } from '../helpers/test-hub';
import { build, closeDay, type Draft, on, put, sale, sessionId, STAFF, startOwnerHub, today } from './fixtures';

let hub: TestHub;
afterEach(async () => {
  await hub?.close();
});

const SECRETS = ['REMOVE-NOTE-5518', 'VOID-NOTE-7731', 'COMP-NOTE-4410', 'WASTE-NOTE-9902', 'LEB 1234', 'LEB1234', 'leb1234', 'Ayesha Siddiqui', '03001234567', '1234', '35202-1234567-1', '3520212345671'];
const OI = (order_id: string, event_type: string, payload: Record<string, unknown>): Draft => ({ stream_type: 'order', stream_id: order_id, event_type, payload });

function privateDay(): { open: string[] } {
  const parking = parkingOrder(hub, { car_number: 'LEB 1234', prefix: 'PV' });
  const phone = takeawayOrder(hub, { prefix: 'PH' });
  put(hub, [OI(phone.order_id, 'OrderContactSet', { order_id: phone.order_id, customer_name: 'Ayesha Siddiqui', phone: '03001234567' })], STAFF.cashier);
  const v = takeawayOrder(hub, { prefix: 'VN' });
  put(hub, [OI(v.order_id, 'ItemVoided', { order_item_id: v.line, units: 1, reason_code: 'quality', note: 'VOID-NOTE-7731', disposition_note: 'VOID-NOTE-7731' })], STAFF.manager);
  // 02b ItemRemoved's typed note (PR #707), on a line a printed check showed: read 9 takes the row (Void value,
  // after_print, Q-5), never its note
  const r = takeawayOrder(hub, { prefix: 'RM' });
  hub.clock.advance(1_000);
  const t = hub.clock.branchNow();
  put(hub, [on(aBillOpened(), 'B_RM', { bill_id: 'B_RM', seating_id: 'SEAT_RM' })]);
  hub.deps.db.prepare("INSERT INTO bill_orders (bill_id, order_id) VALUES ('B_RM', ?)").run(r.order_id);
  hub.deps.db.prepare("INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, acked_at) VALUES ('J_RM', 'document', 'PR1', '{}', ?, ?)").run(t, t + 10);
  hub.deps.db.prepare("INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, created_at) VALUES ('J_RM', 'B_RM', 'check', ?)").run(t);
  hub.clock.advance(1_000);
  put(hub, [OI(r.order_id, 'ItemRemoved', { order_item_id: r.line, reason_code: 'customer_changed_mind', note: 'REMOVE-NOTE-5518' })], STAFF.cashier);
  const c = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'CN_L', item_id: 'I_NAAN' }] }).order_id;
  put(hub, [OI(c, 'LineComped', { order_item_id: 'CN_L', units: 1, value_minor: 1_000, reason_code: 'quality', note: 'COMP-NOTE-4410', requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null })], STAFF.manager);
  put(
    hub,
    [
      {
        stream_type: 'inventory',
        stream_id: 'waste:WP',
        event_type: 'WasteRecorded',
        payload: { waste_id: 'WP', business_day_id: sessionId(hub), business_date: today(hub).business_date, stage: 'raw', stock_item_id: 'SI_BEEF', stock_unit: 'g', unit_name: 'g', qty_num: 100, qty_den: 1, conv_num: 1, conv_den: 1, qty_stock_units: 100, reason: 'spoiled', note: 'WASTE-NOTE-9902', unit_cost_micro: '1000000', unit_cost_source: 'mwa' },
      },
    ],
    STAFF.manager,
  );
  sale(hub, 'BB', 20_000);
  // a buyer tax ID on the sale invoice (CloseSplit's hub-only row)
  hub.deps.db.prepare("INSERT INTO invoice_buyers (invoice_id, buyer_name, id_type, id_value) VALUES ('INV_BB', 'Ayesha Siddiqui', 'CNIC', '3520212345671')").run();
  return { open: [parking.order_id, phone.order_id, v.order_id, c, r.order_id] };
}

const leaks = (text: string) => SECRETS.filter((s) => (s === '1234' ? /(^|[^0-9A-Za-z_])1234([^0-9A-Za-z_]|$)/.test(text) : text.includes(s)));

describe('[07 T24b, §7.5, C-8] no private text in the doc', () => {
  it('open (open_bill_rows hold the plate, the name and the phone) and closed: the decoded doc holds none of them', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const { open } = privateDay();
    const d = today(hub);
    const rows = JSON.stringify(loadReportInput(hub.deps.db, branchConfig()!, { kind: 'x', z_no: null, business_date: d.business_date, opened_at: d.opened_at, issued_at: hub.clock.branchNow() }).open_bill_rows);
    expect(rows).toContain('Ayesha Siddiqui'); // C-8: what the fold must drop is really there
    expect(rows).toMatch(/LEB ?1234/);
    expect(hub.deps.db.prepare("SELECT count(*) AS n FROM events WHERE event_type = 'ItemRemoved' AND payload LIKE '%REMOVE-NOTE-5518%'").get()).toEqual({ n: 1 }); // the note is really stored
    const live = (await build(hub, day)).doc;
    expect(live.sums.evidence.void.filter((e) => e.after_print === true)).toHaveLength(1); // the removal was read (Q-5)
    expect(live.live!.open_bills.length).toBeGreaterThan(0); // the phone takeaway and the parking order are open
    const decoded = JSON.stringify(OwnerDaySchemaV1.parse(JSON.parse(JSON.stringify(live))));
    expect(leaks(decoded)).toEqual([]);
    for (const o of open) put(hub, [OI(o, 'OrderCancelled', { order_id: o })], STAFF.manager);
    await closeDay(hub);
    expect(leaks(JSON.stringify((await build(hub, day)).doc))).toEqual([]);
  });

  it('T4 fold half: a note in a reason code field never becomes a reason key; the doc still parses', async () => {
    hub = await startOwnerHub();
    const day = sessionId(hub);
    const v = takeawayOrder(hub, { prefix: 'RN' });
    // LineComped's reason_code is a plain string in its schema: free text can arrive there
    put(hub, [OI(v.order_id, 'LineComped', { order_item_id: v.line, units: 1, value_minor: 500, reason_code: 'customer said too salty', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null })], STAFF.manager);
    const { doc } = await build(hub, day);
    expect(doc.sums.leaks.comp.by_reason).toEqual({});
    expect(doc.sums.evidence.comp[0]!.reason_code).toBeNull();
    expect(JSON.stringify(doc)).not.toContain('too salty');
    expect(() => OwnerDaySchemaV1.parse(doc)).not.toThrow();
  });
});
