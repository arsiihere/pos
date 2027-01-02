import { applyEvent, planMove, type EngineState } from '@pos/engine';
import { deliveryCharge } from '@pos/domain';
import {
  BillSplitsSet,
  draftOf,
  ItemRemoved,
  LinePriceSet,
  OrderEmptied,
  OrderHeld,
  OrderLinesAdded,
  OrderLinesMoved,
  OrderLinesMovedPayload,
  type EventDraft,
  type PosEvent,
} from '@pos/events';
import type Database from 'better-sqlite3';
import { ensureBill } from '../../billing/commands/ensure-bill.js';
import { emptyCloseDrafts } from '../../billing/commands/close-split.js';
import type { CommandCtx } from '../../commands/registry.js';
import { withStockEffects } from '../../commands/set-precooked-stock.js';
import { linkCustomerAtSubmit } from '../../customers/exports.js';
import { cleanedDrafts } from '../../tables/commands/bill-clean.js';
import { openSeatingForSubmit } from '../../tables/commands/open-table.js';
import { deliveryChargeLine } from '../build-submit.js';
import { nextToken } from '../commands/submit-order.js';
import { chargeLineInput, deliveryDrafts, writeDeliveryTexts } from '../delivery-submit.js';
import { readOrder } from '../exports.js';
import { foodDrafts } from '../food.js';
import { changeDrafts } from '../line-change.js';
import { livePieces, openRounds, type BillGroup, type GroupOrder } from './dishes.js';
import type { Facts, Going } from './facts.js';
import { placeOf } from './place.js';

// 21 §4: the change itself, every event in the order its folds need. The preview runs exactly this and takes it back.
export interface CarryInput {
  change_id: string;
  /** R-6, where the staff chooses */
  started_price: 'old' | 'new';
  fall_minor: number;
  ok_alert_id: string | null;
  /** R-24, known after the trial; on the first event */
  log?: OrderLinesMovedPayload['log'];
  free_table: boolean | undefined;
  /** the bill of the target after the move, for the cash a delivery asks at the door */
  dueOf: (order_id: string) => number;
}

export interface Carried {
  /** source order → its new round */
  rounds: Array<{ from_order_id: string; order_id: string }>;
  token: number | null;
  seating_id: string | null;
  /** what of the going dish is where now: root id → its id at the target */
  ids: Map<string, string>;
  cooking_now: boolean;
  repriced: number;
  /** dishes that go to another station, R-12 */
  other_station: number;
  delivery_charges: Array<{ side: 'source' | 'target'; old_minor: number | null; new_minor: number | null }>;
  source_empty: boolean;
  /** the source table: does it stay, is it free, or has somebody to clean it */
  table: 'stays' | 'free' | 'clean' | null;
}

const SERVED_EVER = `SELECT EXISTS (SELECT 1 FROM order_lines WHERE order_id IN (SELECT value FROM json_each(@ids)) AND served_at IS NOT NULL)
  OR EXISTS (SELECT 1 FROM events WHERE stream_type = 'order' AND stream_id IN (SELECT value FROM json_each(@ids)) AND event_type = 'ItemServed')`;
/** R-21: was a dish ever served at this table, also one that went elsewhere since; or did its guests pay a round */
export const tableUsed = (db: Database.Database, g: BillGroup): { served: boolean; paid: boolean } => ({
  served: (db.prepare(SERVED_EVER).pluck().get({ ids: JSON.stringify(g.all_ids) }) as number) === 1,
  paid: openRounds(g).length < g.orders.length,
});
const LIVE_FOOD = `SELECT COUNT(*) FROM order_lines WHERE order_id = ? AND line_kind <> 'deal' AND units - removed_units - voided_units > 0`;
/** the dishes of a delivery in money, all its rounds: what the charge rules look at (12 CR-3) */
const DISHES_MINOR = `SELECT COALESCE(SUM(CASE WHEN l.units = 0 OR l.line_total_minor IS NULL THEN 0 ELSE (l.line_total_minor * (l.units - l.removed_units - l.voided_units - l.comped_units)) / l.units END), 0)
  FROM order_lines l JOIN orders o ON o.order_id = l.order_id
 WHERE o.bill_key = ? AND o.cancelled_at IS NULL AND l.line_kind <> 'deal_part' AND l.order_item_id <> ?`;
const CHARGE = `SELECT k.area_id, k.charge_line_id, l.order_id, l.price_minor, l.comped_units, l.units - l.removed_units - l.voided_units AS live,
    (SELECT json_extract(e.payload, '$.reason') FROM events e WHERE e.stream_type = 'order' AND e.stream_id = l.order_id AND e.event_type = 'LinePriceSet'
       AND json_extract(e.payload, '$.order_item_id') = k.charge_line_id ORDER BY e.seq DESC LIMIT 1) AS reason
  FROM delivery_keys k JOIN order_lines l ON l.order_item_id = k.charge_line_id WHERE k.bill_key = ?`;
type ChargeRow = { area_id: string; charge_line_id: string; order_id: string; price_minor: number; comped_units: number; live: number; reason: string | null };
const OPEN_SPLIT = "SELECT MIN(split_no) FROM bill_splits WHERE bill_id = ? AND state = 'open'";

/** R-13: they leave the house in a box */
const BOXED: ReadonlySet<string> = new Set(['takeaway', 'delivery']);

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) out.set(keyOf(item), [...(out.get(keyOf(item)) ?? []), item]);
  return out;
}

export function carryOut(ctx: CommandCtx, f: Facts, o: CarryInput): Carried {
  const db = ctx.tx.db;
  const now = ctx.clock.branchNow();
  const envelope = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  let state = ctx.state as EngineState;
  const append = (drafts: EventDraft[]): PosEvent[] => {
    const events = ctx.tx.append(drafts);
    for (const e of events) state = applyEvent(state, e, { strict: false });
    return events;
  };
  const day = ctx.state.business_day!;
  const t = f.target;
  const out: Carried = { rounds: [], token: null, seating_id: null, ids: new Map(), cooking_now: false, repriced: 0, other_station: 0, delivery_charges: [], source_empty: false, table: null };

  // where served food leaves a table and no bill was opened yet, the bill is what sends the table to "To clean" (R-21)
  const at = f.source_bill?.head.seating ?? null;
  const used = at === null ? { served: false, paid: false } : tableUsed(db, f.source);
  // who paid a round was to leave before the next one was ordered: without it the table waits for cleaning again
  const to_clean = used.paid || (used.served && o.free_table !== false);
  const all_goes = f.dishes.every((d) => d.live === 0 || f.dropped.includes(d) || f.going.some((g) => g.dish === d && g.units === null));
  let bill_id = f.source_bill?.head.bill_id ?? null;
  if (bill_id === null && all_goes && to_clean) {
    const made = ensureBill(ctx, { order_id: f.going[0]!.dish.order_id });
    append(made.events);
    bill_id = made.head.bill_id;
  }

  // R-18 "Leave out": removed as a staff member removes them
  const dropped = groupBy(f.dropped, (d) => d.order_id);
  for (const [order_id, dishes] of dropped) {
    const { lines } = readOrder(ctx, order_id);
    const changes = dishes.flatMap((d) => d.lines.filter((l) => livePieces(l) > 0).map((l) => ({ order_item_id: l.order_item_id, units_out: livePieces(l) })));
    const removed = changes.map((c) => draftOf(ItemRemoved, { stream_type: 'order', stream_id: order_id, payload: { order_item_id: c.order_item_id, units: c.units_out }, ...envelope }));
    append(withStockEffects(ctx, removed));
    append(changeDrafts(ctx, order_id, lines, changes).drafts);
  }

  // the target's place: an opened table, the next token, the keys of its bill
  let seating_id: string | null = null;
  if (t.kind === 'table') {
    seating_id = t.seating_id;
    if (seating_id === null) {
      const opened = openSeatingForSubmit(ctx, { table_id: t.table_id, party_size: t.party_size!, staff_id: ctx.actor.staffId! });
      append(opened.drafts.filter((d) => d.event_type !== 'TableLocked')); // nobody has this table open on a tablet
      seating_id = opened.seating_id;
    }
  }
  out.seating_id = seating_id;
  const tokened = t.type === 'takeaway' || t.type === 'delivery';
  const first = t.group?.orders[0];
  out.token = !tokened ? null : t.group !== null ? (first?.token ?? null) : nextToken(ctx, day.business_date, day.opened_at, t.type);
  let cooks_first = false; // the first new round is in the kitchen's engine
  let root = tokened && t.group !== null ? t.group.bill_key!.slice(t.type.length + 1) : null;

  // R-12: times. A target with its own time plans for it; one without, from a source that had one, cooks now.
  const going = groupBy(f.going, (g) => g.dish.order_id);
  const sources = f.source.orders.filter((s) => going.has(s.order_id));
  const moved_promises: number[] = [];
  for (const s of sources) {
    const order_id = ctx.ids.next();
    const own = going.get(s.order_id)!;
    const payload = movedPayload(ctx, f, o, state, {
      s,
      own,
      order_id,
      root,
      seating_id,
      token: out.token,
      now,
      out,
    });
    const groups = planMove(state, payload, now);
    moved_promises.push(...groups.flatMap((g) => (g.promise_ms === null ? [] : [g.promise_ms])));
    const drafts: EventDraft[] = [draftOf(OrderLinesMoved, { stream_type: 'order', stream_id: order_id, payload: OrderLinesMovedPayload.parse({ ...payload, groups }), ...envelope })];
    if (payload.order.held) {
      const after = s.held_after === 'karahi' ? { after: 'karahi' as const } : {};
      drafts.push(draftOf(OrderHeld, { stream_type: 'order', stream_id: order_id, payload: { order_id, ...after }, ...envelope }));
    }
    append(drafts);
    if (out.rounds.length === 0) cooks_first = groups.length > 0;
    out.rounds.push({ from_order_id: s.order_id, order_id });
    if (tokened && root === null) root = order_id;
  }
  const first_new = out.rounds[0]!.order_id;

  contacts(ctx, f, out, all_goes, append);

  // R-9: the charge of a new delivery, then its details; the charges of deliveries that got or lost dishes
  if (t.kind === 'delivery' && t.root !== null) {
    const delivery = f.config.delivery!;
    const c = chargeLineInput(ctx, delivery, t.root.area.area_id);
    const amount = db.prepare(DISHES_MINOR).pluck().get(`delivery:${first_new}`, c.order_item_id) as number;
    const charge_minor = c.charge_of(amount);
    // the kitchen's engine holds the round: it is told of the line first, as an ordered round tells it (03a §3.5.1)
    if (cooks_first) append([draftOf(OrderLinesAdded, { stream_type: 'order', stream_id: first_new, payload: { order_id: first_new, order_item_ids: [c.order_item_id], groups: [], lines: [] }, ...envelope })]);
    append([{ stream_type: 'order', stream_id: first_new, event_type: 'ItemAdded', schema_version: 1, payload: { ...deliveryChargeLine(first_new, c, charge_minor) }, ...envelope }]);
    out.delivery_charges.push({ side: 'target', old_minor: null, new_minor: charge_minor });
    const customer_id = db.prepare('SELECT customer_id FROM customer_orders WHERE order_id = ?').pluck().get(first_new) as string;
    const promised_at = Math.max(now, ...moved_promises) + t.root.area.travel_ms;
    const details = deliveryDrafts(ctx, {
      root: t.root,
      order_id: first_new,
      customer_id,
      charge_line_id: c.order_item_id,
      charge_minor,
      promised_at,
      business_date: day.business_date,
      due_minor: o.dueOf(first_new),
    });
    append(details.drafts);
    writeDeliveryTexts(ctx, t.root, first_new, details.texts);
  } else if (t.type === 'delivery') {
    recharge(db, f, t.group!.bill_key!, 'target', append, envelope, out);
  }
  if (f.source.order_type === 'delivery') {
    if (!all_goes) recharge(db, f, f.source.bill_key!, 'source', append, envelope, out);
    else {
      const c = db.prepare(CHARGE).get(f.source.bill_key) as ChargeRow | undefined;
      if (c !== undefined && c.live > 0) {
        append([draftOf(ItemRemoved, { stream_type: 'order', stream_id: c.order_id, payload: { order_item_id: c.charge_line_id, units: c.live, cause: 'order_change' }, ...envelope })]);
        out.delivery_charges.push({ side: 'source', old_minor: c.price_minor, new_minor: null });
      }
    }
  }

  // what is on the table, on both sides; an order with nothing left went where its dishes went
  for (const r of out.rounds) {
    const { lines } = readOrder(ctx, r.order_id);
    const served = lines.filter((l) => l.is_food && l.served_at !== null).map((l) => l.order_item_id);
    const flags = [...(served.length === 0 ? [] : foodDrafts(r.order_id, lines, { kind: 'served', order_item_ids: served })), ...foodDrafts(r.order_id, lines, 'change')];
    append(flags.map((d) => ({ ...d, ...envelope })));
  }
  for (const s of openRounds(f.source)) {
    if ((db.prepare('SELECT cancelled_at FROM orders WHERE order_id = ?').pluck().get(s.order_id) as number | null) !== null) continue; // all of it was left out
    const to = out.rounds.find((r) => r.from_order_id === s.order_id)?.order_id;
    if ((db.prepare(LIVE_FOOD).pluck().get(s.order_id) as number) === 0) {
      append([draftOf(OrderEmptied, { stream_type: 'order', stream_id: s.order_id, payload: { order_id: s.order_id, moved_to_order_id: to ?? first_new, change_id: o.change_id }, ...envelope })]);
    } else if (to !== undefined) {
      append(foodDrafts(s.order_id, readOrder(ctx, s.order_id).lines, 'change').map((d) => ({ ...d, ...envelope })));
    }
  }
  out.source_empty = all_goes;

  // R-17: a split by amount falls with any change of its bill; rows of an item plan left with their dishes (05's fold)
  for (const [bill, empty] of [[f.source_bill, all_goes], [f.target_bill, false]] as const) {
    if (bill?.head.bill_id == null || empty || bill.head.split_mode !== 'amount') continue;
    const split_no = db.prepare(OPEN_SPLIT).pluck().get(bill.head.bill_id) as number;
    append([draftOf(BillSplitsSet, { stream_type: 'bill', stream_id: bill.head.bill_id, payload: { bill_id: bill.head.bill_id, mode: 'none', splits: [{ split_no, lines: null, share_minor: null }] }, ...envelope })]);
  }

  // the old bill and the old table (R-21)
  if (all_goes) {
    out.table = at === null ? null : to_clean ? 'clean' : o.free_table === true ? 'free' : 'stays';
    if (bill_id !== null) append(emptyCloseDrafts(ctx, { bill_id, seating: out.table === 'clean' ? at : null, order_ids: openRounds(f.source).map((x) => x.order_id) }));
    if (out.table === 'free') append(cleanedDrafts(ctx, { ...at!, table_ids: at!.table_ids ?? [at!.primary_table_id] }, 'left_without_order'));
  }
  return out;
}

interface RoundInput {
  s: GroupOrder;
  own: Going[];
  order_id: string;
  root: string | null;
  seating_id: string | null;
  token: number | null;
  now: number;
  out: Carried;
}

function movedPayload(ctx: CommandCtx, f: Facts, o: CarryInput, state: EngineState, r: RoundInput): OrderLinesMovedPayload {
  const { s, own, order_id, out } = r;
  const t = f.target;
  const held = s.held === 1 && f.stays_held;
  const sent = s.held === 1 && !held;
  const own_time = t.pickup_at_ms !== null && t.pickup_at_ms !== s.pickup_at_ms && t.pickup_at_ms > r.now;
  const cook_now = t.pickup_at_ms === null && s.pickup_at_ms !== null && s.pickup_at_ms > r.now;
  const from = { type: f.source.order_type, table_id: f.source_bill?.head.seating?.primary_table_id ?? null };
  const to = { type: t.type, table_id: t.kind === 'table' ? t.table_id : null };
  const replan: string[] = [];
  const pack: string[] = [];
  const boxes_now = !BOXED.has(from.type) && BOXED.has(to.type);
  const boxes_end = BOXED.has(from.type) && !BOXED.has(to.type);

  const lines = own.flatMap((g) => {
    const new_price = g.prices !== null && (!g.started || g.rule === 'new' || (g.rule === 'staff' && o.started_price === 'new'));
    if (new_price) out.repriced += 1;
    let elsewhere = false;
    const moved = g.dish.lines.map((l): OrderLinesMovedPayload['lines'][number] => {
      const engine = state.lines[l.order_item_id];
      const movable = engine !== undefined && engine.stage === 'added' && l.printed === 0;
      const place = placeOf(f.config, state, l, from, to, movable && !held);
      if (movable && !held && (own_time || cook_now || sent || place.other)) replan.push(l.order_item_id);
      if (movable && !held && cook_now) out.cooking_now = true;
      if (place.other) elsewhere = true;
      if (l.line_kind !== 'deal' && !boxes_end && (l.pack === 1 || (boxes_now && livePieces(l) > 0 && !f.kitchen.served(l)))) pack.push(l.order_item_id);
      const id = g.units === null ? l.order_item_id : ctx.ids.next();
      if (l === g.dish.root) out.ids.set(l.order_item_id, id);
      const price = new_price ? g.prices!.get(l.order_item_id) : undefined;
      return {
        order_item_id: l.order_item_id,
        from_units: l.units,
        units: g.units ?? l.units,
        ...(g.units === null ? {} : { new_order_item_id: id }),
        stage: f.kitchen.stageOf(l),
        ...(price === undefined ? {} : { price }),
        point_id: place.point_id,
        ...(place.station === undefined ? {} : { station: place.station }),
      };
    });
    if (elsewhere) out.other_station += 1;
    return moved;
  });

  const ids = new Set(lines.map((l) => l.order_item_id));
  const again = new Set(replan);
  const groups = Object.entries(state.orders[s.order_id]?.groups ?? {})
    .map(([from_group_id, g]) => ({ from_group_id, g, order_item_ids: g.line_ids.filter((id) => ids.has(id)) }))
    .filter((g) => g.order_item_ids.length > 0)
    .map(({ from_group_id, g, order_item_ids }, n) => {
      const fresh = (own_time || cook_now || sent) && order_item_ids.every((id) => again.has(id));
      const early = (own_time || cook_now || sent) && order_item_ids.some((id) => again.has(id));
      return { group_id: `${order_id}:${n}`, from_group_id, target_land_ms: early ? r.now : g.target_land_ms, promise_ms: fresh ? null : (g.promise_ms ?? null), order_item_ids };
    });

  const token_keys = r.root ?? order_id;
  const table_key =
    t.kind === 'table' ? `dine_in:${r.seating_id!}` : t.kind === 'parking' ? t.table_key : t.kind === 'takeaway' ? `takeaway:${order_id}` : `delivery:${token_keys}`;
  const bill_key = t.kind === 'parking' ? t.bill_key : t.kind === 'takeaway' ? `takeaway:${token_keys}` : table_key;
  return {
    order_id,
    from_order_id: s.order_id,
    change_id: o.change_id,
    order: {
      first_placed_by: s.placed_by,
      order_type: t.type,
      table_key,
      bill_key,
      adds_to_order_id: r.root,
      ...(t.kind === 'table' ? { table_id: t.table_id, seating_id: r.seating_id! } : {}),
      token: r.token,
      ...(t.kind === 'parking' ? { parking: { car_number: t.car_number, car_type: t.car_type } } : {}),
      business_date: ctx.state.business_day!.business_date,
      held,
      pickup_at_ms: t.pickup_at_ms,
      first_placed_at_ms: s.first_placed_at ?? s.placed_at,
    },
    lines,
    groups,
    replan,
    pack,
    fall_minor: o.fall_minor,
    ok_alert_id: o.ok_alert_id,
    guest_has_not: f.guest_has_not,
    ...(o.log === undefined || out.rounds.length > 0 ? {} : { log: o.log }),
  };
}

/** R-19, R-22: name, phone and customer of the new rounds. A part of an order leaves its customer where they are. */
function contacts(ctx: CommandCtx, f: Facts, out: Carried, all_goes: boolean, append: (d: EventDraft[]) => unknown): void {
  const t = f.target;
  const typed =
    t.kind === 'takeaway' ? { name: t.customer_name, phone: t.phone } : t.kind === 'parking' ? { name: null, phone: t.phone } : t.kind === 'delivery' && t.root !== null ? { name: t.root.d.customer_name ?? t.root.known?.name ?? null, phone: t.root.d.phone } : { name: null, phone: null };
  const brings = all_goes && (t.group === null || t.kind === 'table' || t.kind === 'parking'); // an open token or delivery has its own customer
  out.rounds.forEach((r, n) => {
    const s = f.source.orders.find((x) => x.order_id === r.from_order_id)!;
    const name = (n === 0 ? typed.name : null) ?? (brings ? s.customer_name : null);
    const phone = (n === 0 ? typed.phone : null) ?? (brings ? s.phone : null);
    if (name === null && phone === null) return;
    const env = { occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
    append([{ stream_type: 'order', stream_id: r.order_id, event_type: 'OrderContactSet', schema_version: 1, payload: { order_id: r.order_id, customer_name: name, phone }, ...env }]);
    if (phone !== null) append(linkCustomerAtSubmit(ctx, { order_id: r.order_id, phone, customer_name: name }).drafts);
  });
}

/** R-9: by the rules of a new delivery; never less because dishes left; a charge a manager typed or gave free stays. */
function recharge(
  db: Database.Database,
  f: Facts,
  bill_key: string,
  side: 'source' | 'target',
  append: (d: EventDraft[]) => unknown,
  envelope: Pick<EventDraft, 'occurred_at' | 'actor_id' | 'device_id'>,
  out: Carried,
): void {
  const c = db.prepare(CHARGE).get(bill_key) as ChargeRow | undefined;
  const d = f.config.delivery;
  if (c === undefined || d === undefined || c.live === 0 || c.comped_units > 0 || c.reason === 'manager') return;
  const amount = db.prepare(DISHES_MINOR).pluck().get(bill_key, c.charge_line_id) as number;
  const rules = d.charge_rules.map((r) => ({ area_id: r.area_id, min_amount_minor: r.min_amount_minor, max_amount_minor: r.max_amount_minor, charge_minor: r.charge_minor }));
  const due = deliveryCharge(rules, d.default_charge_minor, c.area_id, amount);
  const price_minor = side === 'source' ? Math.max(due, c.price_minor) : due;
  if (price_minor === c.price_minor) return;
  append([draftOf(LinePriceSet, { stream_type: 'order', stream_id: c.order_id, payload: { order_item_id: c.charge_line_id, price_minor, reason: 'order_change', note_id: null }, ...envelope })]);
  out.delivery_charges.push({ side, old_minor: c.price_minor, new_minor: price_minor });
}
