// 02b v1.0.3 contracts (§4.2, §3.2–§3.5, §3.10, §5, §6.1; owner 2026-11-10 AD-8–AD-10). Types only: the wave-1+
// lanes implement against them.
import type { IsAvailable } from '@pos/domain';
import type { dayDraws, ProposedOrder } from '@pos/engine';
import type { BranchConfig, EventDraft, ItemAddedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { CommandCtx } from '../commands/registry.js';

/** §4.4: the order types 02b takes. ⚠️ Changed by 12 v1.3 (02b v1.0.69 row Q-1 (b)): + delivery (submit behind the
 *  billing gate, task 7b). */
export type OrderType = 'dine_in' | 'takeaway' | 'parking' | 'delivery';
/** §4.4 (S10). */
export type CarType = 'sedan' | 'mini' | 'large';

/**
 * §4.2 `orderLines` row: the §4.2 fields plus the §5 `order_lines` columns the commands read (SQL nullability).
 * Derived: `live_units` = units − removed − voided; `billed_minor` per §3.4; `zone_served` = served_from_zone_id set.
 * Flags are booleans here (`is_food` is the 0/1 column): readers convert SQLite 0/1 → boolean; never cast rows.
 */
export interface LineView {
  order_item_id: string;
  order_id: string;
  parent_order_item_id: string | null;
  line_kind: ItemAddedPayload['line_kind'];
  item_id: string | null;
  deal_id: string | null;
  name: string;
  sale_unit: ItemAddedPayload['sale_unit'];
  /** NULL while a weight is pending */
  quantity: number | null;
  units: number;
  live_units: number;
  comped_units: number;
  removed_units: number;
  voided_units: number;
  /** engine view only; a remade unit stays live for money (O20) */
  returned_units: number;
  refundable_minor: number;
  comp_minor: number;
  comp_voided_minor: number;
  removed_minor: number;
  refund_minor: number;
  /** NULL while a weight is pending */
  line_total_minor: number | null;
  billed_minor: number;
  /** the returned line of a return line (money 0) */
  /** 02b v1.0.21 §8 (STAB-5): the first part's id of a line split per unit (§3.2 step 4a); null = not split */
  part_of: string | null;
  return_of: string | null;
  served_from_zone_id: string | null;
  zone_served: boolean;
  /** recorded_at of the ItemAdded (zone undo window) */
  added_at: number;
  served_at: number | null;
  served_source: 'tap' | 'estimated' | 'zone' | null;
  /** ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1; additive, R29): closed by a return (`ItemServed { reason: 'refunded' }`,
   *  migration 0044) — the tablet reads "Refunded"; absent otherwise (and from reads that do not select it) */
  refunded?: true;
  /** 24 v0.3 §2 (additive, R29): given to the waiter or the guest at the Pass (served or not yet); absent = no, or a read that does not select it */
  handed_over?: true;
  /** 24 v0.3 §3 (additive, R29): who took the row back last and when; stays after the next serving (T-6a) */
  taken_back?: { at: number; by: string | null };
  /** ⚠️ 02b v1.0.61 DN-B82 (QA24-6; additive, R29): the line's kitchen ticket printed — `TICKET_PRINTED`, the rule
   *  RemoveItems' stage check reads (`readOrder`), in the same statement; a printed line is never removed free */
  ticket_printed?: boolean;
  /** ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): `order_lines.served_by`, the staff whose `MarkServed` served it; read by
   *  `ordersOf` only (seating-orders turns it into `served_by_name`); absent from other reads */
  served_by?: string | null;
  /** §3.3 food line: engine line ∧ not zone-served ∧ ¬is_ready_item */
  is_food: boolean;
  kitchen_note: string | null;
  /** 02q §3.9: the weight a guest asked for; absent = not a guest's weighed line */
  wanted_g?: number;
  /**
   * ⚠️ 02b v1.0.11 §4.2 (Q-7): the line's plain options, parsed from `order_lines.options_json` (ItemAdded.options as
   * `[{ name, quantity }]`, payload order); `[]` when NULL.
   */
  options: Array<{ name: string; quantity: number }>;
  /** ⚠️ 02b v1.0.16 §4.2 (05 row Q-1): `order_lines.tax_profile_id` (= ItemAdded.tax_class_id); NULL = untaxed item */
  tax_profile_id: string | null;
  /**
   * ⚠️ 02b v1.0.16 §4.2 (05 R-7, R-17): `order_lines.unit_price_minor` = round_half_up(line_total_minor ÷ units);
   * NULL while a weight is pending; 0 on a deal_part
   */
  unit_price_minor: number | null;
}

/**
 * §4.2 `ordersOf` row: the plan's fields plus the §5 `orders` columns. No contact values (O17): `has_phone` only;
 * `cancelled` / `billed` = their `_at` column set. Readers convert SQLite 0/1 → boolean; never cast rows.
 */
export interface OrderView {
  order_id: string;
  order_type: OrderType;
  table_key: string;
  business_date: string;
  /** takeaway only */
  token: number | null;
  car_number: string | null;
  car_type: CarType | null;
  order_note: string | null;
  /** envelope actor_id of OrderPlaced */
  placed_by: string;
  /** 02q §8.2: a guest's round: the name on the phone that sent it; absent = the staff's */
  guest_name?: string;
  /** recorded_at of OrderPlaced */
  placed_at: number;
  follow_up: boolean;
  cancelled: boolean;
  cancelled_at: number | null;
  billed: boolean;
  billed_at: number | null;
  /** ⚠️ 02b v1.0.38 S6b: a held round (on the bill, not sent to the kitchen); never on a billed order */
  held: boolean;
  /** ⚠️ 02b v1.0.45 DN-B38: a held round chained "naan after karahi"; null otherwise (and on every not-held order) */
  held_after: 'karahi' | null;
  /** ⚠️ 02b v1.0.46 DN-B49 (QA12-6; additive, R29): a held round fired by the bill's Paid (held = 1, billed) — 'after_karahi' = the naan round; null otherwise */
  held_paid: 'after_karahi' | 'plain' | null;
  /** ⚠️ 05 v1.0.72 QA14-12 (additive, R29): units of this held round removed at the counter at pay; absent when none */
  held_removed?: number;
  day_closed_at: number | null;
  sent_after_reconnect: boolean;
  has_phone: boolean;
  /** ⚠️ 05 v1.0.56 L1 (03a v1.2.15 RT-1, 0039): the ready time stored once at accept; null with no kitchen line */
  ready_at_ms: number | null;
  lines: LineView[];
}

/** §4.2 / §3.13: Σ billed_minor over the seating's live orders (02a seating_orders); 1 statement. */
export type SeatingTotals = (db: Database.Database, seating_id: string) => { total_minor: number; order_count: number };

/** §4.2: Map<order_id, LineView[]>; 1 statement. */
export type OrderLines = (db: Database.Database, order_ids: readonly string[]) => Map<string, LineView[]>;

/** §4.2: the seating's orders (02a seating_orders, P-1c) with their lines; 1 statement. */
export type OrdersOf = (db: Database.Database, seating_id: string) => OrderView[];

/** §3.4 ledger (pure, 0 statements): shares k … k+n−1, and the comped take-back rule applied n times. */
export type LineShares = (line: {
  refundable_minor: number;
  units: number;
  comped_units: number;
  removed_units: number;
  voided_units: number;
  comp_minor: number;
}) => { next_share_minor(n: number): number; comped_take_back_minor(n: number): number };

/**
 * §3.5 mode (⚠️ 04 row Q-4; G-15), default `'close'`: `'keep'` judges no comp request and skips the comp `listOpen`
 * read — used only by 04's void `apply`, where a foreign `AlertClosed` would break 01d's `checkAlertIds` (K-1).
 */
export interface LineChangeOptions {
  stale_comps: 'close' | 'keep';
}

/**
 * §4.2: OrderCancelled, OrderFoodCleared, comp-request closes after units leave billing (04 voids); 2 statements
 * (`'keep'`: 1). AD-9: takes the caller's command ctx (`ctx.tx` is the transaction; §4.2's `tx` read as a name; 02a
 * `RequireLock` precedent), so the comp-request closes carry the caller's actor and device. ⚠️ 04 row Q-4: only comp
 * requests of changed lines are judged; `opts.stale_comps` (default `'close'`).
 */
export type LineChangeDrafts = (
  ctx: CommandCtx,
  order_id: string,
  changes: { order_item_id: string; units_out: number }[],
  opts?: LineChangeOptions,
) => EventDraft[];

/**
 * ⚠️ 02b v1.0.17 §3.5 (05 row Q-7): `registerOrderCancelledHook(fn)` (a list, registered at startup). `changeDrafts`
 * calls every hook when it emits `OrderCancelled` (RemoveItems and `lineChangeDrafts`, so 04's void `apply` too) and
 * appends the drafts returned. `alert_id` = `ctx.alert.alert_id` inside an `apply` (`AlertApplyCtx`), else `null`;
 * `changeDrafts` stamps it on every returned draft's payload (absent when null), for 01d `checkAlertIds`. Inside an
 * `apply` `ctx.tx` is 01d's read-only view. On every path a hook only reads and returns drafts; it must be pure and
 * mint no ids (01d AnswerRequest runs `apply` twice, the first time in `preRead`, drafts discarded). It sees the
 * database as it was before this command: none of the command's events (`OrderCancelled`, `ItemRemoved` /
 * `ItemVoided`) are folded yet, so it must treat `order_id` as already cancelled (two orders of one bill emptied in
 * one transaction each look live to the other — 05 task 19). 05's hook returns `BillClosedEmpty`.
 */
export type OrderCancelledHook = (ctx: CommandCtx, order_id: string, alert_id: string | null) => EventDraft[];

/**
 * §3.3 / §3.5 (pure): OrderFoodServed / OrderFoodCleared for an order's lines after a serve, a change or a return.
 * `lines` = the order's lines AFTER the change (served_at set, the return line included).
 * AD-13: for `served`, `OrderFoodServed` only when `order_item_ids` (the lines this ItemServed served) include a
 * food line (§3.3); `lines` stays the order's lines after the change.
 * AD-10: drafts without time / actor / device (as engine `StockReservedDraft` / `ItemsReleasedDraft`); the caller
 * adds the envelope (`occurred_at`, `actor_id`, `device_id`).
 */
export type FoodDrafts = (
  order_id: string,
  lines: readonly LineView[],
  after: { kind: 'served'; order_item_ids: readonly string[] } | 'change' | 'return',
) => Pick<EventDraft, 'stream_type' | 'stream_id' | 'event_type' | 'schema_version' | 'payload'>[];

/** §3.10: the zone_stock_low / zone_stock_out raise and close drafts for count changes (before → after). */
export type ZoneAlertDrafts = (ctx: CommandCtx, changes: { zone_id: string; item_id: string; before: number; after: number }[]) => EventDraft[];

/** §6.1 option choice of a line or a deal part. */
export interface SubmitOption {
  option_id: string;
  quantity: number;
  order_item_id?: string;
  /** 02b v1.0.20 §3.2 step 4a: set by expandParts on a split part's linked option (never in the payload) */
  part_of?: string;
}

/** §6.1 SubmitOrder payload (typed from the §6.1 payload table; the zod schema is lane 2A's). */
export interface SubmitInput {
  order_id: string;
  order_type: OrderType;
  table_id?: string;
  seating_id?: string;
  takeaway?: { customer_name?: string; phone?: string };
  parking?: { car_number: string; car_type: CarType; phone?: string };
  /** ≤ 200 */
  order_note?: string;
  /** 02b v1.0.21 §6.1: the order's serve choice; a line's own `serve_mode` wins; absent → the item's */
  serve_mode?: 'sync' | 'immediate';
  /** ⚠️ 02b v1.0.25 §3.1 Pickup time, §3.2 step 2b (R4, G-2): takeaway only; checked by SubmitOrder before the build */
  pickup_at_ms?: number | null;
  /** ⚠️ 12 v1.4 (02b v1.0.69 row Q-1 (c)): a delivery addition names its root (the root's `table_key` is taken) */
  adds_to_order_id?: string;
  /**
   * ⚠️ 12 v1.4 §3.4 CH-1, CR-3 (02b row Q-1 (e)): a delivery root's charge line — the hub-minted id, the tenant's charge
   * item and the charge of the order's other lines (`charge_of(amount_minor)`, CR-6). Set by SubmitOrder, never by the
   * payload; absent on an addition and on every other order type.
   */
  delivery_charge?: { order_item_id: string; item: { item_id: string; name: string; tax_class_id: string; category_id: string }; charge_of: (amount_minor: number) => number };
  /** 1–40 */
  lines: Array<{
    order_item_id: string;
    item_id?: string;
    deal_id?: string;
    variant_id?: string;
    quantity?: number;
    options?: SubmitOption[];
    /** 02b v1.0.22: `part_of` set by expandParts on a split deal's choices (never in the payload) */
    deal_choices?: Array<{ deal_part_id: string; item_id: string; order_item_id: string; options?: SubmitOption[]; part_of?: string }>;
    /** ≤ 80 */
    kitchen_note?: string;
    from_zone?: boolean;
    /** 02b v1.0.20 §3.2 step 4a: set by expandParts on every part of a split line (never in the payload) */
    part_of?: string;
    /** 02b v1.0.21 §6.1: the line's serve choice (wins over the order's and the item's) */
    serve_mode?: 'sync' | 'immediate';
  }>;
}

/** AD-8: what `buildSubmit` needs beyond config and payload; the caller reads it. */
export interface BuildSubmitCtx {
  /** hub time (ms) for availability windows (S47) */
  now: number;
  /**
   * AD-12: the hub's UTC offset (ms) from `hubTime(clock)` (apps/hub/src/lib/hub-time.ts), passed with `now`; never read
   * the runtime timezone (packages/domain/src/availability-windows.ts rule, S47).
   */
  utc_offset_ms: number;
  /** the item_availability callback, as `isItemOrderable` / `checkOptionChoices` (@pos/domain menu-lines) take it */
  isAvailable: IsAvailable;
  /**
   * 01c V20 (owner 2026-11-11 S-1): the day-frozen sale unit and stock draws of an item. The caller passes
   * `id => dayDraws(ctx.state, configItem(id), configStockUnits)`; buildSubmit copies these into
   * `ItemAdded.stock_draws` / `ProposedLine`. Every stock path uses dayDraws; never the config's own draws.
   */
  draws: (item_id: string) => ReturnType<typeof dayDraws>;
  /** the seating's primary table (02a `seatingOf`) for zone routing; null for takeaway / parking */
  primary_table_id: string | null;
  /** §3.3, computed by the caller (dine-in only; false for takeaway / parking) */
  follow_up: boolean;
}

/**
 * §3.2 steps 4–7 (pure): the ProposedOrder, every line's ItemAdded payload, and the order_item_ids of the lines that
 * may be zone-served (step 5 before the count check).
 * AD-8: `proposed` and `itemAdded` build the zone candidates as KITCHEN lines; `zoneCandidates` lists their
 * order_item_ids. The caller (SubmitOrder) removes the zone-served ones from `proposed` after the zone count check
 * and sets `served_from_zone_id` on their ItemAdded.
 */
export type BuildSubmit = (
  config: BranchConfig,
  input: SubmitInput,
  ctx: BuildSubmitCtx,
) => { proposed: ProposedOrder; itemAdded: ItemAddedPayload[]; zoneCandidates: string[] };
