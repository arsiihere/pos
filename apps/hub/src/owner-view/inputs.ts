import {
  buildReport,
  DISCOUNT_CODE_PATTERN,
  GUEST_ACTOR_ID,
  ID_KEY_PATTERN,
  type OwnerAuditRow,
  type OwnerDay,
  type OwnerInputs,
  type OwnerInvoiceRow,
  type OwnerItem,
  type OwnerItemsMeta,
  type OwnerLabelFacts,
  type OwnerLiveInputs,
  type OwnerQr,
  type OwnerSuggestion,
  type OwnerSessionBounds,
  type OwnerShortage,
  type OwnerWasteRow,
  type ReportDocInput,
  type OwnerPurchases,
  shortageOf,
} from '@pos/domain';
import type { BranchConfig, DailySheetClosedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { EngineState } from '@pos/engine';
import type { FastifyBaseLogger } from 'fastify';
import { BILL_KEY_FIRST_ORDER, ORDER_CHECK_SHOWED_BEFORE } from '../billing/check-printed.js';
import { hubBilling } from '../billing/defaults.js';
import { deskReport } from '../billing/queries/desk-money.js';
import { loadReportInput } from '../billing/queries/reports.js';
import { FOOD_COST_DAY_RETURNS_SQL, foodCostDayFrom, type DayReturnRow, type FoodCostDay, type FoodCostReads } from '../inventory/queries/food-cost.js';
import { costInputsFor } from '../inventory/inputs.js';
import type { ReadBuying } from './buying.js';
import { dayForms } from './forms.js';
import type { ReadDeliveries } from './deliveries.js';
import type { ReadStock } from './stock.js';
import { readDayInvoiceLines, readDayLines, readDayOrderEvents } from '../inventory/usage.js';

// 07 v0.9.2 §7.1 (R6): the owner build's reads, in order, on `ownerReadDb` only, in ONE read transaction (one
// snapshot: a commit between two statements never shows up in the doc), with a `setImmediate` yield between statements
// so the event loop keeps serving. `readDb` never sees a BEGIN. §7.5 (R8): this folder never selects a forbidden column.

const MAX_SEQ = '9223372036854775807';

/** Read 1: the session's bounds through `events_stream` (as the Food cost page reads them). */
const SESSION_SQL = `
WITH o AS (
  SELECT event_id, stream_id, seq, recorded_at, json_extract(payload, '$.business_date') AS business_date
    FROM events WHERE event_id = @id AND event_type = 'BusinessDayOpened' AND stream_type = 'hub'),
b AS (
  SELECT o.*, (SELECT MIN(n.seq) FROM events n
                WHERE n.stream_type = 'hub' AND n.stream_id = o.stream_id AND n.seq > o.seq AND n.event_type = 'BusinessDayOpened') AS end_seq
    FROM o)
SELECT b.event_id AS business_day_id, b.business_date, b.seq AS open_seq, b.end_seq, b.recorded_at AS opened_at,
       (SELECT c.recorded_at FROM events c
         WHERE c.stream_type = 'hub' AND c.stream_id = b.stream_id AND c.seq > b.seq AND c.seq < COALESCE(b.end_seq, ${MAX_SEQ})
           AND c.event_type = 'BusinessDayClosed' ORDER BY c.seq LIMIT 1) AS closed_at,
       (SELECT json_extract(z.payload, '$.z_no') FROM events z
         WHERE z.stream_type = 'hub' AND z.stream_id = b.stream_id AND z.seq > b.seq AND z.seq < COALESCE(b.end_seq, ${MAX_SEQ})
           AND z.event_type = 'ZReportIssued' ORDER BY z.seq LIMIT 1) AS z_no
  FROM b`;

/**
 * Read 3: the session's invoices (index `invoices_day`), sale and credit, with order type and a return credit's
 * "not refunded yet" (as 05's INVOICES) and a sale's `undone`: a reopen credit (a credit naming it with no
 * bill_returns row) of this session (v0.9.8 Q-21; as 05's report bill count). Session-scoped as 05 R-85: the invoice event between this open and the next.
 */
const INVOICES_SQL = `
SELECT i.series, i.bill_id, i.issued_at, i.total_minor, i.order_type,
       CASE WHEN i.series = 'credit' THEN EXISTS (SELECT 1 FROM bill_returns br WHERE br.credit_invoice_id = i.invoice_id AND br.refunded_at IS NULL) ELSE 0 END AS unrefunded,
       CASE WHEN i.series = 'sale' THEN EXISTS (
         SELECT 1 FROM invoices c JOIN fiscal_outbox fc ON fc.invoice_id = c.invoice_id
          WHERE c.bill_id = i.bill_id AND c.series = 'credit' AND c.ref_invoice_id = i.invoice_id AND fc.ord > @open_seq AND fc.ord < @end_seq
            AND NOT EXISTS (SELECT 1 FROM bill_returns br WHERE br.bill_id = c.bill_id AND br.credit_invoice_id = c.invoice_id)) ELSE 0 END AS undone
  FROM invoices i JOIN fiscal_outbox f ON f.invoice_id = i.invoice_id
 WHERE i.business_date = @business_date AND f.ord > @open_seq AND f.ord < @end_seq
 ORDER BY i.issued_at, i.invoice_id`;

/**
 * Read 9 (C-3, N-5; owner G-6): the session's audit rows of 5 actions (not `order_cancelled`, nor an `item_removed`
 * before any print: nothing was cooked or charged, and 05's day report does not count them either), with the payload's
 * codes (never its note) and the line's price and item (`order_lines`). A void's `after_print`: a printed check of
 * any bill its order was on, open or paid (v0.9.7 Q07-68: by bill_orders, seating or bill key; 05
 * `ORDER_CHECK_SHOWED_BEFORE`), showed the line before the void. EXISTS, so an order on two bills stays one row.
 * v0.9.6 Q-5: an `item_removed` whose line a printed check showed is read too, with after_print (the fold counts it as
 * Void value; E6). Its units: the payload's, else the line's removed units (absent = the whole line, 03a Q-4).
 * Final kit Q07-98: not an `item_removed` on a PAID bill being reopened (a reopen credit of a bill of its order came
 * before it): that money is in Bills reopened (C-3), so leakage counts it once. Still one statement.
 */
const AUDIT_SQL = `
SELECT * FROM (
SELECT a.seq, a.action, a.actor_staff_id, a.approver_staff_id, a.order_id, a.table_id, a.subject_id, a.amount_minor, a.recorded_at,
       json_extract(e.payload, '$.reason_code') AS reason_code, json_extract(e.payload, '$.comp_category') AS comp_category,
       json_extract(e.payload, '$.consumed_by_kind') AS consumed_by_kind, json_extract(e.payload, '$.refund_minor') AS refund_minor,
       CASE WHEN a.action = 'item_removed' THEN COALESCE(json_extract(e.payload, '$.units'), l.removed_units) ELSE json_extract(e.payload, '$.units') END AS units,
       json_extract(e.payload, '$.value_minor') AS value_minor,
       json_extract(e.payload, '$.order_item_id') AS order_item_id, l.unit_price_minor, COALESCE(l.item_id, l.deal_id) AS item_id,
       l.line_kind, l.parent_order_item_id, l.sale_unit,
       CASE WHEN a.action IN ('item_voided', 'item_removed') AND l.order_item_id IS NOT NULL
            THEN ${ORDER_CHECK_SHOWED_BEFORE('a.order_id', 'l.added_at', 'a.recorded_at')}
       ELSE 0 END AS after_print,
       CASE WHEN a.action = 'item_removed' THEN EXISTS (
         SELECT 1 FROM bill_orders bo JOIN invoices c ON c.bill_id = bo.bill_id JOIN fiscal_outbox fc ON fc.invoice_id = c.invoice_id
          WHERE bo.order_id = a.order_id AND c.series = 'credit' AND fc.ord < a.seq
            AND NOT EXISTS (SELECT 1 FROM bill_returns br WHERE br.credit_invoice_id = c.invoice_id))
       ELSE 0 END AS in_reopen
  FROM audit_entries a JOIN events e ON e.seq = a.seq
  LEFT JOIN order_lines l ON l.order_item_id = json_extract(e.payload, '$.order_item_id')
 WHERE a.action IN ('item_voided', 'item_removed', 'line_comped', 'comp_removed', 'bill_items_returned', 'unpaid_handover_approved')
   AND a.seq > @open_seq AND a.seq < @end_seq
) WHERE action <> 'item_removed' OR (after_print = 1 AND in_reopen = 0)
 ORDER BY seq`;

/** Read 11: the session's waste lines (not reversed), with the event's reason (never its note) and the frozen raw cost. */
const WASTE_SQL = `
SELECT m.stock_item_id, m.qty_stock_units, m.unit_cost_micro, m.actor_id, json_extract(e.payload, '$.reason') AS reason_code
  FROM inventory_moves m JOIN events e ON e.event_id = m.event_id
 WHERE m.business_day_id = @business_day_id AND m.move IN ('waste_raw', 'waste_cooked') AND m.reversed = 0
 ORDER BY m.seq, m.line_no`;

/**
 * Read 12 (§7.5): the label facts of the bills, orders and seatings the doc names: a bill's seating table, else its first
 * order's type / token / car type (by bill_orders, else by its bill key: re-check F2); an order's type / token / car type and its seating's table; a seating's table. Never a
 * plate, a name, a phone or a key. Plus the day's rounds from guests' phones (02q X-10a), and MIN(bill_payments.added_at) of the open X's payments to verify (§3.5).
 */
/** ⚠️ 15 v0.3 O-37: `for_order` 2 = an order was picked, 1 = it was made afterwards, 0 = from before 8B: in neither number. */
const PURCHASES = `SELECT COUNT(*) AS received, COALESCE(SUM(for_order = 1), 0) AS without_order
  FROM inventory_receipts WHERE business_day_id = ? AND reversed = 0 AND for_order > 0`;

/** Optional as the deliveries are: when it cannot be read, the day goes without it. */
function purchasesOf(db: Database.Database, business_day_id: string): OwnerPurchases | undefined {
  try {
    return db.prepare(PURCHASES).get(business_day_id) as OwnerPurchases;
  } catch {
    return undefined;
  }
}

const LABELS_SQL = `
SELECT 'bill' AS k, b.bill_id AS id, b.order_type, s.primary_table_id AS table_id, o.token, o.car_type, NULL AS at
  FROM json_each(@bill_ids) j JOIN bills b ON b.bill_id = j.value
  LEFT JOIN seatings s ON s.seating_id = b.seating_id
  LEFT JOIN orders o ON o.order_id = COALESCE(
    (SELECT bo.order_id FROM bill_orders bo WHERE bo.bill_id = b.bill_id ORDER BY bo.order_id LIMIT 1),
    ${BILL_KEY_FIRST_ORDER('b')})
UNION ALL
SELECT 'order', o.order_id, o.order_type, s.primary_table_id, o.token, o.car_type, NULL
  FROM json_each(@order_ids) j JOIN orders o ON o.order_id = j.value
  LEFT JOIN seating_orders so ON so.order_id = o.order_id
  LEFT JOIN seatings s ON s.seating_id = so.seating_id
UNION ALL
SELECT 'seating', s.seating_id, 'dine_in', s.primary_table_id, NULL, NULL, NULL
  FROM json_each(@seating_ids) j JOIN seatings s ON s.seating_id = j.value
UNION ALL
SELECT 'pay', NULL, NULL, NULL, NULL, NULL, MIN(p.added_at)
  FROM json_each(@payment_ids) j JOIN bill_payments p ON p.payment_id = j.value
UNION ALL
SELECT 'qr', o.order_id, NULL, NULL, NULL, NULL, NULL
  FROM json_each(@day_order_ids) j JOIN orders o ON o.order_id = j.value
 WHERE o.placed_by = '${GUEST_ACTOR_ID}' AND o.cancelled_at IS NULL
UNION ALL
SELECT 'taken', l.order_item_id, l.suggested_from, NULL, NULL, NULL, NULL
  FROM json_each(@day_order_ids) j JOIN order_lines l ON l.order_id = j.value WHERE l.suggested_from IS NOT NULL
UNION ALL
SELECT 'shown', q.item_id, q.from_item_id, NULL, q.shown, NULL, NULL FROM qr_suggestion_shown q WHERE q.business_date = @business_date`;

interface WasteRow {
  stock_item_id: string;
  qty_stock_units: number;
  unit_cost_micro: string | null;
  actor_id: string;
  reason_code: string;
}

/** A waste line's value: qty × the frozen µ-minor unit cost, half up; null when it froze none (cooked waste, counted unvalued: G-7). */
function wasteValue(w: WasteRow): number | null {
  if (w.unit_cost_micro === null || !/^\d+$/.test(w.unit_cost_micro)) return null;
  const micro = BigInt(w.qty_stock_units) * BigInt(w.unit_cost_micro);
  return Number((micro + 500_000n) / 1_000_000n);
}

interface SessionRow {
  business_day_id: string;
  business_date: string;
  open_seq: number;
  end_seq: number | null;
  opened_at: number;
  closed_at: number | null;
  z_no: number | null;
}

const yieldNow = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Configured names (current config; none without one) + `staff_names` (read 13); keys that are not IdKeys never enter the doc. */
export function namesOf(config: BranchConfig | null, staff: ReadonlyArray<{ staff_id: string; display_name: string }>): OwnerDay['meta']['names'] {
  const map = (pairs: Iterable<readonly [string, string]>, key: RegExp = ID_KEY_PATTERN): Record<string, string> => {
    const out: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const [k, v] of pairs) if (key.test(k) && k !== '__proto__') out[k] = v;
    return { ...out };
  };
  return {
    staff: map(staff.map((s) => [s.staff_id, s.display_name] as const)),
    // G-5: a deal's name sits with the items' (ids never clash: both are config ULIDs)
    items: map(config === null ? [] : [...config.items.map((it) => [it.item_id, it.name] as const), ...(config.deals ?? []).map((d) => [d.deal_id, d.name] as const)]),
    // Q07-17: the config's stock_items are the prepared ones only; raw waste names ingredients, which 08c's
    // CostInputs memo (every stock item) knows
    stock_items: map(
      config === null
        ? []
        : [...config.stock_items.map((s) => [s.stock_item_id, s.name] as const), ...[...costInputsFor(config).items.values()].map((s) => [s.stock_item_id, s.name] as const)],
    ),
    categories: map(config === null ? [] : config.categories.map((c) => [c.category_id, c.name] as const)),
    tables: map(config === null ? [] : config.floors.flatMap((f) => f.tables).map((t) => [t.table_id, t.name] as const)),
    discount_reasons: map(config === null ? [] : hubBilling(config).settings.discount_reasons.map((r) => [r.code, r.label] as const), DISCOUNT_CODE_PATTERN),
  };
}

/**
 * §3.3 (R3, C-16), owner G-5: Food cost's `items` rows as the doc carries them: sales = revenue (a decimal string
 * there), a row Food cost cannot cost (`cost_minor` null) counts its units as uncosted; an item's category from the
 * current config, a deal's null ("Deals"); a weighed item (config requires_weighing) says `weighed: true` (v0.9.5, Q07-23). Food cost's own rows, so deal headers and parts follow its rules (C1, m12).
 */
export function itemsOf(config: BranchConfig, rows: FoodCostDay['items']): OwnerItem[] {
  const category = new Map(config.items.map((it) => [it.item_id, it.category_id] as const));
  const weighed = new Set(config.items.filter((it) => it.requires_weighing).map((it) => it.item_id));
  const out: OwnerItem[] = [];
  // ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-6, 12 CH-1, test 2b): the delivery charge item is no item sale (its
  // system category `delivery_charge` is hidden from item reports); it stays in Sales
  const charge = config.delivery?.charge_item?.item_id ?? null;
  for (const r of rows) {
    if (charge !== null && 'item_id' in r && r.item_id === charge) continue;
    // v0.9.6 Q07-1: Food cost's own row status goes with the row (a margin only for 'costed')
    const figures = { units: r.units_sold, sales_minor: Number(r.revenue_minor), ...(r.cost_minor === null ? { cost_minor: 0, uncosted_units: r.units_sold } : { cost_minor: r.cost_minor, uncosted_units: 0 }), status: r.status };
    if ('deal_id' in r) out.push({ deal_id: r.deal_id, line_kind: 'deal', category_id: null, ...figures });
    else if (r.line_kind === 'item' || r.line_kind === 'option_child') out.push({ item_id: r.item_id, line_kind: r.line_kind, category_id: category.get(r.item_id) ?? null, ...figures, ...(weighed.has(r.item_id) ? { weighed: true as const } : {}) });
  }
  return out;
}

/**
 * Q07-9 (owner 2026-12-13): the units of `items` on lines not yet charged (no invoice line; a deal part follows its
 * header, an option child its item), counted by Food cost's own rules: the same function on those lines only. In memory, 0 statements.
 */
function openUnits(config: BranchConfig, reads: FoodCostReads, staffNames: Record<string, string>): number {
  const charged = new Set(reads.invoiceLines.map((il) => il.order_item_id));
  // a line is charged when it or its parent (a deal part's header, an option child's item) has an invoice line
  const lines = reads.lines.filter((l) => !charged.has(l.order_item_id) && (l.parent_order_item_id === null || !charged.has(l.parent_order_item_id)));
  if (lines.length === 0) return 0;
  return foodCostDayFrom(config, { ...reads, lines }, staffNames).items.reduce((n, r) => n + r.units_sold, 0);
}

/** 02q X-10a: the rounds from the guests' phones, by Food cost's own rules on their lines only; none = undefined. */
function qrOf(config: BranchConfig, reads: FoodCostReads, rounds: ReadonlySet<string>, staffNames: Record<string, string>, offered: Offered): OwnerQr | undefined {
  if (rounds.size === 0) return undefined;
  const day = foodCostDayFrom(config, { ...reads, lines: reads.lines.filter((l) => rounds.has(l.order_id)) }, staffNames);
  const suggestions = suggestionsOf(config, reads, staffNames, offered);
  return { rounds: rounds.size, sales_minor: Number(day.totals.revenue_minor), ...(suggestions.length === 0 ? {} : { suggestions }) };
}

interface Offered {
  /** order_item_id → the dish it was offered beside */
  taken: Map<string, string>;
  shown: Array<{ from_item_id: string; item_id: string; shown: number }>;
}
const MOST_PAIRS = 200;
/** 02q X-10, G-4: per pair how often it stood on a phone and what it sold for, by Food cost's rules on those lines only. */
function suggestionsOf(config: BranchConfig, reads: FoodCostReads, staffNames: Record<string, string>, { taken, shown }: Offered): OwnerSuggestion[] {
  const pairs = new Map<string, OwnerSuggestion>();
  const pair = (from_item_id: string, item_id: string) => {
    const key = JSON.stringify([from_item_id, item_id]);
    let p = pairs.get(key);
    if (p === undefined) pairs.set(key, (p = { from_item_id, item_id, shown: 0, units: 0, sales_minor: 0 }));
    return p;
  };
  for (const s of shown) pair(s.from_item_id, s.item_id).shown += s.shown;
  for (const from of new Set(taken.values())) {
    const day = foodCostDayFrom(config, { ...reads, lines: reads.lines.filter((l) => taken.get(l.order_item_id) === from) }, staffNames);
    for (const r of day.items) {
      if (!('item_id' in r) || r.line_kind !== 'item') continue;
      const p = pair(from, r.item_id);
      p.units += r.units_sold;
      p.sales_minor += Number(r.revenue_minor);
    }
  }
  return [...pairs.values()].sort((a, b) => b.sales_minor - a.sales_minor || b.shown - a.shown).slice(0, MOST_PAIRS);
}

export interface OwnerRead {
  /** Read 0: the snapshot's high-water seq (travels in the push envelope, not in the doc). */
  built_seq: number;
  inputs: OwnerInputs;
}

/**
 * §7.1: the reads of one session's build. `null` when `business_day_id` is not a session (after read 1). The caller
 * passes `utc_offset_ms` = `hubTime(clock).utc_offset_ms` (S47) and the hub-clock `now`.
 */
export async function readOwnerInputs(
  db: Database.Database,
  config: BranchConfig,
  business_day_id: string,
  o: { now: number; utc_offset_ms: number; deliveries?: ReadDeliveries; buying?: ReadBuying; stock?: ReadStock; day?: EngineState['business_day']; log?: Pick<FastifyBaseLogger, 'warn'> },
): Promise<OwnerRead | null> {
  db.exec('BEGIN');
  try {
    const built_seq = (db.prepare('SELECT COALESCE(MAX(seq), 0) FROM events').pluck().get() as number) ?? 0; // 0
    await yieldNow();
    const row = db.prepare(SESSION_SQL).get({ id: business_day_id }) as SessionRow | undefined; // 1
    if (row === undefined) return null;
    const session: OwnerSessionBounds = {
      business_day_id: row.business_day_id,
      business_date: String(row.business_date),
      open_seq: row.open_seq,
      end_seq: row.end_seq,
      opened_at: row.opened_at,
      closed: row.closed_at !== null,
      closed_at: row.closed_at,
      z_no: row.z_no,
    };
    await yieldNow();
    let report: ReportDocInput;
    let open: { rows: ReadonlyArray<{ bill_id: string | null; seating_id: string | null; order_id: string | null; opened_at: number; due_minor: number }>; unverifiedIds: string[] } | null = null;
    if (session.closed && session.z_no !== null) {
      const reportJson = db.prepare('SELECT report_json FROM z_reports WHERE z_no = ?').pluck().get(session.z_no) as string | undefined; // 2
      if (reportJson === undefined) throw new Error(`owner build: no Z ${session.z_no} for session ${business_day_id}`);
      report = JSON.parse(reportJson) as ReportDocInput;
    } else {
      // 2′ (9 statements, ≤ 1 pricing, cached) and 2″: the live X as 05 builds it. C-8: `open_bill_rows` also carries
      // `identifier` (with the plate), `customer_name` and `phone_last4`; only the five fields below are kept.
      const input = loadReportInput(db, config, { kind: 'x', z_no: null, business_date: session.business_date, opened_at: session.opened_at, issued_at: o.now }); // 2′
      await yieldNow();
      const desk = deskReport(db, config, { day: session.business_date, opened_at: session.opened_at }); // 2″
      report = { ...buildReport(input), ...desk };
      open = {
        rows: input.open_bill_rows.map((r) => ({ bill_id: r.bill_id, seating_id: r.seating_id, order_id: r.order_id, opened_at: r.opened_at, due_minor: r.due_minor })),
        unverifiedIds: desk.unverified.entries.map((e) => e.payment_id),
      };
    }
    await yieldNow();
    const invoiceRows = db.prepare(INVOICES_SQL).all({ business_date: session.business_date, open_seq: session.open_seq, end_seq: session.end_seq ?? MAX_SEQ }) as Array<Omit<OwnerInvoiceRow, 'unrefunded' | 'undone'> & { unrefunded: number; undone: number }>; // 3
    const invoices = invoiceRows.map((v) => ({ ...v, unrefunded: v.unrefunded === 1, undone: v.undone === 1 }));
    await yieldNow();
    // 5–8: Food cost's statements 1–4 (§3.3, C-16), on this snapshot
    const lines = readDayLines(db, business_day_id); // 5
    const orderIds = [...new Set(lines.map((l) => l.order_id))];
    await yieldNow();
    const invoiceLines = readDayInvoiceLines(db, orderIds); // 6
    await yieldNow();
    const events = readDayOrderEvents(db, orderIds, ['ItemVoided', 'LineComped']); // 7
    await yieldNow();
    const billIds = [...new Set(invoiceLines.map((l) => l.bill_id))];
    const dayRows = db.prepare(FOOD_COST_DAY_RETURNS_SQL).all({ business_day_id, bill_ids: JSON.stringify(billIds) }) as DayReturnRow[]; // 8
    await yieldNow();
    const audit = (db.prepare(AUDIT_SQL).all({ open_seq: session.open_seq, end_seq: session.end_seq ?? MAX_SEQ }) as Array<Omit<OwnerAuditRow, 'after_print'> & { after_print: number }>).map((a) => ({ ...a, after_print: a.after_print === 1 })); // 9
    await yieldNow();
    const waste: OwnerWasteRow[] = (db.prepare(WASTE_SQL).all({ business_day_id }) as WasteRow[]).map((w) => ({ stock_item_id: w.stock_item_id, reason_code: w.reason_code, value_minor: wasteValue(w), actor_id: w.actor_id })); // 11
    await yieldNow();
    const billIds12 = new Set<string>();
    for (const e of [...report.sales.discounts.entries, ...report.reopens.entries]) if (e.bill_id !== undefined) billIds12.add(e.bill_id);
    for (const a of audit) if (a.action === 'bill_items_returned' && a.subject_id !== null) billIds12.add(a.subject_id);
    const orderIds12 = new Set(audit.filter((a) => a.action === 'unpaid_handover_approved' && a.order_id !== null).map((a) => a.order_id!));
    const seatingIds12 = new Set<string>();
    for (const r of open?.rows ?? []) {
      if (r.bill_id !== null) billIds12.add(r.bill_id);
      else if (r.order_id !== null) orderIds12.add(r.order_id);
      else if (r.seating_id !== null) seatingIds12.add(r.seating_id);
    }
    const labelRows = db.prepare(LABELS_SQL).all({
      bill_ids: JSON.stringify([...billIds12]),
      order_ids: JSON.stringify([...orderIds12]),
      seating_ids: JSON.stringify([...seatingIds12]),
      payment_ids: JSON.stringify(open?.unverifiedIds ?? []),
      day_order_ids: JSON.stringify(orderIds),
      business_date: session.business_date,
    }) as Array<OwnerLabelFacts & { k: 'bill' | 'order' | 'seating' | 'pay' | 'qr' | 'taken' | 'shown'; id: string | null; at: number | null }>; // 12
    const labels = { bills: {} as Record<string, OwnerLabelFacts>, orders: {} as Record<string, OwnerLabelFacts>, seatings: {} as Record<string, OwnerLabelFacts> };
    let oldestToVerify: number | null = null;
    const phoneRounds = new Set<string>();
    const offered: Offered = { taken: new Map(), shown: [] };
    for (const { k, id, at, ...facts } of labelRows) {
      if (k === 'pay') oldestToVerify = at;
      else if (k === 'qr') phoneRounds.add(id!);
      // the columns carry other things here: the dish it stood beside, and how often
      else if (k === 'taken') offered.taken.set(id!, facts.order_type as string);
      else if (k === 'shown') offered.shown.push({ from_item_id: facts.order_type as string, item_id: id!, shown: facts.token as number });
      else if (id !== null) (k === 'bill' ? labels.bills : k === 'order' ? labels.orders : labels.seatings)[id] = facts;
    }
    const live: OwnerLiveInputs | null =
      open === null
        ? null
        : {
            open_bills: open.rows,
            flag_minutes: hubBilling(config).settings.open_bill_flag_minutes,
            to_verify: { count: report.unverified?.count ?? 0, value_minor: report.unverified?.amount_minor ?? 0, oldest_at: oldestToVerify },
            // QA1 MINOR: no fiscal adapter (`none`) → no fiscal row; the X still counts its outbox rows
            fiscal: hubBilling(config).jurisdiction.adapter_key === 'none' ? null : { pending: report.fiscal.pending, acked: report.fiscal.acked, rejected: report.fiscal.rejected },
          };
    await yieldNow();
    const staff = db.prepare('SELECT staff_id, display_name FROM staff_names').all() as Array<{ staff_id: string; display_name: string }>; // 13
    // read 13 is every staff name: a superset of the eaters' (the lookup is by id). A throw → an empty items section (C-16).
    let items: OwnerItem[] = [];
    let items_meta: OwnerItemsMeta | undefined;
    let qr: OwnerQr | undefined;
    try {
      const staffNames = Object.fromEntries(staff.map((s) => [s.staff_id, s.display_name]));
      const day = foodCostDayFrom(config, { lines, invoiceLines, events, dayRows }, staffNames);
      items = itemsOf(config, day.items);
      items_meta = { coverage_bp: day.totals.coverage_bp, revenue_minor: Number(day.totals.revenue_minor), open_units: openUnits(config, { lines, invoiceLines, events, dayRows }, staffNames) };
      qr = qrOf(config, { lines, invoiceLines, events, dayRows }, phoneRounds, staffNames, offered);
    } catch {
      items = [];
      items_meta = undefined;
      qr = undefined;
    }
    // ⚠️ 08 v1.4.9 E6-3: only the newest session's document carries the deliveries
    const deliveries = session.end_seq === null ? await o.deliveries?.(db, config) : undefined;
    // ⚠️ 15 v0.4 O-38: and what the owner compares and what is there
    if (session.end_seq === null) await yieldNow();
    const buying = session.end_seq === null ? o.buying?.(db, config, session.business_date) : undefined;
    const stock = session.end_seq === null ? await o.stock?.(db, config, o.day ?? null, o.now) : undefined;
    const purchases = purchasesOf(db, business_day_id);
    // ⚠️ 16 v0.2 K-6, K-7: an open day has no sheet yet
    let shortage: OwnerShortage | null | undefined = null;
    if (session.closed) {
      await yieldNow();
      const sheet = db.prepare('SELECT closed_at, payload_json FROM daily_sheets WHERE business_day_id = ?').get(business_day_id) as { closed_at: number; payload_json: string } | undefined; // 14
      try {
        if (sheet !== undefined) shortage = shortageOf(JSON.parse(sheet.payload_json) as DailySheetClosedPayload, sheet.closed_at);
      } catch (err) {
        shortage = undefined; // no key: "not known" in the owner app; the day's money still goes
        o.log?.warn({ err, business_day_id }, 'owner day: the daily sheet could not be read');
      }
    }
    await yieldNow();
    const forms = dayForms(db, business_day_id, o.log); // ⚠️ 17 v0.4 C-33: + 1 statement
    return {
      built_seq,
      inputs: { branch_id: config.branch_id, utc_offset_ms: o.utc_offset_ms, session, report, names: namesOf(config, staff), invoices, items, ...(items_meta === undefined ? {} : { items_meta }), ...(qr === undefined ? {} : { qr }), ...(deliveries === undefined ? {} : { deliveries }), ...(buying === undefined ? {} : { buying }), ...(stock === undefined ? {} : { stock }), ...(purchases === undefined ? {} : { purchases }), ...(shortage === undefined ? {} : { shortage }), ...(forms === undefined ? {} : { forms }), audit, waste, labels, live },
    };
  } finally {
    db.exec('COMMIT');
  }
}
