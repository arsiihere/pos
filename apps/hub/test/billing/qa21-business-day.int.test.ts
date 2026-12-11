// ⚠️ 05 v1.0.81 QA21-2 (MAJOR), QA21-6 (MAJOR), QA21-19: a business day that runs past midnight. The cross-midnight
// fixture: Day 1 opens 23:30 on date D, a Raast-type wallet payment at 23:40 is NOT ticked, the day closes at 00:15 on
// D + 1, and Day 2 starts later on D + 1 (a different date, so `business_date = today` no longer finds Day 1's rows).
// - QA21-2: To verify lists the unticked Day 1 payment right after the close, between days, during Day 2 and after Day 2
//   closes, until it is ticked; the X `unverified` block (the day-close checklist) and the list (the tile badge) are one set.
// - QA21-6 / -19: `/queries/business-day` gives the business day's window (open, or the last closed one) — the Money
//   trail and the Activity log read it, never the calendar day.
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { TestHub } from '../helpers/test-hub';
import { openDay, toStage, voidsMenu } from '../voids/fixtures';
import { answer, appendOrder, drawerDevice, FX, openSeating, post, signIn, signInOn, STAFF, startBilling, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = { payment_class: 'digital' as const, reference_required: true, is_active: true, authority_codes: [], qr_image: null, tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [
      { ...cash, qr_image: null, tax_rate_bp: 1_600 },
      { ...digital, mode_id: 'card', name: 'Card', kind: 'card', sort_order: 1 },
      { ...digital, mode_id: 'raast', name: 'Raast', kind: 'static_qr', wallet: 'bank_raast', sort_order: 2 },
    ],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest', rounding_applies_to: 'all', buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as unknown as SnapshotBilling;
}

function menu(): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => (i.item_id === FX.piece || i.item_id === FX.naan ? { ...i, tax_class_id: 'tc-food' } : i)),
    billing: billingDoc(),
  };
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function read<T>(who: Who, url: string): Promise<T> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: T }).data;
}

const DIGITAL_TOTAL = 504_000;
const db = () => hub.deps.db;

/** Local wall time on the fixture date (openDay names the business date from the local date, as the hub does). */
const at = (day: number, h: number, m: number): number => new Date(2025, 9, day, h, m).getTime();

interface ToVerify {
  payments: Array<{ payment_id: string; state: string; amount_minor: number; from_business_date?: string }>;
}
interface BusinessDay {
  day: { business_date: string; opened_at: number; closed_at: number | null; prev_closed_at: number | null; prev_opened_at?: number | null; prev_business_date?: string | null } | null;
}

/**
 * The fixture: Day 1 opens 23:30 on 20 Oct; T4 pays Rs 5,040 by Raast at 23:40 (not ticked); the shift is counted and
 * the day closes at 00:15 on 21 Oct. Returns the payment and the manager.
 */
/** Sets the hub clock; the open sessions stay alive across a jump of hours (an idle TTL is not under test here). */
function jump(ms: number): void {
  hub.clock.set(ms);
  db().prepare('UPDATE staff_sessions SET last_activity_at = ?').run(ms);
}

async function crossMidnightDay1(): Promise<{ m: Who; payment_id: string; day1: { business_date: string; opened_at: number } }> {
  hub = await startBilling({ open: false });
  hub.clock.set(at(20, 23, 30));
  const day1 = openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  const entry = currentConfigEntry()!;
  swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
  const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
  const m = signIn(hub, STAFF.manager);
  const shift_id = ok(await post(hub, cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true })).result!['shift_id'] as string;
  jump(at(20, 23, 40));
  openSeating(hub, { table_id: VX.tables.T4, seating_id: 'SEAT_QA21' });
  appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_QA21', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'KQ21', item_id: FX.piece, quantity: 4 }] });
  const paid = ok(await post(hub, cashier, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', bill_ref: { seating_id: 'SEAT_QA21' }, mode_id: 'raast', amount_minor: DIGITAL_TOTAL, reference: 'RA210100' }));
  const payment_id = paid.result!['payment_id'] as string;
  const bill_id = db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;
  ok(await post(hub, cashier, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: DIGITAL_TOTAL }));
  jump(at(21, 0, 10));
  ok(await post(hub, cashier, 'count-shift', 'CountShift', { shift_id, counted_minor: 0 }));
  jump(at(21, 0, 15));
  return { m, payment_id, day1 };
}

async function closeDay(m: Who): Promise<void> {
  ok(await post(hub, m, 'record-card-settlement', 'RecordCardSettlement', { mode_id: 'card', typed_total_minor: 0 }));
  ok(await post(hub, m, 'close-business-day', 'CloseBusinessDay', {}));
}

describe('[05 v1.0.81 QA21-2] an unticked wallet payment is listed until ticked, across midnight and the next day', () => {
  it('open 23:30, close 00:15, Day 2 the next day: To verify lists it (between days, during Day 2, after Day 2 closes); the X block and the list are one set; ticked → gone', async () => {
    const { m, payment_id, day1 } = await crossMidnightDay1();
    // during Day 1 (00:15, after midnight): listed, no "from" (this day's own)
    const during = await read<ToVerify>(m, '/queries/to-verify?state=unverified');
    expect(during.payments.map((p) => p.payment_id)).toEqual([payment_id]);
    expect(during.payments[0]!.from_business_date).toBeUndefined();
    const x1 = await read<{ report: { unverified: { count: number; amount_minor: number } } }>(m, '/queries/x-report');
    expect(x1.report.unverified).toMatchObject({ count: 1, amount_minor: DIGITAL_TOTAL });

    await closeDay(m);
    // right after the close (no day open): the last closed day's list — still there
    const between = await read<ToVerify>(m, '/queries/to-verify?state=unverified');
    expect(between.payments.map((p) => p.payment_id)).toEqual([payment_id]);

    // Day 2 starts on 21 Oct (another date)
    jump(at(21, 11, 0));
    const day2 = openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    expect(day2.business_date).not.toBe(day1.business_date);
    const d2 = await read<ToVerify>(m, '/queries/to-verify?state=unverified');
    expect(d2.payments).toEqual([expect.objectContaining({ payment_id, state: 'unverified', amount_minor: DIGITAL_TOTAL, from_business_date: day1.business_date })]);
    // the list the To verify screen reads (`all`) carries it too
    const all = await read<ToVerify>(m, '/queries/to-verify?state=all');
    expect(all.payments.map((p) => p.payment_id)).toEqual([payment_id]);
    // the day-close checklist (X `unverified`) names the same set as the list (the tile badge)
    const x2 = await read<{ report: { unverified: { count: number; amount_minor: number; entries: Array<{ payment_id: string }> } } }>(m, '/queries/x-report');
    expect(x2.report.unverified.entries.map((e) => e.payment_id)).toEqual(d2.payments.map((p) => p.payment_id));
    expect(x2.report.unverified.amount_minor).toBe(d2.payments.reduce((a, p) => a + p.amount_minor, 0));

    // Day 2 closes with it unticked: still listed after the close
    jump(at(21, 23, 50));
    await closeDay(m);
    const after2 = await read<ToVerify>(m, '/queries/to-verify?state=unverified');
    expect(after2.payments.map((p) => p.payment_id)).toEqual([payment_id]);

    // ticked → off the list (an answered earlier-day payment is not carried)
    ok(await post(hub, m, 'verify-payment', 'VerifyPayment', { payment_id, outcome: 'verified' }));
    expect((await read<ToVerify>(m, '/queries/to-verify?state=unverified')).payments).toEqual([]);
    expect((await read<ToVerify>(m, '/queries/to-verify?state=all')).payments).toEqual([]);
  });
});

describe('[05 v1.0.81 QA21-6, QA21-19] /queries/business-day: the business day, never the calendar day', () => {
  it('open 23:30 → after midnight it is still Day 1 (opened 23:30); right after the 00:15 close it is the closed Day 1 (z 1); Day 2 starts at Day 1\'s close', async () => {
    const { m, day1 } = await crossMidnightDay1();
    // 00:15, the day still open: the window starts before midnight
    const open = await read<BusinessDay>(m, '/queries/business-day');
    expect(open.day).toEqual({ business_date: day1.business_date, opened_at: day1.opened_at, closed_at: null, prev_closed_at: null, z_no: null, prev_opened_at: null, prev_business_date: null, prev_day_closed_at: null, prev_z_no: null });
    expect(open.day!.opened_at).toBe(at(20, 23, 30));

    await closeDay(m);
    const closedAt = db().prepare('SELECT issued_at FROM z_reports WHERE z_no = 1').pluck().get() as number;
    // right after the close, and the next morning before Start day: the last closed day, whole
    for (const t of [at(21, 0, 16), at(21, 9, 0)]) {
      jump(t);
      const closed = await read<BusinessDay>(m, '/queries/business-day');
      expect(closed.day).toEqual({ business_date: day1.business_date, opened_at: at(20, 23, 30), closed_at: expect.any(Number), prev_closed_at: null, z_no: 1, prev_opened_at: null, prev_business_date: null, prev_day_closed_at: null, prev_z_no: null });
      expect(closed.day!.closed_at).toBeGreaterThanOrEqual(at(21, 0, 15));
    }

    // the audit log over that window holds the 23:40 payment (before midnight) and the 00:15 close (after it)
    const w = (await read<BusinessDay>(m, '/queries/business-day')).day!;
    const log = await read<{ entries: Array<{ action: string; recorded_at: number }> }>(m, `/queries/audit-log?from=${w.opened_at}&to=${w.closed_at! + 1}`);
    expect(log.entries.some((e) => e.recorded_at < at(21, 0, 0))).toBe(true);
    expect(log.entries.some((e) => e.recorded_at >= at(21, 0, 0))).toBe(true);

    jump(at(21, 11, 0));
    const day2 = openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    const d2 = await read<BusinessDay>(m, '/queries/business-day');
    expect(d2.day).toEqual({ business_date: day2.business_date, opened_at: day2.opened_at, closed_at: null, prev_closed_at: closedAt, z_no: null, prev_opened_at: at(20, 23, 30), prev_business_date: day1.business_date, prev_day_closed_at: expect.any(Number), prev_z_no: 1 });
    // ⚠️ 05 v1.0.83 QA21-F2b: "Previous business day" in the Activity log is Day 1's window, before and after midnight
    const prev = await read<{ entries: Array<{ recorded_at: number }> }>(m, `/queries/audit-log?from=${d2.day!.prev_opened_at!}&to=${d2.day!.prev_closed_at! + 1}`);
    expect(prev.entries.some((e) => e.recorded_at < at(21, 0, 0))).toBe(true);
    expect(prev.entries.every((e) => e.recorded_at >= at(20, 23, 30) && e.recorded_at <= closedAt)).toBe(true);
  });

  it('no business day yet → day null', async () => {
    hub = await startBilling({ open: false });
    const m = signIn(hub, STAFF.manager);
    expect((await read<BusinessDay>(m, '/queries/business-day')).day).toBeNull();
  });
});

// ⚠️ 05 v1.0.81 QA21-9 (MINOR; QA19-7 leftover): "Item removed · T9 ×1" and a void with no item. The audit-log rows of a
// void and of a removal name the item (`item_name`), and a removal carries its value in `amount_minor`.
describe('[05 v1.0.81 QA21-9] void and removal rows name the item, the units and the amount', () => {
  it('T12: 1 of 4 karahis voided (approved) and 1 of 4 removed before the kitchen → both rows name the item; the removal its share of the line', async () => {
    hub = await startBilling({ open: false });
    openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    const c1 = signInOn(hub, STAFF.cashier, drawerDevice(hub, 'Counter 1'));
    ok(await post(hub, c1, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
    const m = signIn(hub, STAFF.manager);
    const from = hub.clock.branchNow() - 1;
    openSeating(hub, { table_id: VX.tables.T12, seating_id: 'SEAT_Q9' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_Q9', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'KV', item_id: FX.piece, quantity: 4 }, { order_item_id: 'KR', item_id: FX.piece, quantity: 4 }] });
    toStage(hub, order_id, ['KV'], 'cooking');
    const asked = ok(await post(hub, c1, 'void-items', 'VoidItems', { order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: 'KV', units: 1, disposition: 'wastage' }] }));
    const alert_id = ((asked.result as { pending?: Array<{ alert_id: string }> }).pending ?? [])[0]?.alert_id ?? (db().prepare(`SELECT alert_id FROM alerts WHERE kind = 'void_approval'`).pluck().get() as string);
    ok(await answer(hub, m, alert_id, 'approve'));
    ok(await post(hub, m, 'remove-items', 'RemoveItems', { order_id, seating_id: 'SEAT_Q9', lines: [{ order_item_id: 'KR', units: 1 }] }));
    hub.clock.advance(1_000);
    const log = await read<{ entries: Array<{ action: string; item_name?: string | null; amount_minor: number | null; detail_json: string }> }>(m, `/queries/audit-log?from=${from}&to=${hub.clock.branchNow() + 1}`);
    const name = db().prepare('SELECT name FROM order_lines WHERE order_item_id = ?').pluck().get('KR') as string;
    const refundable = db().prepare('SELECT refundable_minor FROM order_lines WHERE order_item_id = ?').pluck().get('KR') as number;
    const voided = log.entries.find((e) => e.action === 'item_voided')!;
    expect(voided.item_name).toBe(name);
    expect(voided.amount_minor).toBeGreaterThan(0);
    const removed = log.entries.find((e) => e.action === 'item_removed')!;
    expect(removed.item_name).toBe(name);
    expect(JSON.parse(removed.detail_json)).toMatchObject({ units: 1 });
    expect(removed.amount_minor).toBe(Math.round(refundable / 4));
    // every other row: no item
    expect(log.entries.filter((e) => !['item_voided', 'item_removed', 'void_requested'].includes(e.action)).every((e) => e.item_name == null)).toBe(true);
  });
});

// ⚠️ 05 v1.0.84 QA22-9 (NIT): "Previous business day" in the Activity log ended at "Shift closed 12:15 AM" — it left out
// that day's own "Day report issued" and "Day closed" rows, which "This business day" showed. The window ends at the
// previous day's close (its BusinessDayClosed), as This business day's does, never at its day report's issue time.
describe('[05 v1.0.84 QA22-9] the previous business day holds its own day report and day close rows', () => {
  it('Day 1 23:30 → 00:15; Day 2 on the next date: business-day names prev_day_closed_at; the audit log over the previous window lists Day report issued and Day closed', async () => {
    const { m } = await crossMidnightDay1();
    // the hub's clock moves while the close runs (a real hub): each read of it is 1 ms later, so the day report is
    // issued before the close's own rows are recorded — the case the QA's kit showed
    const clock = hub.clock as { branchNow: () => number };
    const fixed = clock.branchNow;
    let ticks = 0;
    clock.branchNow = () => fixed() + (ticks += 1);
    try {
      await closeDay(m);
    } finally {
      clock.branchNow = fixed;
    }
    const closed = (await read<BusinessDay>(m, '/queries/business-day')).day!;
    const thisDay = await read<{ entries: Array<{ action: string }> }>(m, `/queries/audit-log?from=${closed.opened_at}&to=${closed.closed_at! + 1}`);
    expect(thisDay.entries.map((e) => e.action)).toEqual(expect.arrayContaining(['z_report_issued', 'day_closed']));
    jump(at(21, 11, 0));
    openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
    const d2 = (await read<BusinessDay & { day: { prev_day_closed_at?: number | null } }>(m, '/queries/business-day')).day!;
    expect(d2.prev_day_closed_at).toBe(closed.closed_at);
    const prev = await read<{ entries: Array<{ action: string; recorded_at: number }> }>(m, `/queries/audit-log?from=${d2.prev_opened_at!}&to=${d2.prev_day_closed_at! + 1}`);
    expect(prev.entries.map((e) => e.action)).toEqual(expect.arrayContaining(['z_report_issued', 'day_closed', 'shift_counted']));
    // the same rows as This business day showed before Day 2 started
    expect(prev.entries.map((e) => e.action).sort()).toEqual(thisDay.entries.map((e) => e.action).sort());
  });
});
