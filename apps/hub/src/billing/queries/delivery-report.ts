// ⚠️ 05 v1.0.102 DZ-1, DZ-2, DZ-3, DZ-6 (12 v1.6 §3.9, §4.3 BL-4; §11 task 10): the day report's delivery part, in the
// `deskReport` pattern — spread into the X `report` and the Z appender's `report`; its `open` is also the X's
// `delivery_open` day-close warnings (DZ-3, the same object, read in the same statements).
// - 0 statements when the branch snapshot has no `delivery` block (every report before 12, and 05's own pins, unchanged);
//   4 when it has one (on or off: open floats and receivables still show after delivery is switched off).
// - `delivery` is absent when the four reads find nothing for the day (R29 additive).
// Reads: (1) the day's `rider_settlements` by rider; (2) `delivery_trips` dispatched in [opened_at, issued_at] by rider;
// (3) the day's `rider_receivable_moves` by rider and kind, and what was charged to him (12r QA R-74); (4) one UNION ALL: per rider the day's keys (delivered,
// came back, Σ minutes placed → delivered), paid OUT keys, refunds owed on a delivery bill, cancelled keys with money
// held, open floats, open receivables. Amounts in minor units; staff by id only (H16-5).
// ⚠️ 12 v1.6 (QA 2026-12-21, R3-19 (3)): reads (1), (3) and the keys of (4) take THIS business day, as 05 R-85 does for
// shifts — several days can share one date (a close, then Start day): `business_date = @day` and since the day opened
// (a settle's `at`; a repayment's shift `opened_at`; a write-off's RiderShortWrittenOff time; a key delivered / came
// back / sent since then). (2) already reads [opened_at, issued_at]; the open items stay every day's. Same 4 statements.
import type Database from 'better-sqlite3';
import type { BranchConfig } from '@pos/events';
import type { ReportDelivery, ReportDeliveryOpen, ReportRider } from '@pos/domain';
import { hubBilling } from '../defaults.js';

export interface DeliveryReportDay {
  business_date: string;
  opened_at: number;
  issued_at: number;
}

const SETTLED = `SELECT rider_staff_id AS r, SUM(float_minor) AS fl, SUM(should_minor - float_minor) AS cod,
  SUM(CASE WHEN booked_as_owed = 0 THEN short_minor ELSE 0 END) AS loss,
  SUM(CASE WHEN booked_as_owed = 1 THEN short_minor ELSE 0 END) AS owed, SUM(extra_minor) AS extra
  FROM rider_settlements WHERE business_date = @day AND at >= @opened_at GROUP BY rider_staff_id`;

const TRIPS = `SELECT rider_staff_id AS r, COUNT(*) AS n, SUM(float_minor) AS fl
  FROM delivery_trips WHERE dispatched_at BETWEEN @opened_at AND @issued_at GROUP BY rider_staff_id`;

const MOVES = `SELECT rv.rider_staff_id AS r, m.kind AS k, SUM(m.amount_minor) AS amt, COUNT(*) AS n
  FROM rider_receivable_moves m JOIN rider_receivables rv ON rv.receivable_id = m.receivable_id
  WHERE m.business_date = @day
    AND NOT EXISTS (SELECT 1 FROM shifts s WHERE s.shift_id = m.shift_id AND s.opened_at < @opened_at)
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.event_type = 'RiderShortWrittenOff' AND e.stream_type = 'delivery' AND e.stream_id = m.receivable_id
                      AND json_extract(e.payload, '$.write_off_id') = m.move_id AND e.recorded_at < @opened_at)
    -- ⚠️ 12r v0.10: a move written by an event of its own (covered, lifted, returned): its id names the event
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.event_id = substr(m.move_id, 1, instr(m.move_id, ':') - 1) AND e.recorded_at < @opened_at)
  GROUP BY rv.rider_staff_id, m.kind
  -- ⚠️ 12r QA R-74: what was charged to him for payments that never came: the debt it made (his free extra cash is off it)
  UNION ALL
  SELECT rv.rider_staff_id, 'charged', SUM(rv.amount_minor - rv.covered_minor), COUNT(*)
  FROM rider_receivables rv
  WHERE rv.kind = 'door_payment' AND rv.business_date = @day AND rv.covered_minor < rv.amount_minor
    AND NOT EXISTS (SELECT 1 FROM delivery_settled_orders so JOIN events e ON e.stream_type = 'delivery' AND e.stream_id = so.root_order_id
                      WHERE so.settlement_id = rv.settlement_id AND e.event_type = 'DoorPaymentChargedToRider'
                        AND json_extract(e.payload, '$.receivable_id') = rv.receivable_id AND e.recorded_at < @opened_at)
  GROUP BY rv.rider_staff_id`;

// net live money on a key's bills (in − out, removed payments left out)
const NET = `(SELECT COALESCE(SUM(CASE p.direction WHEN 'in' THEN p.amount_minor ELSE -p.amount_minor END), 0)
  FROM delivery_bills b JOIN bill_payments p ON p.bill_id = b.bill_id WHERE b.bill_key = k.bill_key AND p.removed_at IS NULL)`;

const OPEN = `
  SELECT 'keys' AS part, k.rider_staff_id AS r,
    SUM(CASE WHEN k.delivered_at >= @opened_at THEN 1 ELSE 0 END) AS a,
    SUM(CASE WHEN k.came_back_reason IS NOT NULL AND COALESCE(k.came_back_at, k.dispatched_at, o.placed_at) >= @opened_at THEN 1 ELSE 0 END) AS b,
    SUM(CASE WHEN k.delivered_at >= @opened_at THEN k.delivered_at - o.placed_at ELSE 0 END) AS c, NULL AS d
    FROM delivery_keys k JOIN orders o ON o.order_id = k.root_order_id
    WHERE k.business_date = @day AND k.rider_staff_id IS NOT NULL
      AND MAX(COALESCE(k.delivered_at, 0), COALESCE(k.came_back_at, 0), COALESCE(k.dispatched_at, 0), o.placed_at) >= @opened_at
    GROUP BY k.rider_staff_id
  UNION ALL
  SELECT 'paid_out', NULL, COUNT(*), SUM(net), NULL, NULL FROM
    (SELECT ${NET} AS net FROM delivery_keys k WHERE k.state = 'out') WHERE net > 0
  UNION ALL
  SELECT 'held', NULL, COUNT(*), SUM(net), NULL, NULL FROM
    (SELECT ${NET} AS net FROM delivery_keys k WHERE k.state = 'cancelled') WHERE net <> 0
  UNION ALL
  SELECT 'refunds', NULL, COUNT(*), SUM(r.credit_minor), NULL, NULL
    FROM bill_returns r JOIN delivery_bills b ON b.bill_id = r.bill_id WHERE r.refunded_at IS NULL
  UNION ALL
  SELECT 'float', rider_staff_id, float_minor, dispatched_at, NULL, trip_id
    FROM delivery_trips WHERE float_minor > 0 AND float_settlement_id IS NULL
  UNION ALL
  SELECT 'owed', rider_staff_id, amount_minor - repaid_minor - written_off_minor - covered_minor, NULL, NULL, business_date
    FROM rider_receivables WHERE lifted_at IS NULL AND repaid_minor + written_off_minor + covered_minor < amount_minor -- ⚠️ 12r v0.10 (05 v1.0.112 B-1 (h))
  UNION ALL -- ⚠️ 12r v0.10 DP-11: money to give back for door payments (index delivery_door_payments_owed), every day's
  SELECT 'door_open', NULL, COUNT(*), SUM(CASE WHEN state = 'unmatched' THEN MAX(0, COALESCE(seen_minor, shown_minor) - to_customer_minor) ELSE owed_minor END), NULL, NULL
    FROM delivery_door_payments WHERE state = 'unmatched' OR owed_minor > 0
  UNION ALL
  SELECT 'door_not_checked', NULL, COUNT(*), SUM(shown_minor), NULL, NULL FROM delivery_door_payments WHERE state = 'not_counted'
  UNION ALL -- §11.1: this day session's returns
  SELECT 'door_returned', NULL, COUNT(*), SUM(cash_minor), NULL, NULL FROM delivery_door_returns WHERE business_date = @day AND at >= @opened_at AND cash_minor > 0
  UNION ALL
  SELECT 'proved', mode_id, SUM(seen_minor), NULL, NULL, NULL FROM delivery_door_returns
   WHERE business_date = @day AND at >= @opened_at AND to_whom = 'rider' AND mode_id IS NOT NULL GROUP BY mode_id`;

interface Row {
  r: string;
  [k: string]: number | string | null;
}
interface OpenRow {
  part: 'keys' | 'paid_out' | 'held' | 'refunds' | 'float' | 'owed' | 'door_open' | 'door_not_checked' | 'door_returned' | 'proved';
  r: string | null;
  a: number | null;
  b: number | null;
  c: number | null;
  d: string | null;
}

const blankRider = (rider_staff_id: string): ReportRider => ({
  rider_staff_id,
  floats_out_minor: 0,
  floats_returned_minor: 0,
  cod_collected_minor: 0,
  short_loss_minor: 0,
  short_owed_minor: 0,
  owed_repaid_minor: 0,
  owed_written_off_minor: 0,
  extra_minor: 0,
  trips: 0,
  delivered: 0,
  came_back: 0,
  avg_delivered_minutes: null,
});

const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

/** DZ-1: the day's RIDERS and DELIVERY OPEN; `{}` when the branch has no delivery block (0 statements) or nothing is found. */
export function deliveryReport(db: Database.Database, config: BranchConfig, d: DeliveryReportDay): { delivery?: ReportDelivery } {
  if (config.delivery === undefined) return {};
  const p = { day: d.business_date, opened_at: d.opened_at, issued_at: d.issued_at };
  const settled = db.prepare(SETTLED).all(p) as Row[]; // 1
  const trips = db.prepare(TRIPS).all(p) as Row[]; // 2
  const moves = db.prepare(MOVES).all(p) as Row[]; // 3
  const open = db.prepare(OPEN).all(p) as OpenRow[]; // 4

  const riders = new Map<string, ReportRider>();
  const rider = (id: string): ReportRider => {
    let r = riders.get(id);
    if (r === undefined) riders.set(id, (r = blankRider(id)));
    return r;
  };
  for (const s of settled) {
    const r = rider(s.r);
    r.floats_returned_minor = num(s.fl);
    r.cod_collected_minor = num(s.cod);
    r.short_loss_minor = num(s.loss);
    r.short_owed_minor = num(s.owed);
    r.extra_minor = num(s.extra);
  }
  for (const t of trips) {
    const r = rider(t.r);
    r.trips = num(t.n);
    r.floats_out_minor = num(t.fl);
  }
  for (const m of moves) {
    const r = rider(m.r);
    if (m.k === 'repaid') r.owed_repaid_minor = num(m.amt);
    else if (m.k === 'written_off') r.owed_written_off_minor = num(m.amt);
    // ⚠️ 12r v0.10 (05 v1.0.112 B-1 (h)): each kind of move by its own name
    else if (m.k === 'charged') r.owed_charged = { count: num(m.n), amount_minor: num(m.amt) }; // 12r QA R-74
    else if (m.k === 'covered') r.owed_covered_minor = num(m.amt);
    else if (m.k === 'lifted') r.owed_lifted_minor = num(m.amt);
    else r.owed_returned_minor = num(m.amt);
  }
  const out: ReportDeliveryOpen = { paid_out: { count: 0, amount_minor: 0 }, refunds_owed: { count: 0, amount_minor: 0 }, money_held: { count: 0, amount_minor: 0 }, floats: [], receivables: [] };
  const returned = { count: 0, amount_minor: 0 };
  const proved_later: Array<{ mode_name: string; amount_minor: number }> = [];
  const floats: Array<{ rider_staff_id: string; amount_minor: number; age_minutes: number; trip_id: string }> = [];
  const owed: Array<{ rider_staff_id: string; amount_minor: number; from_business_date: string }> = [];
  for (const o of open) {
    if (o.part === 'keys' && o.r !== null) {
      const r = rider(o.r);
      r.delivered = num(o.a);
      r.came_back = num(o.b);
      r.avg_delivered_minutes = r.delivered === 0 ? null : Math.round(num(o.c) / r.delivered / 60_000);
    } else if (o.part === 'paid_out') out.paid_out = { count: num(o.a), amount_minor: num(o.b) };
    else if (o.part === 'held') out.money_held = { count: num(o.a), amount_minor: num(o.b) };
    else if (o.part === 'refunds') out.refunds_owed = { count: num(o.a), amount_minor: num(o.b) };
    else if (o.part === 'float' && o.r !== null) floats.push({ rider_staff_id: o.r, amount_minor: num(o.a), age_minutes: Math.max(0, Math.floor((d.issued_at - num(o.b)) / 60_000)), trip_id: o.d ?? '' });
    else if (o.part === 'owed' && o.r !== null) owed.push({ rider_staff_id: o.r, amount_minor: num(o.a), from_business_date: o.d ?? '' });
    // ⚠️ 12r v0.10 DP-11, §3.7a row 3, §11.1
    else if ((o.part === 'door_open' || o.part === 'door_not_checked') && num(o.a) > 0) out[o.part] = { count: num(o.a), amount_minor: num(o.b) };
    else if (o.part === 'door_returned') Object.assign(returned, { count: num(o.a), amount_minor: num(o.b) });
    else if (o.part === 'proved') proved_later.push({ mode_name: hubBilling(config).settings.payment_modes.find((m) => m.mode_id === o.r)?.name ?? o.r ?? '', amount_minor: num(o.a) });
  }
  const byId = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
  out.floats = floats
    .sort((x, y) => byId(x.rider_staff_id, y.rider_staff_id) || y.age_minutes - x.age_minutes || byId(x.trip_id, y.trip_id))
    .map(({ rider_staff_id, amount_minor, age_minutes }) => ({ rider_staff_id, amount_minor, age_minutes }));
  out.receivables = owed.sort((x, y) => byId(x.rider_staff_id, y.rider_staff_id) || byId(x.from_business_date, y.from_business_date));

  const anyOpen = out.paid_out.count + out.refunds_owed.count + out.money_held.count + out.floats.length + out.receivables.length + (out.door_open?.count ?? 0) + (out.door_not_checked?.count ?? 0) > 0;
  const door = returned.count + proved_later.length > 0 ? { door: { returned, proved_later: proved_later.sort((x, y) => byId(x.mode_name, y.mode_name)) } } : {};
  if (riders.size === 0 && !anyOpen && door.door === undefined) return {};
  return { delivery: { riders: [...riders.values()].sort((x, y) => byId(x.rider_staff_id, y.rider_staff_id)), open: out, ...door } };
}
