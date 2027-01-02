import type { LineDetail } from '@pos/domain';
import type { RefundedNote } from '../kds/store';
import { KdsStationBody, type WsServerMessage } from '@pos/events';
import type { PassSnapshot, PassStore, PointLine, PointOrder, PointOrderMeta, PointStation, PointViewBody, ServeFields } from './contracts';
import { REFUND_DAY_EVENTS, refundedAfterDay } from '../kds/refunded-day';

// 03b v1.0.8 §3.4, §3.6, §6.15–§6.17 (P1): the Pass store of the point this tablet belongs to.
// - `catch_up` (every (re)connect) replaces everything from `point_view`; `seen_at` is emptied (catch-up orders carry
//   the hub's `placed_at` and `ready.at`). A catch-up without a valid `point_view` (a tablet without a point) = no view.
// - `point_lines` (this point only): a held line takes the new details and keeps its stage / handed_over, and its card
//   takes the identifier (Q-47, "T4" → "T9"); a new line joins its card as waiting (`added`); a new card goes last.
// - Kitchen progress (ItemStarted / ItemDone / ItemDoneUndone) moves stages; served / removed / voided / returned lines
//   drop off (a partial ItemRemoved / ItemVoided keeps the line: `point_lines` re-sends its units, B3-3); a card with
//   no line left drops off; OrderCancelled drops the card. ItemsReleased makes its lines `immediate` (Q-46).
// - Pass events of this point: ReadyToServe sets `ready`, ReadyToServeUndone clears it, Handover marks lines handed
//   over (the Ready stays, as `pass_orders.ready_at` in the catch-up), ReadyRetargeted moves the Ready's alert id.
// - Q-49 (#76): an event for an order_item_id (or order) the store does not hold changes nothing and calls no listener.
// - Q-55: a live card's `placed_at` and a live Ready's `at` = the hub clock (`now()`) at frame receipt, also kept in
//   `seen_at` (`<order_id>`, `ready:<order_id>`); a live Ready's `by` = the staff id this tablet claimed it for
//   (`claimReady`, after its own MarkReadyToServe; `claimHandover` for the Ready its own Handover made), else null
//   until the next catch-up.
// - §3.6: `station_takeover` opens / closes a takeover section (and the station's `dark`); `station_notice` `output`
//   keeps the section's `has_printer`, `archived` is kept per station (§3.10). Takeover rows themselves are drawn
//   from the section's own KDS store (P4), which reads the same frames.
// - ⚠️ 03b v1.0.16 §6.15, §6.16 (run 3 R3-B-1, R3-M-5, R3-M-9): an order's metadata (pickup time, boost, whole-order
//   pickup readiness, station-less lines, the R8 pair) comes with the catch-up and, when it changed, in
//   `point_lines.orders` (possibly with no lines), applied after the frame's lines; it replaces the order's prior
//   metadata. Metadata for an order this point does not hold yet waits for its first line (dropped on catch-up).
// - ⚠️ 02b-TK L-CLIENT-2 item 1 (03b v1.0.16 §3.10 D7, §6.16 (run 3 R3-M-1)): `point_view_refresh { as_of_seq, view }`
//   after a config apply that moved Pass work replaces the cards, stations and takeovers from `view` as a catch-up's
//   point_view does and resets the held ids; an `event` with seq <= as_of_seq (the refreshed commit's own) changes
//   nothing, newer ones apply. This tablet's own claims (Q-55) and the live Ready alert ids stay for the orders still
//   shown. `view: null` = this point was retired: no view and `retired` until the next catch-up.

/** What P2–P5 render: the contract snapshot plus the §3.10 archived notices since the last catch-up. */
export interface PassView extends PassSnapshot {
  /** station_id → open_lines of a `station_notice { kind: 'archived' }` */
  archived: ReadonlyMap<string, number>;
  /** ⚠️ 03b v1.0.16 §6.16 (R3-M-1): a `point_view_refresh { view: null }` retired this tablet's point (until the next catch-up) */
  retired: boolean;
  /** ⚠️ 03b v1.0.29 KQ14-1 (QA14-14 MAJOR): lines a full refund closed — "Refunded · don't cook" until OK; absent = none */
  refunded?: readonly RefundedNote[];
}

export interface PassStoreImpl extends PassStore {
  snapshot(): PassView;
  /** ⚠️ 03b v1.0.29 KQ14-1: OK on the "Refunded · don't cook" notice */
  dismissRefunded(): void;
  /**
   * Q-55: this tablet's MarkReadyToServe answered `{ alert_id }` (not `already`) for `staff_id`: the Ready with that
   * alert id shows that person, whether its frame came before or after the reply.
   */
  claimReady(alert_id: string, staff_id: string): void;
  /**
   * Q-55: this tablet's Handover answered `{ handover_id }` for `staff_id`. When that Handover made the Ready (no open
   * Ready before it: `ReadyToServe { alert_id: null }` in the same commit), the Ready shows that person, whether the
   * Handover frame came before or after the reply. A Ready that has its own alert keeps its own name.
   */
  claimHandover(handover_id: string, staff_id: string): void;
}

const EMPTY: PassView = { view: null, takeovers: new Map(), seen_at: new Map(), archived: new Map(), retired: false };
const RETIRED: PassView = { ...EMPTY, retired: true };

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** a `point_view` part of the expected shape, else null (the hub's body has no shared zod schema) */
function readView(v: unknown): PointViewBody | null {
  if (!isObj(v) || typeof v['point_id'] !== 'string' || !Array.isArray(v['stations']) || !Array.isArray(v['orders'])) return null;
  const orders = (v['orders'] as unknown[]).filter((o): o is PointOrder => isObj(o) && typeof o['order_id'] === 'string' && Array.isArray(o['lines']));
  const stations = (v['stations'] as unknown[]).filter((s): s is PointStation => isObj(s) && typeof s['station_id'] === 'string');
  const takeovers = Array.isArray(v['takeovers']) ? (v['takeovers'] as unknown[]).flatMap((t) => {
    const p = KdsStationBody.safeParse(t);
    return p.success ? [p.data] : [];
  }) : [];
  return { point_id: v['point_id'], stations, orders, takeovers };
}

/** §6.16: the metadata fields of a `point_lines.orders[]` entry (the order's prior metadata is replaced) */
function metaFields(m: PointOrderMeta): Omit<PointOrderMeta, 'order_id' | 'cod'> & { cod?: true } {
  return {
    // ⚠️ 12 v1.6 (QA round 2, bug 40; DR-8): a delivery's COD plan, so CASH AT DOOR follows a pay-plan change live
    ...(m.cod === true ? { cod: true as const } : {}),
    pickup_at_ms: m.pickup_at_ms,
    boosted: m.boosted,
    pickup_readiness: m.pickup_readiness,
    no_station_lines: m.no_station_lines,
    bag_ready_since: m.bag_ready_since,
    bag_ready_window_ms: m.bag_ready_window_ms,
  };
}

/** ⚠️ 23 v0.2 E-11a: a line sent again without `late` has the usual late times again */
function withoutLate(l: PointLine): PointLine {
  const rest = { ...l };
  delete rest.late;
  return rest;
}

function serveOf(l: ServeFields): ServeFields {
  return {
    ...(l.group_id === undefined ? {} : { group_id: l.group_id }),
    ...(l.serve_mode === undefined ? {} : { serve_mode: l.serve_mode }),
  };
}

export function createPassStore(deps: { now: () => number }): PassStoreImpl {
  let point: string | null = null;
  let stations: PointStation[] = [];
  let orders: PointOrder[] = [];
  let takeovers = new Map<string, KdsStationBody>();
  let seen = new Map<string, number>();
  let archived = new Map<string, number>();
  /** order_id → the open Ready's alert id (from live frames; null after a catch-up or for a Handover's own Ready) */
  let readyAlert = new Map<string, string | null>();
  /** alert_id → staff_id claimed by this tablet (Q-55); kept for the page's life, a few per shift */
  const claims = new Map<string, string>();
  /** handover_id → staff_id claimed by this tablet for its own Handover (a Ready it created has no alert, Q-55) */
  const handClaims = new Map<string, string>();
  /** handover_id → order_id of Handover events seen since the last catch-up (for a claim after the frame) */
  let handOrders = new Map<string, string>();
  /**
   * B3-3: the hub sends a commit's `point_lines` (afterCommit hook, engine-host/writer.ts) before its events, so a
   * partial ItemRemoved / ItemVoided arrives after the line already shows its new units. order_item_id → the units
   * before the last re-send, compared by the next removal / void of that line, then forgotten.
   */
  let unitsBefore = new Map<string, number>();
  /** §6.16: metadata of an order not on a card yet (its first line comes later) */
  let metaPending = new Map<string, PointOrderMeta>();
  /** §6.16 (R3-M-1): the last refresh's as_of_seq (events through it are superseded); a retired point (view null) */
  let supersededThrough = Number.NEGATIVE_INFINITY;
  let retired = false;
  let refunded: RefundedNote[] = [];
  let snap: PassView = EMPTY;
  const listeners = new Set<() => void>();

  function changed(): void {
    snap =
      point === null
        ? retired
          ? RETIRED
          : EMPTY
        : {
            view: { point_id: point, stations: [...stations], orders: [...orders], takeovers: [...takeovers.values()] },
            takeovers: new Map(takeovers),
            seen_at: new Map(seen),
            archived: new Map(archived),
            retired: false,
            ...(refunded.length === 0 ? {} : { refunded: [...refunded] }),
          };
    for (const fn of [...listeners]) fn();
  }

  const orderOfLine = (id: string): PointOrder | undefined => orders.find((o) => o.lines.some((l) => l.order_item_id === id));
  const inTakeover = (id: string): boolean =>
    [...takeovers.values()].some((b) => b.now.some((l) => l.order_item_id === id) || b.details.some((d) => d.order_item_id === id));
  const held = (id: string): boolean => orderOfLine(id) !== undefined || inTakeover(id);

  /** applies `fn` to the held lines in `targets`; true when one changed */
  function updateLines(targets: ReadonlySet<string>, fn: (l: PointLine) => PointLine): boolean {
    let hit = false;
    orders = orders.map((o) => {
      if (!o.lines.some((l) => targets.has(l.order_item_id))) return o;
      hit = true;
      return { ...o, lines: o.lines.map((l) => (targets.has(l.order_item_id) ? fn(l) : l)) };
    });
    return hit;
  }

  function dropLines(targets: ReadonlySet<string>): boolean {
    let hit = false;
    orders = orders.flatMap((o) => {
      if (!o.lines.some((l) => targets.has(l.order_item_id))) return [o];
      hit = true;
      const lines = o.lines.filter((l) => !targets.has(l.order_item_id));
      if (lines.length > 0) return [{ ...o, lines }];
      dropOrderState(o.order_id);
      return [];
    });
    return hit;
  }

  function dropOrderState(order_id: string): void {
    seen.delete(order_id);
    seen.delete(`ready:${order_id}`);
    readyAlert.delete(order_id);
  }

  /** Q-55: the open Ready of `order_id` was made by a Handover (no alert) and has no name yet → `staff_id` */
  function nameOwnHandoverReady(order_id: string, staff_id: string): boolean {
    const card = orders.find((o) => o.order_id === order_id);
    if (card?.ready == null || card.ready.by !== null || readyAlert.get(order_id) !== null) return false;
    setReady(order_id, { ...card.ready, by: staff_id });
    return true;
  }

  function setReady(order_id: string, ready: PointOrder['ready']): void {
    orders = orders.map((o) => (o.order_id === order_id ? { ...o, ready } : o));
  }

  function catchUp(state: Record<string, unknown>): boolean {
    const v = readView(state['point_view']);
    const had = point !== null || retired;
    retired = false;
    supersededThrough = Number.NEGATIVE_INFINITY;
    seen = new Map();
    archived = new Map();
    readyAlert = new Map();
    unitsBefore = new Map();
    handOrders = new Map();
    metaPending = new Map();
    if (v === null) {
      point = null;
      stations = [];
      orders = [];
      takeovers = new Map();
      return had;
    }
    point = v.point_id;
    stations = v.stations;
    orders = v.orders;
    takeovers = new Map(v.takeovers.map((b) => [b.station_id, b]));
    return true;
  }

  /** §6.16 (R3-M-1): the refreshed view replaces the store; null retires the point. A malformed view is ignored. */
  function refresh(frame: Extract<WsServerMessage, { type: 'point_view_refresh' }>): boolean {
    const v = frame.view === null ? null : readView(frame.view);
    if (frame.view !== null && v === null) return false;
    supersededThrough = Math.max(supersededThrough, frame.as_of_seq);
    unitsBefore = new Map();
    metaPending = new Map();
    archived = new Map();
    if (v === null) {
      const had = point !== null || !retired;
      point = null;
      retired = true;
      stations = [];
      orders = [];
      takeovers = new Map();
      seen = new Map();
      readyAlert = new Map();
      handOrders = new Map();
      return had;
    }
    retired = false;
    point = v.point_id;
    stations = v.stations;
    orders = v.orders;
    takeovers = new Map(v.takeovers.map((b) => [b.station_id, b]));
    // the view carries the hub's placed_at and ready.at; this tablet's live Ready alert ids stay for the orders shown
    const kept = new Set(orders.map((o) => o.order_id));
    seen = new Map();
    readyAlert = new Map([...readyAlert].filter(([id]) => kept.has(id)));
    handOrders = new Map([...handOrders].filter(([, id]) => kept.has(id)));
    return true;
  }

  function onPointLines(frame: Extract<WsServerMessage, { type: 'point_lines' }>): boolean {
    if (point === null || frame.point_id !== point) return false;
    let hit = false;
    for (const raw of frame.lines as Array<LineDetail & ServeFields>) {
      if (raw.point_id !== point) continue;
      hit = true;
      const { group_id, serve_mode, ...d } = raw;
      const serve = serveOf({ ...(group_id === undefined ? {} : { group_id }), ...(serve_mode === undefined ? {} : { serve_mode }) });
      const host = orderOfLine(d.order_item_id);
      if (host !== undefined) {
        const old = host.lines.find((l) => l.order_item_id === d.order_item_id)!.units;
        if (old !== d.units && !unitsBefore.has(d.order_item_id)) unitsBefore.set(d.order_item_id, old);
        orders = orders.map((o) =>
          o !== host
            ? o
            : {
                ...o,
                identifier: d.identifier,
                lines: o.lines.map((l) => (l.order_item_id === d.order_item_id ? { ...withoutLate(l), ...d, ...serve, stage: l.stage, handed_over: l.handed_over } : l)),
              },
        );
        continue;
      }
      const fresh: PointLine = { ...d, ...serve, stage: 'added', handed_over: false };
      const card = orders.find((o) => o.order_id === d.order_id);
      if (card !== undefined) {
        orders = orders.map((o) => (o === card ? { ...o, identifier: d.identifier, lines: [...o.lines, fresh] } : o));
      } else {
        const at = deps.now();
        seen.set(d.order_id, at);
        const pending = metaPending.get(d.order_id);
        metaPending.delete(d.order_id);
        orders = [...orders, { order_id: d.order_id, identifier: d.identifier, placed_at: at, lines: [fresh], ready: null, ...(pending === undefined ? {} : metaFields(pending)) }];
      }
    }
    for (const m of frame.orders ?? []) {
      if (!orders.some((o) => o.order_id === m.order_id)) {
        metaPending.set(m.order_id, m);
        continue;
      }
      hit = true;
      orders = orders.map((o) => {
        if (o.order_id !== m.order_id) return o;
        // ⚠️ 12 v1.6 (QA bug 40): cod: false clears an earlier CASH AT DOOR; absent (an older hub) keeps it
        const { cod: _c, ...rest } = o;
        void _c;
        return { ...(m.cod === false ? rest : o), ...metaFields(m) };
      });
    }
    return hit;
  }

  function onEvent(type: string, p: Record<string, unknown>): boolean {
    if (point === null) return false;
    // ⚠️ 03b v1.0.48 KQ28-5 (QA27 #73): a refunded note ends with its business day (one rule, kds/refunded-day.ts)
    if (REFUND_DAY_EVENTS.has(type)) {
      if (refunded.length === 0) return false;
      refunded = refundedAfterDay(refunded, { event: type });
      return true;
    }
    const id = str(p['order_item_id']);
    switch (type) {
      case 'ItemStarted': {
        // ⚠️ 03b v1.0.12 §6.15 (STAB-5 Q5): the start time, so a grouped Done sends the last-started part first
        const at = typeof p['started_at'] === 'number' ? p['started_at'] : deps.now();
        // ⚠️ 03b v1.0.13 §3.4 (STAB-7): Start ends priority (03a PR-4), so the chip goes
        return id !== null && updateLines(new Set([id]), (l) => ({ ...l, stage: 'cooking', started_at: at, priority: null }));
      }
      // ⚠️ 03b v1.0.33 KQ18-4: a fired line is known as fired (the print guard is only for those; an unfired one offers Start now?)
      case 'FireDispatched': {
        const fired = new Set(ids(p['order_item_ids']));
        const at = deps.now();
        return fired.size > 0 && updateLines(fired, (l) => (l.fired_at === null ? { ...l, fired_at: at } : l));
      }
      case 'ItemDone':
        return id !== null && updateLines(new Set([id]), (l) => ({ ...l, stage: 'done', done_at: typeof p['done_at'] === 'number' ? p['done_at'] : deps.now() })); // ⚠️ v1.0.55 KR4-10
      case 'ItemDoneUndone':
        return id !== null && updateLines(new Set([id]), (l) => ({ ...l, stage: 'cooking', done_at: null }));
      case 'ItemServed': {
        const gone = new Set(ids(p['order_item_ids']));
        // ⚠️ 03b v1.0.29 KQ14-1 (QA14-14): a refund's close — the card's lines are named "Refunded · don't cook" first
        if (p['reason'] === 'refunded') {
          for (const id of gone) {
            const o = orderOfLine(id);
            const l = o?.lines.find((x) => x.order_item_id === id);
            if (o !== undefined && l !== undefined) refunded.push({ order_item_id: id, identifier: o.identifier, item_name: l.item_name, units: l.units, done: l.stage === 'done', station_id: l.station_id, order_id: o.order_id }); // ⚠️ 03b v1.0.45 KR3-2
          }
        }
        return dropLines(gone);
      }
      case 'ItemReturned':
        return id !== null && dropLines(new Set([id]));
      case 'ItemRemoved':
      case 'ItemVoided': {
        if (id === null) return false;
        const units = int(p['units']);
        const live = orderOfLine(id)?.lines.find((l) => l.order_item_id === id)?.units;
        if (live === undefined) return false;
        // the units before this commit's re-send when there was one (B3-3: point_lines comes first), else the shown ones
        const was = unitsBefore.get(id) ?? live;
        unitsBefore.delete(id);
        // a partial removal / void keeps the line; point_lines re-sends its live units (B3-3)
        if (units !== null && units < was) return false;
        return dropLines(new Set([id]));
      }
      case 'OrderCancelled': {
        const order_id = str(p['order_id']);
        if (order_id === null || !orders.some((o) => o.order_id === order_id)) return false;
        orders = orders.filter((o) => o.order_id !== order_id);
        dropOrderState(order_id);
        return true;
      }
      case 'LinePrioritized':
        // ⚠️ 03b v1.0.14 §3.4, §6.17 (STAB-7, m-6): "Priority" at once, without minutes (never from delay_ms); the hub's
        // next view carries them. An id this point does not hold is ignored (Q-49).
        return updateLines(new Set(ids(p['order_item_ids'])), (l) => (l.priority != null || l.stage !== 'added' ? l : { ...l, priority: { minutes_late: null } }));
      case 'ItemsReleased':
        return updateLines(new Set([...ids(p['released']), ...ids(p['expedite'])]), (l) => ({ ...l, serve_mode: 'immediate' }));
      // ⚠️ 03b v1.0.31 KQ16-2 (QA16-21): a billed order's card shows PAID (its bill's last split closed); unbilled clears it
      case 'OrdersBilled':
      case 'OrdersUnbilled': {
        const named = new Set(ids(p['order_ids']));
        if (!orders.some((o) => named.has(o.order_id))) return false;
        const on = type === 'OrdersBilled';
        orders = orders.map((o) => {
          if (!named.has(o.order_id)) return o;
          const { paid: _p, ...rest } = o;
          void _p;
          return on ? { ...rest, paid: true as const } : rest;
        });
        return true;
      }
      case 'PassBagReadyChanged': {
        // ⚠️ 03b v1.0.16 §6.22 (R3-M-9): the order's R8 epoch starts (`ready`) or clears (null), whatever point
        const order_id = str(p['order_id']);
        if (order_id === null || !orders.some((o) => o.order_id === order_id)) return false;
        const r = isObj(p['ready']) ? p['ready'] : null;
        const pair = { bag_ready_since: r === null ? null : int(r['bag_ready_since']), bag_ready_window_ms: r === null ? null : int(r['bag_ready_window_ms']) };
        orders = orders.map((o) => (o.order_id === order_id ? { ...o, ...pair } : o));
        return true;
      }
      case 'LanesSet': {
        const station_id = str(p['station_id']);
        const lanes_on = int(p['lanes_on']);
        const lane_count = int(p['lane_count']);
        if (station_id === null || lanes_on === null || lane_count === null || !stations.some((s) => s.station_id === station_id)) return false;
        stations = stations.map((s) => (s.station_id === station_id ? { ...s, lanes: { lanes_on, lane_count } } : s));
        return true;
      }
    }
    // the Pass events: this point's held orders only
    const order_id = str(p['order_id']);
    if (p['point_id'] !== point || order_id === null || !orders.some((o) => o.order_id === order_id)) return false;
    switch (type) {
      case 'ReadyToServe': {
        const at = deps.now();
        const alert_id = str(p['alert_id']);
        readyAlert.set(order_id, alert_id);
        seen.set(`ready:${order_id}`, at);
        // 03b v1.0.10 §6.15: the Ready's own lines (an extending press lists all of them)
        setReady(order_id, { at, by: alert_id === null ? null : (claims.get(alert_id) ?? null), lines: ids(p['order_item_ids']) });
        return true;
      }
      case 'ReadyToServeUndone':
        readyAlert.delete(order_id);
        seen.delete(`ready:${order_id}`);
        setReady(order_id, null);
        return true;
      case 'Handover': {
        const handover_id = str(p['handover_id']);
        if (handover_id !== null) handOrders.set(handover_id, order_id);
        const by = handover_id === null ? undefined : handClaims.get(handover_id);
        const named = by !== undefined && nameOwnHandoverReady(order_id, by);
        return updateLines(new Set(ids(p['order_item_ids'])), (l) => ({ ...l, handed_over: true })) || named;
      }
      case 'ReadyRetargeted': {
        const alert_id = str(p['alert_id']);
        if (alert_id !== null && readyAlert.has(order_id)) readyAlert.set(order_id, alert_id);
        return false;
      }
      default:
        return false;
    }
  }

  function apply(frame: WsServerMessage): boolean {
    switch (frame.type) {
      case 'catch_up':
        return catchUp(frame.state);
      case 'event':
        // §6.16 (R3-M-1): the refreshed commit's own events are already in the refreshed view
        if (frame.seq <= supersededThrough) return false;
        return onEvent(frame.event.event_type, frame.event.payload);
      case 'point_view_refresh':
        return refresh(frame);
      case 'point_lines':
        return onPointLines(frame);
      case 'station_takeover': {
        if (point === null) return false;
        if (frame.active) {
          if (frame.view === undefined) return false;
          takeovers = new Map(takeovers).set(frame.station_id, frame.view);
        } else {
          if (!takeovers.has(frame.station_id)) return false;
          takeovers = new Map(takeovers);
          takeovers.delete(frame.station_id);
        }
        stations = stations.map((s) => (s.station_id === frame.station_id ? { ...s, dark: frame.active } : s));
        return true;
      }
      case 'station_notice': {
        if (point === null) return false;
        if (frame.kind === 'archived') {
          archived = new Map(archived).set(frame.station_id, frame.open_lines);
          return true;
        }
        const body = takeovers.get(frame.station_id);
        if (body === undefined) return false;
        takeovers = new Map(takeovers).set(frame.station_id, { ...body, has_printer: frame.has_printer });
        return true;
      }
      default:
        return false;
    }
  }

  return {
    apply(frame) {
      if (apply(frame)) changed();
    },
    hold: (list) => list.filter(held),
    snapshot: () => snap,
    // ⚠️ 03b v1.0.29 KQ14-1: OK on the "Refunded · don't cook" notice
    dismissRefunded() {
      if (refunded.length === 0) return;
      refunded = [];
      changed();
    },
    claimReady(alert_id, staff_id) {
      claims.set(alert_id, staff_id);
      const order_id = [...readyAlert].find(([, a]) => a === alert_id)?.[0];
      const card = order_id === undefined ? undefined : orders.find((o) => o.order_id === order_id);
      if (card?.ready == null || card.ready.by === staff_id) return;
      setReady(card.order_id, { ...card.ready, by: staff_id });
      changed();
    },
    claimHandover(handover_id, staff_id) {
      handClaims.set(handover_id, staff_id);
      const order_id = handOrders.get(handover_id);
      if (order_id !== undefined && nameOwnHandoverReady(order_id, staff_id)) changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
