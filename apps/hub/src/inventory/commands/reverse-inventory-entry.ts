// 08 v1.4 Part D §6.5 `ReverseInventoryEntry` (permission `reverse-inventory-entry`; handler narrowing S19), S14, S19,
// §3.2, §3.3, v0.4 N-1 / n-2 / n-6, with the v1.0.1 patch Dp-2 (no `replacement_event_id`; two applies), Dp-7 (no
// reversal on a sheeted day: `409 has_sheet` for everyone) and Dp-13 (the result's todays_cost reads are counted).
// D§11 step 10; 08d plan h5. Owner rulings: G-6 (kind at read time: `todaysCostFromRow`), G-7 (replacement lines carry
// the item's `stock_unit` from the snapshot applied now), G-10 (the unit change is the one seen in the steps — the
// domain `foldItemCost` keeps the current unit run; reads compare the fold's unit with the item's: `guardLargeQuantity`,
// `todaysCostFromRow` through `historyInUnit`).
//
// Order (§3.2, "§6.5's order, the only one"): payload Zod (400) → session kind + static permission (pipeline, 403, no
// read) → inventory configured (409, in memory) → the event lookup: its lines in `inventory_moves` (1 read; an unknown
// id, a count, a sheet or any other type has none → `404 INVENTORY_ENTRY_NOT_FOUND`; a reversed line → `409
// INVENTORY_ENTRY_REVERSED`) → own entry (`actor_id`) or `close-daily-sheet` through `ctx.directory` (05a session
// rules), else `403 PERMISSION_DENIED { reason: 'not_own_entry' }` → day rule S19 / Dp-7: the sheets of that day and
// later days (1 read; `409 INVENTORY_DAY_NOT_ALLOWED` `has_sheet` / `later_sheet`) → `replacement`: its shape against the
// reversed type (400), S2–S4 per line (h2 / h3 helpers: 404 / 422 / 400), the S19 guard against the item's fold WITHOUT
// the reversed lines (v0.4 n-6: 1 moves read + 1 count-history read per replacement item) → drafts in Dp-2's order:
// `InventoryEntryReversed` on the reversed event's stream, then the replacement (the reversed type, on the reversed
// event's `business_day_id` / `business_date`, `replaces_event_id`; S14: a replacement needs no open day).
//
// The applies are h1's (Dp-2, two applies): the reversal marks the lines reversed and recomputes each reversed item;
// the replacement inserts its lines with the reversed event's `order_seq` and recomputes each of its items.
//
// Handler statements (metered, reverse.int.test.ts): 2 fixed (lookup, sheets) + 2 per affected item (reversed ∪
// replacement items): a replacement item's two reads serve its guard and its result; a reversed item that the
// replacement does not name reads its history for the result's todays_cost (Dp-13: counted). The result's todays_cost
// is `foldItemCost` over those steps plus the replacement's own (at the reversed event's `order_seq`, after every stored
// seq) — what h1's recompute stores — read through `todaysCostFromRow` (no read after the append).
import { DomainError, foldItemCost, type ItemFoldState, type ItemStep, type Unit } from '@pos/domain';
import {
  draftOf,
  GoodsReceived,
  InventoryEntryReversed,
  ReverseInventoryEntryPayload,
  StockTransferReceived,
  WasteRecorded,
  type EventDraft,
  type GoodsReceivedPayload,
  type InventoryReplacement,
  type ReverseInventoryEntryResult,
  type StockTransferReceivedPayload,
  type WasteRecordedPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { guardLargeQuantity, narrowStockUnit, todaysCostFromRow, toTodaysCostWire, type CostAt, type ItemCostRow } from '../cost.js';
import { checkLineItem, checkPieceCount, requireInventory, type InventoryContext, type TrackedItem } from '../items.js';
import { costAt, lineQty, moveEnvelope, type LineQty } from './receive-goods.js';

type ReversibleType = 'GoodsReceived' | 'StockTransferReceived' | 'WasteRecorded';
type MoveKind = 'received' | 'transfer_in' | 'waste_raw' | 'waste_cooked';

/** The reversed event's lines (§6.5 "read the event's lines from inventory_moves"), with its type, stream and label. */
const ENTRY = `SELECT m.line_no, m.stock_item_id, m.actor_id, m.reversed, m.business_day_id, m.day_seq, m.order_seq,
       e.event_type, e.stream_id, json_extract(e.payload, '$.business_date') AS business_date
  FROM inventory_moves m JOIN events e ON e.event_id = m.event_id
 WHERE m.event_id = ? ORDER BY m.line_no`;

/** S19 day rule: a sheet on that day (`own`) or on a later one (by `day_seq`). One row. */
const SHEETS = `SELECT COALESCE(MAX(business_day_id = ?), 0) AS own, COUNT(*) AS n FROM daily_sheets WHERE day_seq >= ?`;

// AD (h5 review): the two step reads below and `storedSteps` MIRROR h1's recompute reader in
// apps/hub/src/inventory/projections/inventory.ts — ITEM_MOVES (:147), ITEM_COUNTS with IN_COOKED_SET (:118, :150),
// moveStep (:178) and recompute's row → step mapping (:275–316). h1 keeps them inside its module (not exported) and
// h5 may not edit that file, so they are not shared; the one difference is `event_id <> ?` (the lines about to be
// reversed are not marked yet). A change to h1's reader must be made here too.

/** v0.4 n-6: an item's moves as the fold reads them, the lines being reversed left out (they are not marked yet). */
const ITEM_MOVES = `SELECT move, stock_unit, qty_stock_units, price_total_minor, day_seq, order_seq, seq, line_no
  FROM inventory_moves WHERE stock_item_id = ? AND reversed = 0 AND event_id <> ?`;

/** v0.4 n-6: an item's count history; cooked = in that day's frozen cooked set (S2 / N-2), as the projection folds it. */
const ITEM_COUNTS = `SELECT h.day_seq, h.stock_unit, h.qty_stock_units, h.seq,
       EXISTS (SELECT 1 FROM inventory_day_sets d, json_each(d.cooked_item_ids) j
                WHERE d.business_day_id = h.business_day_id AND j.value = h.stock_item_id) AS cooked
  FROM inventory_count_history h WHERE h.stock_item_id = ?`;

/** A replacement step is ordered after every stored one with its own seq (minted at append); same order_seq. */
const AFTER_ALL = Number.MAX_SAFE_INTEGER;

interface EntryLine {
  line_no: number;
  stock_item_id: string;
  actor_id: string;
  reversed: number;
  business_day_id: string;
  day_seq: number;
  order_seq: number;
  event_type: string;
  stream_id: string;
  business_date: string;
}

/** Where the replacement sits in the fold: the reversed event's day and `order_seq` (v0.4 N-1). */
interface Place {
  event_id: string;
  business_day_id: string;
  business_date: string;
  day_seq: number;
  order_seq: number;
}

/** One validated replacement line: its item and the fold step it adds. */
interface ReplacementLine {
  stock_item_id: string;
  step: ItemStep;
}

interface Replacement {
  draft: EventDraft;
  ref: NonNullable<ReverseInventoryEntryResult['replacement_ref']>;
  lines: ReplacementLine[];
}

function isReversible(t: string): t is ReversibleType {
  return t === 'GoodsReceived' || t === 'StockTransferReceived' || t === 'WasteRecorded';
}

/** v0.4 n-6: the item's stored steps without the reversed event's lines (any order; the fold sorts). 2 statements. */
function storedSteps(db: Database.Database, stock_item_id: string, reversedEventId: string): ItemStep[] {
  const moves = db.prepare(ITEM_MOVES).all(stock_item_id, reversedEventId) as Array<{
    move: MoveKind;
    stock_unit: Unit;
    qty_stock_units: number;
    price_total_minor: number | bigint | null;
    day_seq: number;
    order_seq: number;
    seq: number;
    line_no: number;
  }>;
  const counts = db.prepare(ITEM_COUNTS).all(stock_item_id) as Array<{ day_seq: number; stock_unit: Unit; qty_stock_units: number | null; seq: number; cooked: number }>;
  return [
    ...moves.map((m): ItemStep => {
      const at = { order_seq: m.order_seq, seq: m.seq, line_no: m.line_no, day_seq: m.day_seq, stock_unit: m.stock_unit };
      if (m.move === 'waste_cooked') return { kind: 'cooked_waste', ...at, qty: m.qty_stock_units };
      const qty_signed = m.move === 'waste_raw' ? -m.qty_stock_units : m.qty_stock_units;
      return { kind: 'move', ...at, qty_signed, price_total_minor: m.price_total_minor === null ? null : String(m.price_total_minor) };
    }),
    ...counts.map(
      (c): ItemStep => ({
        kind: c.cooked === 1 ? 'cooked_count' : 'raw_count',
        order_seq: c.seq,
        seq: c.seq,
        line_no: 0,
        day_seq: c.day_seq,
        stock_unit: c.stock_unit,
        qty: c.qty_stock_units,
      }),
    ),
  ];
}

/** The read fields of a fold state (`ItemCostRow`): what the guard and todaysCost read. */
function costRowOf(s: ItemFoldState): ItemCostRow {
  return { avg_micro: s.avg_micro, max_seen: s.max_seen, stock_unit: s.stock_unit };
}

function wrongShape(type: ReversibleType): DomainError {
  return new DomainError('VALIDATION_FAILED', { issues: [{ path: 'replacement', message: `replacement must have the shape of ${type}` }] });
}

/** A replacement line's step at the reversed event's place. */
function placedStep(place: Place, tracked: TrackedItem, line_no: number, move: MoveKind, qty: number, price: string | null): ItemStep {
  const at = { order_seq: place.order_seq, seq: AFTER_ALL, line_no, day_seq: place.day_seq, stock_unit: tracked.stock_unit };
  if (move === 'waste_cooked') return { kind: 'cooked_waste', ...at, qty };
  return { kind: 'move', ...at, qty_signed: move === 'waste_raw' ? -qty : qty, price_total_minor: price };
}

/**
 * S19 `replacement`: the reversed type's command checks (S2 → S3 / S4 → guard, h2 / h3 helpers) and its event, on the
 * reversed event's day. `steps` = the item's stored steps without the reversed lines (read once per item, 2 statements).
 */
function replacementOf(
  ctx: CommandCtx,
  inv: InventoryContext,
  type: ReversibleType,
  r: InventoryReplacement,
  place: Place,
  steps: (stock_item_id: string) => ItemStep[],
  at: CostAt,
): Replacement {
  const day = { business_day_id: place.business_day_id, business_date: place.business_date, replaces_event_id: place.event_id };
  const guard = (stock_item_id: string, q: LineQty, tracked: TrackedItem, confirm_large: boolean | undefined): ItemCostRow => {
    const row = costRowOf(foldItemCost(steps(stock_item_id)));
    guardLargeQuantity({ stock_item_id, qty_stock_units: q.qty_stock_units, confirm_large }, row, tracked.stock_unit);
    return row;
  };
  const envelope = moveEnvelope(ctx);

  if (type === 'WasteRecorded') {
    if (!('stage' in r)) throw wrongShape(type);
    // AD (h5 review): S19 asks only for the reversed type's shape, so a waste replacement may switch stage (raw ↔
    // cooked) and item; S2 then checks the new stage's item. No rule outside Part D / Dp is added.
    const { tracked } = checkLineItem(inv, r.stock_item_id, r.stage);
    const q = lineQty(inv, tracked, r, { prefix: 'replacement.', weigh: false });
    const row = guard(r.stock_item_id, q, tracked, r.confirm_large);
    // S11: raw waste freezes today's cost (without the reversed line); cooked none
    const cost = r.stage === 'raw' ? todaysCostFromRow(inv.inputs, r.stock_item_id, row, at) : null;
    const waste_id = ctx.ids.next();
    const payload: WasteRecordedPayload = {
      waste_id,
      ...day,
      stage: r.stage,
      stock_item_id: r.stock_item_id,
      stock_unit: tracked.stock_unit, // G-7
      ...q,
      reason: r.reason,
      ...(r.note === undefined ? {} : { note: r.note }),
      unit_cost_micro: cost === null ? null : cost.unit_cost_micro.toString(),
      unit_cost_source: cost === null ? null : cost.source,
      ...(r.confirm_large === undefined ? {} : { confirm_large: r.confirm_large }),
    };
    const move: MoveKind = r.stage === 'raw' ? 'waste_raw' : 'waste_cooked';
    return {
      draft: draftOf(WasteRecorded, { stream_type: 'inventory', stream_id: `waste:${waste_id}`, payload, ...envelope }),
      ref: { waste_id },
      lines: [{ stock_item_id: r.stock_item_id, step: placedStep(place, tracked, 0, move, q.qty_stock_units, null) }],
    };
  }

  if (type === 'StockTransferReceived') {
    if (!('from_label' in r)) throw wrongShape(type);
    const tracked = r.lines.map((l) => checkLineItem(inv, l.stock_item_id, 'transfer').tracked);
    const qtys = r.lines.map((l, i) => lineQty(inv, tracked[i]!, l, { prefix: `replacement.lines.${i}.`, weigh: true }));
    // S8 / G-6: a packet's cost is its menu cost at receipt (or none)
    const costs = r.lines.map((l, i) => todaysCostFromRow(inv.inputs, l.stock_item_id, guard(l.stock_item_id, qtys[i]!, tracked[i]!, l.confirm_large), at));
    const transfer_id = ctx.ids.next();
    const payload: StockTransferReceivedPayload = {
      transfer_id,
      ...day,
      from_label: r.from_label,
      lines: r.lines.map((l, i) => ({
        line_no: i + 1,
        stock_item_id: l.stock_item_id,
        stock_unit: tracked[i]!.stock_unit, // G-7
        ...qtys[i]!,
        unit_cost_micro: costs[i]?.unit_cost_micro.toString() ?? null,
        unit_cost_source: (costs[i] ?? null) === null ? null : ('menu' as const),
        ...(l.confirm_large === undefined ? {} : { confirm_large: l.confirm_large }),
      })),
    };
    return {
      draft: draftOf(StockTransferReceived, { stream_type: 'inventory', stream_id: `xfer:${transfer_id}`, payload, ...envelope }),
      ref: { transfer_id },
      lines: r.lines.map((l, i) => ({ stock_item_id: l.stock_item_id, step: placedStep(place, tracked[i]!, i + 1, 'transfer_in', qtys[i]!.qty_stock_units, null) })),
    };
  }

  // GoodsReceived: lines (+ supplier); a transfer's `from_label` or a waste's `stage` is another shape
  if ('stage' in r || 'from_label' in r) throw wrongShape(type);
  const tracked = r.lines.map((l) => checkLineItem(inv, l.stock_item_id, 'raw').tracked);
  const qtys = r.lines.map((l, i) => {
    const q = lineQty(inv, tracked[i]!, l, { prefix: `replacement.lines.${i}.`, weigh: true });
    checkPieceCount(tracked[i]!, l.piece_count, `replacement.lines.${i}.piece_count`);
    return q;
  });
  r.lines.forEach((l, i) => guard(l.stock_item_id, qtys[i]!, tracked[i]!, l.confirm_large));
  const grn_id = ctx.ids.next();
  // §5.3 decimal string, stored canonically ("000160000" → "160000"; 1 … 10¹⁰ checked by the wire)
  const prices = r.lines.map((l) => (l.price_total_minor === undefined ? null : BigInt(l.price_total_minor).toString()));
  const payload: GoodsReceivedPayload = {
    grn_id,
    ...day,
    mode: 'quick_receive',
    ...(r.supplier_name_freetext === undefined ? {} : { supplier_name_freetext: r.supplier_name_freetext }),
    lines: r.lines.map((l, i) => ({
      line_no: i + 1,
      stock_item_id: l.stock_item_id,
      stock_unit: tracked[i]!.stock_unit, // G-7
      ...qtys[i]!,
      ...(l.piece_count === undefined ? {} : { piece_count: l.piece_count }),
      ...(prices[i] === null ? {} : { price_total_minor: prices[i]! }),
      ...(l.confirm_large === undefined ? {} : { confirm_large: l.confirm_large }),
    })),
  };
  return {
    draft: draftOf(GoodsReceived, { stream_type: 'inventory', stream_id: `grn:${grn_id}`, payload, ...envelope }),
    ref: { grn_id },
    lines: r.lines.map((l, i) => ({ stock_item_id: l.stock_item_id, step: placedStep(place, tracked[i]!, i + 1, 'received', qtys[i]!.qty_stock_units, prices[i]!) })),
  };
}

function reverseEntry(ctx: CommandCtx, p: ReverseInventoryEntryPayload): { events: EventDraft[]; result: ReverseInventoryEntryResult } {
  const inv = requireInventory(branchConfig());
  const db = ctx.tx.db;

  // the event lookup (1)
  const lines = db.prepare(ENTRY).all(p.event_id) as EntryLine[];
  const first = lines[0];
  if (first === undefined || !isReversible(first.event_type)) throw new DomainError('INVENTORY_ENTRY_NOT_FOUND', { event_id: p.event_id });
  const type = first.event_type;
  if (lines.some((l) => l.reversed === 1)) throw new DomainError('INVENTORY_ENTRY_REVERSED', { event_id: p.event_id });

  // S19 who: own entry, else close-daily-sheet through the session's directory (05a: a listed device)
  const staffId = ctx.actor.staffId;
  if (staffId === null || first.actor_id !== staffId) {
    const grant = staffId === null ? 'not_granted' : ctx.directory.resolve(staffId, 'close-daily-sheet').grant;
    if (grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { reason: 'not_own_entry' });
  }

  // S19 / Dp-7 when: no sheet on that day nor on a later one (1)
  const sheets = db.prepare(SHEETS).get(first.business_day_id, first.day_seq) as { own: number; n: number };
  if (sheets.own === 1 || sheets.n > 0) {
    throw new DomainError('INVENTORY_DAY_NOT_ALLOWED', { business_day_id: first.business_day_id, reason: sheets.own === 1 ? 'has_sheet' : 'later_sheet' });
  }

  // the stored steps of each affected item, without the reversed lines: read once per item (2 each)
  const stored = new Map<string, ItemStep[]>();
  const steps = (id: string): ItemStep[] => {
    let s = stored.get(id);
    if (s === undefined) {
      s = storedSteps(db, id, p.event_id);
      stored.set(id, s);
    }
    return s;
  };
  const place: Place = {
    event_id: p.event_id,
    business_day_id: first.business_day_id,
    business_date: first.business_date,
    day_seq: first.day_seq,
    order_seq: Math.min(...lines.map((l) => l.order_seq)), // as h1's replacement insert: MIN(order_seq) of the lines
  };
  const at = costAt(ctx);
  const replacement = p.replacement === undefined ? undefined : replacementOf(ctx, inv, type, p.replacement, place, steps, at);

  const reversal = draftOf(InventoryEntryReversed, {
    stream_type: 'inventory',
    stream_id: first.stream_id, // S1: the reversed event's stream
    payload: { reversed_event_id: p.event_id, reversed_event_type: type, business_day_id: first.business_day_id, business_date: first.business_date, note: p.note },
    ...moveEnvelope(ctx),
  });

  // affected items (reversed ∪ replacement), each one's cost after both applies (h1's recompute)
  const affected = [...new Set([...lines.map((l) => l.stock_item_id), ...(replacement?.lines.map((l) => l.stock_item_id) ?? [])])];
  const items = affected.map((stock_item_id) => {
    const added = replacement?.lines.filter((l) => l.stock_item_id === stock_item_id).map((l) => l.step) ?? [];
    const after = foldItemCost([...steps(stock_item_id), ...added]);
    const unit = narrowStockUnit(inv.inputs.items.get(stock_item_id)?.stock_unit ?? '');
    if (unit === null) return { stock_item_id, todays_cost: null };
    return { stock_item_id, todays_cost: toTodaysCostWire(todaysCostFromRow(inv.inputs, stock_item_id, costRowOf(after), at), unit) };
  });

  return {
    events: replacement === undefined ? [reversal] : [reversal, replacement.draft],
    result: { reversed_event_id: p.event_id, ...(replacement === undefined ? {} : { replacement_ref: replacement.ref }), items },
  };
}

export const reverseInventoryEntryCommand = defineCommand({
  commandType: 'ReverseInventoryEntry',
  payloadSchema: ReverseInventoryEntryPayload,
  sessionKind: 'both', // §6: the Inventory screen and the hub admin
  permission: 'reverse-inventory-entry', // static (pipeline, 403 before any read); the handler narrows it (S19)
  // 00 H-4: free text never reaches payload_hash; the replacement's through its union (G-13 a, registry resolvesToField)
  hashOmit: ['note', 'replacement.supplier_name_freetext', 'replacement.from_label', 'replacement.note'],
  handle: (ctx, payload) => reverseEntry(ctx, payload),
});

export function registerReverseInventoryEntry(app: FastifyInstance): void {
  commandRegistry(app).register(reverseInventoryEntryCommand);
}
