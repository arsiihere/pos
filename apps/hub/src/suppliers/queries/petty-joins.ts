// 15 v0.3 O-35, §6: "Petty cash for goods, not joined", the deliveries that can be joined ("payment not known" marked), and
// the joins themselves; the last 60 days. 6 statements, whatever the number of entries, deliveries or joins.
import type { PettyDelivery, PettyEntryLeft, PettyJoin, PettyJoinsResponse } from '@pos/events';
import type Database from 'better-sqlite3';
import { hubBilling } from '../../billing/defaults.js';
import { itemNamer } from '../../inventory/item-names.js';
import type { QueryCtx } from '../../queries/registry.js';
import { supplierList } from '../list.js';
import { shift, supplierToday } from '../page.js';
import { JOINED_AND_LEFT, SPENT, WORDS } from '../petty.js';

const DAYS = 60;

const ENTRY = `e.entry_id, e.kind, e.category_id, e.advance_staff_id, s.business_date AS date, e.amount_minor AS given_minor, ${SPENT} AS spent_minor,
    ${WORDS} AS words`;
// O-30: money out, whole, and a settled advance; no supplier's payment (14 P-22)
const ENTRIES = `SELECT * FROM (
  SELECT ${ENTRY}, ${JOINED_AND_LEFT} FROM petty_cash e JOIN shifts s ON s.shift_id = e.shift_id
   WHERE s.business_date >= ? AND e.supplier_id IS NULL AND (e.kind = 'out' OR (e.kind = 'advance' AND e.settled_at IS NOT NULL)) ORDER BY s.business_date DESC, e.at DESC)
 WHERE left_minor > 0`;
interface EntryRow {
  entry_id: string;
  kind: 'out' | 'advance';
  category_id: string | null;
  advance_staff_id: string | null;
  date: string;
  given_minor: number;
  spent_minor: number;
  words: string | null;
}

// the orders of a delivery (I-3): the one made afterwards, else every one it came for (QA P8B-34), of the supplier it stands with now (O-29); a delivery from before 8B has none
const DELIVERY = `b.bill_id, b.receipt_event_id, b.date, b.supplier_id, json_extract(r.payload, '$.purchase.after.order_no') AS after_no,
    (SELECT json_group_array(o.order_no) FROM purchase_orders o WHERE o.order_id IN (SELECT value FROM json_each(r.payload, '$.purchase.orders')) AND o.supplier_id = b.supplier_id) AS order_nos`;
const DELIVERIES = `SELECT ${DELIVERY}, b.amount_minor - b.reduced_minor AS amount_minor, b.amount_minor - b.reduced_minor - b.petty_minor AS left_minor,
    (b.supplier_id IS NULL OR b.settle = 'petty_cash') AND b.seq > (SELECT seq FROM petty_since) AS not_known
  FROM supplier_bills b JOIN events r ON r.event_id = b.receipt_event_id
 WHERE b.kind = 'delivery' AND b.gone = 0 AND b.date >= ? AND (b.amount_minor IS NULL OR b.amount_minor - b.reduced_minor - b.petty_minor > 0)
 ORDER BY b.date DESC, b.seq DESC`;
interface DeliveryRow {
  bill_id: string;
  receipt_event_id: string;
  date: string;
  supplier_id: string | null;
  after_no: number | null;
  order_nos: string;
}

const JOINS = `SELECT j.join_id, j.at, j.actor_id, j.rest_other, j.undone, j.undone_at, j.undone_by,
    (SELECT text FROM supplier_texts t WHERE t.subject_id = j.undo_entry_id AND t.field = 'note') AS note, ${ENTRY}
  FROM petty_joins j JOIN petty_cash e ON e.entry_id = j.entry_id JOIN shifts s ON s.shift_id = e.shift_id
 WHERE j.entry_date >= ? ORDER BY j.at DESC, j.join_id DESC`;
const PARTS = `SELECT p.join_id, p.amount_minor, b.gone, ${DELIVERY}
  FROM petty_joins j JOIN petty_join_parts p ON p.join_id = j.join_id JOIN supplier_bills b ON b.bill_id = p.bill_id JOIN events r ON r.event_id = b.receipt_event_id
 WHERE j.entry_date >= ? ORDER BY p.rowid`;

const ITEMS = `SELECT e.event_id, json_extract(l.value, '$.stock_item_id') AS stock_item_id, json_extract(l.value, '$.unit_name') AS unit_name, json_extract(l.value, '$.qty_num') AS qty_num, json_extract(l.value, '$.qty_den') AS qty_den
  FROM json_each(?) j JOIN events e ON e.event_id = j.value JOIN json_each(e.payload, '$.lines') l ORDER BY e.event_id, l.key`;

function goodsOf(db: Database.Database, receipts: readonly string[], nameOf: (id: string) => string): Map<string, PettyDelivery['items']> {
  const out = new Map<string, PettyDelivery['items']>();
  for (const { event_id, stock_item_id, ...qty } of db.prepare(ITEMS).all(JSON.stringify([...new Set(receipts)])) as Array<{ event_id: string; stock_item_id: string; unit_name: string; qty_num: number; qty_den: number }>) {
    out.set(event_id, [...(out.get(event_id) ?? []), { name: nameOf(stock_item_id), ...qty }]);
  }
  return out;
}

export function pettyJoins(ctx: QueryCtx): PettyJoinsResponse {
  const { db, branchConfig } = ctx;
  const today = supplierToday(ctx.state.business_day, ctx.now);
  const from = shift(today, -DAYS);
  const nameOf = (id: string | null): string | null => (id === null ? null : (ctx.directory.get(id)?.display_name ?? null));
  const categories = branchConfig === null ? [] : hubBilling(branchConfig).settings.petty_categories;
  const category = new Map(categories.map((c) => [c.category_id, c]));
  const suppliers = new Map(supplierList(db, branchConfig).map((s) => [s.supplier_id, s.name])); // 1

  const entry = (e: EntryRow): Omit<PettyEntryLeft, 'left_minor'> => ({
    entry_id: e.entry_id, kind: e.kind, category_name: category.get(e.category_id ?? '')?.name ?? null, person_name: nameOf(e.advance_staff_id), date: e.date, given_minor: e.given_minor, spent_minor: e.spent_minor, words: e.words,
  });
  const entries = db.prepare(ENTRIES).all(from) as Array<EntryRow & { joined_minor: number; left_minor: number }>; // 2
  const deliveries = db.prepare(DELIVERIES).all(from) as Array<DeliveryRow & { amount_minor: number | null; left_minor: number | null; not_known: number }>; // 3
  const joins = db.prepare(JOINS).all(from) as Array<EntryRow & { join_id: string; at: number; actor_id: string | null; rest_other: number; undone: number; undone_at: number; undone_by: string | null; note: string | null }>; // 4
  const parts = db.prepare(PARTS).all(from) as Array<DeliveryRow & { join_id: string; amount_minor: number; gone: number }>; // 5
  const goods = goodsOf(db, [...deliveries, ...parts].map((d) => d.receipt_event_id), itemNamer(branchConfig, db)); // 6
  const ordersOf = (d: DeliveryRow): number[] => (d.after_no === null ? (JSON.parse(d.order_nos) as number[]).sort((a, b) => a - b) : [d.after_no]);
  const delivery = (d: DeliveryRow) => ({
    bill_id: d.bill_id, date: d.date, supplier_id: d.supplier_id, supplier_name: d.supplier_id === null ? null : (suppliers.get(d.supplier_id) ?? null),
    items: goods.get(d.receipt_event_id) ?? [], order_no: ordersOf(d)[0] ?? null, order_nos: ordersOf(d), made_afterwards: d.after_no !== null,
  });
  return {
    today,
    goods_chosen: categories.some((c) => c.for_goods === true),
    entries: entries.filter((e) => e.joined_minor > 0 || category.get(e.category_id ?? '')?.for_goods === true).map((e) => ({ ...entry(e), left_minor: e.left_minor })),
    deliveries: deliveries.map((d) => ({ ...delivery(d), amount_minor: d.amount_minor, left_minor: d.left_minor, not_known: d.not_known === 1 })),
    joins: joins.map((j): PettyJoin => ({
      join_id: j.join_id, entry: entry(j), at: j.at, by_name: nameOf(j.actor_id), rest_other_minor: j.rest_other,
      parts: parts.filter((p) => p.join_id === j.join_id).map((p) => ({ ...delivery(p), amount_minor: p.amount_minor, gone: p.gone === 1 })),
      undone: j.undone === 0 ? null : { by_name: nameOf(j.undone_by), at: j.undone_at, note: j.note },
    })),
  };
}
