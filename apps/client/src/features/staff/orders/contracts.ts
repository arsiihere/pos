import type { LateDishAt } from '@pos/domain';
import type { MadeAgain } from '@pos/events';
import type { HubResult } from '../../../api/hub-admin';
import type { CommandOptions } from '../api';
import type { QueueableCommand } from '../tables/contracts';

// 02b client contracts (W0.5, owner Q-1, Q-3): the shapes the 02b lanes and 02a's queue use. They mirror the hub
// exactly (apps/hub/src/orders/contracts.ts LineView :19-56; queries/seating-orders.ts SeatingOrder; queries/
// open-orders.ts OpenOrder; queries/eta-preview.ts EtaPreview; queries/zone-stock.ts ZoneStockBody; catch-up.ts;
// commands/*). Fields a hub-gap task adds (02-hub-gaps-plan.md H2–H6) are optional: an absent field = not there yet,
// and the consuming lane ships its fallback (never a flag).

// ⚠️ 12 v1.4 §8 (task 11): + 'delivery' (the hub's order type since 02b v1.0.69 Q-1)
export type OrderType = 'dine_in' | 'takeaway' | 'parking' | 'delivery';

/** ⚠️ 12 v1.4 §6.1 #1 (hub orders/delivery-submit.ts DeliveryPayload): the delivery part of SubmitOrder. `address_id`
 *  xor `address_text`; no buyer id (D3-B2). */
export interface DeliverySubmit {
  phone: string;
  customer_name?: string;
  pay_plan: 'cod' | 'prepaid';
  area_id: string;
  address_id?: string;
  address_text?: string;
  landmark?: string;
  label?: 'home' | 'office' | 'other';
  save_address?: boolean;
  note?: string;
  deliver_at_ms?: number;
  cod_override_alert_id?: string;
  /** ⚠️ 12 v1.5 DR-3: "they'll give" (COD only, ≥ the cash due) */
  pays_with_minor?: number;
}

/** ⚠️ 12 v1.4 §6.1 #1 result part (hub submit-order.ts): the D-label, the charge, the door time, the address save. */
export interface DeliverySubmitResult {
  token_label: string;
  charge_minor: number;
  promised_at: number;
  address_saved: boolean;
}
export type CarType = 'sedan' | 'mini' | 'large';
export type LineKind = 'item' | 'option_child' | 'deal' | 'deal_part';
export type SaleUnit = 'piece' | 'g' | 'ml';

/** H2 (Q-7): plain options of a line, as stored (`options_json`: name + quantity, no option_id). */
export interface LineOption {
  name: string;
  quantity: number;
}

/** H6 (Q-11): the line's open comp request. */
export interface PendingComp {
  alert_id: string;
  units: number;
  value_minor: number;
  /** ⚠️ 01d v1.3.41 QA26-5 (additive): who asked (the request's display), and who it waits for (hub `waitingFor`) */
  requester_name?: string | null;
  waiting_for?: string[];
}

/** 02b §4.2 `LineView` (hub orders/contracts.ts). Money in minor units (paisa). */
export interface LineView {
  order_item_id: string;
  order_id: string;
  parent_order_item_id: string | null;
  line_kind: LineKind;
  item_id: string | null;
  deal_id: string | null;
  name: string;
  sale_unit: SaleUnit;
  /** null while a weight is pending */
  quantity: number | null;
  units: number;
  live_units: number;
  comped_units: number;
  removed_units: number;
  voided_units: number;
  returned_units: number;
  refundable_minor: number;
  comp_minor: number;
  comp_voided_minor: number;
  removed_minor: number;
  refund_minor: number;
  /** null while a weight is pending */
  line_total_minor: number | null;
  billed_minor: number;
  return_of: string | null;
  /** 02b v1.0.21 §8 (STAB-5): the first part's id of a line sent as one-unit parts; null = not split (absent from an older hub) */
  part_of?: string | null;
  served_from_zone_id: string | null;
  zone_served: boolean;
  /** recorded_at of the ItemAdded (zone undo window, hub clock) */
  added_at: number;
  served_at: number | null;
  served_source: 'tap' | 'estimated' | 'zone' | null;
  /** ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1): closed by a return (the hub's served_refunded) — "Refunded"; absent otherwise */
  refunded?: true;
  /** 24 §2: given out at the Pass (served or not yet); absent = no, or an older hub */
  handed_over?: true;
  /** ⚠️ 02b v1.0.61 DN-B82 (QA24-6): the line's kitchen ticket printed — the hub's RemoveItems check (`TICKET_PRINTED`);
   *  a printed line is never offered as a free removal; absent = an older hub */
  ticket_printed?: boolean;
  is_food: boolean;
  kitchen_note: string | null;
  /** 02q §3.9: the weight a guest asked for, on a line that waits to be weighed */
  wanted_g?: number;
  /** H2 (Q-7); absent until H2 lands → no options line */
  options?: LineOption[];
  /** H6 (Q-11); absent until H6 lands → the waiting card from this device's memory */
  pending_comp?: PendingComp | null;
  /** ⚠️ 05 v1.0.61 QA8-9 (R8-9, 03c PQ8-3): the printer this line's kitchen ticket waits on; null / absent = printed */
  not_printed_on?: string | null;
}

/** 02b §6.15 line stage (hub seating-orders.ts LineStage = EngineLine['stage'] (packages/engine/src/state.ts:141) | 'out_of_engine' | null). */
export type LineStage = 'added' | 'cooking' | 'done' | 'served' | 'removed' | 'voided' | 'returned' | 'out_of_engine' | null;

/** 02b §6.4 MarkServed result; ⚠️ 02b v1.0.42 DN-4: + `table_label` (one dine-in seating, else null) */
export interface MarkServedResult {
  served: number;
  skipped: string[];
  table_label?: string | null;
}

/** ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): + `served_by_name`, who served it (optional: a queued snapshot may predate it) */
/** ⚠️ 03b v1.0.55 KR4-11: + `made_again`: sent back, its new one on the way (since when, and when it is ready); absent = none */
export type SeatingLine = LineView & { stage: LineStage; fired: boolean; served_by_name?: string | null; made_again?: MadeAgain | null; /** KR4-3 (QA KR-6): on its way from a "Ready at once" station, nothing to cook */ not_cooked?: boolean };

/** 02b §6.15 order (hub SeatingOrder). */
export interface SeatingOrder {
  order_id: string;
  placed_by: { staff_id: string; name: string | null };
  /** 02q §8.2: a guest's round, by the name on that phone */
  guest_name?: string;
  placed_at: number;
  follow_up: boolean;
  cancelled: boolean;
  billed: boolean;
  /** ⚠️ 02b v1.0.41 QA7-7 (R7-7): when the order's bill closed (null = the open bill's); absent = an older hub */
  billed_at?: number | null;
  /** ⚠️ 02b v1.0.38 §6.15 S6b: a held round (on the bill, not sent to the kitchen); absent = an older hub */
  held?: boolean;
  /** ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7): 'karahi' = the chained naan-after-karahi round; null / absent = a plain held round */
  held_after?: 'karahi' | null;
  /** ⚠️ 02b v1.0.46 DN-B49 (QA12-6): a held round fired by the bill's Paid (the hub's reads say held = false once billed); absent = an older hub */
  held_paid?: 'after_karahi' | 'plain' | null;
  /** ⚠️ 05 v1.0.72 QA14-12: units of this held round the counter removed from the bill at pay; absent = none */
  held_removed?: number;
  has_phone: boolean;
  /** EngineOrder.promise_ms while the order is in the engine, else null */
  promise_ms: number | null;
  /** ⚠️ 02b v1.0.45 DN-B41 (QA2 D2-1): some line of the round is fired and cooking (03a EQ1-1), so it can run late;
   *  absent = an older hub */
  in_flight?: boolean;
  /** ⚠️ 03b v1.0.55 KR4-2: the dishes on the fire with the instants each is due and late from, and the promise while a dish
   *  still waits to be fired: the client counts the minutes live (late/late-now.ts); absent = an older hub */
  late_dishes?: LateDishAt[];
  late_queue_ms?: number | null;
  /** H2 (Q-7); absent until H2 lands → no order note line */
  order_note?: string | null;
  lines: SeatingLine[];
}

export interface SeatingOrdersBody {
  orders: SeatingOrder[];
  total_minor: number;
  /** ⚠️ 02b v1.0.44 DN-B37 (02a v1.1.16 DN-30): the open seatings split off this one (the TQ1-6 targets), each with its
   *  primary table; optional for a hub before v1.0.44 */
  split_off?: Array<{ seating_id: string; table_id: string }>;
}

/** 02b §6.18a (H3, Q-8): one order in the SeatingOrder shape. */
/** 02b v1.0.15 §6.18a (row L-4b, B1): + `order_type` and the seating the order is in **now** (after any merge or split;
 *  null for takeaway / parking), from the same statement. The order's `table_key` is not exposed. */
export type OrderViewBody = SeatingOrder & { order_type: OrderType; seating_id: string | null };

/** `orderView`: `missing` = the route is not there yet (404 without ORDER_NOT_FOUND) → the Served / Not served fallback. */
export type OrderViewAnswer = { kind: 'order'; order: OrderViewBody } | { kind: 'missing' };

/** 02b §6.16 row (hub OpenOrder). */
export interface OpenOrder {
  order_id: string;
  /** ⚠️ 02b v1.0.75 TR-1 (QA P9-57): the order whose token this is (an addition: its root); absent from an older hub */
  root_order_id?: string | null;
  order_type: OrderType;
  table_key: string;
  token: number | null;
  car_number: string | null;
  car_type: CarType | null;
  has_phone: boolean;
  placed_at: number;
  business_date: string;
  from_date: string | null;
  ready: { n: number; m: number };
  promise_ms: number | null;
  /** ⚠️ 05 v1.0.88 QA24-14: counter items only ("Ready at once") — the row reads "Ready now", never `promise_ms` (the
   *  receipt's and the slip's rule, hub `counterOnlyLines`); absent = an older hub (false) */
  ready_now?: boolean;
  abandoned: boolean;
  /** H4 (Q-9); absent until H4 → catch-up placed_by + staff-roster names */
  placed_by?: { staff_id: string; name: string | null };
  /** H4 (Q-9), dine-in rows; absent until H4 → the map tile whose seating_id = the table_key suffix */
  table_id?: string | null;
  /**
   * ⚠️ 02b v1.0.25 §6.16 (R3-M-9), 03b v1.0.16 §3.4, D8 (02b-TK L-CLIENT-2 item 2): takeaway / parking = the whole-bag
   * ready epoch (`bag_ready_since`), dine-in = the Pass point history; null without one; absent from an older hub
   */
  ready_at?: number | null;
  /** ⚠️ same: the epoch's frozen R8 window; null without an epoch (and for dine-in); absent from an older hub */
  bag_ready_window_ms?: number | null;
  /** ⚠️ 02b v1.0.25 §6.16: takeaway / parking `{ state, due_minor }`, dine-in null; absent on a hub before B2-1 */
  bill?: { state: 'due' | 'paid'; due_minor: number; key?: string | null } | null;
  /** 02b v1.0.25 §6.16: m = live lines, n = those handed over; absent from an older hub */
  handed?: { n: number; m: number };
  /** ⚠️ 02b v1.0.29 §6.16 (owner 2026-11-28 QA-R2, BUG-27): an open unpaid hand-over request holds this row's bill */
  unpaid_handover_pending?: boolean;
  /**
   * 02b v1.0.25 §6.16: at most 6 live root lines (merged by part_of, then by name) and how many more; absent from an
   * older hub. The rail's sub-line when this device has no copy of the order's lines (BUG-12)
   */
  lines_summary?: Array<{ name: string; qty: number }>;
  lines_more?: number;
  /** ⚠️ 02b v1.0.25 §6.16 (R3-M-8, D2): an effective unpaid hand-over approval of this order; absent until the hub sends it */
  unpaid_handover_approved?: boolean;
  /**
   * ⚠️ 02b v1.0.25 §6.16 (R3-M-1; D1; 02b-TK L-CLIENT-5 item 1): the pickup the order was placed with (kept after a
   * boost) and the effective scheduling pickup (`boosted ? null : pickup_at_ms`); absent from an older hub
   */
  pickup_at_ms?: number | null;
  effective_pickup_at_ms?: number | null;
  /**
   * ⚠️ 02b v1.0.25 §6.16 (owner ruling BR-1): the engine's current whole-order planned ready time (the latest customer
   * time, land + the engine's padding as receipts, of the lines not yet ready); null when every live line is ready, the order is not in the engine, or a line has no
   * land yet; dine-in null. Absent from an older hub.
   */
  planned_ready_at_ms?: number | null;
}

export interface OpenOrdersBody {
  orders: OpenOrder[];
}

/** 02b §6.14 (hub EtaPreview). */
export interface EtaPreviewBody {
  as_of_seq: number;
  groups: Array<{ promise_ms: number; keys: string[] }>;
  /** ⚠️ 02b v1.0.20 §6.14 (STAB-5): `part` (1…n) on each part of a line split per unit, same key */
  /** ⚠️ 02b v1.0.26 CT-4: `ready_ms` = the customer time (eta_ms + padding); absent from an older hub (then eta_ms is shown) */
  lines: Array<{ key: string; part?: number; eta_ms: number | null; ready_ms?: number | null; from_stock: boolean; zone_served: boolean; refused?: { code: string; details: Record<string, unknown> } }>;
  /** ⚠️ 02b v1.0.25 §6.14 (m-8; 02b-TK L-CLIENT-5 item 1): a takeaway draft's pickup range on the hub clock; null for other types */
  pickup_bounds?: { earliest_ms: number; latest_ms: number } | null;
}

/** 02b §6.17 (hub ZoneStockBody). */
export interface ZoneStockBody {
  zone_id: string;
  name: string;
  items: Array<{ item_id: string; name: string | null; on_hand: number; threshold: number }>;
}

/** ⚠️ 02b v1.0.25 §6.18c (hub has no route yet on this branch: an older hub answers 404): the top `item` lines of the
 *  last `minutes`, at most 12, units desc then item_id; never a deal; ids no longer in the config are skipped by the client. */
export interface TopItemsBody {
  items: Array<{ item_id: string; units: number }>;
}

/** 02b §6.18. */
export interface OrderContact {
  customer_name: string | null;
  phone: string | null;
}

// ----------------------------------------------------------------------------------------------- commands

export interface SubmitOption {
  option_id: string;
  quantity: number;
  order_item_id?: string;
}

/** 02b §6.1 line (hub submit-order.ts Line). Every id is device-minted (newUlid). */
export interface SubmitLine {
  order_item_id: string;
  item_id?: string;
  deal_id?: string;
  quantity?: number;
  options?: SubmitOption[];
  deal_choices?: Array<{ deal_part_id: string; item_id: string; order_item_id: string; options?: SubmitOption[] }>;
  kitchen_note?: string;
  from_zone?: boolean;
  /** 02b v1.0.21 §6.1 (STAB-5): the line's serve choice, wins over the order's */
  serve_mode?: ServeMode;
}

/** 02b v1.0.21: 'sync' = served together, 'immediate' = as ready */
export type ServeMode = 'sync' | 'immediate';

/** 02b §6.1 payload (hub submit-order.ts PayloadObject). */
export interface SubmitOrderPayload {
  order_id: string;
  order_type: OrderType;
  table_id?: string;
  seating_id?: string;
  /** ⚠️ 02b v1.0.42 DN-2 (DN-G2): a FREE table opened by this submit, in place of table_id + seating_id (online only) */
  open_table?: { table_id: string; party_size: number; guest_visit?: string };
  /** ⚠️ 02b v1.0.25 §3.2 step 2b (03c Q-TK-1): `print_slip` = Send · pay later (the token slip, 03c §3.11) */
  takeaway?: { customer_name?: string; phone?: string; print_slip?: boolean };
  /** 02b §6.1 (05 row Q-6): a takeaway addition to this order of the same day; it keeps that order's token */
  adds_to_order_id?: string;
  parking?: { car_number: string; car_type: CarType; phone?: string };
  /** ⚠️ 12 v1.4 §6.1 #1: a delivery root's customer, area, address and pay plan (an addition has none) */
  delivery?: DeliverySubmit;
  order_note?: string;
  /** 02b v1.0.21 §6.1: the order's serve choice for every line without its own */
  serve_mode?: ServeMode;
  lines: SubmitLine[];
  /** ⚠️ 02b v1.0.25 §6.1, §3.2 step 2b (R4; 02b-TK L-CLIENT-5 item 1): a takeaway's pickup time (hub ms) */
  pickup_at_ms?: number | null;
  /** ⚠️ 02b v1.0.38 S6b: Hold on a round for an existing open dine-in / parking bill — on the bill, not to the kitchen */
  hold?: true;
  /** ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): the held round is naan after karahi (§3.12 chained round); with hold only */
  after_karahi?: true;
  /** ⚠️ 02b v1.0.39 S6b-5 (05 v1.0.54 R5-1): an order of the open bill the tablet saw; absent = a new bill (explicit) */
  bill_order_id?: string;
}

/** 02b §3.2 step 11 (hub submit-order.ts SubmitResult). */
export interface SubmitResult {
  order_id: string;
  token: number | null;
  groups: Array<{ group_id: string; promise_ms: number; order_item_ids: string[] }>;
  lines: Array<{ order_item_id: string; eta_ms: number | null; from_stock: boolean; zone_served: boolean }>;
  /** ⚠️ 02b v1.0.25 §3.2 step 11 (03c Q-TK-3): the token slip's outcome; null (or absent on an older hub) without the flag */
  slip?: { printed: boolean; job_id: string | null; skipped: string | null } | null;
  /**
   * ⚠️ 05 v1.0.56 L1 (R5-54): the order's ready time as the hub stored it at accept — the token slip's, receipt's and
   * kitchen ticket's time; absent on an older hub (then the latest group promise)
   */
  ready_at_ms?: number | null;
  /** ⚠️ 02b v1.0.42 DN-2 step 11: dine-in → the seating joined or opened (absent on an older hub) */
  seating_id?: string | null;
  /** 20 P-12 (02b v1.0.78 TP-2): the hub's sum of this round's dishes (absent on an older hub); see send/prices-changed.ts */
  food_total_minor?: number;
  /** ⚠️ 12 v1.4 §6.1 #1: a delivery root's result part; absent for other types */
  delivery?: DeliverySubmitResult;
}

/** 20 P-12: the cart's sum of a round's dishes as the person saw it at Send, and where the round goes; kept on the device */
export interface CartSum {
  food_minor: number;
  /** "G3", "Takeaway", a car's plate */
  place: string;
}

/** ⚠️ 05 v1.0.56 L1: the ready time the hub stored at accept (else, from an older hub, the latest group promise). */
export function storedReadyOf(result: Pick<SubmitResult, 'groups' | 'ready_at_ms'>): number | null {
  if (result.ready_at_ms !== undefined) return result.ready_at_ms;
  return result.groups.length === 0 ? null : Math.max(...result.groups.map((g) => g.promise_ms));
}

/** 02b §6.14 draft: a SubmitOrder payload without ids; each line, option and deal choice has a temp `key`. */
export interface EtaDraft {
  order_type: OrderType;
  table_id?: string;
  seating_id?: string;
  /** ⚠️ 02b v1.0.42 §6.14 (DN-G2, H-13): a FREE table's draft previews on that table */
  open_table?: { table_id: string; party_size: number };
  takeaway?: SubmitOrderPayload['takeaway'];
  parking?: SubmitOrderPayload['parking'];
  order_note?: string;
  serve_mode?: ServeMode;
  /** ⚠️ 02b v1.0.25 §6.14 (R4; 02b-TK L-CLIENT-5 item 1): a takeaway draft's pickup time */
  pickup_at_ms?: number | null;
  lines: Array<
    Omit<SubmitLine, 'order_item_id' | 'options' | 'deal_choices'> & {
      key: string;
      options?: Array<{ option_id: string; quantity: number; key?: string }>;
      deal_choices?: Array<{ deal_part_id: string; item_id: string; key: string; options?: Array<{ option_id: string; quantity: number; key?: string }> }>;
    }
  >;
}

export interface MarkServedPayload {
  lines: Array<{ order_id: string; order_item_ids: string[] }>;
  /** ⚠️ 02b v1.0.25 §6.4 (R3-M-4, D2): a staff customer hand-over of takeaway / parking orders (the transactional unpaid check) */
  customer_handover?: true;
}
export interface RemoveItemsPayload {
  order_id: string;
  /** required for dine-in */
  seating_id?: string;
  lines: Array<{ order_item_id: string; units?: number }>;
  /** ⚠️ 02b v1.0.64 DN-B90: why, when the removal takes the order's last live line */
  reason?: { reason_code: string; note?: string };
}
export interface CompLinePayload {
  order_item_id: string;
  units: number;
  /** Q-19: a config chip's label, or 'other' (then `note` is required) */
  reason_code: string;
  note?: string;
  /** 08c C11 (02b O-2): who ate — a meal person (owner_meal chip, required) or a staff member (staff_meal, optional) */
  consumed_by?: string;
  consumed_by_kind?: 'staff' | 'meal_person';
}
export type CompResult = { comped: true; value_minor: number } | { alert_id: string; pending: true; value_minor?: number };

/** 02b §6.1–§6.10 and §6.14–§6.18a (`api.ts` createOrdersApi). */
export interface OrdersApi {
  /** ⚠️ 02b v1.0.19 §8 (STAB-4): 03a §6.5 `GET /queries/stations-live`, the tiles' station wait */
  stationsLive?(): Promise<HubResult<{ stations: unknown }>>;
  /** queueable: a replay passes the entry's `commandId` and `queuedAt` (02b §3.12) */
  submitOrder(p: SubmitOrderPayload, opts?: CommandOptions): Promise<HubResult<SubmitResult>>;
  removeItems(p: RemoveItemsPayload): Promise<HubResult<{ removed: Array<{ order_item_id: string; units: number }>; cancelled: boolean; comp_requests_closed: string[] }>>;
  setLineWeight(p: { order_item_id: string; quantity: number }): Promise<HubResult<{ line_total_minor: number }>>;
  /** queueable, as submitOrder */
  markServed(p: MarkServedPayload, opts?: CommandOptions): Promise<HubResult<MarkServedResult>>;
  releaseItems(p: { order_ids: string[]; released: string[]; expedite: string[] }): Promise<HubResult<{ alerts_closed: number }>>;
  boostOrder(p: { order_id: string }): Promise<HubResult<Record<string, never>>>;
  returnToKitchen(p: { order_item_id: string; return_order_item_id: string; mode: 'fix' | 'remake' }): Promise<HubResult<{ eta_ms: number; promise_ms: number }>>;
  compLine(p: CompLinePayload): Promise<HubResult<CompResult>>;
  addZoneStock(p: { zone_id: string; item_id: string; quantity: number }): Promise<HubResult<{ on_hand: number }>>;
  setZoneStock(p: { zone_id: string; item_id: string; on_hand: number }): Promise<HubResult<{ on_hand: number }>>;
  /** §6.14: a draft over 8 KB (UTF-8) is refused locally, without a call */
  etaPreview(draft: EtaDraft): Promise<HubResult<EtaPreviewBody>>;
  seatingOrders(seating_id: string): Promise<HubResult<SeatingOrdersBody>>;
  openOrders(q?: { order_type?: 'dine_in' | 'takeaway' | 'parking' | 'all'; abandoned?: boolean }): Promise<HubResult<OpenOrdersBody>>;
  zoneStock(zone_id?: string): Promise<HubResult<ZoneStockBody[]>>;
  orderContact(order_id: string): Promise<HubResult<OrderContact>>;
  /** §6.18a (H3): a 404 that is not ORDER_NOT_FOUND = the route is not there yet → `{ kind: 'missing' }` */
  orderView(order_id: string): Promise<HubResult<OrderViewAnswer>>;
  /** ⚠️ 02b v1.0.25 §6.18c; v1.0.42 DN-G8 / DN-B14: `GET /queries/top-items` (Quick add, rush mode) */
  topItems?(q?: { order_type?: OrderType; minutes?: number }): Promise<HubResult<TopItemsBody>>;
}

// ------------------------------------------------------------------------------------------ catch-up part

/** 02b §4.2 `ordersOf` row as the catch-up sends it (hub OrderView + O17 contact). No stage, no promise. */
export interface CatchUpOrder {
  order_id: string;
  order_type: OrderType;
  table_key: string;
  business_date: string;
  token: number | null;
  car_number: string | null;
  car_type: CarType | null;
  order_note: string | null;
  /** envelope actor_id of OrderPlaced */
  placed_by: string;
  placed_at: number;
  follow_up: boolean;
  cancelled: boolean;
  cancelled_at: number | null;
  billed: boolean;
  billed_at: number | null;
  day_closed_at: number | null;
  sent_after_reconnect: boolean;
  has_phone: boolean;
  lines: LineView[];
  /** ⚠️ 02b v1.0.25 §6.16, §6.18 (owner ruling BR-1): as the open-orders row's; absent from an older hub */
  planned_ready_at_ms?: number | null;
  /** kiosk and the placer only (O17) */
  customer_name?: string | null;
  phone?: string | null;
}

/** 02b §6.19 catch-up part `orders` (hub catch-up.ts OrdersCatchUp). */
export interface OrdersCatchUp {
  orders: CatchUpOrder[];
  zone_stock: ZoneStockBody[];
  /** H5 (Q-10); absent until H5 → each late card answered alone */
  open_slips?: Array<{ alert_id: string; order_ids: string[] }>;
}

// ------------------------------------------------------------------------------------ queue and drafts (25a)

/** 02b §3.12: one queued command. Stored before the first send; never a session token (Q-2). */
export interface QueueEntry {
  /** the command_id, the same on every replay */
  entry_id: string;
  command_type: QueueableCommand;
  /** frozen at enqueue (the cart is frozen, #35) */
  payload: unknown;
  /** hub-clock ms (device clock + the hub_time offset) */
  queued_at: number;
  staff_id: string;
  device_id: string;
  table_id?: string;
  seating_id?: string;
  label: string;
  state: 'queued' | 'log';
  /** why it is in the queue log: the hub's code, or 'reloaded' (Q-2: after a reload every entry but an order goes to the log, 02b v1.0.32 QO-1) */
  log_reason?: string;
  /** of the hub's error `details` with that code, only the refused item / deal id the row names (review #165); never
   *  a name or another person's id */
  log_details?: { item_id?: string; deal_id?: string };
  /**
   * ⚠️ 02b v1.0.44 DN-B34: the entry_id this entry waits for (the chained held round's karahi round, device only). Sent
   * only once that one is accepted (then cleared); that one gone with no accept → this one leaves unsent
   */
  depends_on?: string;
  /** 20 P-12: compared with the hub's answer, whenever it comes */
  cart_sum?: CartSum;
}

/** Q-1: the queue store (IndexedDB `pos-queue` now; SQLite with 01d 9b). No Capacitor import. */
export interface QueueStore {
  put(entry: QueueEntry): Promise<void>;
  /** in queued_at order, then entry_id */
  list(): Promise<QueueEntry[]>;
  remove(entry_id: string): Promise<void>;
}

/** 02b §3.12 "Drafts in progress": per (device, staff), survive restarts. */
export interface Draft {
  draft_id: string;
  device_id: string;
  staff_id: string;
  order_type: OrderType;
  table_id?: string;
  /** ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-25): the table's name when the draft was kept ("T1"), so Held names it after the
   *  seating is gone */
  table_name?: string;
  seating_id?: string;
  /** the cart as the order screen keeps it (26b owns the shape) */
  cart: unknown;
  /** hub-clock ms */
  updated_at: number;
  held: boolean;
  /**
   * ⚠️ 02b v1.0.42 §8 DN-2 (02a v1.1.14 DN-G2): a cart started on a FREE table — keyed by `table_id`, no seating; only
   * ever sent with `open_table` ("not booked until you send")
   */
  free_table?: true;
  /** the guest count of a free-table draft */
  party_size?: number;
  /**
   * ⚠️ 02b v1.0.42 §3.12 DN-2 ([H-1]): an `open_table` Send in flight — stored before the first send; resent with the same
   * command_id and payload until the hub answers (never queued, never a second round)
   */
  inflight?: { command_id: string; payload: SubmitOrderPayload; cart_sum?: CartSum };
  /** 20 P-11: the cart's sum when the draft was kept (absent = a price was unknown): opened again, it says when it changed */
  food_minor?: number;
}

export interface DraftStore {
  put(draft: Draft): Promise<void>;
  list(device_id: string, staff_id: string): Promise<Draft[]>;
  /** 02b-TK C2-5 (R3): every person's drafts of this device (the shared Held list) */
  listDevice?(device_id: string): Promise<Draft[]>;
  remove(draft_id: string): Promise<void>;
}

// ------------------------------------------------------------------------------------- live mirrors (26a)

export type StockLevel = 'ok' | 'low' | 'out' | 'not_counted';

/** Q-22: stock from catch-up + Stock* frames folded with @pos/engine; sale units per menu item. */
export interface StockMirror {
  /** sale units the item can still sell now; null = not stock-tracked */
  available(item_id: string): number | null;
  level(item_id: string): StockLevel | null;
  subscribe(listener: () => void): () => void;
}

// ------------------------------------------------------------------------------------- idle lock (25d)

/** 02b §8 Device idle lock (00 H-1, Q-21): wall-clock idle since the last tap; idle_ttl_ms ≤ 0 = lock at once. */
export interface IdleLock {
  /** call on every tap; false when the TTL had already run out (the tap is swallowed and the lock shows) */
  touch(): boolean;
  locked(): boolean;
  subscribe(listener: () => void): () => void;
}
