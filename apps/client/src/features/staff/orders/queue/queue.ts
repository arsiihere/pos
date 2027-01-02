import type { HubError, HubResult } from '../../../../api/hub-admin';
import type { HubClock } from '../../../../app/hub-clock';
import { isReloadFirst } from '../../../../app/new-version';
import { newUlid } from '../../../../app/ulid';
import type { CommandOptions, Device } from '../../api';
import type { LiveBus } from '../../shell/live';
import type { EnqueueMeta, EnqueueResult, QueueableCommand } from '../../tables/contracts';
import { definitiveRefusal } from '../../tables/errors';
import type { QueueEntry, QueueStore } from '../contracts';
import { entryRecord, logDetailsRecord } from './idb-store';
import { createMemoryQueueStore } from './memory-store';
import { answerWithin, SEND_ANSWER_MS } from '../send/no-answer';

// 02b v1.0.11 §3.12, §8 Queue, §10 #35; 02a §8 Offline; 00 v1.9.1 §8.1, H-1; owner Q-2, Q-3 (25b): the device's one
// command queue.
//
// - Only SubmitOrder, MarkServed, RequestBill, CleanTable are queued; anything else answers `needs_hub` unsent.
// - An entry is written to the store before its first send, with its command_id (= entry_id, the same on every
//   send), queued_at (hub clock) and staff_id. The session token is kept in this page's memory only (Q-2).
// - Sends go in queued_at order (then entry_id), one at a time; a new command waits behind older queued ones. Only the
//   send its own enqueue() call waits on (online, nothing older in the way) is a plain command; every other send is a
//   replay with `X-Queued-At`. The hub reads that header on queueable commands only (clamped): SubmitOrder gets
//   `sent_after_reconnect` and never takes or moves the table lock; MarkServed gets `served_at = queued_at`;
//   RequestBill / CleanTable ignore it.
// - 2xx → removed, "sent" (never before it). A definitive 4xx → removed and `refused` to a caller still waiting on
//   its first send, else into the queue log with the hub's code; the next entry is sent. `ORDER_ITEM_ID_IN_USE` for
//   the device's own pending SubmitOrder = it was already accepted → sent (result undefined: refetch to show it).
// - ⚠️ 02b v1.0.47 DN-B51 (QA13-2): no answer within answerMs (≤ 10 s) counts as not an answer (below).
// - Not an answer (network, lost 2xx, 5xx, 426, 403 DEVICE_REVOKED) → the entry stays queued and the drain stops.
//   403 DEVICE_REVOKED also runs the device wipe (pos-device keys; pos-queue is kept) and stops every later drain.
// - 401 SESSION_* (or the page's own session ending) → that entry, and every entry with the same session, into the
//   log ("Send again" after the next login); the drain stops.
// - An entry older than queue_auto_send_max_ms goes into the log unsent.
// - After a reload no token is known: at load every queued entry but an order (QO-1 below) goes into the log
//   (`reloaded`) as "Send again as {current person}" — the same command_id, so a command already committed gets the
//   hub's stored 2xx (M19). Another page of this origin that is still open (a second tab, `presence`) owns its queued
//   entries: then they are left alone (not logged, not sent here). A page sends only the entries it queued in its own
//   life and the orders it kept at load (review #156, QO-1).
// - The store rejects (blocked site data, quota): the queue goes on in memory for this page's life (review #156).
// - The queue drains on enqueue, on a socket reconnect / catch-up (it subscribes to the live bus first, and its first
//   send leaves synchronously, so it goes before any other screen's refetch) and on `drain()` (sign-in, 25c).
// - ⚠️ 02b v1.0.28 QR2-1 (owner ruling R2-2 of 2026-11-28 QA-R2, BUG-2): a queued order is never dropped for a closed
//   day. A replay refused `BUSINESS_DAY_NOT_OPEN` stays queued, *waiting for the day* (`waitingDay`, memory only; the
//   rail shows it): the drain passes it for that run and goes on; every later drain — a BusinessDayOpened frame too —
//   sends it again with the same command_id. The age window does not apply to it. Its session ending meanwhile does
//   not log it: it is sent as the person signed in on the page (none → it waits for the sign-in's drain). The send a
//   waiting caller reads is still `refused` (Day not started, the cart kept).
// - ⚠️ 02b v1.0.32 QO-1 (owner ruling R3-1 of 2026-11-28 QA-R3, BUG-1): a queued order is never dropped across a page
//   reload. At load a queued `SubmitOrder` of an earlier page life stays **queued** ("Waiting to send"), *adopted*:
//   it is sent automatically, same command_id (a replay with X-Queued-At), as the person signed in on the page when
//   the drain reaches it — nobody signed in → it waits (skipped) for the sign-in's drain. The other queueable types
//   still go to the log at load (Q-2). An order a build before v1.0.32 moved to the log (`reloaded`) is queued again.
//   The age window still applies (an order older than queue_auto_send_max_ms goes to the log, "Send again").
// - ⚠️ 02b v1.0.44 DN-B34 (review H-1, H-2): an entry may carry `depends_on` (the chained held round, stored with it). It
//   is released only on a positive record: when its first is accepted (2xx, or the own ORDER_ITEM_ID_IN_USE) the link
//   is cleared in the store before the first leaves it, and the dependent is sent next. While the first is queued or in
//   the log the dependent stays queued, linked and skipped (a session that ends meanwhile does not log it: it is sent as
//   the person signed in, as QO-1). The first gone with no accept (refused to its waiting caller, discarded, absent at
//   load) → the dependent leaves the queue unsent (never the log): `onDependsRefused` listeners keep its lines first.
// - ⚠️ 02b v1.0.44 DN-B35 (review H-3, H-21): before the first replay of a queued dine-in SubmitOrder (never the waiting
//   caller's own send, never after a send was attempted) its table_id becomes its seating's primary table on a fresh
//   table-map read (one per drain pass, only when such an entry is due), stored before the send; the seating absent or
//   no answer → the payload is kept (the hub answers).

/** ⚠️ 02b QA19-33: the replay refusals that leave a dine-in round waiting for the waiter (paid, or the table cleaned) */
export const ROUND_REFUSED: ReadonlySet<string> = new Set(['BILL_NOT_OPEN', 'TABLE_NEEDS_CLEANING', 'TABLE_SEATING_CHANGED']);

export const QUEUEABLE: ReadonlySet<string> = new Set<QueueableCommand>(['SubmitOrder', 'MarkServed', 'RequestBill', 'CleanTable', 'SendHeldOrder']); // ⚠️ 02b v1.0.38 S6b: + SendHeldOrder

/** 01a default of `queue_auto_send_max_ms` (the hub's own fallback, auth/session-sweeper.ts) until a config is known. */
export const DEFAULT_QUEUE_AUTO_SEND_MAX_MS = 14_400_000;

/** log_reason values the queue itself sets (others are the hub's error codes). */
export const LOG_REASON = { reloaded: 'reloaded', tooOld: 'too_old', noSession: 'no_session' } as const;

const SESSION_CODES = new Set(['SESSION_EXPIRED', 'SESSION_INVALID']);

/** What the queue needs of the staff api (createStaffApi). */
export interface QueueApi {
  command<T>(commandType: string, payload: unknown, opts?: CommandOptions): Promise<HubResult<T>>;
  sessionToken(): string | null;
  staffId(): string | null;
}

export interface CommandQueueDeps {
  api: QueueApi;
  device: Device;
  clock: () => HubClock;
  live: LiveBus;
  store: QueueStore;
  /** branch `queue_auto_send_max_ms`; null = not known yet → the 01a default */
  maxAgeMs?: () => number | null;
  /** 403 DEVICE_REVOKED: the device wipe (pos-device keys); pos-queue entries are kept */
  onDeviceRevoked: () => void;
  newId?: () => string;
  /** other open pages of this origin (one tab sends its own entries); `mine` = this page's queued ids. Default: none */
  presence?: (mine: () => string[]) => Presence;
  /** ⚠️ 02b v1.0.44 DN-B35: one table-map read — seating_id → its primary table_id; null = no answer. Absent: no re-target */
  primaryTables?: () => Promise<ReadonlyMap<string, string> | null>;
  /** ⚠️ 02b v1.0.47 DN-B51 (QA13-2): how long one send waits for an answer (default SEND_ANSWER_MS); then "no answer" */
  answerMs?: number;
  /** ⚠️ 00 v1.16 CR-7 (QA14-4): how often an open page checks for queued entries a gone page left (default 15 s) */
  adoptEveryMs?: number;
}

/** ⚠️ 00 v1.16 CR-7 (QA14-4): the default of `adoptEveryMs` */
export const ADOPT_EVERY_MS = 15_000;

/** Other live pages of this origin that keep a queue (a second tab). */
export interface Presence {
  /** the queued entry ids other open pages hold (they send them, this page leaves them alone) */
  ownedElsewhere(): Promise<ReadonlySet<string>>;
  /** tell the other pages these entries left the store (sent, refused to their caller, discarded) */
  announceRemoved(ids: string[]): void;
  /** another page removed these entries */
  onRemoved(listener: (ids: string[]) => void): () => void;
  /** ⚠️ 00 v1.16 CR-7: another page is going away (pagehide) — its queued entries are nobody's now */
  onGone?(listener: () => void): () => void;
  /** ⚠️ 00 v1.16 CR-7: this page is going away: tell the others */
  leave?(): void;
  dispose(): void;
}

export type SendAgainResult<R = unknown> =
  | { status: 'sent'; result: R }
  | { status: 'log'; reason: string }
  | { status: 'queued'; entry_id: string }
  /** nobody is signed in: "Send again" needs a person */
  | { status: 'needs_person' };

export interface SentNotice {
  entry: QueueEntry;
  /** the hub's result; undefined when the hub said ORDER_ITEM_ID_IN_USE for this device's own order (refetch) */
  result: unknown;
  /** sent later, not to the enqueue() call that queued it (that caller already got `queued`): the sticky card (25c) */
  later: boolean;
}

export interface CommandQueue {
  enqueue<R = unknown>(type: QueueableCommand, payload: unknown, meta: EnqueueMeta): Promise<EnqueueResult<R>>;
  /** queued entries for this table (not the log) */
  pendingFor(table_id: string): number;
  /** ⚠️ 02a v1.1.16 §8 (#91): log entries for this table dropped as TABLE_SEATING_CHANGED (the tile's "n not sent") */
  notSentFor(table_id: string): number;
  /** ⚠️ 02b QA19-33: dine-in rounds of this table the hub refused on replay (its bill paid, its table cleaned) — the
   *  tile's "1 order not sent", until the waiter decides (Start a new bill / Seat again / Discard) */
  ordersNotSentFor(table_id: string): number;
  /** every queued entry (not the log) */
  pendingCount(): number;
  /** queued entries, in send order */
  queued(): QueueEntry[];
  /** QR2-1: the hub refused this queued entry for a closed day; it waits for a day to open */
  waitingDay(entry_id: string): boolean;
  /** the queue log, in queued_at order */
  log(): QueueEntry[];
  /** send everything queued now; resolves when the drain stopped or ran dry */
  drain(): Promise<void>;
  /** a log entry sent again as the person signed in now, with the same command_id */
  sendAgain<R = unknown>(entry_id: string): Promise<SendAgainResult<R>>;
  discard(entry_id: string): Promise<void>;
  /** the store was read (entries of an earlier page life moved to the log) */
  ready: Promise<void>;
  /** ⚠️ 00 v1.16 CR-7 (QA14-4): adopt the queued entries in the store that no open page answers for (a page closed or
   *  crashed) — as at load (QO-1: orders stay queued, sent as the person signed in; the rest to the log) — then drain */
  adopt(): Promise<void>;
  subscribe(listener: () => void): () => void;
  /** every entry the hub accepted (a replay included) */
  onSent(listener: (notice: SentNotice) => void): () => void;
  /** ⚠️ 02b v1.0.44 DN-B34: a dependent left the queue unsent (its first gone with no accept): keep its lines
   *  (`depends_refused`); the entry leaves the store once every listener settled */
  onDependsRefused(listener: (entry: QueueEntry) => void | Promise<void>): () => void;
  dispose(): void;
}

type Outcome = { kind: 'sent'; result: unknown } | { kind: 'refused'; error: Extract<HubError, { kind: 'api' }> } | { kind: 'log'; reason: string };

/** R3-1 (QO-1): the queued orders a page load keeps (with the BUG-1 log entries it queues again) — the count the
 *  offline boot screen shows ("N orders are safe on this device"). */
export function keptAtLoad(e: QueueEntry): boolean {
  return e.command_type === 'SubmitOrder' && (e.state === 'queued' || e.log_reason === LOG_REASON.reloaded);
}

/** 'skip': this entry waits (a closed day, no person to send as); the run goes on with the next */
type Step = 'next' | 'stop' | 'skip';

export function createCommandQueue(d: CommandQueueDeps): CommandQueue {
  const newId = d.newId ?? (() => newUlid());
  let entries: QueueEntry[] = [];
  /** entry_id → the session that queued it (memory only, Q-2) */
  const sessions = new Map<string, { token: string; staff_id: string }>();
  /** entries sent at least once (a later send is a replay with X-Queued-At) */
  const attempted = new Set<string>();
  /** entries whose enqueue() / sendAgain() call waits for its send */
  const waiting = new Set<string>();
  const outcomes = new Map<string, Outcome>();
  const listeners = new Set<() => void>();
  const sentListeners = new Set<(n: SentNotice) => void>();
  const dependsListeners = new Set<(e: QueueEntry) => void | Promise<void>>();
  let loaded = false;
  const presence = d.presence?.(() => entries.filter((e) => e.state === 'queued').map((e) => e.entry_id));
  let store: QueueStore = d.store;
  /** the store rejected: keep going in memory (this page's entries only) */
  const fallBack = () => {
    if (store === d.store) store = createMemoryQueueStore(new Map(entries.map((e) => [e.entry_id, entryRecord(e)])));
  };
  let revoked = false;
  let running: Promise<void> | null = null;
  /** "Send again" taps (manual: the auto-send age window does not apply, Q-2), and the one call in flight per entry */
  const manual = new Set<string>();
  const againInFlight = new Map<string, Promise<SendAgainResult>>();
  /** ids another page removed (sent, discarded): never written back here */
  const removedElsewhere = new Set<string>();
  /** QR2-1: queued entries the hub refused BUSINESS_DAY_NOT_OPEN, waiting for a day to open */
  const waitingDay = new Set<string>();
  /** QO-1 (R3-1): queued orders of an earlier page life — no session of their own; sent as the person signed in now */
  const adopted = new Set<string>();
  /** no session of its own: sent as the person signed in on the page when reached (QR2-1, QO-1) */
  const asCurrent = (id: string) => waitingDay.has(id) || adopted.has(id);

  const changed = () => {
    for (const l of [...listeners]) l();
  };
  const order = () => entries.sort((a, b) => (a.queued_at !== b.queued_at ? a.queued_at - b.queued_at : a.entry_id < b.entry_id ? -1 : a.entry_id > b.entry_id ? 1 : 0));
  const write = async (e: QueueEntry) => {
    try {
      await store.put(e);
    } catch {
      fallBack();
      await store.put(e);
    }
  };
  const forget = (id: string) => {
    entries = entries.filter((e) => e.entry_id !== id);
    sessions.delete(id);
    attempted.delete(id);
    manual.delete(id);
    waitingDay.delete(id);
    adopted.delete(id);
    changed();
  };
  const unstore = async (id: string) => {
    try {
      await store.remove(id);
    } catch {
      fallBack();
      await store.remove(id);
    }
    presence?.announceRemoved([id]);
  };
  const drop = async (id: string) => {
    forget(id);
    await unstore(id);
  };
  /** DN-B34: still waiting for its first (queued or in the log) */
  const linked = (e: QueueEntry) => e.depends_on !== undefined && entries.some((x) => x.entry_id === e.depends_on);
  /** DN-B34: the first `id` left the store with no accept — its dependents leave unsent; their lines are kept first */
  const refuseDependents = async (id: string) => {
    for (const dep of entries.filter((x) => x.depends_on === id)) {
      forget(dep.entry_id);
      await Promise.allSettled([...dependsListeners].map(async (l) => l(entryRecord(dep))));
      await unstore(dep.entry_id);
    }
  };
  /** DN-B34: the first `id` was accepted — its dependents' link is cleared in the store before the first leaves it */
  const releaseDependents = async (id: string) => {
    for (const dep of entries.filter((x) => x.depends_on === id)) {
      const free: QueueEntry = { ...dep };
      delete free.depends_on;
      entries = entries.map((x) => (x.entry_id === dep.entry_id ? free : x));
      await write(free);
    }
  };
  const toLog = async (e: QueueEntry, reason: string, details?: Record<string, unknown>) => {
    const logged: QueueEntry = { ...e, state: 'log', log_reason: reason };
    const kept = details === undefined ? undefined : logDetailsRecord(details);
    if (kept === undefined) delete logged.log_details;
    else logged.log_details = kept;
    entries = entries.map((x) => (x.entry_id === e.entry_id ? logged : x));
    sessions.delete(e.entry_id);
    manual.delete(e.entry_id);
    waitingDay.delete(e.entry_id);
    adopted.delete(e.entry_id);
    outcomes.set(e.entry_id, { kind: 'log', reason });
    changed();
    await write(logged);
  };

  /** an entry of another page life (a reload, a page gone): orders stay queued (QO-1), the rest goes to the log (Q-2) */
  const takeOver = (e: QueueEntry, requeued: QueueEntry[]): QueueEntry => {
    if (keptAtLoad(e)) {
      adopted.add(e.entry_id);
      if (e.state === 'queued') return e;
      // QO-1: a BUG-1 entry (an order a build before v1.0.32 moved to the log at load) is queued again
      const again: QueueEntry = { ...e, state: 'queued' };
      delete again.log_reason;
      delete again.log_details;
      requeued.push(again);
      return again;
    }
    return e.state === 'queued' ? { ...e, state: 'log' as const, log_reason: LOG_REASON.reloaded } : e;
  };

  const ready = (async () => {
    let stored: QueueEntry[] = [];
    try {
      stored = await d.store.list();
    } catch {
      fallBack();
    }
    // another open page owns the queued entries it holds; else an earlier page life's sessions are gone: its queued
    // orders stay queued and are sent as the person signed in (QO-1, R3-1), the rest waits in the log for "Send
    // again" (Q-2)
    if (presence !== undefined) {
      const elsewhere = await presence.ownedElsewhere().catch(() => new Set<string>());
      // review #162: while the other pages answered, one of them may have sent (and removed) an entry read above —
      // read again, keep only what is still stored, and never what another page said it removed
      try {
        const now = new Set((await d.store.list()).map((e) => e.entry_id));
        stored = stored.filter((e) => now.has(e.entry_id));
      } catch {
        fallBack();
      }
      stored = stored.filter((e) => !(e.state === 'queued' && elsewhere.has(e.entry_id)));
    }
    const kept = stored.filter((e) => !removedElsewhere.has(e.entry_id));
    const requeued: QueueEntry[] = [];
    const moved = kept.map((e) => takeOver(e, requeued));
    entries = [...moved, ...entries];
    order();
    for (const e of [...moved.filter((x) => x.log_reason === LOG_REASON.reloaded && stored.find((y) => y.entry_id === x.entry_id)?.state === 'queued'), ...requeued]) {
      if (!removedElsewhere.has(e.entry_id) && entries.some((x) => x.entry_id === e.entry_id)) await write(e);
    }
    // DN-B34 (H-1): a dependent whose first is gone (refused to its caller, discarded) leaves unsent
    for (const first of new Set(entries.filter((e) => e.depends_on !== undefined && !linked(e)).map((e) => e.depends_on!))) await refuseDependents(first);
    loaded = true;
    changed();
  })();

  const maxAge = () => {
    const v = d.maxAgeMs?.() ?? null;
    return typeof v === 'number' && Number.isFinite(v) ? v : DEFAULT_QUEUE_AUTO_SEND_MAX_MS;
  };

  const sent = async (e: QueueEntry, result: unknown) => {
    outcomes.set(e.entry_id, { kind: 'sent', result });
    await releaseDependents(e.entry_id);
    await drop(e.entry_id);
    const later = !waiting.has(e.entry_id);
    for (const l of [...sentListeners]) l({ entry: e, result, later });
  };

  /** DN-B35: one drain pass — its table-map read, made once and only when a due entry needs it */
  interface Pass {
    tables?: Promise<ReadonlyMap<string, string> | null>;
    clear?: () => void;
  }

  /** DN-B35: a queued dine-in SubmitOrder re-targeted to its seating's primary table, stored before the send */
  async function retarget(e: QueueEntry, pass: Pass): Promise<QueueEntry> {
    const read = d.primaryTables;
    if (read === undefined || e.command_type !== 'SubmitOrder') return e;
    const p = e.payload as { order_type?: unknown; table_id?: unknown; seating_id?: unknown } | null;
    if (p === null || typeof p !== 'object' || p.order_type !== 'dine_in' || typeof p.table_id !== 'string' || typeof p.seating_id !== 'string') return e;
    // ⚠️ 02b v1.0.47 DN-B51 (QA13-2, review): the read waits ≤ SEND_ANSWER_MS too — a stalled link means no re-target,
    // never a drain (and a "Checking…") that never ends
    pass.tables ??= Promise.race([
      read().catch(() => null),
      new Promise<null>((resolve) => {
        const h = setTimeout(() => resolve(null), d.answerMs ?? SEND_ANSWER_MS);
        pass.clear = () => clearTimeout(h);
      }),
    ]).finally(() => pass.clear?.());
    const to = (await pass.tables)?.get(p.seating_id);
    if (to === undefined || to === p.table_id) return e;
    const moved = entryRecord({ ...e, payload: { ...p, table_id: to }, ...(e.table_id === undefined ? {} : { table_id: to }) });
    entries = entries.map((x) => (x.entry_id === e.entry_id ? moved : x));
    changed();
    await write(moved);
    return moved;
  }

  /** one entry; 'stop' ends the drain (no answer, a session ended, the device revoked) */
  async function sendOne(e: QueueEntry, pass: Pass): Promise<Step> {
    // the window is for the automatic send only; a "Send again" tap always sends (Q-2: same command_id)
    // QR2-1: an entry waiting for the day was answered by the hub; a day may stay closed overnight
    if (!manual.has(e.entry_id) && !waitingDay.has(e.entry_id) && d.clock().nowMs() - e.queued_at > maxAge()) {
      await toLog(e, LOG_REASON.tooOld);
      return 'next';
    }
    let session = sessions.get(e.entry_id);
    if (session === undefined && asCurrent(e.entry_id)) {
      // QR2-1: its own session ended while it waited; QO-1: queued in an earlier page life — sent as the person signed
      // in now (as "Send again", but automatic), else it waits for the sign-in
      const token = d.api.sessionToken();
      const staff_id = d.api.staffId();
      if (token === null || staff_id === null) return 'skip';
      session = { token, staff_id };
      sessions.set(e.entry_id, session);
      if (e.staff_id !== staff_id) {
        const as: QueueEntry = { ...e, staff_id };
        entries = entries.map((x) => (x.entry_id === e.entry_id ? as : x));
        e = as;
        changed();
        await write(as);
      }
    }
    if (session === undefined) {
      await toLog(e, LOG_REASON.noSession);
      return 'next';
    }
    // plain only for the send its own enqueue() waits on; anything sent later is a replay with X-Queued-At (see the
    // header: what the hub does with it per command)
    const replay = attempted.has(e.entry_id) || !waiting.has(e.entry_id);
    // DN-B35: the first replay only (never the waiting caller's own send, never after an attempt)
    if (replay && !attempted.has(e.entry_id)) e = await retarget(e, pass);
    attempted.add(e.entry_id);
    const opts: CommandOptions = { commandId: e.entry_id, sessionToken: session.token, actorId: session.staff_id, ...(replay ? { queuedAt: e.queued_at } : {}) };
    // ⚠️ 02b v1.0.47 DN-B51 (QA13-2): a send the hub never answers (a held tunnel) is "no answer" after answerMs — the
    // entry stays queued with its command_id; the request in flight, if it lands late, is the same command (M19)
    const answer = await answerWithin(d.api.command<unknown>(e.command_type, e.payload, opts), d.answerMs ?? SEND_ANSWER_MS);
    if (answer.ok) {
      await sent(e, answer.data);
      return 'next';
    }
    const error = answer.error;
    // the page's own session ended (api signed it out), or another person's session is gone (Q-2)
    if (error.kind === 'signed_out' || (error.kind === 'api' && error.status === 401 && SESSION_CODES.has(error.code))) {
      const reason = error.kind === 'api' ? error.code : 'SESSION_EXPIRED';
      for (const other of entries.filter((x) => x.state === 'queued' && sessions.get(x.entry_id)?.token === session.token)) {
        // QR2-1 / QO-1: an entry waiting for the day or kept from a reload is kept; sent as the next person signed in
        if (asCurrent(other.entry_id)) sessions.delete(other.entry_id);
        else if (linked(other)) {
          // DN-B34: a dependent still waiting for its first stays queued (never the log), sent as the person signed in
          sessions.delete(other.entry_id);
          adopted.add(other.entry_id);
        } else await toLog(other, reason);
      }
      // another person's session ended: the run goes on (a waiting entry is now sent as the person signed in)
      return error.kind !== 'signed_out' && asCurrent(e.entry_id) ? 'next' : 'stop';
    }
    if (error.kind === 'api' && error.status === 403 && error.code === 'DEVICE_REVOKED') {
      revoked = true;
      d.onDeviceRevoked();
      return 'stop';
    }
    if (error.kind === 'api' && error.code === 'ORDER_ITEM_ID_IN_USE' && e.command_type === 'SubmitOrder') {
      const own = (e.payload as { order_id?: unknown } | null)?.order_id;
      if (typeof own === 'string' && error.details['order_id'] === own) {
        await sent(e, undefined);
        return 'next';
      }
    }
    // QR2-1 (R2-2): a replay refused for a closed day is never dropped — it stays queued, waiting for the day
    if (replay && error.kind === 'api' && error.code === 'BUSINESS_DAY_NOT_OPEN') {
      if (!waitingDay.has(e.entry_id)) {
        waitingDay.add(e.entry_id);
        changed();
      }
      return 'skip';
    }
    // ⚠️ 12 v1.6 (QA, owner D-18; QA R3-22): the page is on an old build (refused on the device): the caller waiting on it
    // is told ("Reload first", its cart kept); a replay stays queued, sent by the reloaded page
    if (isReloadFirst(error)) {
      if (replay) return 'stop';
      outcomes.set(e.entry_id, { kind: 'refused', error: error as Extract<HubError, { kind: 'api' }> });
      await drop(e.entry_id);
      await refuseDependents(e.entry_id);
      return 'next';
    }
    // a local refusal (a token without its person, status 0) is as definitive as a 4xx: never retried
    const refusal = definitiveRefusal(error) ?? (error.kind === 'api' && error.code === 'CLIENT_SESSION_WITHOUT_ACTOR' ? error : null);
    if (refusal !== null) {
      if (!replay) {
        outcomes.set(e.entry_id, { kind: 'refused', error: refusal });
        await drop(e.entry_id);
        await refuseDependents(e.entry_id);
      } else await toLog(e, refusal.code, refusal.details);
      return 'next';
    }
    // not an answer: stays queued, sent again later with the same id
    return 'stop';
  }

  async function loop(): Promise<void> {
    // QR2-1: entries that wait (a closed day, no person) are passed for this run; the next drain tries them again
    const skipped = new Set<string>();
    const pass: Pass = {};
    for (;;) {
      if (revoked) return;
      // DN-B34: a dependent whose first left with no accept never goes; one still linked waits
      const orphan = entries.find((e) => e.state === 'queued' && e.depends_on !== undefined && !linked(e));
      if (orphan !== undefined) {
        await refuseDependents(orphan.depends_on!);
        continue;
      }
      const next = entries.find((e) => e.state === 'queued' && !skipped.has(e.entry_id) && !linked(e));
      if (next === undefined) return;
      const step = await sendOne(next, pass);
      if (step === 'stop') return;
      if (step === 'skip') skipped.add(next.entry_id);
    }
  }

  function drain(): Promise<void> {
    if (running !== null) return running;
    // loaded: the first send leaves synchronously (before any later subscriber's refetch on reconnect)
    const run = loaded ? loop() : ready.then(loop);
    running = run.finally(() => {
      running = null;
    });
    return running;
  }

  /** drain until this entry was tried: a drain already running may have passed it, then one more */
  async function settle(id: string): Promise<Outcome | null> {
    const joined = running !== null;
    await drain();
    const o = outcomes.get(id);
    if (o !== undefined || !joined || attempted.has(id) || revoked) return o ?? null;
    await drain();
    return outcomes.get(id) ?? null;
  }

  /** ⚠️ 00 v1.16 CR-7 (QA14-4): queued entries in the store this page does not hold and no open page answers for */
  let adopting: Promise<void> | null = null;
  function adopt(): Promise<void> {
    adopting ??= (async () => {
      await ready;
      if (presence === undefined || revoked) return;
      const held = () => new Set(entries.map((e) => e.entry_id));
      let stored: QueueEntry[];
      try {
        stored = (await d.store.list()).filter((e) => e.state === 'queued' && !held().has(e.entry_id) && !removedElsewhere.has(e.entry_id));
      } catch {
        return;
      }
      if (stored.length === 0) return;
      const elsewhere = await presence.ownedElsewhere().catch(() => new Set<string>());
      // read again: the other page may have sent (and removed) one while it answered (review #162)
      let still: Set<string>;
      try {
        still = new Set((await d.store.list()).map((e) => e.entry_id));
      } catch {
        return;
      }
      const now = held();
      const orphans = stored.filter((e) => !elsewhere.has(e.entry_id) && still.has(e.entry_id) && !now.has(e.entry_id) && !removedElsewhere.has(e.entry_id));
      if (orphans.length === 0) return;
      const requeued: QueueEntry[] = [];
      const moved = orphans.map((e) => takeOver(e, requeued));
      entries = [...entries, ...moved];
      order();
      changed();
      for (const e of moved) if (e.state === 'log') await write(e);
      void drain();
    })().finally(() => {
      adopting = null;
    });
    return adopting;
  }
  const adoptTimer = presence === undefined ? null : setInterval(() => void adopt(), d.adoptEveryMs ?? ADOPT_EVERY_MS);
  const offGone = presence?.onGone?.(() => void adopt()) ?? (() => {});

  const off = d.live.subscribe((m) => {
    if (m.kind === 'reconnect' || m.kind === 'catch_up') void drain();
    // QR2-1: a day opened — the orders waiting for it go now
    else if (m.kind === 'event' && m.event.event_type === 'BusinessDayOpened' && waitingDay.size > 0) void drain();
  });
  // another page sent or discarded these: gone here too (a copy written back by a race is removed again)
  const offRemoved =
    presence?.onRemoved((ids) => {
      let hit = false;
      for (const id of ids) {
        removedElsewhere.add(id);
        if (!entries.some((e) => e.entry_id === id)) continue;
        hit = true;
        entries = entries.filter((e) => e.entry_id !== id);
        sessions.delete(id);
        void store.remove(id).catch(() => {});
      }
      if (hit) changed();
    }) ?? (() => {});

  /** hub-clock now, but always after the page's previous entry (two commands in one ms keep their order; ULIDs of
   *  one ms are not ordered) */
  let lastQueuedAt = -Infinity;
  const nextQueuedAt = () => {
    lastQueuedAt = Math.max(d.clock().nowMs(), lastQueuedAt + 1);
    return lastQueuedAt;
  };

  async function enqueue<R>(type: QueueableCommand, payload: unknown, meta: EnqueueMeta): Promise<EnqueueResult<R>> {
    if (!QUEUEABLE.has(type)) return { status: 'needs_hub' };
    const token = d.api.sessionToken();
    const staff_id = d.api.staffId();
    if (token === null || staff_id === null) return { status: 'needs_hub' };
    await ready;
    const entry = entryRecord({
      entry_id: newId(),
      command_type: type,
      payload, // copied here: the frozen cart (#35)
      queued_at: nextQueuedAt(),
      staff_id,
      device_id: d.device.id,
      ...(meta.table_id === undefined ? {} : { table_id: meta.table_id }),
      ...(meta.seating_id === undefined ? {} : { seating_id: meta.seating_id }),
      ...(meta.depends_on === undefined ? {} : { depends_on: meta.depends_on }),
      ...(meta.cart_sum === undefined ? {} : { cart_sum: meta.cart_sum }),
      label: meta.label,
      state: 'queued',
    });
    await write(entry);
    entries.push(entry);
    order();
    sessions.set(entry.entry_id, { token, staff_id });
    waiting.add(entry.entry_id);
    changed();
    try {
      const o = await settle(entry.entry_id);
      if (o?.kind === 'sent') return { status: 'sent', result: o.result as R };
      if (o?.kind === 'refused') return { status: 'refused', error: o.error };
      // kept in the log for "Send again" (a session that ended, a 4xx the log keeps): IR-12 `logged`
      if (o?.kind === 'log') return { status: 'queued', entry_id: entry.entry_id, logged: true };
      return { status: 'queued', entry_id: entry.entry_id };
    } finally {
      waiting.delete(entry.entry_id);
      outcomes.delete(entry.entry_id);
    }
  }

  function sendAgain<R>(entry_id: string): Promise<SendAgainResult<R>> {
    // a second tap while one is in flight is the same call (never a "missing" failure)
    const inFlight = againInFlight.get(entry_id);
    if (inFlight !== undefined) return inFlight as Promise<SendAgainResult<R>>;
    const call = sendAgainOnce<R>(entry_id).finally(() => againInFlight.delete(entry_id));
    againInFlight.set(entry_id, call as Promise<SendAgainResult>);
    return call;
  }

  async function sendAgainOnce<R>(entry_id: string): Promise<SendAgainResult<R>> {
    await ready;
    const e = entries.find((x) => x.entry_id === entry_id && x.state === 'log');
    if (e === undefined) return { status: 'log', reason: 'missing' };
    const token = d.api.sessionToken();
    const staff_id = d.api.staffId();
    if (token === null || staff_id === null) return { status: 'needs_person' };
    // the same command_id and payload, as the person signed in now (named on the button); always a replay
    const again: QueueEntry = { ...e, state: 'queued', staff_id };
    delete again.log_reason;
    delete again.log_details;
    entries = entries.map((x) => (x.entry_id === entry_id ? again : x));
    sessions.set(entry_id, { token, staff_id });
    attempted.add(entry_id);
    manual.add(entry_id);
    outcomes.delete(entry_id);
    changed();
    await write(again);
    const o = await settle(entry_id);
    outcomes.delete(entry_id);
    if (o?.kind === 'sent') return { status: 'sent', result: o.result as R };
    if (o?.kind === 'log') return { status: 'log', reason: o.reason };
    return { status: 'queued', entry_id };
  }

  return {
    enqueue,
    pendingFor: (table_id) => entries.filter((e) => e.state === 'queued' && e.table_id === table_id).length,
    notSentFor: (table_id) => entries.filter((e) => e.state === 'log' && e.log_reason === 'TABLE_SEATING_CHANGED' && e.table_id === table_id && e.command_type !== 'SubmitOrder').length,
    ordersNotSentFor: (table_id) => entries.filter((e) => e.state === 'log' && e.command_type === 'SubmitOrder' && ROUND_REFUSED.has(e.log_reason ?? '') && e.table_id === table_id).length,
    pendingCount: () => entries.filter((e) => e.state === 'queued').length,
    queued: () => entries.filter((e) => e.state === 'queued').map(entryRecord),
    waitingDay: (entry_id) => waitingDay.has(entry_id) && entries.some((e) => e.entry_id === entry_id && e.state === 'queued'),
    log: () => entries.filter((e) => e.state === 'log').map(entryRecord),
    drain,
    sendAgain,
    async discard(entry_id) {
      await ready;
      if (!entries.some((e) => e.entry_id === entry_id && e.state === 'log')) return;
      await drop(entry_id);
      // DN-B34: a discarded first takes no dependent with it silently — its lines come back "not sent"
      await refuseDependents(entry_id);
    },
    ready,
    adopt,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onSent(listener) {
      sentListeners.add(listener);
      return () => void sentListeners.delete(listener);
    },
    onDependsRefused(listener) {
      dependsListeners.add(listener);
      return () => void dependsListeners.delete(listener);
    },
    dispose() {
      off();
      offRemoved();
      offGone();
      if (adoptTimer !== null) clearInterval(adoptTimer);
      presence?.dispose();
    },
  };
}

/**
 * Review #156 (one tab sends its own entries): a BroadcastChannel `pos-queue` — works without a secure context, unlike
 * Web Locks. A page that loads asks once ("who") and waits `waitMs` for the open pages to name the queued entries they
 * hold; every page answers for as long as it is open. No BroadcastChannel → nobody else (wait 0).
 */
export function createBroadcastPresence(mine: () => string[], o: { waitMs?: number; name?: string; create?: (name: string) => BroadcastChannel | null } = {}): Presence {
  const create =
    o.create ??
    ((name: string) => {
      try {
        return typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null;
      } catch {
        return null;
      }
    });
  const channel = create(o.name ?? 'pos-queue');
  const pageId = newUlid();
  const waitMs = o.waitMs ?? 200;
  const heard = new Set<string>();
  const removedListeners = new Set<(ids: string[]) => void>();
  const goneListeners = new Set<() => void>();
  /** this page said bye (pagehide): it answers for nothing any more */
  let left = false;
  if (channel !== null) {
    channel.onmessage = (m: MessageEvent) => {
      const data = m.data as { type?: unknown; from?: unknown; ids?: unknown } | null;
      if (data === null || typeof data !== 'object' || data.from === pageId) return;
      const ids = Array.isArray(data.ids) ? data.ids.filter((id): id is string => typeof id === 'string') : [];
      if (data.type === 'who') {
        if (!left) channel.postMessage({ type: 'here', from: pageId, ids: mine() });
      }
      else if (data.type === 'here') for (const id of ids) heard.add(id);
      else if (data.type === 'removed') for (const l of [...removedListeners]) l(ids);
      else if (data.type === 'bye') for (const l of [...goneListeners]) l();
    };
  }
  // ⚠️ 00 v1.16 CR-7: a page that closes tells the others (a crash does not: their periodic check adopts its entries)
  const onPageHide = () => {
    left = true;
    channel?.postMessage({ type: 'bye', from: pageId });
  };
  // a page restored from the back/forward cache answers again
  const onPageShow = () => {
    left = false;
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
  }
  return {
    ownedElsewhere() {
      if (channel === null) return Promise.resolve(new Set<string>());
      // ⚠️ 00 v1.16 CR-7 (QA14-4): only the pages that answer THIS ask own entries (a page gone answers no more)
      heard.clear();
      channel.postMessage({ type: 'who', from: pageId });
      return new Promise((resolve) => setTimeout(() => resolve(new Set(heard)), waitMs));
    },
    announceRemoved(ids) {
      channel?.postMessage({ type: 'removed', from: pageId, ids });
    },
    onRemoved(listener) {
      removedListeners.add(listener);
      return () => void removedListeners.delete(listener);
    },
    onGone(listener) {
      goneListeners.add(listener);
      return () => void goneListeners.delete(listener);
    },
    leave: onPageHide,
    dispose() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('pageshow', onPageShow);
      }
      channel?.close();
    },
  };
}
