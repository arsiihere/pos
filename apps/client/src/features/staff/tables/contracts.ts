import type { LateDishAt, TableState } from '@pos/domain';
import type { HubError, HubResult } from '../../../api/hub-admin';
import type { CommandOptions } from '../api';
import type { CartSum, SeatingLine, SeatingOrder } from '../orders/contracts';

// 02a client contracts (W0.4, owner Q-3): the types every 02a lane and 02b reach 02a through. Shapes mirror the hub
// exactly (apps/hub/src/tables/queries.ts MapTile / TableMapBody :23-44, HandoverCandidate :200-206; command
// payloads and results apps/hub/src/tables/commands/*, docs/plans/02-client-gaps.md §1). Lanes replace the stub
// bodies that implement these, never the names.

// ------------------------------------------------------------------------------------------------ queries

export interface MapPerson {
  staff_id: string;
  name: string | null;
}

/** 02a §6.17 tile (`queries.ts` MapTile). */
export interface MapTile {
  table_id: string;
  name: string;
  seats: number | null;
  archived: boolean;
  state: TableState;
  seating_id: string | null;
  party_size: number | null;
  primary_table_id: string | null;
  joined_table_names: string[];
  holder: MapPerson | null;
  assignee: MapPerson | null;
  lock: (MapPerson & { mine: boolean }) | null;
  /** ⚠️ 02a v1.1.25 DN-78 (QA17-7): a FREE table's "ordering" presence (a waiter on its order screen before the first
   *  send); null on a seated table. Optional here so older fixtures stand; absent = nobody */
  ordering?: (MapPerson & { mine: boolean }) | null;
  opened_at: number | null;
  bill_requested_at: number | null;
  live_order_count: number;
  /** ⚠️ 02a v1.1.9 (05 row T-4, plan fix R-12): optional here so older fixtures stand; absent = no mark */
  reopened?: boolean;
  check_printed_at?: number | null;
  /** ⚠️ 05 v1.0.68 QA11-9 (R11-9): the printed check bill shows an old amount — "Old amount — print again" */
  check_old?: boolean;
  /** ⚠️ 02a v1.1.13 TQ1-3 (D1-2): units of the seating's unserved kitchen lines (read model for the new floor) */
  unserved_count?: number;
  /** ⚠️ 02a v1.1.13 TQ1-3: paid with food not yet served / handed over ("Paid · food coming") */
  food_pending?: boolean;
  // ⚠️ 02a v1.1.14 §6.17 (owner 2026-11-30 DINE, DN-3 / DN-G3): the tile's one number (optional: older fixtures stand)
  /** the earliest promise of the seating's live, not held, not fully served orders (Unix ms); null when none */
  next_promise_ms?: number | null;
  /** lines in an open Ready at the Pass, not served (03b v1.0.24's reader); 0 when none */
  ready_lines?: number;
  /** ⚠️ 03b v1.0.26 KQ2-5: the live units of those lines (dishes, "Ready 5"); 0 when none; optional: older hubs */
  ready_units?: number;
  /** ⚠️ 02a v1.1.20 DN-57 (QA14-13): the counter's Ready-at-once lines (drinks) done and unserved — "Drinks ready", never
   *  "Food ready"; optional: older hubs */
  counter_ready_units?: number;
  /** ⚠️ 02a v1.1.29 DN-86 (QA21-4): live units the Pass handed over and not served ("With you"); optional: older hubs */
  handed_units?: number;
  /** ⚠️ 02a v1.1.31 DN-94 (QA23-1): the ids of the lines behind `handed_units` / `counter_ready_units`; optional: older hubs */
  handed_item_ids?: string[];
  counter_item_ids?: string[];
  /** ⚠️ 02a v1.1.29 DN-86 (QA21-4): live, not held rounds (any bill) with food still to cook; optional: older hubs */
  cooking_rounds?: number;
  /** ⚠️ 02a v1.1.20 DN-58 (QA14-14): paid and its bill returned in full — "Refunded"; absent otherwise */
  refunded?: true;
  /** whole minutes the most-late in-flight line is past its promise (03a EQ1-1), for every reader; null = not late */
  late_min?: number | null;
  /** live orders still held (02b S6b, a "Naan waiting" round) */
  held_orders?: number;
  // ⚠️ 02a v1.1.17 DN-32 / DN-36 (QA2 D2-7 / D2-8, owner list): optional — an older hub omits them
  /** every live not-held food order is served and a held round waits ("Eating · Held") */
  held_only?: boolean;
  /** held rounds marked "naan after karahi" (02b v1.0.45 DN-B38); only these read "Naan waiting" */
  naan_held_orders?: number;
  /** ⚠️ 02a v1.1.17 DN-35 (QA2 D2-1): the smallest promise among the seating's rounds with food in flight (Unix ms);
   *  the client takes minutes late live with `@pos/domain` waiterLate. Null = none in flight; absent = an older hub */
  late_promise_ms?: number | null;
  /** ⚠️ 03b v1.0.55 KR4-2: the dishes on the fire with the instants each is due and late from, and the promise while a dish
   *  still waits to be fired: the client counts the minutes live (late/late-now.ts); absent = an older hub */
  late_dishes?: LateDishAt[];
  late_queue_ms?: number | null;
  /** 02q §8.2: the last round a guest's phone sent, on the open bill; absent = none, or an older hub */
  guest?: { last_round_at: number; last_round_items: number; items: number; name: string | null };
}

export interface MapZone {
  zone_id: string | null;
  name: string | null;
  tables: MapTile[];
}

export interface MapFloor {
  floor_id: string;
  name: string | null;
  archived: boolean;
  zones: MapZone[];
}

/** 02a §6.17 body; also the `catch_up.state.tables` part (at the socket's as_of_seq). */
export interface TableMapBody {
  as_of_seq: number;
  floors: MapFloor[];
}

/** 02a §6.18 row (`queries.ts` HandoverCandidate): holder and caller excluded, working first. */
export interface HandoverCandidate {
  staff_id: string;
  name: string;
  is_assignee: boolean;
  working: boolean;
  tables_held: number;
}

export interface HandoverCandidatesBody {
  staff: HandoverCandidate[];
}

// ----------------------------------------------------------------------------------------------- commands

/** Every 02a command carries the seating the screen showed (T18 → 409 TABLE_SEATING_CHANGED). */
export interface SeatingRef {
  table_id: string;
  seating_id: string;
}

export interface OpenTablePayload {
  table_id: string;
  seating_id?: string;
  party_size?: number;
  /** 02q V-4: the phones that chose here are these guests */
  guest_visit?: string;
}
/** 02q §6.4 `table-guests`: the phones choosing at a free table; null = nobody */
export interface ChoosingGuests {
  visit_id: string;
  phones: number;
  name: string;
  items: number;
  /** V-4: they have just pressed Send; absent = an older hub */
  sending?: boolean;
}
/** 02q V-11, V-12: the phones at a table, seated or not. */
export interface TablePhones {
  party: { visit_id: string; items: number; phones: Array<{ member_id: string; name: string; here: boolean }> } | null;
  paused: boolean;
}
/** 02q B-14: an open call of the guests of a table, for whoever opens its sheet */
export interface TableCall {
  alert_id: string;
  reason: 'shortcut' | 'bill' | 'dirty' | 'not_sent';
  word: string | null;
  dishes: Array<{ name: string; quantity: number }>;
  raised_at: number;
}
export interface OpenTableResult {
  seating_id: string;
  primary_table_id: string;
  opened: boolean;
  holder_staff_id: string;
}
export interface ForceReleasePayload extends SeatingRef {
  /** Q-18: `<token>` or `<token>: <note>`, 1–120 characters. */
  reason: string;
}
export interface ForceMovePayload extends SeatingRef {
  to_staff_id: string;
  reason: string;
}
export interface HandoverPayload extends SeatingRef {
  to_staff_id: string;
  note?: string;
}
export interface MoveTablePayload {
  from_table_id: string;
  seating_id: string;
  to_table_id: string;
  reason?: string;
}
export interface MergeTablesPayload {
  into_table_id: string;
  into_seating_id: string;
  table_id: string;
  /** the absorbed party's seating, or null for a free table */
  table_seating_id: string | null;
}
export interface SplitSeatingPayload {
  from_table_id: string;
  seating_id: string;
  to_table_id: string;
  order_ids: string[];
}
export type CallWaiterChip = 'water' | 'clear' | 'come' | 'other';
export interface CallWaiterPayload extends SeatingRef {
  chip?: CallWaiterChip;
}
export type CallWaiterResult = { alert_id: string; repeated: true } | { alert_id: string; repeated: false; recipients: number };

/** 02a §6.1–§6.14 and 02q §6.4: the 14 commands and the two queries (`api.ts` createTablesApi). */
export interface TablesApi {
  openTable(p: OpenTablePayload): Promise<HubResult<OpenTableResult>>;
  touchTableLock(p: SeatingRef): Promise<HubResult<{ touched: boolean }>>;
  releaseTableLock(p: SeatingRef): Promise<HubResult<{ released: boolean }>>;
  /** ⚠️ 02a v1.1.25 DN-78: the free table's "ordering" presence — on at open and each heartbeat, off on leaving; never queued */
  markTableOrdering(p: { table_id: string; on: boolean }): Promise<HubResult<{ ordering: boolean; staff_id?: string }>>;
  forceReleaseTableLock(p: ForceReleasePayload): Promise<HubResult<{ released: boolean }>>;
  takeOverTable(p: SeatingRef): Promise<HubResult<{ changed: boolean }>>;
  /** 02q §6.4: "I'll take it" on a table of nobody */
  /** 02q B-1; false = somebody was faster, or it is over */
  closeGuestCall(p: { alert_id: string }): Promise<HubResult<{ done: boolean }>>;
  claimTable(p: SeatingRef): Promise<HubResult<{ holder_staff_id: string }>>;
  forceMoveTable(p: ForceMovePayload): Promise<HubResult<{ changed: boolean }>>;
  requestTableHandover(p: HandoverPayload): Promise<HubResult<{ alert_id: string }>>;
  moveTable(p: MoveTablePayload): Promise<HubResult<{ primary_table_id: string }>>;
  mergeTables(p: MergeTablesPayload): Promise<HubResult<{ seating_id: string; table_ids: string[] }>>;
  splitSeating(p: SplitSeatingPayload): Promise<HubResult<{ new_seating_id: string | null }>>;
  /** queueable: a queued replay passes the entry's `commandId` / `queuedAt` (and its person), never a new id */
  requestBill(p: SeatingRef, opts?: CommandOptions): Promise<HubResult<{ requested: boolean }>>;
  /** queueable, as requestBill */
  cleanTable(p: SeatingRef, opts?: CommandOptions): Promise<HubResult<{ reason: 'cleaned' | 'left_without_order' }>>;
  callWaiter(p: CallWaiterPayload): Promise<HubResult<CallWaiterResult>>;
  tableMap(floor_id?: string): Promise<HubResult<TableMapBody>>;
  handoverCandidates(table_id: string): Promise<HubResult<HandoverCandidatesBody>>;
  tableGuests(table_id: string): Promise<HubResult<{ choosing: ChoosingGuests | null; calls?: TableCall[] } & Partial<TablePhones>>>;
  removeGuestPhone(p: { visit_id: string; member_id: string }): Promise<HubResult<{ removed: boolean }>>;
  pauseGuestOrders(p: { table_id: string; paused: boolean }): Promise<HubResult<{ paused: boolean }>>;
}

// ---------------------------------------------------------------------------------------- map store (21a)

/** 21a: the map from catch-up + frame-driven `table-map` reads (Q-5, Q-35); no timer. */
export interface MapStore {
  /** the last map, or null before catch-up / the first read */
  current(): TableMapBody | null;
  tile(table_id: string): MapTile | null;
  /** one debounced `table-map` read */
  refresh(): void;
  subscribe(listener: () => void): () => void;
}

// ------------------------------------------------------------------------------------- command queue (25b)

/** 02b §3.12: the only queueable commands (00 v1.8 H-1); anything else answers `needs_hub` offline. */
export type QueueableCommand = 'RequestBill' | 'CleanTable' | 'SubmitOrder' | 'MarkServed' | 'SendHeldOrder'; // ⚠️ 02b v1.0.38 S6b: + SendHeldOrder

export interface EnqueueMeta {
  table_id?: string;
  seating_id?: string;
  /** what the queue log shows ("Ask for bill · F4"); ids and counts only in logs */
  label: string;
  /** ⚠️ 02b v1.0.44 DN-B34: sent only after this queued entry is accepted (the chained held round) */
  depends_on?: string;
  /** 20 P-12: what the cart said (SubmitOrder only) */
  cart_sum?: CartSum;
}

/**
 * Q-3 / 02b §3.12 (integrator ruling, review #133):
 * - `sent`: a 2xx (never before it, #35).
 * - `refused`: the hub's definitive 4xx answer to a direct online send; the caller shows it (toast). Never a 5xx,
 *   `426 CLIENT_UPGRADE_REQUIRED`, `403 DEVICE_REVOKED`, a network error, or a 2xx whose body was lost or cut off.
 * - `queued`: those non-answers for a queueable command while a queue is registered: the entry stays (removed only
 *   on a 2xx or a 4xx, §3.12) and is sent again with the same command_id.
 * - `needs_hub`: the same non-answers with no queue registered (the W0.6 stub until 25b; 02a Ask for bill / Clean
 *   show "Needs the hub").
 * - `logged: true` on `queued` (integrator ruling IR-12, additive): the entry went straight to the queue log (its
 *   session ended, or a 4xx the log keeps): it waits for "Send again", never for the hub — the caller shows the
 *   queue-log wording, not "Will be sent when the hub is back".
 */
export type EnqueueResult<R = unknown> =
  | { status: 'sent'; result: R }
  | { status: 'queued'; entry_id: string; logged?: true }
  | { status: 'needs_hub' }
  | { status: 'refused'; error: Extract<HubError, { kind: 'api' }> };

/**
 * Q-3: the one queue interface 02a and 02b send queueable commands through. W0.6 ships a stub that answers
 * `needs_hub`; 25b implements it (stored before the first send, replay in queued_at order with X-Queued-At and the
 * same command_id).
 */
export interface Enqueue {
  <R = unknown>(type: QueueableCommand, payload: unknown, meta: EnqueueMeta): Promise<EnqueueResult<R>>;
  /** entries waiting for this table ("Waiting to send" on the tile, Q-17) */
  pendingFor(table_id: string): number;
  /** every entry waiting to send (the offline bar) */
  pendingCount(): number;
  /** ⚠️ 02a v1.1.16 §8 (#91): queue-log entries for this table dropped on replay as TABLE_SEATING_CHANGED ("n not sent"
   *  on the tile until discarded); absent = 0 */
  notSentFor?(table_id: string): number;
  /** ⚠️ 02b QA19-33: refused dine-in rounds of this table waiting for the waiter ("1 order not sent") */
  ordersNotSentFor?(table_id: string): number;
  subscribe(listener: () => void): () => void;
}

// ---------------------------------------------------------------------------------------- table lock (23a)

/** 02a §8 Banners (02a-B10): which banner the order screen shows. Names come from the roster / the frame. */
export type LockBannerState =
  | { kind: 'released_by'; table: string; by_name: string | null; reason: string | null }
  | { kind: 'released_ttl'; table: string; minutes: number }
  | { kind: 'other_device'; table: string }
  | { kind: 'holder_changed'; table: string; holder_name: string | null; can_send: boolean }
  | { kind: 'force_moved_to_me'; table: string };

/**
 * 02a §8 Order screen (D61): Touch once a minute while mounted, Release on unmount, both dropped offline; lock
 * frames → banner. `canSend` false after the holder changed away from me, unless take-order-anywhere.
 */
export type UseTableLock = (ref: SeatingRef | null) => {
  banner: LockBannerState | null;
  canSend: boolean;
  release(): Promise<void>;
};

export interface LockBannerProps {
  state: LockBannerState | null;
  /** "Keep as draft": the draft stays on the device, the screen goes back */
  onKeepDraft(): void;
}

// --------------------------------------------------------------------------- 02a → 02b slot (table sheet)

/** 22a mounts 02b's orders part inside the table sheet (27a3). */
export interface OrdersPartProps {
  seating_id: string;
  table_ids: string[];
  primary_table_id: string;
  holder_staff_id: string;
  /** I hold the seating */
  mine: boolean;
  /** 04 v1.0.5 §8 Cancel table (row S-1): the seating's live rounds (not cancelled, not billed, by placed_at), from this read */
  onRounds?: (rounds: SeatingRound[]) => void;
  /** ⚠️ 02a v1.1.15 DN-22: every answer of this part's seating-orders read (the U3 sheet's promise box, Serve, slots — no second read) */
  onOrders?: (orders: SeatingOrder[]) => void;
  /** ⚠️ 02a v1.1.15 DN-22: the U3 sheet draws the bill-so-far line itself (the part's header total is left out) */
  u3?: boolean;
  /** ⚠️ 02a v1.1.33 DN-102 (QA25T-15): the sheet's "Serve · n ready" slot opens Mark served on the seating's lines
   * (the same candidates and pre-ticks as a line's Mark served); onServeClose when it closes */
  serveOpen?: boolean;
  onServeClose?: () => void;
}

/** 04 v1.0.5 §8 Cancel table (row S-1): one live round of the seating, as the orders part read it (02b seating-orders). */
export interface SeatingRound {
  /** the table view's round number */
  n: number;
  order: { order_id: string; order_type: 'dine_in'; ident: string; billed: boolean; lines: SeatingLine[]; seating_id: string; table_id: string };
}

// ------------------------------------------------------------------------------------ device-local flags

/** Q-16: "Call sent · n min" lives on the calling device only, in memory (lost on reload). */
export interface LocalFlags {
  /** hub-clock ms of the last call sent from this device for the table. `now`: only while that call is open (5 min, the same guests) */
  callSentAt(table_id: string, now?: { seating_id: string | null; now_ms: number }): number | null;
  markCallSent(table_id: string, at_ms: number, seating_id: string): void;
  clearCallSent(table_id: string): void;
  subscribe(listener: () => void): () => void;
}
