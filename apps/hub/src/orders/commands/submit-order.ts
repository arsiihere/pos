import { BUSINESS_DAY_END_LOCAL_MS_DEFAULT, businessDayLatestMs, DomainError, parsePhone, PICKUP_MIN_LEAD_MS } from '@pos/domain';
import { availableStock, checkOrderable, dayDraws, openDayStartMs, planOrder, reserveStock, saleUnitsAvailable, type BusinessDay, type EngineState } from '@pos/engine';
import type { BranchConfig, EventDraft, ItemAddedPayload, OrderPlacedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { linkCustomerAtSubmit } from '../../customers/exports.js';
import type { HubDeps } from '../../server.js';
import { chargeLineInput, deliveryAdditionTarget, deliveryDrafts, DeliveryPayload, deliveryRootChecks, requireDeliveryOn, writeDeliveryTexts, type DeliveryRoot } from '../delivery-submit.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { readyAtAccept } from '../ready-at-accept.js';
import { queueTakeawaySlipOnSubmit, type SubmitSlipResult } from '../../print/slip-hook.js';
import { commandRegistry } from '../../commands/route.js';
import { hubTime } from '../../lib/hub-time.js';
import { itemAvailability } from '../../projections/item-availability.js';
import { newOrderCashDue } from '../../billing/defaults.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { openSeatingForSubmit, staffCoversTableFloor } from '../../tables/commands/open-table.js';
import { requireLock } from '../../tables/lock.js';
import { seatingOf, zoneOf } from '../../tables/reads.js';
import { orderMoved } from '../change/moved.js';
import { buildSubmit } from '../build-submit.js';
import { expandParts } from '../expand-parts.js';
import type { BuildSubmitCtx, SubmitInput } from '../contracts.js';
import { isFoodLine } from '../food.js';
import { zoneAlertDrafts } from '../zone-alerts.js';

// 02b v1.0.3 §6.1 SubmitOrder (queueable), §3.2 script, §3.1 identity, §3.3 follow_up, §3.11 token, §3.14 scope.
// Statements (§3.2): seatingOf 1 + requireLock 1 (dine-in) + ids 1 + follow_up 1 (dine-in) + token 1 (takeaway) +
// item_availability 1 + zone counts 1 (only with a zone candidate, step 5) + 01d's alert bound (zone alert drafts, only
// with a zone-served line). Engine checks run in memory on ctx.state. ⚠️ Changed by 05 (row Q-6): a takeaway addition
// runs the adds_to_order_id check (1; it reads the target's type, date, cancel state and token only) in place of the
// token statement; its root (bill_key) is never read here: the orders projection takes it from the target's row.

export const Option = z.object({ option_id: z.string().min(1), quantity: z.number().int().min(1), order_item_id: z.string().min(1).optional() }).strict();
// §3.1: phone 10–13 digits, stored digits only (spaces, dashes and a leading + are dropped).
// ⚠️ Changed by 13 v1.0 (row Q-1, 02b v1.0.68): the one validator is @pos/domain `parsePhone`.
const Phone = z
  .string()
  .refine((p) => parsePhone(p) !== null, 'phone must be 10–13 digits (+, spaces and dashes allowed)')
  .transform((p) => parsePhone(p)!);
export const Line = z
  .object({
    order_item_id: z.string().min(1),
    item_id: z.string().min(1).optional(),
    deal_id: z.string().min(1).optional(),
    variant_id: z.string().optional(), // AD-18: accepted and ignored (a variant is its own item, 01c V2)
    quantity: z.number().int().min(1).optional(),
    options: z.array(Option).optional(),
    deal_choices: z
      .array(
        z
          .object({ deal_part_id: z.string().min(1), item_id: z.string().min(1), order_item_id: z.string().min(1), options: z.array(Option).optional() })
          .strict(),
      )
      .optional(),
    kitchen_note: z.string().max(80).optional(),
    from_zone: z.boolean().optional(),
    // ⚠️ 02b v1.0.21 §6.1 (STAB-5, owner option C): the line's serve choice; wins over the order's and the item's
    serve_mode: z.enum(['sync', 'immediate']).optional(),
  })
  .strict();

export const PayloadObject = z
  .object({
    order_id: z.string().min(1),
    // ⚠️ 12 v1.4 (02b v1.0.69 row Q-1 (c), (d)): + delivery, with its `delivery` object (§6.1 #1)
    order_type: z.enum(['dine_in', 'takeaway', 'parking', 'delivery']),
    table_id: z.string().min(1).optional(),
    seating_id: z.string().min(1).optional(),
    // ⚠️ 02b v1.0.42 DN-2 §3.2 step 2 (DN-G2): a FREE table, opened by this submit (in place of table_id + seating_id)
    open_table: z.object({ table_id: z.string().min(1), party_size: z.number().int().min(1).max(50), guest_visit: z.string().min(1).max(64).optional() }).strict().optional(),
    // ⚠️ 02b v1.0.25 §3.2 step 2b (M-1 (c); 03c v1.0.16 Q-TK-1): `print_slip` = Send · pay later (default false)
    takeaway: z.object({ customer_name: z.string().min(1).max(40).optional(), phone: Phone.optional(), print_slip: z.boolean().optional() }).strict().optional(),
    parking: z
      .object({ car_number: z.string().regex(/^[A-Za-z0-9 -]{2,12}$/), car_type: z.enum(['sedan', 'mini', 'large']), phone: Phone.optional() })
      .strict()
      .optional(),
    delivery: DeliveryPayload(Phone).optional(),
    order_note: z.string().max(200).optional(),
    // ⚠️ 02b v1.0.21 §6.1 (STAB-5, owner option C): the order's serve choice for every line without its own
    serve_mode: z.enum(['sync', 'immediate']).optional(),
    // ⚠️ Changed by 05 (row Q-6), 02b v1.0.16 §6.1: takeaway only (§3.2 step 2).
    adds_to_order_id: z.string().min(1).optional(),
    // ⚠️ 02b v1.0.25 §3.2 step 2b (R4, G-2; m-14): takeaway only (checkOrderFields); absent or null = no pickup
    pickup_at_ms: z.number().int().nullable().optional(),
    // ⚠️ 02b v1.0.38 S6b (lead 2026-12-01, QA4 R4-4): Hold on a round for an EXISTING open dine-in / parking bill — the
    // round goes on that bill held (OrderHeld): counted, never sent to the kitchen until Send (SendHeldOrder) or Paid
    hold: z.literal(true).optional(),
    // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7): the chained held round of §3.12 is "naan after karahi" (OrderHeld.after); with hold only
    after_karahi: z.literal(true).optional(),
    // ⚠️ 02b v1.0.39 S6b-5 (05 v1.0.54 R5-1, QA5 BLOCKER): the bill the tablet saw — an order of the open dine-in /
    // parking bill on its screen when the round started. Billed when the round arrives (Send, Hold or a queued submit)
    // → 409 BILL_NOT_OPEN { state: 'closed' }: never a new bill by accident. Absent = "Start a new bill" (explicit).
    bill_order_id: z.string().min(1).optional(),
    lines: z.array(Line).min(1).max(40),
  })
  .strict();
const Payload = PayloadObject.superRefine(checkShape);
type Payload = z.infer<typeof PayloadObject>;

function checkShape(p: Payload, rc: z.RefinementCtx): void {
  checkOrderFields(p, rc);
  // ⚠️ 12 v1.4 §3.3 Additions (02b row Q-1 (c)): a delivery root takes additions too
  if (p.order_type !== 'takeaway' && p.order_type !== 'delivery' && p.adds_to_order_id !== undefined) {
    rc.addIssue({ code: 'custom', path: ['adds_to_order_id'], message: 'only on takeaway or delivery' });
  }
  // ⚠️ 12 v1.4 §6.1 #1 (02b row Q-1 (d)): the `delivery` object on a delivery root only (an addition carries none);
  // a saved address xor a typed one
  if (p.order_type !== 'delivery' && p.delivery !== undefined) rc.addIssue({ code: 'custom', path: ['delivery'], message: 'only on delivery' });
  if (p.order_type === 'delivery' && p.adds_to_order_id === undefined && p.delivery === undefined) rc.addIssue({ code: 'custom', path: ['delivery'], message: 'delivery needs its details' });
  if (p.order_type === 'delivery' && p.adds_to_order_id !== undefined && p.delivery !== undefined) rc.addIssue({ code: 'custom', path: ['delivery'], message: 'an addition carries no details' });
  if (p.delivery !== undefined && (p.delivery.address_id === undefined) === (p.delivery.address_text === undefined)) {
    rc.addIssue({ code: 'custom', path: ['delivery', 'address_id'], message: 'exactly one of address_id, address_text' });
  }
  // ⚠️ 02b v1.0.38 S6b: a takeaway (no bill yet) stays a device draft — a held round is dine-in or parking only
  // ⚠️ 12 v1.4 (02b row Q-1 (c)): hold and bill_order_id are refused for delivery too
  // ⚠️ 12 v1.6 (QA R3-07, owner D-23 2026-12-21, part A): except a NEW pay-first delivery — a prepaid root is sent held
  // (no kitchen) until its bill is paid; a COD root or an addition is still refused
  const payFirstHeld = p.order_type === 'delivery' && p.adds_to_order_id === undefined && p.delivery?.pay_plan === 'prepaid';
  if (p.hold === true && (p.order_type === 'takeaway' || p.order_type === 'delivery') && !payFirstHeld) rc.addIssue({ code: 'custom', path: ['hold'], message: 'dine-in or parking only' });
  if (p.after_karahi === true && p.hold !== true) rc.addIssue({ code: 'custom', path: ['after_karahi'], message: 'with hold only' });
  if (p.bill_order_id !== undefined && (p.order_type === 'takeaway' || p.order_type === 'delivery')) rc.addIssue({ code: 'custom', path: ['bill_order_id'], message: 'dine-in or parking only' });
  // ⚠️ 02b v1.0.42 DN-2 (DN-G2): a FREE table has no bill yet (S6b-5's step 1b never runs for it)
  if (p.open_table !== undefined && p.order_type === 'dine_in' && p.bill_order_id !== undefined) rc.addIssue({ code: 'custom', path: ['open_table'], message: 'no_bill_yet' });
  // §3.2 step 3 (O3, C6): an id repeated inside the payload → 400 at its path, before any read (step order).
  const seen = new Set<string>([p.order_id]);
  for (const { id, path } of payloadIds(p.lines)) {
    if (seen.has(id)) rc.addIssue({ code: 'custom', path, message: 'id repeated in the payload' });
    seen.add(id);
  }
}

// §3.1 / §3.2 step 2: each order type carries only its own fields; dine-in needs both table_id and seating_id.
// Shared with eta-preview's draft (§6.14).
export function checkOrderFields(p: Pick<Payload, 'order_type' | 'table_id' | 'seating_id' | 'open_table' | 'takeaway' | 'parking' | 'pickup_at_ms'>, rc: z.RefinementCtx): void {
  const issue = (path: string, message: string): void => rc.addIssue({ code: 'custom', path: [path], message });
  const dineIn = p.order_type === 'dine_in';
  // ⚠️ 02b v1.0.42 DN-2 §3.2 step 2 (DN-G2): dine-in carries either { table_id, seating_id } or open_table, never both
  if (!dineIn && p.open_table !== undefined) issue('open_table', 'dine_in_only');
  if (dineIn && p.open_table !== undefined) {
    if (p.table_id !== undefined || p.seating_id !== undefined) issue('open_table', 'both_or_neither');
  } else {
    if (dineIn && p.table_id === undefined && p.seating_id === undefined) issue('open_table', 'both_or_neither');
    for (const key of ['table_id', 'seating_id'] as const) {
      if (dineIn && p[key] === undefined) issue(key, 'dine_in needs table_id and seating_id');
      if (!dineIn && p[key] !== undefined) issue(key, 'only on dine_in');
    }
  }
  if (p.order_type !== 'takeaway' && p.takeaway !== undefined) issue('takeaway', 'only on takeaway');
  if (p.order_type === 'parking' && p.parking === undefined) issue('parking', 'parking needs car_number and car_type');
  if (p.order_type !== 'parking' && p.parking !== undefined) issue('parking', 'only on parking');
  // ⚠️ 02b v1.0.25 §3.2 step 2b (m-14): Foundation §6.1 issue shape, message `takeaway_only`
  if (p.order_type !== 'takeaway' && p.pickup_at_ms !== undefined && p.pickup_at_ms !== null) issue('pickup_at_ms', 'takeaway_only');
}

/**
 * ⚠️ 02b v1.0.25 §3.2 step 2b (R4, G-2; run 1 M-3, m-7): a pickup's bounds in the open `day`, both inclusive.
 * earliest = t0 + PICKUP_MIN_LEAD_MS (t0 = now, or the accepted queued_at); latest = 01a v2.11 `businessDayLatestMs`
 * (never re-derived here; an absent snapshot key → BUSINESS_DAY_END_LOCAL_MS_DEFAULT). 0 statements. Shared with
 * eta-preview's `pickup_bounds` (§6.14).
 */
export function pickupBounds(day: BusinessDay, config: BranchConfig, t0: number, utc_offset_ms: number): { earliest_ms: number; latest_ms: number } {
  const end = config.business_day_end_local_ms ?? BUSINESS_DAY_END_LOCAL_MS_DEFAULT;
  return { earliest_ms: t0 + PICKUP_MIN_LEAD_MS, latest_ms: businessDayLatestMs(day.opened_at, config.day_min_gap_hours, end, utc_offset_ms) };
}

/** §3.2 step 2b: refusals in the spec's order, each `422 PICKUP_TIME_INVALID { reason, pickup_at_ms, earliest_ms, latest_ms }`. */
export function checkPickup(pickup_at_ms: number, day: BusinessDay, bounds: { earliest_ms: number; latest_ms: number }): void {
  const refuse = (reason: 'no_time_left' | 'other_day' | 'too_early' | 'after_day_end'): never => {
    throw new DomainError('PICKUP_TIME_INVALID', { reason, pickup_at_ms, ...bounds });
  };
  if (bounds.earliest_ms > bounds.latest_ms) refuse('no_time_left');
  if (pickup_at_ms < day.opened_at) refuse('other_day');
  if (pickup_at_ms < bounds.earliest_ms) refuse('too_early');
  if (pickup_at_ms > bounds.latest_ms) refuse('after_day_end');
}

// Every line id of the payload (lines, linked option children, deal parts and their children), in payload order.
function payloadIds(lines: SubmitInput['lines']): Array<{ id: string; path: Array<string | number> }> {
  const out: Array<{ id: string; path: Array<string | number> }> = [];
  const add = (id: string | undefined, path: Array<string | number>): void => {
    if (id !== undefined) out.push({ id, path: [...path, 'order_item_id'] });
  };
  lines.forEach((line, n) => {
    add(line.order_item_id, ['lines', n]);
    line.options?.forEach((o, k) => add(o.order_item_id, ['lines', n, 'options', k]));
    line.deal_choices?.forEach((c, k) => {
      add(c.order_item_id, ['lines', n, 'deal_choices', k]);
      c.options?.forEach((o, j) => add(o.order_item_id, ['lines', n, 'deal_choices', k, 'options', j]));
    });
  });
  return out;
}

interface SubmitResult {
  order_id: string;
  token: number | null;
  groups: Array<{ group_id: string; promise_ms: number; order_item_ids: string[] }>;
  lines: Array<{ order_item_id: string; eta_ms: number | null; from_stock: boolean; zone_served: boolean }>;
  /** ⚠️ 02b v1.0.25 §3.2 step 11 (03c Q-TK-3): the token slip's outcome; null without `takeaway.print_slip` */
  slip: SubmitSlipResult | null;
  /**
   * ⚠️ 05 v1.0.56 L1 (03a v1.2.15 RT-1; additive): the order's ready time as stored at accept (`orders.ready_at_ms`,
   * the same function as the projection) — the counter's "sent · ready …", the pay panel and the customer display show
   * it; never a later engine estimate. Null with no kitchen line.
   */
  ready_at_ms: number | null;
  /** ⚠️ 02b v1.0.42 DN-2 §3.2 step 11 (DN-G2): dine-in → the seating joined or opened; else null */
  seating_id: string | null;
  /**
   * 20 P-12 (TP-2; additive): Σ line_total_minor of this round's dishes, before discount, service charge and tax, without
   * the delivery charge; a dish that waits for its weight adds nothing. The sender compares it with its cart.
   */
  food_total_minor: number;
}

interface SubmitDeliveryResult {
  token_label: string;
  charge_minor: number;
  promised_at: number;
  address_saved: boolean;
}

type SubmitOutcome = { events: EventDraft[]; result: SubmitResult & { delivery?: SubmitDeliveryResult } };

/**
 * 02q §4.3 X-6 (02b §3.2 steps 2b – 11): what the caller has settled before the round is built. `input` is the payload
 * as the build reads it (the seating filled in, a delivery's charge line and pickup).
 */
export interface RoundInput {
  /** the caller's one clock read, so that its checks and the plan use the same moment */
  time: ReturnType<typeof hubTime>;
  payload: Payload;
  input: SubmitInput;
  delivery: { root: DeliveryRoot | null; charge: SubmitInput['delivery_charge'] };
  /** 02q §5.2: a guest's round. Absent = the staff's */
  guest?: GuestRound;
}

/** 02q §5.2, §3.8, §3.9: who sent it, and per cart line (by the id it is ordered under) what goes with its ItemAdded. */
export interface GuestRound {
  visit_id: string;
  member_id: string;
  lines: ReadonlyMap<string, { wanted_g: number | null; suggested_from: string | null; units: ReadonlyArray<{ member_id: string; units: number }> }>;
}

/** 02q §4.3 X-6: the seat of the round. Dine-in only; the other order types pass `NO_SEAT`. */
export interface RoundSeat {
  /** the caller's table events (TableOpened, TableLocked), appended before OrderPlaced */
  drafts: EventDraft[];
  primary_table_id: string | null;
  seating_id: string | null;
}
const NO_SEAT: RoundSeat = { drafts: [], primary_table_id: null, seating_id: null };

function handle(ctx: CommandCtx, payload: Payload, log: FastifyInstance['log'], deliveryReady: () => boolean): SubmitOutcome {
  const state = ctx.state as EngineState;
  const db = ctx.tx.db;
  // ⚠️ 02b v1.0.42 DN-2 §3.2 step 2 (DN-G2): online only — a queued submit never opens a table (D1-42; 02a P-1b)
  if (payload.open_table !== undefined && ctx.queuedAt !== null) {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'open_table', message: 'not_queueable' }] });
  }
  let payloadInput: SubmitInput = payload;

  // Step 1: an open day (O8).
  const dayStart = openDayStartMs(state);
  const config = branchConfig();
  if (dayStart === null || state.business_day === null || config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { now_ms: now, utc_offset_ms } = hubTime(ctx.clock);

  // ⚠️ 12 v1.4 §3.3 (02b row Q-1 (c), (l)): a delivery — the billing gate and the branch setting first (409
  // DELIVERY_DISABLED); never from a queue (§8 Not sent); a root runs §3.3's checks (area, pay plan, pickup, customer,
  // blacklist / permit, saved address) and gets its charge line; its pickup = deliver_at − travel, checked as 02b R4
  let root: DeliveryRoot | null = null;
  let deliveryCharge: SubmitInput['delivery_charge'];
  if (payload.order_type === 'delivery') {
    const delivery = requireDeliveryOn(config, deliveryReady());
    if (ctx.queuedAt !== null) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'order_type', message: 'not_queueable' }] });
    if (payload.delivery !== undefined) {
      root = deliveryRootChecks(ctx, delivery, payload.delivery);
      if (root.pickup_at_ms !== null) checkPickup(root.pickup_at_ms, state.business_day, pickupBounds(state.business_day, config, now, utc_offset_ms));
      deliveryCharge = chargeLineInput(ctx, delivery, root.area.area_id);
      payloadInput = { ...payloadInput, pickup_at_ms: root.pickup_at_ms, delivery_charge: deliveryCharge };
    }
  }

  // ⚠️ Step 2b (02b v1.0.25, R4, G-2; M-3, m-7): a takeaway's pickup within the open day; a queued submit is checked
  // against its accepted queued_at (TK-Q3), so an elapsed pickup replayed later is kept as given. 0 statements.
  if (payload.order_type === 'takeaway' && payload.pickup_at_ms !== undefined && payload.pickup_at_ms !== null) {
    const day = state.business_day;
    checkPickup(payload.pickup_at_ms, day, pickupBounds(day, config, ctx.queuedAt ?? now, utc_offset_ms));
  }

  // ⚠️ Step 1b (02b v1.0.39 S6b-5, 05 v1.0.54 R5-1): the bill the tablet saw must still be open — before the seating
  // and the lock, so a round sent (or queued) after Paid reads "This bill was paid", never a cleaning / seating refusal (1)
  if (payload.bill_order_id !== undefined) requireSeenBillOpen(db, payload.bill_order_id);

  // Step 2: dine-in seating (T18) and the lock (02a requireLock; AD-1: a queued call never takes or moves a lock).
  let seat = NO_SEAT;
  if (payload.order_type === 'dine_in' && payload.open_table !== undefined) {
    // ⚠️ 02b v1.0.42 DN-2 step 2 (e): a held round needs an open bill, and a FREE table has none (S6b-1)
    if (payload.hold === true) throw new DomainError('BILL_NOT_OPEN', { bill_id: null, state: 'none' });
    const actor = ctx.actor.staffId;
    if (actor === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-order', grant: 'not_granted' });
    const { table_id } = payload.open_table;
    // (a) scope: take-order must cover the table's floor (branch, or my_floors with it), as OpenTable on a FREE table
    if (ctx.permission?.grant === 'allowed' && ctx.permission.scope === 'my_floors' && !staffCoversTableFloor(ctx, actor, table_id)) {
      throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', table_ids: [table_id] });
    }
    // (b) – (d): 02a opens the seating in this batch; no requireLock (the lock is in its drafts)
    const opened = openSeatingForSubmit(ctx, { table_id, party_size: payload.open_table.party_size, staff_id: actor, guest_visit: payload.open_table.guest_visit });
    seat = opened;
    const { open_table, ...rest } = payload;
    void open_table; // the event carries the opened table_id + seating_id, never the open_table input
    payloadInput = { ...rest, table_id, seating_id: opened.seating_id };
  } else if (payload.order_type === 'dine_in') {
    const ref = { table_id: payload.table_id!, seating_id: payload.seating_id! };
    const seating = seatingOf(db, ref.table_id);
    if (seating === null || seating.seating_id !== ref.seating_id) throw new DomainError('TABLE_SEATING_CHANGED', ref);
    // ⚠️ Changed by 05 (row T-3 (3), H2-13), 02a v1.1.9 §4.2: a live submit passes a NEEDS_CLEANING seating (S-9 (b);
    // OrderPlaced re-occupies it); requireLock applies the live-only rule, so a queued replay keeps TABLE_NEEDS_CLEANING.
    seat = { drafts: requireLock(ctx.tx, ref, ctx, { allowBillClosed: true }), primary_table_id: seating.primary_table_id, seating_id: seating.seating_id };
  }

  return submitRound(ctx, { time: { now_ms: now, utc_offset_ms }, payload, input: payloadInput, delivery: { root, charge: deliveryCharge } }, seat, log);
}

/**
 * 02q §4.3 X-6: the core of SubmitOrder (02b §3.2 from the addition's target to step 11), used by the staff command and
 * by a guest's round. The caller has checked the open day, the seat and who may order; nothing here asks for a lock.
 */
export function submitRound(ctx: CommandCtx, round: RoundInput, seat: RoundSeat, log: FastifyInstance['log']): SubmitOutcome {
  const { payload, input: payloadInput } = round;
  const { root, charge: deliveryCharge } = round.delivery;
  const { drafts: lockDrafts, primary_table_id, seating_id } = seat;
  const state = ctx.state as EngineState;
  const db = ctx.tx.db;
  const dayStart = openDayStartMs(state);
  const config = branchConfig();
  if (dayStart === null || state.business_day === null || config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const business_date = state.business_day.business_date;
  const { now_ms: now, utc_offset_ms } = round.time;

  // ⚠️ Changed by 05 (row Q-6): a takeaway addition names an order of this business date, takeaway, not cancelled; the
  // same statement reads its token, which the addition keeps (step 9). No lock (takeaway has none). Owner ruling R-34
  // (02b v1.0.17 §3.1): the addition carries only its own payload's customer fields; nothing is copied from the root.
  const addsTo =
    payload.adds_to_order_id === undefined
      ? null
      : payload.order_type === 'delivery'
        ? deliveryAdditionTarget(ctx, payload.adds_to_order_id, business_date) // ⚠️ 12 v1.4 §3.3 Additions (2)
        : additionTarget(db, payload.adds_to_order_id, business_date);

  // 02b v1.0.20 §3.2 step 4a (STAB-5): a slot-station piece line of quantity n becomes n one-unit parts (pure, before
  // the build); the day sale unit comes from the engine state, so no statement.
  const itemsById = new Map(config.items.map((i) => [i.item_id, i]));
  const dayUnits = stockUnitsOf(config);
  const input: SubmitInput = expandParts(config, payloadInput, {
    primary_table_id,
    draws: (item_id) => dayDraws(state, itemsById.get(item_id)!, dayUnits),
  });

  // Step 3: ids already used (orders ∪ order_lines, or live in EngineState); ⚠️ 02b v1.0.20: the parts' ids too.
  requireIdsFree(ctx, state, input);

  // §3.3 follow_up (dine-in): an order of the current seating has a served food line.
  // ⚠️ 02b v1.0.42 DN-2 step 2 (d): a just-opened seating's first round is no follow-up; its statement is skipped
  const follow_up = payload.order_type === 'dine_in' && payload.open_table === undefined && seatingHasServedFood(db, seating_id!);

  // Step 4 (and 6, 7): lines from config. AD-21: isAvailable is the manual Off only; sold out is step 8's.
  const configStockUnits = stockUnitsOf(config);
  const built = buildSubmit(config, input, submitBuildCtx(db, state, config, input, { now, utc_offset_ms }, primary_table_id, follow_up));

  // Step 5 (O5, §3.10, AD-8): the candidates the zone count covers are zone-served, the rest stay kitchen lines.
  const zone = zoneServe(db, primary_table_id, built.itemAdded, built.zoneCandidates);
  const itemAdded = withGuest(round.guest, built.itemAdded).map((a) => (zone.served.has(a.order_item_id) ? { ...a, served_from_zone_id: zone.zone_id } : a));
  const proposed = { ...built.proposed, lines: built.proposed.lines.filter((l) => !zone.served.has(l.order_item_id)) };
  const kitchenAdded = itemAdded.filter((a) => !zone.served.has(a.order_item_id));
  const zoneAdded = itemAdded.filter((a) => zone.served.has(a.order_item_id));

  // ⚠️ 02b v1.0.38 S6b: a held round joins an OPEN bill only — never a paid / closed one, never a second bill (1)
  // ⚠️ 12 v1.6 (R3-07, owner D-23): a held pay-first delivery opens its own bill with this order (S6b-1 does not apply)
  if (payload.hold === true && payload.order_type !== 'delivery') requireOpenBillForHold(db, payload.order_type === 'dine_in' ? seating_id! : null, payload.order_type === 'parking' ? `${proposed.order.table_key}:${business_date}` : null);

  // Step 8: engine checks, in memory.
  checkOrderable(state, proposed);
  const reserved = reserveStock(state, proposed, dayStart, config.stock_items, configStockUnits);
  if (reserved.refused.length > 0) throw soldOut(state, config, proposed.lines, reserved, dayStart, configStockUnits);
  const plan = planOrder(state, proposed, now, reserved.from_stock);

  // Step 9: token (O12), takeaway only. ⚠️ Changed by 05 (row Q-6): nextToken only for a root order; an addition keeps
  // the token of the order it adds to (§3.11).
  // ⚠️ 12 v1.4 (02b row Q-1 (b)): a delivery root takes the next delivery token (D12), counted apart from takeaway
  const tokened = payload.order_type === 'takeaway' || payload.order_type === 'delivery';
  const token = !tokened ? null : addsTo !== null ? addsTo.token : nextToken(ctx, business_date, state.business_day.opened_at, payload.order_type);

  // §3.14 scope (v1.0.5 AD-36): dine-in is 02a's rule, decided by requireLock at step 2 (holder, or take-order-anywhere
  // covering the floor); no extra take-order `my_floors` check. Takeaway / parking: none.

  // Step 10: the batch, in 03a :615 order.
  const envelope = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const onOrder = (event_type: string, body: object): EventDraft => ({
    stream_type: 'order',
    stream_id: payload.order_id,
    event_type,
    schema_version: 1,
    payload: body as Record<string, unknown>,
    ...envelope,
  });
  // O17: contact only in OrderContactSet; OrderPlaced carries has_phone.
  // ⚠️ 12 v1.4 (02b row Q-1 (d)): a delivery's contact from `delivery.phone` / `customer_name`
  // ⚠️ 12 v1.6 §8 (QA bug 14, owner 2026-12-20): a delivery root with no typed name carries the known customer's saved
  // name (`root.known`, already read — 0 statements), so the board, the drawer and the bill name a repeat caller
  const customer_name = payload.takeaway?.customer_name ?? payload.delivery?.customer_name ?? root?.known?.name ?? null;
  const phone = payload.takeaway?.phone ?? payload.parking?.phone ?? payload.delivery?.phone ?? null;
  const knobs = new Map(proposed.lines.map((l) => [l.order_item_id, l]));
  const placed: OrderPlacedPayload = {
    order_id: payload.order_id,
    ...proposed.order,
    order_item_ids: proposed.lines.map((l) => l.order_item_id),
    groups: plan.groups,
    // AD-17: planOrder's route fields verbatim, with the line's 01a A-11 knobs.
    lines: plan.lines.map((p) => {
      const { weight_pct, max_early_ms, max_late_ms, max_carry_ms } = knobs.get(p.order_item_id)!;
      const { order_item_id, station_id, alternates, point_id, carry_ms, from_stock } = p;
      return { order_item_id, station_id, alternates, point_id, carry_ms, from_stock, weight_pct, max_early_ms, max_late_ms, max_carry_ms };
    }),
    business_date,
    ...(token === null ? {} : { token }),
    ...(payload.parking === undefined ? {} : { car_number: payload.parking.car_number, car_type: payload.parking.car_type }),
    ...(payload.order_note === undefined ? {} : { order_note: payload.order_note }),
    // ⚠️ Changed by 05 (row S-1), 03a v1.2.6 §4.2: the order a takeaway addition adds to.
    ...(addsTo === null ? {} : { adds_to_order_id: payload.adds_to_order_id }),
    sent_after_reconnect: ctx.queuedAt !== null,
    has_phone: phone !== null,
    has_food: itemAdded.some(isFoodLine),
    ...(round.guest === undefined ? {} : { guest: { visit_id: round.guest.visit_id, member_id: round.guest.member_id } }),
  };
  const zoneIds = zoneAdded.map((a) => a.order_item_id);
  // ⚠️ 12 v1.4 §3.3: the customer read once (`known`, from the root's checks) and passed on
  const link = phone === null ? null : linkCustomerAtSubmit(ctx, { order_id: payload.order_id, phone, customer_name, ...(root === null ? {} : { known: root.known }) });
  const linked = link === null ? [] : link.drafts;
  const charge = deliveryCharge === undefined ? undefined : itemAdded.find((a) => a.order_item_id === deliveryCharge.order_item_id);
  const promised_at = root === null ? null : Math.max(now, ...plan.groups.map((g) => g.promise_ms)) + root.area.travel_ms;
  const delivered =
    root === null || link === null || charge === undefined || promised_at === null
      ? null
      : deliveryDrafts(ctx, { root, order_id: payload.order_id, customer_id: link.customer_id, charge_line_id: charge.order_item_id, charge_minor: charge.line_total_minor ?? 0, promised_at, business_date, due_minor: submitCashDue(config, business_date, itemAdded) });
  const events: EventDraft[] = [
    ...lockDrafts,
    onOrder('OrderPlaced', placed),
    // ⚠️ 02b v1.0.38 S6b / 03a v1.2.14: OrderHeld before its ItemAdded, so the engine never plans the round
    ...(payload.hold === true ? [onOrder('OrderHeld', { order_id: payload.order_id, ...(payload.after_karahi === true ? { after: 'karahi' } : {}) })] : []),
    ...kitchenAdded.map((a) => onOrder('ItemAdded', a)),
    ...zoneAdded.map((a) => onOrder('ItemAdded', a)),
    ...reserved.drafts.map((d) => ({ ...d, payload: d.payload as Record<string, unknown>, ...envelope })),
    // O5 / 03a Q-6: served in the submit batch; never printed, never food (no OrderFoodServed).
    ...(zoneIds.length === 0 ? [] : [onOrder('ItemServed', { order_item_ids: zoneIds, source: 'zone' })]),
    ...(customer_name === null && phone === null ? [] : [onOrder('OrderContactSet', { order_id: payload.order_id, customer_name, phone })]),
    // ⚠️ Changed by 13 v1.0 (02b v1.0.68 row Q-2; 13 §3.4): find-or-create the customer and link the order, right after
    // OrderContactSet, when the order has a phone (+1 read; 2 – 4 events). Silent; never refuses the order.
    ...linked,
    // ⚠️ 12 v1.4 §3.3 "events": 13's address save, DeliveryDetailsSet, BlacklistedCodUsed (a delivery root only)
    ...(delivered === null ? [] : delivered.drafts),
    // §3.10 Alerts: zone_stock_low / zone_stock_out for the counts this batch lowers, last.
    ...(zone.changes.length === 0 ? [] : zoneAlertDrafts(ctx, zone.changes)),
  ];

  // §7 logs: ids, type, counts and queued only; never names, phones or totals.
  ctx.tx.onCommit(() => {
    // line_count counts every ItemAdded (option children and deal parts included).
    log.info({ order_id: payload.order_id, command_type: round.guest === undefined ? 'SubmitOrder' : 'GuestSend', order_type: payload.order_type, line_count: itemAdded.length, queued: ctx.queuedAt !== null }, 'order submitted');
  });

  // ⚠️ Step 10a (02b v1.0.25, M-1 (c); 03c v1.0.16 Q-TK-2; owner ruling R6: a slip only for pay-later takeaway): with
  // `takeaway.print_slip`, append the batch here, then call 03c's hook in the same transaction (it never throws; the job
  // commits and rolls back with the order, D32 covers retransmits). +≤ 3 statements (root) / +≤ 4 (addition); 0 without.
  let slip: SubmitSlipResult | null = null;
  let returned = events;
  if (payload.order_type === 'takeaway' && payload.takeaway?.print_slip === true) {
    const appended = ctx.tx.append(events);
    const orderPlaced = appended.find((e) => e.event_type === 'OrderPlaced')!;
    slip = queueTakeawaySlipOnSubmit(
      ctx.tx,
      {
        order_id: payload.order_id,
        adds_to_order_id: addsTo === null ? null : payload.adds_to_order_id!,
        token: token!,
        business_date,
        placed_at: orderPlaced.recorded_at,
        pickup_at_ms: proposed.order.pickup_at_ms,
        groups: plan.groups.map((g) => ({ target_land_ms: g.target_land_ms, promise_ms: g.promise_ms })),
        // ⚠️ 03c v1.0.35 PQ24-14: the new order's planned lines (not yet in the engine) and the engine for the earlier ones
        lines: proposed.lines.map((l) => ({ order_item_id: l.order_item_id, station_id: l.station_id })),
        state,
        device_id: ctx.actor.deviceId,
        queued_at: ctx.queuedAt,
        now,
      },
      { config: ctx.config, log },
    );
    returned = [];
  }

  // ⚠️ 12 v1.4 §3.3 "append": the delivery's texts (hub state), after the batch is built
  if (root !== null && delivered !== null) writeDeliveryTexts(ctx, root, payload.order_id, delivered.texts);

  // Step 11: promise_ms only, never target_land_ms (03a #9).
  const eta = new Map(plan.lines.map((l) => [l.order_item_id, l.eta_ms]));
  return {
    events: returned,
    result: {
      order_id: payload.order_id,
      token,
      groups: plan.groups.map((g) => ({ group_id: g.group_id, promise_ms: g.promise_ms, order_item_ids: g.order_item_ids })),
      lines: itemAdded.map((a) => ({
        order_item_id: a.order_item_id,
        eta_ms: eta.get(a.order_item_id) ?? null,
        from_stock: reserved.from_stock[a.order_item_id] === true,
        zone_served: zone.served.has(a.order_item_id),
      })),
      slip,
      // ⚠️ 02b v1.0.42 DN-2 step 11: the seating the order joined or opened (dine-in), else null (additive)
      seating_id,
      food_total_minor: itemAdded.reduce((sum, a) => sum + (a.order_item_id === charge?.order_item_id ? 0 : (a.line_total_minor ?? 0)), 0),
      ...(delivered === null || charge === undefined || promised_at === null
        ? {}
        : { delivery: { token_label: `D${token!}`, charge_minor: charge.line_total_minor ?? 0, promised_at, address_saved: delivered.address_saved } }),
      ready_at_ms: readyAtAccept({ order_type: payload.order_type, groups: plan.groups, pickup_at_ms: proposed.order.pickup_at_ms, ...(addsTo === null ? {} : { adds_to_order_id: payload.adds_to_order_id! }) }, now),
    },
  };
}

export type ConfigStockUnits = Record<string, BranchConfig['stock_items'][number]['stock_unit']>;

export function stockUnitsOf(config: BranchConfig): ConfigStockUnits {
  return Object.fromEntries(config.stock_items.map((s) => [s.stock_item_id, s.stock_unit]));
}

// §3.2 step 4 (AD-8, AD-12, AD-21): buildSubmit's ctx. 1 statement (item_availability over the items the lines reach);
// isAvailable is the manual Off only (sold out is step 8's); draws are the day-frozen ones. Shared with eta-preview.
export function submitBuildCtx(
  db: Database.Database,
  state: EngineState,
  config: BranchConfig,
  input: Pick<SubmitInput, 'lines'>,
  time: { now: number; utc_offset_ms: number },
  primary_table_id: string | null,
  follow_up: boolean,
): BuildSubmitCtx {
  const availability = itemAvailability(db, reachedItemIds(config, input));
  const configStockUnits = stockUnitsOf(config);
  const itemsById = new Map(config.items.map((i) => [i.item_id, i]));
  return {
    now: time.now,
    utc_offset_ms: time.utc_offset_ms,
    isAvailable: (item_id) => availability.get(item_id) !== false,
    draws: (item_id) => dayDraws(state, itemsById.get(item_id)!, configStockUnits),
    primary_table_id,
    follow_up,
  };
}

export interface ZoneServe {
  zone_id: string | null;
  served: Set<string>;
  changes: Array<{ zone_id: string; item_id: string; before: number; after: number }>;
}

// §3.2 step 5 (O5, §3.10): a candidate (from_zone, line_kind 'item', no options, dine-in, the primary table's zone lists
// the item: buildSubmit's zoneCandidates) is zone-served when on_hand − claimed ≥ quantity, claims counted across the
// payload in line order (as reserveStock counts draws); a failing line stays a kitchen line, never a refusal (run 4 M-4).
// 1 statement (the zone counts of the candidates' items), none without a candidate. A zone without a count row holds 0.
export function zoneServe(db: Database.Database, primary_table_id: string | null, itemAdded: readonly ItemAddedPayload[], candidates: readonly string[]): ZoneServe {
  const none: ZoneServe = { zone_id: null, served: new Set(), changes: [] };
  if (candidates.length === 0 || primary_table_id === null) return none;
  const zone_id = zoneOf(primary_table_id).zone_id;
  if (zone_id === null) return none;
  const ids = new Set(candidates);
  const lines = itemAdded.filter((a) => ids.has(a.order_item_id) && a.item_id !== null);
  const itemIds = [...new Set(lines.map((a) => a.item_id!))];
  const rows = db
    .prepare('SELECT item_id, on_hand FROM zone_stock WHERE zone_id = ? AND item_id IN (SELECT value FROM json_each(?))')
    .all(zone_id, JSON.stringify(itemIds)) as Array<{ item_id: string; on_hand: number }>;
  const before = new Map(itemIds.map((id) => [id, rows.find((r) => r.item_id === id)?.on_hand ?? 0]));
  const left = new Map(before);
  const served = new Set<string>();
  for (const a of lines) {
    const have = left.get(a.item_id!)!;
    // A weighed line (quantity null) has no count to take: it stays a kitchen line.
    if (a.quantity === null || have < a.quantity) continue;
    left.set(a.item_id!, have - a.quantity);
    served.add(a.order_item_id);
  }
  const changes = itemIds
    .filter((id) => left.get(id) !== before.get(id))
    .map((item_id) => ({ zone_id, item_id, before: before.get(item_id)!, after: left.get(item_id)! }));
  return { zone_id, served, changes };
}

// §3.2 step 3 (O3): 1 statement over orders ∪ order_lines; then EngineState. The order id is reported first, then the
// first line id in payload order.
function requireIdsFree(ctx: CommandCtx, state: EngineState, payload: Pick<SubmitInput, 'order_id' | 'lines'>): void {
  const ids = payloadIds(payload.lines).map((x) => x.id);
  const rows = ctx.tx.db
    .prepare(
      `SELECT 'order' AS kind, order_id AS id FROM orders WHERE order_id = ?
       UNION ALL
       SELECT 'line' AS kind, order_item_id AS id FROM order_lines WHERE order_item_id IN (SELECT value FROM json_each(?))`,
    )
    .all(payload.order_id, JSON.stringify(ids)) as Array<{ kind: 'order' | 'line'; id: string }>;
  if (rows.some((r) => r.kind === 'order') || state.orders[payload.order_id] !== undefined) {
    throw new DomainError('ORDER_ITEM_ID_IN_USE', { order_id: payload.order_id });
  }
  const used = new Set(rows.map((r) => r.id));
  const taken = ids.find((id) => used.has(id) || state.lines[id] !== undefined);
  if (taken !== undefined) throw new DomainError('ORDER_ITEM_ID_IN_USE', { order_item_id: taken });
}

// §3.2 step 4: the item ids whose manual Off buildSubmit can read: the payload's items and deal choices, and the
// linked items of every option of their modifier groups (chosen options and required-group satisfiability).
function reachedItemIds(config: BranchConfig, payload: Pick<SubmitInput, 'lines'>): string[] {
  const ids = new Set<string>();
  for (const line of payload.lines) {
    if (line.item_id !== undefined) ids.add(line.item_id);
    for (const c of line.deal_choices ?? []) ids.add(c.item_id);
  }
  const groups = new Map(config.modifier_groups.map((g) => [g.modifier_group_id, g]));
  for (const item of config.items) {
    if (!ids.has(item.item_id)) continue;
    for (const id of item.modifier_group_ids) {
      for (const o of groups.get(id)?.options ?? []) if (o.linked_item_id !== null) ids.add(o.linked_item_id);
    }
  }
  return [...ids];
}

// §3.3: 02a's current seating_orders (P-1c) joined to 02b's own order_lines; 1 statement.
// ⚠️ 02b v1.0.60 DN-B79 (02a v1.1.31 DN-96 (5), QA23-9): a line closed by a return (`served_refunded`) never counts as served
export function seatingHasServedFood(db: Database.Database, seating_id: string): boolean {
  const row = db
    .prepare(
      `SELECT EXISTS (
         SELECT 1 FROM seating_orders so JOIN order_lines ol ON ol.order_id = so.order_id
          WHERE so.seating_id = ? AND ol.is_food = 1 AND ol.served_at IS NOT NULL AND ol.served_refunded = 0
       ) AS served`,
    )
    .get(seating_id) as { served: number };
  return row.served === 1;
}

// ⚠️ Changed by 05 (row Q-6), 02b v1.0.16 §3.2 step 2: 1 statement (in place of the token statement, step 9). Unknown →
// 404 ORDER_NOT_FOUND; another type, another business date or a cancelled order → 422 CONFIG_REFERENCE_INVALID.
// 21 R-20: a token lives as long as one of its rounds, also when the dishes of its first one went elsewhere (`lives`; a
// first round that was cancelled refuses as before).
const ADDITION_TARGET = `SELECT o.order_type, o.business_date, o.cancelled_at, o.token,
    (o.moved_to_order_id IS NOT NULL AND EXISTS (SELECT 1 FROM orders a WHERE a.bill_key = o.bill_key AND a.cancelled_at IS NULL)) AS lives
  FROM orders o WHERE o.order_id = ?`;
function additionTarget(db: Database.Database, order_id: string, business_date: string): { token: number | null } {
  const row = db.prepare(ADDITION_TARGET).get(order_id) as { order_type: string; business_date: string; cancelled_at: number | null; token: number | null; lives: number } | undefined;
  if (row === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  const moved = row.cancelled_at !== null && row.lives === 0 ? orderMoved(db, order_id) : null;
  if (moved !== null) throw moved; // 21 §4 "Late news": its dishes stand elsewhere now
  if (row.order_type !== 'takeaway' || row.business_date !== business_date || (row.cancelled_at !== null && row.lives === 0)) {
    throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'adds_to_order_id' });
  }
  return { token: row.token };
}

// §3.2 step 9 (O12), §3.11: 1 + MAX(token) over the orders of the business day. ⚠️ Changed by 02b v1.0.58 O12-QA22
// (QA22-7): only orders placed since this business day opened count, so a second business day on the same date starts
// at Token 1, and a day across midnight (one business_date) never restarts.
// ⚠️ Changed by 12 v1.3 (02b v1.0.69 row Q-1 (b), D6-M2): tokens are counted per type — delivery D12 apart from
// takeaway #12 — two statements of the same shape (indexes orders_token_delivery / orders_token_other), one chosen.
// ⚠️ Changed by 12 v1.6 (QA, owner 2026-12-21 ruling R-8, R3-15): the delivery count skips every D-number still held by
// an open key (not settled / cancelled) whose root was placed before this business day opened (carried over), so one
// number is one open delivery on every screen and slip: D1 and D5 carried → D2, D3, D4, D6, … A closed carried key frees
// its number. Still one statement (a recursive CTE stepping past the held numbers), inside the write.
const NEXT_TOKEN_DELIVERY = `WITH RECURSIVE
  held(t) AS (SELECT o.token FROM delivery_keys k JOIN orders o ON o.order_id = k.root_order_id
              WHERE k.state NOT IN ('settled','cancelled') AND o.placed_at < @opened_at AND o.token IS NOT NULL),
  next(n) AS (SELECT COALESCE(MAX(token), 0) + 1 FROM orders WHERE business_date = @business_date AND placed_at >= @opened_at AND order_type = 'delivery'
              UNION ALL SELECT n + 1 FROM next WHERE n IN (SELECT t FROM held))
  SELECT MAX(n) AS token FROM next`;
const NEXT_TOKEN_OTHER = "SELECT COALESCE(MAX(token), 0) + 1 AS token FROM orders WHERE business_date = @business_date AND placed_at >= @opened_at AND order_type <> 'delivery'";
export function nextToken(ctx: Pick<CommandCtx, 'tx'>, business_date: string, opened_at: number, order_type: string = 'takeaway'): number {
  const row = ctx.tx.db.prepare(order_type === 'delivery' ? NEXT_TOKEN_DELIVERY : NEXT_TOKEN_OTHER).get({ business_date, opened_at }) as { token: number };
  return row.token;
}

// §3.2 step 8 (O15, N-7): the first refused line → ITEM_SOLD_OUT.
function soldOut(
  state: EngineState,
  config: BranchConfig,
  lines: ReturnType<typeof buildSubmit>['proposed']['lines'],
  reserved: ReturnType<typeof reserveStock>,
  dayStart: number,
  configStockUnits: ConfigStockUnits,
): DomainError {
  return new DomainError('ITEM_SOLD_OUT', soldOutDetails(state, config, lines, reserved, dayStart, configStockUnits, reserved.refused[0]!));
}

// §3.2 step 8 (O15, N-7): a refused line's available = min over its draws of the sale units left after the draws of
// earlier lines of this payload (as reserveStock counts them). Shared with eta-preview (a refusal per line).
export function soldOutDetails(
  state: EngineState,
  config: BranchConfig,
  lines: ReturnType<typeof buildSubmit>['proposed']['lines'],
  reserved: ReturnType<typeof reserveStock>,
  dayStart: number,
  configStockUnits: ConfigStockUnits,
  refusedId: string,
): { item_id: string | null; available: number } {
  const index = lines.findIndex((l) => l.order_item_id === refusedId);
  const line = lines[index]!;
  // ⚠️ 02b v1.0.20 (STAB-5): a part's own siblings (same part_of) are not "earlier lines": the available reported is the
  // cart line's, before any of its parts claimed ("4 ordered, 3 left" → available 3, not 0).
  const root = line.part_of;
  const earlier = new Set(lines.slice(0, index).filter((l) => root === undefined || l.part_of !== root).map((l) => l.order_item_id));
  const item = config.items.find((i) => i.item_id === line.item_id)!;
  const perUnit = new Map(dayDraws(state, item, configStockUnits).stock_draws.map((d) => [d.stock_item_id, d.quantity_per_sale_unit]));
  const available = Math.min(
    ...line.stock_draws.map((d) => {
      const stockItem = config.stock_items.find((s) => s.stock_item_id === d.stock_item_id);
      const free = stockItem === undefined ? 0 : availableStock(state, d.stock_item_id, dayStart, stockItem);
      const claimed = reserved.drafts
        .filter((r) => r.payload.stock_item_id === d.stock_item_id && earlier.has(r.payload.order_item_id))
        .reduce((sum, r) => sum + r.payload.quantity, 0);
      return saleUnitsAvailable(Math.max(0, free - claimed), perUnit.get(d.stock_item_id) ?? d.quantity);
    }),
  );
  return { item_id: line.item_id, available };
}

/** 02q §3.8: the units of a split line are dealt to its parts in the order they were added; on a deal, to the header only. */
function withGuest(guest: GuestRound | undefined, items: readonly ItemAddedPayload[]): readonly ItemAddedPayload[] {
  if (guest === undefined) return items;
  const left = new Map([...guest.lines].map(([id, l]) => [id, l.units.map((u) => ({ ...u }))]));
  return items.map((a) => {
    const id = a.part_of ?? a.order_item_id;
    const line = guest.lines.get(id);
    if (line === undefined) return a;
    const guest_units: Array<{ member_id: string; units: number }> = [];
    for (let n = a.quantity ?? 1; n > 0; ) {
      const first = left.get(id)![0];
      if (first === undefined) break;
      const take = Math.min(n, first.units);
      guest_units.push({ member_id: first.member_id, units: take });
      n -= take;
      first.units -= take;
      if (first.units === 0) left.get(id)!.shift();
    }
    return { ...a, ...(line.wanted_g === null ? {} : { wanted_g: line.wanted_g }), ...(line.suggested_from === null ? {} : { suggested_from: line.suggested_from }), guest_units };
  });
}

export function registerSubmitOrder(app: FastifyInstance, deps?: Pick<HubDeps, 'deliveryBillingReady'>): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'SubmitOrder',
      payloadSchema: Payload,
      sessionKind: 'device',
      permission: 'take-order',
      queueable: true, // §3.12
      // ⚠️ 12 v1.4 §6.1 #1 (02b row Q-1 (d)): a delivery's free text never reaches payload_hash
      hashOmit: ['delivery.customer_name', 'delivery.address_text', 'delivery.landmark', 'delivery.note'],
      // ⚠️ 12 v1.4 build gate: read at each call (default off until 12 task 10)
      handle: (ctx, payload) => handle(ctx, payload, app.log, () => deps?.deliveryBillingReady?.() ?? true /* ⚠️ 12 v1.6 task 10: the gate is flipped — absent = on */),
    }),
  );
}

/**
 * ⚠️ 02b v1.0.38 S6b (lead 2026-12-01, QA4 R4-4): a held round needs the table's / car's OPEN bill — a live order of the
 * seating (dine-in) or of the parking key not yet billed. None, and the target has billed orders → 409 BILL_NOT_OPEN
 * `{ bill_id: null, state: 'closed' }` (the bill was paid: never a round on a paid bill, never a second open bill); none
 * at all → `{ state: 'none' }` (no bill yet: the round stays a device draft). 1 statement.
 */
/** ⚠️ 02b v1.0.39 S6b-5 (05 v1.0.54 R5-1): the order of the bill the tablet saw is not billed — else 409 closed. 1 statement. */
function requireSeenBillOpen(db: Database.Database, order_id: string): void {
  const billed = db.prepare('SELECT billed_at FROM orders WHERE order_id = ?').pluck().get(order_id) as number | null | undefined;
  if (billed !== undefined && billed !== null) throw new DomainError('BILL_NOT_OPEN', { bill_id: null, state: 'closed' });
}

function requireOpenBillForHold(db: Database.Database, seating_id: string | null, bill_key: string | null): void {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN o.billed_at IS NULL THEN 1 ELSE 0 END), 0) AS open_n, COUNT(*) AS all_n FROM orders o
       WHERE o.cancelled_at IS NULL AND ((@seating_id IS NOT NULL AND o.order_id IN (SELECT order_id FROM seating_orders WHERE seating_id = @seating_id))
          OR (@bill_key IS NOT NULL AND o.bill_key = @bill_key))`,
    )
    .get({ seating_id, bill_key }) as { open_n: number; all_n: number };
  if (r.open_n > 0) return;
  throw new DomainError('BILL_NOT_OPEN', { bill_id: null, state: r.all_n > 0 ? 'closed' : 'none' });
}

/** 12 DR-3 (02q QA P1-18): the key's cash due at submit, with its tax and rounding, as its bill will ask (0 statements). */
function submitCashDue(config: BranchConfig, business_date: string, items: readonly ItemAddedPayload[]): number {
  const lines = items.filter((a) => a.line_kind !== 'deal_part').map((a) => ({ amount_minor: a.line_total_minor ?? 0, tax_class_id: a.tax_class_id ?? null }));
  return newOrderCashDue(config, business_date, lines)?.due_minor ?? lines.reduce((sum, l) => sum + l.amount_minor, 0);
}
