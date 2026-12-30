// 15 v0.4 O-38 to O-42: what the hub tells the owner app about its suppliers: per item that two or more brought or were
// asked for, what each one's goods of 30 business dates cost, and how his orders came. Ids and numbers only.
//
// Kept in memory as the deliveries are: read again (3 statements, whatever the number of items) when the config or the
// date changed, or something happened to a delivery, its bill or an order.
import { boughtSums, DEFAULT_DAY_STALE_AFTER_HOURS, orderedLineResult, type BoughtDelivery, type OrderedLine, type OwnerBoughtFrom, type OwnerBuying, type Unit } from '@pos/domain';
import type { BranchConfig, GoodsRefused } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyBaseLogger } from 'fastify';
import { localDate } from '../commands/open-business-day.js';
import { narrowStockUnit } from '../inventory/cost.js';
import { costInputsFor } from '../inventory/inputs.js';
import { addDays } from '../purchase/today.js';

const DAYS = 30;

const SINCE = `SELECT (SELECT MAX(seq) FROM events) AS head,
  EXISTS (SELECT 1 FROM events WHERE branch_id = (SELECT branch_id FROM events LIMIT 1) AND seq > ? AND event_type IN ('GoodsReceived', 'ReceiptPriced', 'InventoryEntryReversed', 'DeliverySupplierChanged', 'SupplierBillReduced', 'SupplierEntryUndone', 'PurchaseOrderSent', 'PurchaseOrderMoved', 'PurchaseOrderLinesClosed')) AS moved`;

/** 1. The goods that stand, with what their bill is now; newest first. */
const GOODS = `
SELECT m.event_id, m.stock_item_id, m.stock_unit, m.price_total_minor AS amount_minor, m.qty_stock_units AS good, COALESCE(m.charged_qty, m.qty_stock_units) AS came, r.business_date,
       b.supplier_id, COALESCE(b.sent_back_minor, 0) AS sent_back_minor, COALESCE(b.reduced_minor - b.sent_back_minor, 0) AS let_off_minor, json_extract(e.payload, '$.refused') AS refused
  FROM inventory_receipts r
  JOIN inventory_moves m ON m.event_id = r.event_id AND m.move = 'received' AND m.reversed = 0
  JOIN events e ON e.event_id = r.event_id
  LEFT JOIN supplier_bills b ON b.receipt_event_id = r.event_id
 WHERE r.reversed = 0 AND r.business_date BETWEEN @from AND @to
 ORDER BY m.day_seq DESC, m.order_seq DESC, m.seq DESC, m.line_no DESC`;
interface Goods {
  event_id: string;
  stock_item_id: string;
  stock_unit: string;
  amount_minor: number | null;
  good: number;
  came: number;
  business_date: string;
  supplier_id: string | null;
  sent_back_minor: number;
  let_off_minor: number;
  refused: string | null;
}

/** The business day an event was written on: the last one opened before it, if it was still open. */
const DAY_AT = (seq: string, at: string): string => `(SELECT json_object('at', ${at}, 'date', json_extract(d.payload, '$.business_date'), 'opened_at', d.recorded_at,
    'closed', EXISTS (SELECT 1 FROM events c WHERE c.stream_type = 'hub' AND c.stream_id = d.stream_id AND c.event_type = 'BusinessDayClosed' AND c.seq > d.seq AND c.seq < ${seq}))
  FROM events d WHERE d.stream_type = 'hub' AND d.event_type = 'BusinessDayOpened' AND d.seq < ${seq} ORDER BY d.seq DESC LIMIT 1)`;
interface DayAt {
  at: number;
  date: string;
  opened_at: number;
  closed: number;
}

/** 2. The lines the supplier was told of, with the day he was told last and what happened to them since. */
const ORDERED = `
SELECT o.order_id, o.supplier_id, l.order_line_id, l.stock_item_id, l.stock_unit, l.qty, l.closed_reason, t.told_for,
       (SELECT json_group_array(json_object('to', json_extract(m.payload, '$.due_date'), 'day', json(${DAY_AT('m.seq', 'm.recorded_at')}), 'seq', m.seq))
          FROM events m WHERE m.stream_type = 'purchase' AND m.stream_id = o.order_id AND m.event_type = 'PurchaseOrderMoved' AND m.seq > t.seq) AS moves,
       (SELECT ${DAY_AT('c.seq', 'c.recorded_at')} FROM events c WHERE c.stream_type = 'purchase' AND c.stream_id = o.order_id AND c.seq = l.closed_seq) AS closed_day
  FROM purchase_orders o
  JOIN (SELECT s.stream_id, s.seq, json_extract(s.payload, '$.due_date') AS told_for,
               ROW_NUMBER() OVER (PARTITION BY s.stream_id ORDER BY s.seq DESC) AS n
          FROM purchase_orders x JOIN events s ON s.stream_type = 'purchase' AND s.stream_id = x.order_id AND s.event_type = 'PurchaseOrderSent'
         WHERE x.waits = 0 AND (x.due_date >= @from OR x.first_due_date >= @from)) t ON t.stream_id = o.order_id AND t.n = 1
  JOIN purchase_order_lines l ON l.order_id = o.order_id`;
interface Ordered {
  order_id: string;
  supplier_id: string;
  order_line_id: string;
  stock_item_id: string;
  stock_unit: string;
  qty: number;
  closed_reason: string | null;
  told_for: string;
  moves: string;
  closed_day: string | null;
}

/** 3. */
const FILLS = `
SELECT f.order_id, f.order_line_id, f.qty, r.business_date AS on_day
  FROM purchase_fills f JOIN inventory_receipts r ON r.event_id = f.receipt_event_id
 WHERE f.undone = 0 AND f.order_line_id IS NOT NULL AND f.order_id IN (SELECT value FROM json_each(?))`;

const groupBy = <T>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
};

function readBuying(db: Database.Database, config: BranchConfig, to: string): OwnerBuying {
  const from = addDays(to, -(DAYS - 1));
  const unitOf = new Map([...costInputsFor(config).items.values()].flatMap((it): Array<[string, Unit]> => {
    const unit = narrowStockUnit(it.stock_unit);
    return unit === null || (it.kind !== 'ingredient' && it.kind !== 'packet') ? [] : [[it.stock_item_id, unit]];
  }));
  const now = (r: { stock_item_id: string; stock_unit: string }): boolean => unitOf.get(r.stock_item_id) === r.stock_unit;
  const key = (r: { stock_item_id: string; stock_unit: string }): string => `${r.stock_item_id} ${r.stock_unit}`;
  const stale = (config.day_stale_after_hours ?? DEFAULT_DAY_STALE_AFTER_HOURS) * 3_600_000;
  const dayOf = (d: DayAt): string => (d.closed === 1 || d.at - d.opened_at > stale ? localDate(d.at) : d.date);

  const items = new Map<string, { no_supplier: number; suppliers: Map<string, OwnerBoughtFrom> }>();
  const item = (id: string) => items.get(id) ?? items.set(id, { no_supplier: 0, suppliers: new Map() }).get(id)!;
  const row = (id: string, supplier_id: string): OwnerBoughtFrom => {
    const { suppliers } = item(id);
    const empty: OwnerBoughtFrom = { supplier_id, deliveries: 0, unpriced: 0, amount_minor: 0, came_qty: 0, good_qty: 0, bad_charged_qty: 0, back_minor: 0, let_off_minor: 0, bad_not_charged_qty: 0, last: null, orders: 0, short: 0, late: 0, no_answer: 0 };
    return suppliers.get(supplier_id) ?? suppliers.set(supplier_id, empty).get(supplier_id)!;
  };

  const goods = db.prepare(GOODS).all({ from, to }) as Goods[];
  for (const g of goods) if (g.supplier_id === null && now(g)) item(g.stock_item_id).no_supplier += 1;
  for (const [supplier_id, rows] of groupBy(goods.filter((g) => g.supplier_id !== null), (g) => g.supplier_id!)) {
    // the whole bill, also its lines in another unit: what was given back is shared over all of it (O-40)
    const deliveries = [...groupBy(rows, (g) => g.event_id).values()];
    const sums = boughtSums(deliveries.map((lines): BoughtDelivery => ({ lines: lines.map((l) => ({ ...l, stock_item_id: key(l) })), sent_back_minor: lines[0]!.sent_back_minor, let_off_minor: lines[0]!.let_off_minor })));
    for (const g of rows) {
      if (!now(g)) continue;
      const at = row(g.stock_item_id, supplier_id);
      if (at.last === null && g.amount_minor !== null) at.last = { business_date: g.business_date, amount_minor: g.amount_minor, qty: g.came };
      Object.assign(at, sums.get(key(g)));
      const refused = g.refused === null ? [] : (JSON.parse(g.refused) as GoodsRefused[]);
      at.bad_not_charged_qty += refused.filter((r) => !r.charged && key(r) === key(g)).reduce((n, r) => n + r.qty_stock_units, 0);
    }
  }

  const ordered = (db.prepare(ORDERED).all({ from }) as Ordered[]).filter(now);
  const came = groupBy(db.prepare(FILLS).all(JSON.stringify([...new Set(ordered.map((o) => o.order_id))])) as Array<{ order_id: string; order_line_id: string; qty: number; on_day: string }>, (f) => `${f.order_id} ${f.order_line_id}`);
  const unanswered: Array<[string, string]> = [];
  for (const o of ordered) {
    const line: OrderedLine = {
      told_for: o.told_for,
      moves: (JSON.parse(o.moves) as Array<{ to: string; day: DayAt; seq: number }>).sort((a, b) => a.seq - b.seq).map((m) => ({ on: dayOf(m.day), to: m.to })),
      qty: o.qty,
      came: (came.get(`${o.order_id} ${o.order_line_id}`) ?? []).map((f) => ({ on: f.on_day, qty: f.qty })),
      closed: o.closed_reason === null || o.closed_day === null ? null : { reason: o.closed_reason, on: dayOf(JSON.parse(o.closed_day) as DayAt) },
    };
    const result = orderedLineResult(line, { from, to });
    if (result === null) continue;
    if (result === 'no_answer') {
      unanswered.push([o.stock_item_id, o.supplier_id]);
      continue;
    }
    const at = row(o.stock_item_id, o.supplier_id);
    at.orders += 1;
    if (result !== 'full') at[result] += 1;
  }
  // said beside a supplier who has a row; alone it makes none (O-39)
  for (const [id, supplier_id] of unanswered) if (items.get(id)?.suppliers.has(supplier_id) === true) row(id, supplier_id).no_answer += 1;

  return {
    to,
    items: [...items]
      .filter(([, i]) => i.suppliers.size >= 2)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([stock_item_id, i]) => ({ stock_item_id, stock_unit: unitOf.get(stock_item_id)!, no_supplier: i.no_supplier, suppliers: [...i.suppliers.values()].sort((a, b) => (a.supplier_id < b.supplier_id ? -1 : 1)) })),
  };
}

/** `undefined`: it could not be built, and the day goes without it. */
export type ReadBuying = (db: Database.Database, config: BranchConfig, to: string) => OwnerBuying | undefined;

export function buyingReader(log: Pick<FastifyBaseLogger, 'warn'>): ReadBuying {
  let kept: { config: BranchConfig; seq: number; buying: OwnerBuying } | null = null;
  return (db, config, to) => {
    try {
      const { head, moved } = db.prepare(SINCE).get(kept?.seq ?? 0) as { head: number; moved: number };
      if (kept === null || kept.config !== config || kept.buying.to !== to || moved === 1) kept = { config, seq: head, buying: readBuying(db, config, to) };
      kept.seq = head;
      return kept.buying;
    } catch (err) {
      log.warn({ err }, 'owner_view.buying_failed');
      return undefined;
    }
  };
}
