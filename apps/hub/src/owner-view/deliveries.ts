// 08 v1.4.9 Part D §3.7 (E6-2, E6-3): what the hub tells the owner app about deliveries: per ingredient and packet its
// newest priced line and the one before it, and how many deliveries have no amount. This is the one owner-view file that
// may read a supplier's typed name (owner, 2026-12-28; 07 §7.5's exception, test T24a); it leaves without a phone number.
//
// The list is kept in memory. A build asks only whether a receipt, an amount or a reversal came since, or another config
// was applied; then the lines are read again, item by item from the newest, 25 items between two yields (07 P1).
import { DELIVERY_LINES_MAX, lineBefore, supplierShown, type OwnerDeliveries, type OwnerDeliveryLine, type Unit } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyBaseLogger } from 'fastify';
import { costInputsFor } from '../inventory/inputs.js';
import { narrowStockUnit } from '../inventory/cost.js';
import { supplierList } from '../suppliers/list.js';

/** `undefined`: the list could not be built, and the day goes without it. */
export type ReadDeliveries = (db: Database.Database, config: BranchConfig) => Promise<OwnerDeliveries | undefined>;

export const DELIVERY_ITEMS_CHUNK = 25;

// a hub's log is of one branch: named, so that only the events since are looked at (events_branch_seq)
const SINCE = `SELECT (SELECT MAX(seq) FROM events) AS head,
  EXISTS (SELECT 1 FROM events WHERE branch_id = (SELECT branch_id FROM events LIMIT 1) AND seq > ? AND event_type IN ('GoodsReceived', 'ReceiptPriced', 'InventoryEntryReversed', 'SupplierAdded', 'DeliverySupplierChanged')) AS moved`;

const UNPRICED = `SELECT COUNT(DISTINCT event_id) FROM inventory_moves WHERE move = 'received' AND reversed = 0 AND price_total_minor IS NULL`;

// E5-11's order, newest first; CROSS JOIN keeps the names read one line at a time, only as far as the caller goes.
// ⚠️ 14 v0.3 I-4: the supplier as the delivery stands now, not as it was received
const LINES = `SELECT m.*, r.business_date, r.supplier, b.supplier_id FROM (
    SELECT event_id AS receipt_event_id, line_no, price_total_minor AS amount_minor, qty_stock_units, charged_qty, day_seq, order_seq, seq
      FROM inventory_moves
     WHERE stock_item_id = ? AND stock_unit = ? AND move = 'received' AND reversed = 0 AND price_total_minor IS NOT NULL
     ORDER BY day_seq DESC, order_seq DESC, seq DESC, line_no DESC LIMIT ${DELIVERY_LINES_MAX + 1}) m
  CROSS JOIN inventory_receipts r ON r.event_id = m.receipt_event_id
  LEFT JOIN supplier_bills b ON b.receipt_event_id = m.receipt_event_id
 ORDER BY m.day_seq DESC, m.order_seq DESC, m.seq DESC, m.line_no DESC`;

const yieldNow = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function* each<T>(rows: Iterable<T>, f: (row: T) => T): Generator<T> {
  for (const r of rows) yield f(r);
}

type Line = OwnerDeliveryLine & { supplier_id: string | null; charged_qty: number | null };

const shown = (l: Line): OwnerDeliveryLine => ({
  receipt_event_id: l.receipt_event_id,
  line_no: l.line_no,
  business_date: l.business_date,
  amount_minor: l.amount_minor,
  qty_stock_units: l.qty_stock_units,
  ...(l.charged_qty === null ? {} : { billed_qty: l.charged_qty }), // ⚠️ 15 v0.3 O-27
  supplier: supplierShown(l.supplier),
});

async function readAll(db: Database.Database, config: BranchConfig, items: readonly { stock_item_id: string; stock_unit: Unit }[]): Promise<OwnerDeliveries> {
  const lines = db.prepare(LINES);
  const names = new Map(supplierList(db, config).map((s) => [s.supplier_id, s.name]));
  const named = (l: Line): Line => ({ ...l, supplier: (l.supplier_id === null ? undefined : names.get(l.supplier_id)) ?? l.supplier });
  const out: OwnerDeliveries = { unpriced_receipts: db.prepare(UNPRICED).pluck().get() as number, items: [] };
  for (const [i, { stock_item_id, stock_unit }] of items.entries()) {
    if (i % DELIVERY_ITEMS_CHUNK === 0) await yieldNow();
    const rows = lines.iterate(stock_item_id, stock_unit) as IterableIterator<Line>;
    try {
      const first = (rows.next().value as Line | undefined) ?? null;
      if (first === null) continue;
      const newest = named(first);
      const before = lineBefore(newest, each(rows, named));
      out.items.push({ stock_item_id, stock_unit, newest: shown(newest), before: before === null ? null : shown(before.line), before_same_supplier: before?.same_supplier ?? false });
    } finally {
      rows.return?.();
    }
  }
  return out;
}

export function deliveriesReader(log: Pick<FastifyBaseLogger, 'warn'>): ReadDeliveries {
  let kept: { config: BranchConfig; seq: number; list: OwnerDeliveries } | null = null;
  return async (db, config) => {
    try {
      const { head, moved } = db.prepare(SINCE).get(kept?.seq ?? 0) as { head: number; moved: number };
      if (kept !== null && kept.config === config && moved === 0) {
        kept.seq = head;
        return kept.list;
      }
      const items = [...costInputsFor(config).items.values()]
        .flatMap((it) => {
          const stock_unit = narrowStockUnit(it.stock_unit);
          return stock_unit === null || (it.kind !== 'ingredient' && it.kind !== 'packet') ? [] : [{ stock_item_id: it.stock_item_id, stock_unit }];
        })
        .sort((a, b) => (a.stock_item_id < b.stock_item_id ? -1 : 1));
      const list = await readAll(db, config, items);
      kept = { config, seq: head, list };
      return list;
    } catch (err) {
      log.warn({ err }, 'owner_view.deliveries_failed');
      return undefined;
    }
  };
}
