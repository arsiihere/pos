import { DISCOUNT_CODE_PATTERN, ID_KEY_PATTERN, type OwnerDay, type OwnerInputs, type OwnerInvoiceRow, type OwnerItem, type OwnerSessionBounds, type ReportDocInput } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { hubBilling } from '../billing/defaults.js';
import { FOOD_COST_DAY_RETURNS_SQL, foodCostDayFrom, type DayReturnRow, type FoodCostDay } from '../inventory/queries/food-cost.js';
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
 * "not refunded yet" (as 05's INVOICES). Session-scoped as 05 R-85: the invoice event between this open and the next.
 */
const INVOICES_SQL = `
SELECT i.series, i.bill_id, i.issued_at, i.total_minor, i.order_type,
       CASE WHEN i.series = 'credit' THEN EXISTS (SELECT 1 FROM bill_returns br WHERE br.credit_invoice_id = i.invoice_id AND br.refunded_at IS NULL) ELSE 0 END AS unrefunded
  FROM invoices i JOIN fiscal_outbox f ON f.invoice_id = i.invoice_id
 WHERE i.business_date = @business_date AND f.ord > @open_seq AND f.ord < @end_seq
 ORDER BY i.issued_at, i.invoice_id`;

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

/** Configured names (current config) + `staff_names` (read 13); keys that are not IdKeys never enter the doc. */
function namesOf(config: BranchConfig, staff: ReadonlyArray<{ staff_id: string; display_name: string }>): OwnerDay['meta']['names'] {
  const map = (pairs: Iterable<readonly [string, string]>, key: RegExp = ID_KEY_PATTERN): Record<string, string> => {
    const out: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const [k, v] of pairs) if (key.test(k) && k !== '__proto__') out[k] = v;
    return { ...out };
  };
  return {
    staff: map(staff.map((s) => [s.staff_id, s.display_name] as const)),
    // G-5: a deal's name sits with the items' (ids never clash: both are config ULIDs)
    items: map([...config.items.map((it) => [it.item_id, it.name] as const), ...(config.deals ?? []).map((d) => [d.deal_id, d.name] as const)]),
    stock_items: map(config.stock_items.map((s) => [s.stock_item_id, s.name] as const)),
    categories: map(config.categories.map((c) => [c.category_id, c.name] as const)),
    tables: map(config.floors.flatMap((f) => f.tables).map((t) => [t.table_id, t.name] as const)),
    discount_reasons: map(hubBilling(config).settings.discount_reasons.map((r) => [r.code, r.label] as const), DISCOUNT_CODE_PATTERN),
  };
}

/**
 * §3.3 (R3, C-16), owner G-5: Food cost's `items` rows as the doc carries them: sales = revenue (a decimal string
 * there), a row Food cost cannot cost (`cost_minor` null) counts its units as uncosted; an item's category from the
 * current config, a deal's null ("Deals"). Food cost's own rows, so deal headers and parts follow its rules (C1, m12).
 */
function itemsOf(config: BranchConfig, rows: FoodCostDay['items']): OwnerItem[] {
  const category = new Map(config.items.map((it) => [it.item_id, it.category_id] as const));
  const out: OwnerItem[] = [];
  for (const r of rows) {
    const figures = { units: r.units_sold, sales_minor: Number(r.revenue_minor), ...(r.cost_minor === null ? { cost_minor: 0, uncosted_units: r.units_sold } : { cost_minor: r.cost_minor, uncosted_units: 0 }) };
    if ('deal_id' in r) out.push({ deal_id: r.deal_id, line_kind: 'deal', category_id: null, ...figures });
    else if (r.line_kind === 'item' || r.line_kind === 'option_child') out.push({ item_id: r.item_id, line_kind: r.line_kind, category_id: category.get(r.item_id) ?? null, ...figures });
  }
  return out;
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
  o: { now: number; utc_offset_ms: number },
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
    if (!session.closed || session.z_no === null) throw new Error(`owner build: open sessions come in task 2.5 (${business_day_id})`);
    const reportJson = db.prepare('SELECT report_json FROM z_reports WHERE z_no = ?').pluck().get(session.z_no) as string | undefined; // 2
    if (reportJson === undefined) throw new Error(`owner build: no Z ${session.z_no} for session ${business_day_id}`);
    const report = JSON.parse(reportJson) as ReportDocInput;
    await yieldNow();
    const invoiceRows = db.prepare(INVOICES_SQL).all({ business_date: session.business_date, open_seq: session.open_seq, end_seq: session.end_seq ?? MAX_SEQ }) as Array<Omit<OwnerInvoiceRow, 'unrefunded'> & { unrefunded: number }>; // 3
    const invoices = invoiceRows.map((v) => ({ ...v, unrefunded: v.unrefunded === 1 }));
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
    const staff = db.prepare('SELECT staff_id, display_name FROM staff_names').all() as Array<{ staff_id: string; display_name: string }>; // 13
    // read 13 is every staff name: a superset of the eaters' (the lookup is by id). A throw → an empty items section (C-16).
    let items: OwnerItem[] = [];
    try {
      items = itemsOf(config, foodCostDayFrom(config, { lines, invoiceLines, events, dayRows }, Object.fromEntries(staff.map((s) => [s.staff_id, s.display_name]))).items);
    } catch {
      items = [];
    }
    return { built_seq, inputs: { branch_id: config.branch_id, utc_offset_ms: o.utc_offset_ms, session, report, names: namesOf(config, staff), invoices, items } };
  } finally {
    db.exec('COMMIT');
  }
}
