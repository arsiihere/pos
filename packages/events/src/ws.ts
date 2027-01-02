import { SCREEN_KEYS } from '@pos/domain';
import { z } from 'zod';
import { AlertCloseReasonSchema, AlertsCatchUpPart, AlertsCatchUpRow, AlertViewSchema, RequestDecisionSchema } from './alerts.js';

const Id = z.string().min(1);

// 01d §6 batch 3 (device -> hub): a delivery fact, not a command; `seen` needs MarkAlertsSeen (§6.4).
export const WsReceipt = z.object({
  type: z.literal('receipt'),
  alert_id: Id,
  kind: z.literal('delivered'),
  step: z.number().int().min(0),
});
export type WsReceipt = z.infer<typeof WsReceipt>;

export const WsClientMessage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('auth'),
    device_token: z.string(),
    // 00 v1.6 H-2: without it the socket is in alert mode (H-1).
    session_token: z.string().optional(),
  }),
  z.object({
    type: z.literal('ack'),
    last_seq: z.number().int(),
  }),
  WsReceipt,
]);
export type WsClientMessage = z.infer<typeof WsClientMessage>;

// 01d §6 batch 3: `alerts_open` never carries `card` or `details`, nor the signed-in AD-23 fields `answers`,
// `needs_pin`, `silent`, nor AD-165's `raised_device_id` (strict). The spec example row has no `escalation`, `set` or `for_staff_id`, so they are
// optional here. `outcome` (AD-82) is lock-safe; `seen_by_me` (§8.3) is the bound person's seen, false for a
// device-target row with no person (optional: the spec example row has none). 05b D-4 (N-16): `from_business_day`
// as the `alerts` catch-up rows carry it (BF-4), additive (optional), so an earlier day's row is listed without sound.
export const WsAlertsOpenRow = AlertViewSchema.omit({ card: true, answers: true, needs_pin: true, silent: true, raised_device_id: true })
  .partial({ escalation: true, set: true, for_staff_id: true })
  .extend({ seen_by_me: z.boolean().optional(), from_business_day: AlertsCatchUpRow.shape.from_business_day.optional() })
  .strict();
export type WsAlertsOpenRow = z.infer<typeof WsAlertsOpenRow>;

// 01d §6 batch 3 + BF-5 (plan P-6): the bound-tablet route deadline, null when there is none.
export const WsAlertsOpen = z.object({
  type: z.literal('alerts_open'),
  alerts: z.array(WsAlertsOpenRow),
  binding_route_until: z.number().int().nullable(),
});
export type WsAlertsOpen = z.infer<typeof WsAlertsOpen>;

export const WsAlert = z.object({ type: z.literal('alert'), alert: AlertViewSchema });
export type WsAlert = z.infer<typeof WsAlert>;

export const WsAlertSeen = z.object({ type: z.literal('alert_seen'), alert_id: Id });
export type WsAlertSeen = z.infer<typeof WsAlertSeen>;

// decision / by_name are null for a close that is not an answer (e.g. `expired`).
export const WsAlertClosed = z.object({
  type: z.literal('alert_closed'),
  alert_id: Id,
  reason: AlertCloseReasonSchema,
  decision: RequestDecisionSchema.nullable(),
  by_name: z.string().nullable(),
  // ⚠️ 01d v1.3.8 (owner 2026-11-28 Q10): the close's note (AlertClosed.note, e.g. due_changed), only when it has one
  note: z.string().max(60).optional(),
});
export type WsAlertClosed = z.infer<typeof WsAlertClosed>;

// 01d BF-5 (plan P-6, proposed AD row extending H-2): sent when the binding route deadline changes.
export const WsBindingRoute = z.object({ type: z.literal('binding_route'), until: z.number().int().nullable() });
export type WsBindingRoute = z.infer<typeof WsBindingRoute>;

// ⚠️ 03a v1.2.10 §3.5.7 PR-8 (STAB-7): a priority line's view fields.
const LinePrioritySchema = z.object({ since_ms: z.number().int(), minutes_late: z.number().int().nonnegative() });

// 03a §3.6.3 (v0.2 pre-G2 #12): one station's plan — every unfired line, from `stationPlan(state, station_id, now)`.
// The catch-up part `station_plan` carries the same body per station. mark as in the §3.3 Line; fire_ms narrowed from it
// to a number (task 16b): a line is listed once placed, and a placed line always has a planned fire.
export const StationPlanLine = z.object({
  order_item_id: Id,
  order_id: Id,
  fire_ms: z.number().int(),
  deadline_ms: z.number().int(),
  mark: z.enum(['expedite', 'boost', 'pulled', 'return', 'moved', 'paid']).nullable(), // ⚠️ 03a v1.2.16 EQ1-3: 'paid'
  frozen: z.boolean(),
  // ⚠️ 03b v1.0.13 §3.3 (STAB-6; 03a v1.2.10 To 03b #9): the line's EngineLine.load_id (a stored load's members carry it
  // before the fire; null off a batch station), so the KDS keys Next rows per round. Additive.
  load_id: Id.nullable().optional(),
  // ⚠️ 03a v1.2.10 §3.5.7 PR-8 (STAB-7): on a priority line only (additive): since_ms = priority_at, minutes_late =
  // max(0, ceil((the group's estimate at now − T) / 60 000)).
  priority: LinePrioritySchema.optional(),
  // ⚠️ 03b v1.0.18 §3.3 (owner 2026-11-28, QA BUG-25): the engine-planned ready time (the line's group target); the
  // KDS calls a line late only after it. Additive; absent from an older hub.
  planned_ready_ms: z.number().int().nullable().optional(),
  // ⚠️ 03b v1.0.55 KR4-6: the dish this line waits for — the slowest open dish of its serve group (the latest planned
  // land), when that is another dish; `units` = that dish's open pieces in the group. Additive; absent = it waits for none.
  waits_for: z.object({ name: z.string().min(1), units: z.number().int().min(1).optional() }).optional(),
});
export type StationPlanLine = z.infer<typeof StationPlanLine>;

export const StationPlanBody = z.object({
  station_id: Id,
  as_of_seq: z.number().int(),
  lines: z.array(StationPlanLine),
});
export type StationPlanBody = z.infer<typeof StationPlanBody>;

export const WsStationPlan = StationPlanBody.extend({ type: z.literal('station_plan') });
export type WsStationPlan = z.infer<typeof WsStationPlan>;

// 03b §4.4 LineDetail on the wire (the @pos/domain type, as a schema); §6.16 frames.
const IdentifierSchema = z.discriminatedUnion('kind', [
  // ⚠️ 03b v1.0.27 KQ12-1 (QA12-1 (4)): `cleared` = the order's table was marked clean with this food not served
  z.object({ kind: z.literal('table'), label: z.string(), cleared: z.boolean().optional() }),
  z.object({ kind: z.literal('token'), token: z.number().int(), date: z.string().nullable() }),
  z.object({ kind: z.literal('parking'), car_number: z.string(), car_type: z.enum(['sedan', 'mini', 'large']) }),
  // ⚠️ Changed by 12 v1.3 (row ID-1): a delivery order ("D12")
  z.object({ kind: z.literal('delivery'), token: z.number().int(), date: z.string().nullable() }),
]);
export const LineDetailSchema = z.object({
  order_item_id: Id,
  order_id: Id,
  station_id: Id,
  point_id: Id,
  identifier: IdentifierSchema,
  // ⚠️ 12 v1.4 (02b v1.0.69 row Q-1 (m), D3-m39): + delivery on the wire
  order_type: z.enum(['dine_in', 'takeaway', 'parking', 'delivery']),
  item_name: z.string(),
  units: z.number().int(),
  line_kind: z.enum(['item', 'option_child', 'deal_part']),
  for_parent: z.string().nullable(),
  deal_name: z.string().nullable(),
  options: z.array(z.string()),
  kitchen_note: z.string().nullable(),
  order_note: z.string().nullable(),
  return_of: z
    .object({ order_item_id: Id, mode: z.enum(['fix', 'remake']), item_name: z.string(), identifier: IdentifierSchema })
    .nullable(),
  cook_ms: z.number().int(),
  prep_ms: z.number().int(),
  from_stock: z.boolean(),
  placed_by_name: z.string().nullable(),
  // ⚠️ 03b v1.0.11 §4.4 (STAB-5): the first part of a split line (02b v1.0.20 §3.2 step 4a); additive, optional
  part_of: Id.nullable().optional(),
  // ⚠️ 03b v1.0.54 TR-1 (QA P9-57): the order whose token this is; additive, optional
  root_order_id: Id.nullable().optional(),
  // ⚠️ 03b v1.0.16 §3.10 D7 (run 3 R3-M-1): "Moved from <old point>" on a line a Pass archive moved; additive, optional
  moved_from: z.string().optional(),
  // ⚠️ 03b v1.0.23 KQ1-4 (D1-9): "Weigh first" until weighed; KQ1-3 (D1-3): fired by the bill's Paid. Additive, optional
  weight_pending: z.boolean().optional(),
  // ⚠️ 05 v1.0.94 D7G-1 (additive): the sale unit and weight of a weighed line ("1.25 kg")
  sale_unit: z.enum(['piece', 'g', 'ml']).nullable().optional(),
  quantity: z.number().int().nonnegative().nullable().optional(),
  paid: z.boolean().optional(),
  // 02q §8.2, §3.9: a guest's round and the weight it asked for. Additive, optional
  qr: z.literal(true).optional(),
  wanted_g: z.number().int().min(1).optional(),
  // ⚠️ 23 v0.2 E-11a: the dish's own late times, worked out by the hub; absent = all as usual. Additive, optional
  late: z
    .object({
      orange_pct: z.number(),
      orange_min: z.number(),
      alert_pct: z.union([z.number(), z.literal('off')]),
      alert_min: z.number(),
      press_start_min: z.union([z.number(), z.literal('off')]),
      stands_min: z.union([z.number(), z.literal('off')]),
    })
    .optional(),
  // 24 §2: given out and taken back ("Taken back 8:14, Ali"). Additive, optional
  taken_back: z.object({ at: z.number().int(), by_name: z.string().nullable(), started_at: z.number().int().nullable() }).optional(),
});

// ⚠️ 03b v1.0.55 KR4-11: a dish made again after the guest sent it back. `since_ms` = when it was sent back (the guest
// waits from here); `ready_ms` = its own planned ready time (when it was done, once done), null without a plan.
export const MadeAgainSchema = z.object({ since_ms: z.number().int(), ready_ms: z.number().int().nullable() });
export type MadeAgain = z.infer<typeof MadeAgainSchema>;

// 03b §6.16: details for the line ids a commit gained, per station socket set / per point (Pass) socket set.
export const WsKdsLines = z.object({ type: z.literal('kds_lines'), station_id: Id, lines: z.array(LineDetailSchema) });
export type WsKdsLines = z.infer<typeof WsKdsLines>;
// ⚠️ Changed by v1.0.8 (owner 2026-11-13, Q-46): a Pass line also carries its serve group and serve mode (engine line), so the Pass
// computes Ready / HOLD itself; `kds_lines` is unchanged.
// ⚠️ 03b v1.0.16 §6.15, §6.16 (run 3 R3-B-1, R3-M-5): the order metadata of a Pass card, in point_view and, for an
// order a commit changed, in `point_lines.orders`: the stable pickup time and boost state (engine memory), and on a
// pickup card the whole-order readiness and its live station-less lines. The client replaces the order's prior metadata.
export const PointOrderMetaSchema = z.object({
  order_id: Id,
  pickup_at_ms: z.number().int().nullable(),
  boosted: z.boolean(),
  pickup_readiness: z.object({ all_engine_lines_done: z.boolean(), station_less_hold_until: z.number().int().nullable() }).nullable(),
  no_station_lines: z.array(z.object({ order_item_id: Id, item_name: z.string(), units: z.number().int().min(1), /* ⚠️ 05 v1.0.94 D7G-1 */ sale_unit: z.enum(['piece', 'g', 'ml']).nullable().optional(), quantity: z.number().int().nonnegative().nullable().optional() })),
  // ⚠️ 03b v1.0.16 §5, §6.15 (run 3 R3-M-9): the order's R8 epoch (null without one); amber at their sum on hub time
  bag_ready_since: z.number().int().nullable(),
  bag_ready_window_ms: z.number().int().nullable(),
  // ⚠️ 12 v1.6 (QA round 2, bug 40; DR-8, 03b v1.0.50): a delivery order's COD plan (CASH AT DOOR while not paid), so a
  // pay-plan change (prepaid → COD, DR-12) reaches an open Pass live; absent on a non-delivery order / an older hub
  cod: z.boolean().optional(),
});
export type PointOrderMeta = z.infer<typeof PointOrderMetaSchema>;

// ⚠️ 03b v1.0.16 §6.15, §6.16 (run 3 R3-M-3): a Pass card station in the `point_view` shape: the point's active default
// stations and every station a listed line is on (routed ones too).
export const PointStationSchema = z.object({
  station_id: Id,
  name: z.string(),
  lanes: z.object({ lanes_on: z.number().int().min(1).nullable(), lane_count: z.number().int().min(1) }),
  dark: z.boolean(),
  screenless: z.boolean(),
  // ⚠️ 03b v1.0.48 KQ28-1: a "Ready at once" (01a `is_counter`) station — its lines arrive done, no Start / Done; absent = false
  ready_at_once: z.boolean().optional(),
});
export type PointStation = z.infer<typeof PointStationSchema>;

export const WsPointLines = z.object({
  type: z.literal('point_lines'),
  point_id: Id,
  // ⚠️ 03b v1.0.16 §6.16 (run 3 R3-M-3): additive; station upserts the client applies before `lines` (cards only; the
  // takeover frames keep the effective default); absent from an older hub
  stations: z.array(PointStationSchema).optional(),
  lines: z.array(
    LineDetailSchema.extend({
      group_id: Id,
      serve_mode: z.enum(['sync', 'immediate']),
      // ⚠️ 03b v1.0.13 §6.16 (STAB-6, STAB-7): additive; absent from an older hub = null
      load_id: Id.nullable().optional(),
      priority: LinePrioritySchema.nullable().optional(),
      // ⚠️ 03b v1.0.55 KR4-10, KR4-11: when the dish was done (null = not done), and the made-again mark (null = not one);
      // the same two fields on the `point_view` catch-up's lines. Additive; absent from an older hub.
      done_at: z.number().int().nullable().optional(),
      made_again: MadeAgainSchema.nullable().optional(),
      // ⚠️ 03b v1.0.55 KR4-4, KR4-13 (QA KR-1): when the kitchen got the dish (null = not yet). Without it an open Pass never
      // knew it for an order that came live. Additive; absent from an older hub = unknown.
      fired_at: z.number().int().nullable().optional(),
    }),
  ),
  // ⚠️ 03b v1.0.16 §6.16 (R3-M-5): additive; may come with an empty `lines`; absent from an older hub
  orders: z.array(PointOrderMetaSchema).optional(),
});
export type WsPointLines = z.infer<typeof WsPointLines>;

// ⚠️ 03b v1.0.16 §6.16 (run 3 R3-M-1): after a routing-affecting config commit (a D7 Pass archive move), the full §6.15
// point_view body of the socket's point, or null when its point was retired; it replaces the Pass's cards and held
// ids, superseding frames through as_of_seq.
export const WsPointViewRefresh = z.object({
  type: z.literal('point_view_refresh'),
  as_of_seq: z.number().int(),
  view: z.record(z.string(), z.unknown()).nullable(),
});
export type WsPointViewRefresh = z.infer<typeof WsPointViewRefresh>;

// 03b §6.14: the `kds_station` catch-up body; the takeover frame's `view` (§3.6) is the same body.
export const KdsStationBody = z.object({
  station_id: Id,
  day_open: z.boolean(),
  sound_volume: z.number().int().min(0).max(100),
  // ⚠️ Changed by v1.0.6 (owner 2026-11-12, Q-20): output mode both / printer with an active printer (03c stationHasPrinter).
  has_printer: z.boolean(),
  lanes: z.object({ lanes_on: z.number().int().min(1).nullable(), lane_count: z.number().int().min(1) }), // null = custom (§5)
  now: z.array(
    LineDetailSchema.extend({
      stage: z.enum(['added', 'cooking', 'done', 'served', 'removed', 'voided', 'returned']),
      fired_at: z.number().int().nullable(),
      started_at: z.number().int().nullable(),
      mark: z.enum(['expedite', 'boost', 'pulled', 'return', 'moved', 'paid']).nullable(), // ⚠️ 03a v1.2.16 EQ1-3: 'paid'
      // ⚠️ Changed by v1.0.5 (owner 2026-11-12, B2-3): from the engine line (03a v1.2.2); the KDS shows "tap Done" (§3.3).
      done_undone: z.boolean(),
      // ⚠️ 03b v1.0.13 §3.3 (STAB-6, STAB-7): the stationView line's load_id and priority; additive, absent = null
      load_id: Id.nullable().optional(),
      priority: LinePrioritySchema.nullable().optional(),
      // ⚠️ 03b v1.0.18 §3.3 (owner 2026-11-28, QA BUG-25): the stationView line's planned_ready_ms; additive
      planned_ready_ms: z.number().int().nullable().optional(),
    }),
  ),
  details: z.array(LineDetailSchema),
});
export type KdsStationBody = z.infer<typeof KdsStationBody>;
export const WsStationTakeover = z.object({
  type: z.literal('station_takeover'),
  station_id: Id,
  active: z.boolean(),
  view: KdsStationBody.optional(),
});
export type WsStationTakeover = z.infer<typeof WsStationTakeover>;

// 03b §3.10: `archived` = an archived station that still has lines in Now / Next. ⚠️ Changed by v1.0.6 (owner
// 2026-11-12, Q-20): `output` = 03c changed the station's has_printer (03c v1.0.6 §3.8); the KDS shows or hides Reprint.
// `open_lines` only for `archived`, `has_printer` only for `output` (a union on `kind`, nested in WsServerMessage's `type` union).
export const WsStationNotice = z.discriminatedUnion('kind', [
  z.object({ type: z.literal('station_notice'), station_id: Id, kind: z.literal('archived'), open_lines: z.number().int().min(0) }),
  z.object({ type: z.literal('station_notice'), station_id: Id, kind: z.literal('output'), has_printer: z.boolean() }),
]);
export type WsStationNotice = z.infer<typeof WsStationNotice>;

// 03c §3.8: after each ack of a kitchen / reprint job.
export const WsPrintedLines = z.object({ type: z.literal('printed_lines'), station_id: Id, order_item_ids: z.array(Id) });
export type WsPrintedLines = z.infer<typeof WsPrintedLines>;

// ⚠️ 03c v1.0.22 PQ10-2 (05 v1.0.65 QA10-2, QA10-10): after a failed send of a kitchen / reprint job, every line of the
// station's tickets waiting on that printer (03c's one NOT_PRINTED_WHEN rule) — the KDS card and the Pass say
// "Not printed · <printer>" at once; the ack's `printed_lines` turns them back to Printed (live, never a stale tag).
export const WsNotPrintedLines = z.object({ type: z.literal('not_printed_lines'), station_id: Id, order_item_ids: z.array(Id), printer_name: z.string() });
export type WsNotPrintedLines = z.infer<typeof WsNotPrintedLines>;

// ⚠️ 03c v1.0.30 PQ18-15 (QA18-15): a kitchen / reprint job cancelled as empty because its lines were finished on a kitchen
// screen — no paper will ever come; the Pass says "No ticket · done on screen" (never "Not printed · <printer>")
export const WsNoTicketLines = z.object({ type: z.literal('no_ticket_lines'), station_id: Id, order_item_ids: z.array(Id) });
export type WsNoTicketLines = z.infer<typeof WsNoTicketLines>;

// ⚠️ 03c v1.0.22 PQ10-4 (05 v1.0.65 QA10-9, QA10-10): a print job's final state (a slip, a check bill, a receipt, a kitchen ticket) —
// its ack ('printed') or a failed send ('not_printed', 03c's one rule) — to the staff sockets, so the screen that queued
// it ends its "printing" toast / line with the final state, live. Ids and the printer's name only.
// ⚠️ 03c v1.0.23 PQ11-1 (05 v1.0.68 QA11-2, additive): + the job's order (kitchen / reprint; null for a document), so the
// counter that sent a token follows its kitchen ticket to a final state as the KDS card does
export const WsPrintJob = z.object({ type: z.literal('print_job'), job_id: Id, state: z.enum(['printed', 'not_printed']), printer_name: z.string().nullable(), order_id: Id.nullable().optional() });
export type WsPrintJob = z.infer<typeof WsPrintJob>;

// 05a §6.4 step 6: after a `SetDeviceProfile` commit, to every socket of the edited device (the tabs redraw).
export const WsDeviceProfile = z.object({
  type: z.literal('device_profile'),
  screens: z.array(z.enum(SCREEN_KEYS)),
  access: z.enum(['everyone', 'listed']),
  point_id: Id.nullable(),
  // ⚠️ 01d v1.3.7 §6 batch 3 (run 3 R3-M-2): on a staff-session socket only, the session's complete `alerts` catch-up
  // part against the refreshed profile (counter cards become locks, or back); absent on every other socket.
  alerts: AlertsCatchUpPart.optional(),
});
export type WsDeviceProfile = z.infer<typeof WsDeviceProfile>;

// ⚠️ 05 v1.0.50 S2 (owner 2026-11-30 DESK simplify): a bill's hold changed (StartPaying from a new holder, StopPaying,
// the holder's sign-out). The hold is hub state, not events, so this frame is the bill frame those changes push; the
// desk re-reads the bill and the open-bills list. Sent to staff sockets that hold take-payment; carries the bill id only.
export const WsBillHold = z.object({ type: z.literal('bill_hold'), bill_id: Id });
export type WsBillHold = z.infer<typeof WsBillHold>;

// ⚠️ 05 v1.0.71 QA13-5 (lead 2026-12-08, MAJOR): "Live" only while data is actually arriving. The hub's RFC 6455 pings
// are invisible to a browser, so a staff-session socket also gets this frame every 5 s; a client that hears no frame
// for 10 s says "Reconnecting…" and opens again. Additive; never on an alert-mode socket (the tablet app's native one).
export const WsHeartbeat = z.object({ type: z.literal('heartbeat') });
export type WsHeartbeat = z.infer<typeof WsHeartbeat>;

// ⚠️ 00 v1.21 HP-6 (QA28 #43): after a commit holding StaffDirectoryApplied, to every staff-session socket; the client
// re-reads GET /queries/session (permissions) and redraws. Carries nothing.
export const WsPermissions = z.object({ type: z.literal('permissions') });
export type WsPermissions = z.infer<typeof WsPermissions>;

// ⚠️ 12 v1.4 §3.11 (D3-M16), Q1: a delivery key changed — devices showing the Delivery screen refetch `delivery-board`
export const WsDeliveryBoardChanged = z.object({ type: z.literal('delivery_board_changed'), bill_keys: z.array(z.string().min(1)) });

// 02q C-6, S-1a: who chooses at a free table, and whose order waits for its five seconds. Memory of the hub, no event; the
// whole list each time it changed, to every staff socket. The catch-up part `guests` is the same list.
export const GuestsNow = z.array(z.object({ table_id: Id, seating_id: Id.nullable(), phones: z.number().int().min(0), sending: z.boolean() }));
export type GuestsNow = z.infer<typeof GuestsNow>;
export const WsGuests = z.object({ type: z.literal('guests'), tables: GuestsNow });

// ⚠️ 12r v0.10 §6.9: a rider's last position changed (no content) — devices showing the Delivery screen refetch `rider-live`
export const WsRiderMoved = z.object({ type: z.literal('rider_moved') });

export const WsServerMessage = z.discriminatedUnion('type', [
  WsRiderMoved,
  z.object({
    type: z.literal('catch_up'),
    as_of_seq: z.number().int(),
    state: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal('event'),
    seq: z.number().int(),
    event: z.object({
      event_id: z.string(),
      event_type: z.string(),
      schema_version: z.number().int().positive(),
      payload: z.record(z.string(), z.unknown()),
    }),
  }),
  z.object({
    type: z.literal('error'),
    error: z.object({
      code: z.string(),
      message: z.string(),
    }),
  }),
  WsAlertsOpen,
  WsAlert,
  WsAlertSeen,
  WsAlertClosed,
  WsBindingRoute,
  WsStationPlan,
  WsKdsLines,
  WsPointLines,
  WsPointViewRefresh,
  WsStationTakeover,
  WsStationNotice,
  WsPrintedLines,
  WsNotPrintedLines,
  WsNoTicketLines,
  WsPrintJob,
  WsDeviceProfile,
  WsBillHold,
  WsHeartbeat,
  WsPermissions,
  WsDeliveryBoardChanged,
  WsGuests,
]);
export type WsServerMessage = z.infer<typeof WsServerMessage>;

export const WS_CLOSE = {
  CREDENTIALS: 4401,
  FORBIDDEN: 4403,
  UPGRADE: 4426,
  RESTARTING: 1012,
} as const;
