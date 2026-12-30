import type { GuestsNow, WsServerMessage } from '@pos/events';

// 02a §8 Table map (Q-5), 02b §8 (W0.6): the staff page's live bus. The alert socket hands every `catch_up` and
// `event` frame here (`createAlertConnection({ onFrame })`); the bus passes them on in seq order — an event at or
// below the last seq seen (the catch-up's as_of_seq, or an earlier event) is dropped — and publishes a socket
// reconnect (up again after a drop) and `visibilitychange` → visible, the two refetch triggers besides frames.

type CatchUpFrame = Extract<WsServerMessage, { type: 'catch_up' }>;
type EventFrame = Extract<WsServerMessage, { type: 'event' }>;

export type LiveMessage =
  | { kind: 'catch_up'; as_of_seq: number; state: CatchUpFrame['state'] }
  | { kind: 'event'; seq: number; event: EventFrame['event'] }
  | { kind: 'reconnect' }
  // 00 v1.21 HP-6 (QA28 #43): the staff directory changed; the signed-in person's permissions are read again
  | { kind: 'permissions' }
  /** ⚠️ 08 v1.4.5 S1b-1: the device's screens changed (no content); a screen can give rights, so the session is read again */
  | { kind: 'device_profile' }
  | { kind: 'visible' }
  /** BUG-12 / BUG-5 (02b v1.0.30 §8): the session ended — page-lived stores (the token book) drop what they hold */
  | { kind: 'forget' }
  /** ⚠️ 05 v1.0.50 S2: a bill's hold changed (hub state, no event, no seq) — the desk reads the bill again */
  | { kind: 'bill_hold'; bill_id: string }
  /** ⚠️ 03c v1.0.22 PQ10-4 (05 v1.0.65 QA10-9): a document job's final state — the screen that queued it ends its toast */
  | { kind: 'print_job'; job_id: string; state: 'printed' | 'not_printed'; printer_name: string | null; order_id?: string | null }
  /** ⚠️ 12 v1.4 §3.11 (D3-M16): a delivery key changed (no content) — the Delivery screen reads Q1 again */
  | { kind: 'delivery_board_changed'; bill_keys: string[] }
  /** 12r v0.10 §6.10: a rider's position is newer (no content) — an open map or Find line reads `rider-live` again */
  | { kind: 'rider_moved' }
  /** 02q C-6, S-1a: phones that choose, orders that wait for their five seconds; `part('guests')` for a later mount */
  | { kind: 'guests'; tables: GuestsNow };

export interface LiveBus {
  /** the socket's frames (onFrame); other frame types are ignored */
  frame(frame: WsServerMessage): void;
  /** the socket's up / down state; up again after a drop publishes `reconnect` */
  connection(up: boolean): void;
  /** called on visibilitychange; publishes `visible` when the page became visible */
  visibility(state: DocumentVisibilityState): void;
  /** the last catch-up part by name (`tables`, `orders`, `stock`, …), for a subscriber that mounts later */
  part(name: string): unknown;
  lastSeq(): number;
  /**
   * ⚠️ QA19-1: the day and stock frames (KEPT) after the last catch-up, in seq order — a reader that seeds from `part`
   * on mount folds them too, so a screen mounted after Start day never reads the sign-in catch-up's day
   */
  since?(): ReadonlyArray<Extract<LiveMessage, { kind: 'event' }>>;
  /**
   * BUG-12: the session ended — the catch-up parts and the seq kept for it are dropped, so a screen mounted for the
   * next person never seeds from the last person's catch-up; their own catch-up fills them again
   */
  forget(): void;
  /**
   * ⚠️ 00 v1.16 CR-6 (QA14-3): the hub's reads answer again after failing — every screen reads again, as after a socket
   * reconnect (publishes `reconnect`; the socket itself stays)
   */
  reread?(): void;
  subscribe(listener: (message: LiveMessage) => void): () => void;
  /**
   * ⚠️ 02a v1.1.16 §8 Offline sheet (DN-29, review H-12): the last moment the socket was known live, on the page's
   * monotonic clock (`performance.now()`): the latest of the last frame, the socket coming up and the drop being seen;
   * null before any. The sheet turns it into hub time (now on the hub clock minus the time since).
   */
  liveAt?(): number | null;
}

/** ⚠️ QA19-1: the frames that change a catch-up part a later mount seeds from (`stock`: its day and counts). */
const KEPT = new Set(['BusinessDayOpened', 'BusinessDayClosed', 'StockSet', 'StockAdded', 'StockTransferredOut', 'StockReserved', 'StockReleased', 'StockConsumed']);

export function createLiveBus(perfNow: () => number = () => performance.now()): LiveBus {
  const listeners = new Set<(message: LiveMessage) => void>();
  let liveAt: number | null = null;
  let lastSeq = -1;
  let parts: Record<string, unknown> = {};
  let kept: Array<Extract<LiveMessage, { kind: 'event' }>> = [];
  let wasUp = false;
  let wentDown = false;
  const publish = (message: LiveMessage) => {
    for (const l of [...listeners]) l(message);
  };
  return {
    frame(frame) {
      liveAt = perfNow();
      if (frame.type === 'catch_up') {
        lastSeq = frame.as_of_seq;
        parts = { ...frame.state };
        kept = [];
        publish({ kind: 'catch_up', as_of_seq: frame.as_of_seq, state: frame.state });
      } else if (frame.type === 'event') {
        if (frame.seq <= lastSeq) return;
        lastSeq = frame.seq;
        const message = { kind: 'event' as const, seq: frame.seq, event: frame.event };
        if (KEPT.has(frame.event.event_type)) kept.push(message);
        publish(message);
      } else if (frame.type === 'bill_hold') publish({ kind: 'bill_hold', bill_id: frame.bill_id });
      else if (frame.type === 'permissions') publish({ kind: 'permissions' });
      else if (frame.type === 'device_profile') publish({ kind: 'device_profile' });
      else if (frame.type === 'delivery_board_changed') publish({ kind: 'delivery_board_changed', bill_keys: [...frame.bill_keys] });
      else if (frame.type === 'rider_moved') publish({ kind: 'rider_moved' });
      else if (frame.type === 'guests') {
        parts['guests'] = frame.tables;
        publish({ kind: 'guests', tables: frame.tables });
      } else if (frame.type === 'print_job') publish({ kind: 'print_job', job_id: frame.job_id, state: frame.state, printer_name: frame.printer_name, order_id: frame.order_id ?? null });
    },
    connection(up) {
      if (!up) {
        // the drop is seen now: the socket was live until this moment
        if (wasUp && !wentDown) liveAt = perfNow();
        if (wasUp) wentDown = true;
        return;
      }
      liveAt = perfNow();
      const again = wentDown;
      wasUp = true;
      wentDown = false;
      if (again) publish({ kind: 'reconnect' });
    },
    visibility(state) {
      if (state === 'visible') publish({ kind: 'visible' });
    },
    part: (name) => parts[name],
    lastSeq: () => lastSeq,
    since: () => kept,
    liveAt: () => liveAt,
    reread() {
      publish({ kind: 'reconnect' });
    },
    forget() {
      parts = {};
      kept = [];
      lastSeq = -1;
      publish({ kind: 'forget' });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
