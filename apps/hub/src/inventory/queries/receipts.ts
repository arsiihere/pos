// 08 v1.4.8 Part D §3.6 `GET /queries/receipts` (any S15 permission), E5-10: the deliveries that miss an amount, oldest
// first; every delivery, newest first; or one by its id. Reversed ones are never listed. 7 statements (⚠️ 14 v0.3 I-2:
// + the bills, their suppliers' lines and the names; ⚠️ 15 v0.3 I-3: + their orders): the page with the
// total, its lines (the entered quantity from the event, the amount as it stands now), the last deliveries (E5-11).
import { DomainError, type Unit } from '@pos/domain';
import { ReceiptsQuery, type GoodsPurchase, type GoodsRefused, type ReceiptsResponse, type ReceiptWire } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { lastDeliveries, lastDeliveryWire } from '../bills.js';
import { deliveryBills } from '../../suppliers/reads.js';
import { supplierList } from '../../suppliers/list.js';
import { itemNamer } from '../item-names.js';
import { requireInventory } from '../items.js';
import { requireAnyInventoryPermission } from './inventory-day.js';

const UNPRICED = 'EXISTS (SELECT 1 FROM inventory_moves m WHERE m.event_id = r.event_id AND m.price_total_minor IS NULL)';

/** The page and, on its every row, how many there are in all; no page row → one row with the total alone. */
function pageSql(where: string, order: 'ASC' | 'DESC'): string {
  const after = order === 'ASC' ? '>' : '<';
  return `SELECT t.total, p.* FROM (SELECT COUNT(*) AS total FROM inventory_receipts r WHERE r.reversed = 0 AND ${where}) t
  LEFT JOIN (SELECT r.*,
         EXISTS (SELECT 1 FROM daily_sheets s WHERE s.day_seq >= r.day_seq) AS any_sheet,
         EXISTS (SELECT 1 FROM daily_sheets s WHERE s.business_day_id = r.business_day_id AND s.seq > r.seq) AS own_sheet_after
    FROM inventory_receipts r
   WHERE r.reversed = 0 AND ${where} AND (@day_seq IS NULL OR (r.day_seq, r.seq) ${after} (@day_seq, @seq))
   ORDER BY r.day_seq ${order}, r.seq ${order} LIMIT @take) p ON 1`;
}
const ONE = pageSql('r.event_id = @event_id', 'ASC');
const MISSING = pageSql(UNPRICED, 'ASC');
const ALL = pageSql('1', 'DESC');

const LINES = `SELECT m.event_id, m.line_no, m.stock_item_id, m.stock_unit, m.qty_stock_units, m.piece_count, m.price_total_minor,
       json_extract(l.value, '$.unit_name') AS unit_name, json_extract(l.value, '$.qty_num') AS qty_num, json_extract(l.value, '$.qty_den') AS qty_den,
       json_extract(l.value, '$.conv_num') AS conv_num, json_extract(l.value, '$.conv_den') AS conv_den
  FROM json_each(@ids) j JOIN inventory_moves m ON m.event_id = j.value JOIN events e ON e.event_id = m.event_id
  JOIN json_each(e.payload, '$.lines') l ON json_extract(l.value, '$.line_no') = m.line_no
 ORDER BY m.event_id, m.line_no`;

interface ReceiptRow {
  event_id: string;
  business_day_id: string;
  business_date: string;
  day_seq: number;
  seq: number;
  actor_id: string;
  recorded_at: number;
  supplier: string | null;
  already_counted: number;
  bill_total_minor: number | null;
  rounded: number;
  price_event_id: string | null;
  priced_by: string | null;
  priced_at: number | null;
  any_sheet: number;
  own_sheet_after: number;
}

interface LineRow {
  event_id: string;
  line_no: number;
  stock_item_id: string;
  stock_unit: Unit;
  qty_stock_units: number;
  piece_count: number | null;
  price_total_minor: number | null;
  unit_name: string;
  qty_num: number;
  qty_den: number;
  conv_num: number;
  conv_den: number;
}

const encode = (r: ReceiptRow): string => Buffer.from(JSON.stringify([r.day_seq, r.seq])).toString('base64url');

function decode(cursor: string | undefined): { day_seq: number | null; seq: number | null } {
  if (cursor === undefined) return { day_seq: null, seq: null };
  try {
    const [day_seq, seq] = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as [unknown, unknown];
    if (Number.isSafeInteger(day_seq) && Number.isSafeInteger(seq)) return { day_seq: day_seq as number, seq: seq as number };
  } catch {
    // refused below
  }
  throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'invalid cursor' }] });
}

/** ⚠️ 15 v0.3 I-3: each delivery's order and bad goods, from its event, with the orders' numbers as they are; gone to another supplier, it is of none of the old one's (O-29). 1 statement. */
const PURCHASE = `SELECT e.event_id, json_extract(e.payload, '$.purchase') AS purchase, json_extract(e.payload, '$.refused') AS refused,
       (SELECT json_group_array(json_object('order_id', o.order_id, 'order_no', o.order_no, 'last_seq', o.last_seq))
          FROM json_each(e.payload, '$.purchase.orders') p JOIN purchase_orders o ON o.order_id = p.value
         WHERE NOT EXISTS (SELECT 1 FROM supplier_bills b WHERE b.receipt_event_id = e.event_id AND b.supplier_id <> o.supplier_id)) AS orders
  FROM json_each(@ids) j JOIN events e ON e.event_id = j.value`;

function purchaseOf(db: QueryCtx['db'], ids: readonly string[]): Map<string, { purchase: ReceiptWire['purchase']; refused: GoodsRefused[] }> {
  const rows = db.prepare(PURCHASE).all({ ids: JSON.stringify(ids) }) as Array<{ event_id: string; purchase: string | null; refused: string | null; orders: string }>;
  return new Map(
    rows.map((r) => {
      const p = r.purchase === null ? null : (JSON.parse(r.purchase) as GoodsPurchase);
      const purchase = p === null ? null : { orders: JSON.parse(r.orders) as NonNullable<ReceiptWire['purchase']>['orders'], after: 'after' in p ? p.after : null };
      return [r.event_id, { purchase, refused: r.refused === null ? [] : (JSON.parse(r.refused) as GoodsRefused[]) }];
    }),
  );
}

export function receipts(ctx: QueryCtx, q: ReceiptsQuery): ReceiptsResponse {
  const me = requireAnyInventoryPermission(ctx);
  const inv = requireInventory(ctx.branchConfig);
  const db = ctx.db;
  const page = q.event_id !== undefined ? { sql: ONE, event_id: q.event_id } : { sql: q.show === 'all' ? ALL : MISSING };
  const { sql, ...one } = page;
  const found = db.prepare(sql).all({ ...one, ...decode(q.cursor), take: q.limit + 1 }) as (ReceiptRow & { total: number })[]; // 1
  const rows = found.filter((r) => r.event_id !== null);
  if (q.event_id !== undefined && rows.length === 0) throw new DomainError('INVENTORY_ENTRY_NOT_FOUND', { event_id: q.event_id });
  const shown = rows.slice(0, q.limit);
  const lines = db.prepare(LINES).all({ ids: JSON.stringify(shown.map((r) => r.event_id)) }) as LineRow[]; // 2
  const last = lastDeliveries(db, [...new Set(lines.map((l) => l.stock_item_id))]); // 3

  const bills = deliveryBills(db, shown.map((r) => r.event_id)); // 4, 5
  const names = new Map(supplierList(db, ctx.branchConfig).map((s) => [s.supplier_id, s.name])); // 6

  const ordered = purchaseOf(db, shown.map((r) => r.event_id)); // 7

  const itemName = itemNamer(ctx.branchConfig, db);
  const nameOf = (id: string | null): string | null => (id === null ? null : (ctx.directory.get(id)?.display_name ?? null));
  const allowed = (p: 'reverse-inventory-entry' | 'close-daily-sheet'): boolean => ctx.directory.resolve(me, p).grant === 'allowed';
  const mayReverse = allowed('reverse-inventory-entry');
  const anyones = allowed('close-daily-sheet');

  const wire = (r: ReceiptRow): ReceiptWire => {
    const own = lines.filter((l) => l.event_id === r.event_id);
    const sum = own.some((l) => l.price_total_minor === null) ? null : own.reduce((n, l) => n + BigInt(l.price_total_minor!), 0n).toString();
    const bill = bills.get(r.event_id) ?? null;
    const bill_total_minor = r.bill_total_minor === null ? null : String(r.bill_total_minor);
    return {
      event_id: r.event_id,
      business_day_id: r.business_day_id,
      business_date: r.business_date,
      supplier: (bill?.supplier_id == null ? undefined : names.get(bill.supplier_id)) ?? r.supplier,
      bill,
      received_by_name: nameOf(r.actor_id),
      received_at: r.recorded_at,
      already_counted: r.already_counted === 1,
      price_event_id: r.price_event_id,
      priced_by_name: nameOf(r.priced_by),
      priced_at: r.priced_at,
      bill_total_minor,
      rounded: r.rounded === 1,
      amount_minor: bill_total_minor ?? sum,
      purchase: ordered.get(r.event_id)!.purchase,
      refused: ordered.get(r.event_id)!.refused.map(({ stock_item_id, stock_unit, unit_name, qty_num, qty_den, qty_stock_units, charged }) => ({ stock_item_id, stock_unit, unit_name, qty_num, qty_den, qty_stock_units, charged, name: itemName(stock_item_id) })),
      // S19 with E5-12's exception
      reversible: mayReverse && (anyones || r.actor_id === me) && (r.already_counted === 1 ? r.own_sheet_after === 0 : r.any_sheet === 0),
      lines: own.map(({ price_total_minor, ...l }) => {
        const current = inv.inputs.items.get(l.stock_item_id);
        return {
          line_no: l.line_no,
          stock_item_id: l.stock_item_id,
          name: itemName(l.stock_item_id),
          stock_unit: l.stock_unit,
          unit_name: l.unit_name,
          qty_num: l.qty_num,
          qty_den: l.qty_den,
          conv_num: l.conv_num,
          conv_den: l.conv_den,
          qty_stock_units: l.qty_stock_units,
          piece_count: l.piece_count,
          price_total_minor: price_total_minor === null ? null : String(price_total_minor),
          last_delivery: current?.stock_unit === l.stock_unit ? lastDeliveryWire(last(l.stock_item_id, l.stock_unit, r.event_id)) : null,
        };
      }),
    };
  };
  return {
    total: found[0]?.total ?? 0,
    receipts: shown.map(wire),
    next_cursor: rows.length > q.limit ? encode(shown.at(-1)!) : null,
  };
}

export function registerReceiptsQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'receipts',
      sessionKind: 'device',
      session: 'required',
      querySchema: ReceiptsQuery,
      handle: (ctx, q) => ({ data: receipts(ctx, q) }),
    }),
  );
}
