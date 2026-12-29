// 08 v1.4 Part D §6.1 `ReceiveGoods` (permission `receive-stock`), S2–S6, S14, S19, §3.2, §3.3 (D§11 step 8; 08d plan h3).
// It also holds the move helpers that §6.2 `ReceiveTransfer` and §6.3 `RecordWaste` import (the row has one file per
// command): the open-day read, the cost-row read, the S3 quantity, the cost frozen / shown.
//
// Order (§3.2, §6.1 script): payload Zod (400) → session kind + static permission (pipeline, 403) → inventory
// configured (409) → S2 per line (404 / 422) → the open day (409 BUSINESS_DAY_NOT_OPEN; 1 read: id + day_seq) → per
// line S3 resolve with the S4 weigh rule (422), the S4 piece count (400) and `qty_stock_units` 1 … 10⁹ (§3.3, 400) →
// 1 read of the lines' `inventory_item_cost` rows (`IN`; the fold state holds on_hand and max_seen, v0.3 m-4) → S19
// guard (422) → `GoodsReceived` (h1's projection applies it in the append: 1 day_seq read + per line 1 move insert + 1
// cost upsert). Handler statements: 3 (⚠️ 08 v1.4.8: + the last deliveries, E5-4); with `counted_day_id` (E5-12) 5 + 2 per item. Device session, not queueable (§6); free text is never hashed (00 H-4).
// G-7: every event line carries the item's `stock_unit` from the snapshot applied now (the wire does not carry it).
// The result's `todays_cost` = the item's cost after this receipt: the line's step (`stepItemCost`, the fold the
// projection runs) on the fold state read above, read through `todaysCostFromRow` (G-6 kind, G-10 unit, at read
// time) — no read after the append.
import { DomainError, foldItemCost, initialFoldState, qtyStockUnits, stepItemCost, type ItemFoldState, type ItemStep } from '@pos/domain';
import { draftOf, GoodsReceived, ReceiveGoodsPayload, type GoodsRefused, type GoodsReceivedPayload, type ReceiveGoodsResult, type TodaysCostWire } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { countedPlaces, guardBill, guardLargePrice, lastDeliveries } from '../bills.js';
import { chargedQty } from '../../purchase/charged.js';
import { goodsFields, guardRefused, ordersOfNew } from '../../purchase/receiving.js';
import { settleNew, supplierOfNew, wholeAmount } from '../../suppliers/receiving.js';
import { guardLargeQuantity, todaysCostFromRow, toTodaysCostWire, type CostAt, type ItemCostRow } from '../cost.js';
import { costHistories, itemSteps, moveStep } from '../item-steps.js';
import { checkLineItem, checkPieceCount, requireInventory, resolveLineUnit, type InventoryContext, type TrackedItem } from '../items.js';

/** §3.3: `qty_stock_units` ≤ 10⁹ (and ≥ 1 for receipts / transfers / waste). */
const MAX_STOCK_UNITS = 1_000_000_000n;

/** The business day a move belongs to: its id (the BusinessDayOpened event id), label and `day_seq` (that event's seq). */
export interface MoveDay {
  business_day_id: string;
  business_date: string;
  day_seq: number;
}

const OPEN_DAY = `SELECT event_id, seq, json_extract(payload, '$.business_date') AS business_date FROM events
  WHERE branch_id = ? AND stream_type = 'hub' AND event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1`;

/**
 * S14: moves need the open day (`409 BUSINESS_DAY_NOT_OPEN`, C8) and belong to it. 1 statement (none when closed).
 * ⚠️ 08 v1.4.5 S1b-5: `expected`, the day the sender saw open: another one is open → `409 other_day_open` naming it.
 */
export function openMoveDay(ctx: CommandCtx, expected?: string): MoveDay {
  const day = ctx.state.business_day;
  if (day === null || day.closed_at !== null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const row = ctx.tx.db.prepare(OPEN_DAY).get(ctx.tx.branchId) as { event_id: string; seq: number; business_date: string } | undefined;
  if (row === undefined) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  if (expected !== undefined && expected !== row.event_id) throw new DomainError('INVENTORY_DAY_NOT_ALLOWED', { business_day_id: row.event_id, reason: 'other_day_open' });
  return { business_day_id: row.event_id, business_date: row.business_date, day_seq: row.seq };
}

/** ⚠️ 08 v1.4.8 E5-12: a business day by id, `closed` = a BusinessDayClosed before the next open. */
const COUNTED_DAY = `SELECT o.event_id AS business_day_id, json_extract(o.payload, '$.business_date') AS business_date, o.seq AS day_seq,
       EXISTS (SELECT 1 FROM events c WHERE c.stream_type = 'hub' AND c.stream_id = o.stream_id AND c.event_type = 'BusinessDayClosed' AND c.seq > o.seq
                 AND NOT EXISTS (SELECT 1 FROM events n WHERE n.stream_type = 'hub' AND n.stream_id = o.stream_id AND n.event_type = 'BusinessDayOpened' AND n.seq > o.seq AND n.seq < c.seq)) AS closed
  FROM events o WHERE o.event_id = ? AND o.event_type = 'BusinessDayOpened' AND o.stream_type = 'hub'`;

/** E5-12: the closed day whose count already held the goods, sheet or no sheet, a day open or not. 1 statement. */
function countedDay(ctx: CommandCtx, business_day_id: string): MoveDay {
  const row = ctx.tx.db.prepare(COUNTED_DAY).get(business_day_id) as (MoveDay & { closed: number }) | undefined;
  if (row === undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id });
  if (row.closed !== 1) throw new DomainError('INVENTORY_DAY_NOT_ALLOWED', { business_day_id, reason: 'day_open' });
  return { business_day_id, business_date: row.business_date, day_seq: row.day_seq };
}

/** An `inventory_item_cost` row as the moves read it: the h2 read fields and the §5.2 fold state. */
export interface MoveCostRow extends ItemCostRow {
  fold_state: string | null;
}

const COST_ROWS = `SELECT stock_item_id, fold_state, avg_micro, max_seen, stock_unit FROM inventory_item_cost
  WHERE stock_item_id IN (SELECT value FROM json_each(?))`;

/** §6.1–§6.3: the lines' cost rows in one read (`IN`); an item with no history has no row. 1 statement. */
export function readCostRows(db: Database.Database, ids: readonly string[]): Map<string, MoveCostRow> {
  const rows = db.prepare(COST_ROWS).all(JSON.stringify(ids)) as Array<MoveCostRow & { stock_item_id: string }>;
  return new Map(rows.map((r) => [r.stock_item_id, r]));
}

/** The S3 quantity of a line as the event stores it: entered, the conversion used, the stock units. */
export interface LineQty {
  unit_name: string;
  qty_num: number;
  qty_den: number;
  conv_num: number;
  conv_den: number;
  qty_stock_units: number;
}

/**
 * S3: the entered quantity in the item's stock units (08a I5 through h2's `resolveLineUnit`, `422` there; with `weigh`
 * the S4 rule), `qty_stock_units` = divRound(qty_num × conv_num, qty_den × conv_den) (domain `qtyStockUnits`, one
 * rounding), §3.3 1 … 10⁹ else `400`. `prefix` = the line's field path (`lines.N.`, or '' for a single-item payload).
 */
export function lineQty(
  inv: InventoryContext,
  tracked: TrackedItem,
  line: { unit_name: string; qty_num: number; qty_den: number },
  o: { prefix: string; weigh: boolean },
): LineQty {
  const conv = resolveLineUnit(inv, tracked, line.unit_name, { field: `${o.prefix}unit_name`, weigh: o.weigh });
  const q = qtyStockUnits(BigInt(line.qty_num), BigInt(line.qty_den), conv);
  if (q < 1n || q > MAX_STOCK_UNITS) {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: `${o.prefix}qty_num`, message: 'qty_stock_units 1 … 10^9' }] });
  }
  return {
    unit_name: line.unit_name,
    qty_num: line.qty_num,
    qty_den: line.qty_den,
    conv_num: Number(conv.num),
    conv_den: Number(conv.den),
    qty_stock_units: Number(q),
  };
}

/** ⚠️ 15 v0.3 O-26: the bad goods in stock units, checked as a line is (S2, S3). */
export function refusedGoods(inv: InventoryContext, rows: NonNullable<ReceiveGoodsPayload['refused']>, path: string): GoodsRefused[] {
  return rows.map(({ charged, ...r }, i) => {
    const { tracked } = checkLineItem(inv, r.stock_item_id, 'raw');
    return { stock_item_id: r.stock_item_id, stock_unit: tracked.stock_unit, ...lineQty(inv, tracked, r, { prefix: `${path}.${i}.`, weigh: true }), charged };
  });
}

/** The branch and moment of a menu-cost lookup (08a I7): the command's branch and clock. */
export function costAt(ctx: CommandCtx): CostAt {
  return { branch_id: ctx.branch.branchId, now_ms: ctx.clock.branchNow() };
}

function foldStateOf(row: MoveCostRow | undefined): ItemFoldState {
  if (row === undefined || row.fold_state === null) return initialFoldState();
  try {
    return { ...initialFoldState(), ...(JSON.parse(row.fold_state) as Partial<ItemFoldState>) };
  } catch {
    return initialFoldState();
  }
}

/** A step ordered after every stored one (its seq is minted at append): only for the result's cost, never stored. */
const AFTER_ALL = Number.MAX_SAFE_INTEGER;

/**
 * The result's today's cost of an item after a priced / unpriced move of `qty_signed` on `day`: the move's
 * `stepItemCost` on the item's read fold state, then S6 `todaysCostFromRow` (G-6 / G-10). 0 statements.
 */
export function costAfterMove(
  inv: InventoryContext,
  tracked: TrackedItem,
  row: MoveCostRow | undefined,
  move: { day: MoveDay; qty_signed: number; price_total_minor?: string | undefined },
  at: CostAt,
): TodaysCostWire | null {
  const step: ItemStep = {
    kind: 'move',
    order_seq: AFTER_ALL,
    seq: AFTER_ALL,
    line_no: 0,
    day_seq: move.day.day_seq,
    stock_unit: tracked.stock_unit,
    qty_signed: move.qty_signed,
    price_total_minor: move.price_total_minor ?? null,
  };
  const s = stepItemCost(foldStateOf(row), step);
  const after: ItemCostRow = { avg_micro: s.avg_micro, max_seen: s.max_seen, stock_unit: s.stock_unit };
  return toTodaysCostWire(todaysCostFromRow(inv.inputs, tracked.item.stock_item_id, after, at), tracked.stock_unit);
}

/** The event draft's envelope fields of a move command. */
export function moveEnvelope(ctx: CommandCtx): { occurred_at: number; actor_id: string | null; device_id: string } {
  return { occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
}

export function registerReceiveGoods(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'ReceiveGoods',
      payloadSchema: ReceiveGoodsPayload,
      sessionKind: 'device',
      permission: 'receive-stock',
      hashOmit: ['supplier_name_freetext', 'note'], // 00 H-4: free text never reaches payload_hash
      handle(ctx, payload) {
        const inv = requireInventory(branchConfig());
        const tracked = payload.lines.map((l) => checkLineItem(inv, l.stock_item_id, 'raw').tracked);
        const counted_day_id = payload.counted_day_id;
        const day = counted_day_id === undefined ? openMoveDay(ctx, payload.expected_open_day_id) : countedDay(ctx, counted_day_id);
        const qtys = payload.lines.map((l, i) => {
          const t = tracked[i]!;
          const q = lineQty(inv, t, l, { prefix: `lines.${i}.`, weigh: true });
          checkPieceCount(t, l.piece_count, `lines.${i}.piece_count`);
          return q;
        });
        const ids = payload.lines.map((l) => l.stock_item_id);
        const places = counted_day_id === undefined ? null : countedPlaces(ctx.tx.db, inv, counted_day_id, ids); // E5-12
        const rows = readCostRows(ctx.tx.db, ids);
        payload.lines.forEach((l, i) => {
          guardLargeQuantity({ stock_item_id: l.stock_item_id, qty_stock_units: qtys[i]!.qty_stock_units, confirm_large: l.confirm_large }, rows.get(l.stock_item_id), tracked[i]!.stock_unit);
        });
        // ⚠️ 08 v1.4.8 E5-4, E5-3: the rates, then the bill
        const at = costAt(ctx);
        const refused = refusedGoods(inv, payload.refused ?? [], 'refused'); // ⚠️ 15 v0.3 O-26
        const goods = payload.lines.map((l, i) => ({ stock_item_id: l.stock_item_id, stock_unit: tracked[i]!.stock_unit, qty: qtys[i]!.qty_stock_units }));
        guardRefused(refused, goods);
        const amounts = payload.lines.map((l) => (l.price_total_minor === undefined ? null : BigInt(l.price_total_minor)));
        const priced = payload.lines.map((l, i) => ({ ...l, line_no: i + 1, stock_unit: tracked[i]!.stock_unit, qty_stock_units: qtys[i]!.qty_stock_units, amount: amounts[i]! }));
        guardLargePrice(inv, priced.map((l) => ({ ...l, qty_stock_units: chargedQty(l, refused) })), lastDeliveries(ctx.tx.db, ids), at); // O-27
        const bill_total = payload.bill_total_minor === undefined ? null : BigInt(payload.bill_total_minor);
        guardBill({ bill_total, rounded: payload.rounded === true, amounts }, payload.confirm_bill_difference);
        const orders = ordersOfNew(ctx, payload, goods); // ⚠️ 15 v0.3 O-18 – O-24
        const supplier = supplierOfNew(ctx, payload, { date: day.business_date, amount_minor: wholeAmount(amounts, bill_total), ordered: orders.fills !== null }); // ⚠️ 14 v0.3 P-19
        const grn_id = ctx.ids.next();
        const event: GoodsReceivedPayload = {
          grn_id,
          business_day_id: day.business_day_id,
          business_date: day.business_date,
          mode: 'quick_receive',
          ...(payload.supplier_name_freetext === undefined ? {} : { supplier_name_freetext: payload.supplier_name_freetext }),
          ...(bill_total === null ? {} : { bill_total_minor: bill_total.toString() }),
          ...(payload.rounded === undefined ? {} : { rounded: payload.rounded }),
          ...(payload.confirm_bill_difference === undefined ? {} : { confirm_bill_difference: payload.confirm_bill_difference }),
          ...(places === null ? {} : { already_counted: true as const }),
          ...supplier,
          lines: payload.lines.map((l, i) => ({
            line_no: i + 1,
            stock_item_id: l.stock_item_id,
            stock_unit: tracked[i]!.stock_unit,
            ...qtys[i]!,
            ...(l.piece_count === undefined ? {} : { piece_count: l.piece_count }),
            // §5.3 decimal string, stored canonically ("000160000" → "160000"; 1 … 10¹⁰ checked by the wire)
            ...(amounts[i] === null ? {} : { price_total_minor: amounts[i]!.toString() }),
            ...(l.confirm_large === undefined ? {} : { confirm_large: l.confirm_large }),
            ...(l.confirm_large_price === undefined ? {} : { confirm_large_price: l.confirm_large_price }),
            ...(orders.fills === null ? {} : { fills: orders.fills[i]! }),
          })),
          ...goodsFields(orders, refused),
        };
        // E5-12: in the past of the item, so its whole fold is read, as the projection's recompute does
        const histories = places === null ? null : costHistories(ctx.tx.db);
        const costAfter = (i: number): TodaysCostWire | null => {
          const t = tracked[i]!;
          const { qty_stock_units, amount, stock_item_id } = priced[i]!;
          if (histories === null) return costAfterMove(inv, t, rows.get(stock_item_id), { day, qty_signed: qty_stock_units, price_total_minor: amount?.toString() }, at);
          const step = moveStep('received', qty_stock_units, amount?.toString() ?? null, { day_seq: day.day_seq, order_seq: places!.get(stock_item_id) ?? AFTER_ALL, seq: AFTER_ALL, line_no: i + 1, stock_unit: t.stock_unit });
          const s = foldItemCost([...itemSteps(ctx.tx.db, stock_item_id), step], histories.of(stock_item_id));
          return toTodaysCostWire(todaysCostFromRow(inv.inputs, stock_item_id, s, at), t.stock_unit);
        };
        const result: ReceiveGoodsResult = {
          grn_id,
          lines: payload.lines.map((l, i) => ({
            stock_item_id: l.stock_item_id,
            qty_stock_units: qtys[i]!.qty_stock_units,
            todays_cost: costAfter(i),
          })),
          ...(orders.purchase !== undefined && 'after' in orders.purchase ? { after_order_no: orders.purchase.after.order_no } : {}),
        };
        const received = draftOf(GoodsReceived, { stream_type: 'inventory', stream_id: `grn:${grn_id}`, payload: event, ...moveEnvelope(ctx) });
        if (payload.supplier_id === undefined) return { events: [received, ...orders.after], result };
        // appended here: the bill's id is this event's (minted at append)
        const bill_id = ctx.tx.append([received, ...orders.after])[0]!.event_id;
        return { events: [], result: { ...result, bill_id, seen_seq: settleNew(ctx, bill_id, payload.supplier_id, payload.settle, payload.note) } };
      },
    }),
  );
}
