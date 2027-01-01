import type { AlertFamily } from '@pos/domain';
import type { AlertCard, AlertInboxRow, AlertLinkTarget, AlertLock, AlertView, RequestOutcome, WsAlertClosed } from '@pos/events';
import { BASE_GAIN, STEP_UP_GAIN, isSilent, soundFor, type AudioSink } from './sounds';

// 01d §8.1 / §8.3: the client's alert state: inbox rows, banners, the badge count and the sounds. Pure: the
// audio sink and the timers are injected. Fed by the `alert`, `alert_seen`, `alert_closed` frames, the
// `alerts` catch-up part / `alerts_open` (reconnect), and the inbox query.

/** §8.3: the urgent repeat until seen, and the reminder after seen or after the escalation step. */
export const URGENT_REPEAT_MS = 10_000;
export const REMINDER_MS = 120_000;
/** brief B01 (proposed): action and info banners hide into the badge by themselves. */
export const ACTION_BANNER_MS = 6_000;
export const INFO_BANNER_MS = 4_000;

type AlertCloseReason = WsAlertClosed['reason'];
type RequestDecision = NonNullable<WsAlertClosed['decision']>;

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AlertStoreDeps {
  sink: AudioSink;
  timers: Timers;
  /** G1-14d: kiosk, KDS and point tablets: one sound per step, then the badge only */
  alwaysOn: boolean;
  /**
   * ⚠️ 05 v1.0.86 QA23-4 (ruling QA9-5 "one clock"): the hub-aligned clock that stamps a live close (`closed_at` of an
   * `alert_closed` frame, which carries no time) — never the device's own clock. Absent: Date.now (tests, older shells).
   */
  now?: () => number;
}

/** Any row shape the hub sends: a frame view, a catch-up row, an `alerts_open` row (fewer fields), an inbox row. */
export interface IncomingRow {
  alert_id: string;
  kind: string;
  family: AlertFamily;
  step: number;
  escalation?: boolean | undefined;
  set?: AlertView['set'] | undefined;
  for_staff_id?: string | null | undefined;
  lock: AlertLock;
  card?: AlertCard | undefined;
  raised_at: number;
  outcome?: RequestOutcome | null | undefined;
  answers?: AlertView['answers'];
  needs_pin?: AlertView['needs_pin'];
  silent?: boolean | undefined;
  raised_device_id?: string | undefined;
  /** ⚠️ 05 v1.0.50 QD-12 (F32; 01d v1.3.15): on a `request_result` frame, who answered it by name */
  by_name?: string | null | undefined;
  /** ⚠️ 01d v1.3.24 (05 v1.0.62 QA9-8): the inbox / catch-up row's answer and closer, so a reload keeps them */
  decision?: RequestDecision | null | undefined;
  closed_by_name?: string | null | undefined;
  /** ⚠️ 05 v1.0.76 QA17 NIT 28 (01d inbox row, additive): when it closed */
  closed_at?: number | null | undefined;
  request_label_key?: string | null | undefined;
  /** ⚠️ 03b v1.0.55 KR4-3: a late dish's notice, since when its minutes count and why (lock-safe) */
  late?: AlertView['late'];
  /** v1.3 §3.13.1: the place the alert is about (lock-safe); null or absent → today's tap */
  target?: AlertLinkTarget | null | undefined;
  seen_by_me?: boolean | undefined;
  from_business_day?: string | null | undefined;
  moved_to_name?: string | null | undefined;
  for_staff_name?: string | null | undefined;
  state?: 'open' | 'closed' | undefined;
  close_reason?: AlertCloseReason | null | undefined;
  /** ⚠️ 14 v0.3 P-24 (08e P7-28): the inbox row's supplier facts; a socket frame never carries them */
  money?: AlertMoney | undefined;
}

export type AlertMoney = NonNullable<ReturnType<(typeof AlertInboxRow)['parse']>['money']>;

export interface AlertRow extends AlertView {
  /** ⚠️ 14 v0.3 P-24 (08e P7-28) */
  money?: AlertMoney;
  seen_by_me: boolean;
  /** BF-4: the business date of an alert from an earlier business day, listed without sound */
  from_business_day: string | null;
  moved_to_name: string | null;
  for_staff_name: string | null;
  state: 'open' | 'closed';
  close_reason: AlertCloseReason | null;
  /** from the `alert_closed` frame */
  decision: RequestDecision | null;
  by_name: string | null;
  /** ⚠️ 01d v1.3.8 (owner 2026-11-28 Q10): the close's note from the `alert_closed` frame (why it closed), else absent */
  close_note?: string | null;
  /** ⚠️ 05 v1.0.76 QA17 NIT 28: when it closed (the inbox row's, or the live alert_closed frame's arrival) */
  closed_at?: number | null;
}

export interface AlertSnapshot {
  /** newest first */
  rows: readonly AlertRow[];
  /** newest on top; the UI shows two and collapses the rest (DQ3) */
  banners: readonly AlertRow[];
  /** C02: open rows not seen by me, silent receipts included */
  unseen: number;
}

export interface AlertStore {
  onAlert(view: AlertView): void;
  onSeen(alertId: string): void;
  onClosed(frame: WsAlertClosed): void;
  /** the `alerts` catch-up part or `alerts_open`: the complete open set for this socket */
  onCatchUp(rows: readonly IncomingRow[]): void;
  /** the inbox query (a page): listed without any sound */
  onInbox(rows: readonly IncomingRow[]): void;
  /**
   * ⚠️ 05 v1.0.86 QA23-4: a business day opened or closed — the inbox's first page was re-read for the day that starts
   * at `dayStartMs` (hub ms, the day's `opened_at`). A row of an earlier day that the page no longer lists leaves, as
   * the hub's list (01d §6.7: rows since the latest BusinessDayOpened, plus open personal notices it lists).
   */
  keepDay(dayStartMs: number, listed: readonly string[]): void;
  /** tapped: seen here (the caller sends MarkAlertsSeen) */
  open(alertId: string): void;
  /**
   * §8.1 / G1-13e: the session changed (sign-in, sign-out, another person): drop every row, banner and timer, so
   * nothing of the last person (cards, personal notices, seen) stays. The shown set is kept, so a device-target
   * alert already heard here does not sound again.
   */
  reset(): void;
  snapshot(): AlertSnapshot;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

interface Live {
  repeat: unknown;
  banner: unknown;
  /** G1-14c: the escalation step was reached (one volume step-up, then the 2-min reminder) */
  escalated: boolean;
}

export function createAlertStore(deps: AlertStoreDeps): AlertStore {
  const rows = new Map<string, AlertRow>();
  const live = new Map<string, Live>();
  /** §8.1 m6: the in-memory shown set of `alert_id:step` */
  const shown = new Set<string>();
  let banners: string[] = [];
  const listeners = new Set<() => void>();
  let snap: AlertSnapshot | null = null;

  const liveOf = (id: string): Live => {
    let l = live.get(id);
    if (l === undefined) {
      l = { repeat: null, banner: null, escalated: false };
      live.set(id, l);
    }
    return l;
  };

  function changed(): void {
    snap = null;
    for (const fn of [...listeners]) fn();
  }

  /** The lock view of a row: no card (details) and none of the signed-in fields (AD-23, AD-165). */
  function lockOnly(row: AlertRow): AlertRow {
    const rest = { ...row };
    delete rest.card;
    delete rest.answers;
    delete rest.needs_pin;
    delete rest.raised_device_id;
    delete rest.money;
    return rest;
  }

  function merge(row: IncomingRow, replace = false): AlertRow {
    const held = rows.get(row.alert_id);
    // AD-163 (controller ruling): the latest server view wins: a lock-only frame, catch-up or alerts_open row
    // replaces a held card view; it is not merged with it. A card is shown again only when the server sends one
    const old = replace && held !== undefined ? lockOnly(held) : held;
    const next: AlertRow = {
      alert_id: row.alert_id,
      kind: row.kind,
      family: row.family,
      step: row.step,
      escalation: row.escalation ?? old?.escalation ?? false,
      set: row.set ?? old?.set ?? 'recipient',
      for_staff_id: row.for_staff_id ?? old?.for_staff_id ?? null,
      lock: row.lock,
      raised_at: row.raised_at,
      seen_by_me: row.seen_by_me === true || old?.seen_by_me === true,
      from_business_day: row.from_business_day ?? old?.from_business_day ?? null,
      moved_to_name: row.moved_to_name ?? old?.moved_to_name ?? null,
      for_staff_name: row.for_staff_name ?? old?.for_staff_name ?? null,
      state: row.state ?? old?.state ?? 'open',
      close_reason: row.close_reason ?? old?.close_reason ?? null,
      // ⚠️ 05 v1.0.62 QA9-8 (R9-8): the inbox row's decision and closer (01d v1.3.24) — a reload or a hub restart kept
      // only "Closed" when they came from the live alert_closed frame alone
      decision: row.decision ?? old?.decision ?? null,
      // ⚠️ 05 v1.0.50 QD-12 (F32): the request_result frame's own by_name (who answered) — it was dropped here
      by_name: row.by_name ?? (row.kind === 'request_result' ? null : (row.closed_by_name ?? null)) ?? old?.by_name ?? null,
      request_label_key: row.request_label_key ?? old?.request_label_key ?? null,
      closed_at: row.closed_at ?? old?.closed_at ?? null,
    };
    const late = row.late ?? old?.late;
    if (late !== undefined) next.late = late;
    const card = row.card ?? old?.card;
    if (card !== undefined) next.card = card;
    const money = row.money ?? old?.money;
    if (money !== undefined) next.money = money;
    const outcome = row.outcome !== undefined ? row.outcome : old?.outcome;
    if (outcome !== undefined) next.outcome = outcome;
    if (row.answers !== undefined) next.answers = row.answers;
    else if (old?.answers !== undefined) next.answers = old.answers;
    if (row.needs_pin !== undefined) next.needs_pin = row.needs_pin;
    else if (old?.needs_pin !== undefined) next.needs_pin = old.needs_pin;
    const silent = row.silent ?? old?.silent;
    if (silent !== undefined) next.silent = silent;
    const raisedDevice = row.raised_device_id ?? old?.raised_device_id;
    if (raisedDevice !== undefined) next.raised_device_id = raisedDevice;
    // v1.3 §3.13.1: lock-safe, so a lock-only replace keeps it; the latest view that carries the key wins
    const target = row.target !== undefined ? row.target : old?.target;
    if (target !== undefined) next.target = target;
    rows.set(row.alert_id, next);
    return next;
  }

  const gainOf = (id: string): number => (live.get(id)?.escalated === true ? STEP_UP_GAIN : BASE_GAIN);

  function stopRepeat(id: string): void {
    const l = live.get(id);
    if (l === undefined || l.repeat === null) return;
    deps.timers.clearTimeout(l.repeat);
    l.repeat = null;
  }

  function hideBanner(id: string): void {
    const l = live.get(id);
    if (l !== undefined && l.banner !== null) {
      deps.timers.clearTimeout(l.banner);
      l.banner = null;
    }
    banners = banners.filter((b) => b !== id);
  }

  /** §8.3 urgent: every 10 s until seen and before the escalation step; then every 2 min until closed. */
  function scheduleRepeat(id: string): void {
    stopRepeat(id);
    const row = rows.get(id);
    if (deps.alwaysOn || row === undefined || row.family !== 'urgent' || row.state !== 'open') return;
    if (isSilent(row) || row.from_business_day !== null) return;
    const l = liveOf(id);
    const ms = !row.seen_by_me && !l.escalated ? URGENT_REPEAT_MS : REMINDER_MS;
    l.repeat = deps.timers.setTimeout(() => {
      l.repeat = null;
      const now = rows.get(id);
      if (now === undefined || now.state !== 'open') return;
      deps.sink.play('urgent', gainOf(id));
      scheduleRepeat(id);
    }, ms);
  }

  /** A banner and the family's sound once (a new step, or a re-notify after a reconnect). */
  function notify(row: AlertRow): void {
    const sound = soundFor(row);
    if (sound !== null) deps.sink.play(sound, gainOf(row.alert_id));
    hideBanner(row.alert_id);
    banners = [row.alert_id, ...banners];
    const l = liveOf(row.alert_id);
    const hideAfter = deps.alwaysOn || row.family === 'action' ? ACTION_BANNER_MS : row.family === 'info' ? INFO_BANNER_MS : null;
    if (hideAfter !== null) {
      l.banner = deps.timers.setTimeout(() => {
        l.banner = null;
        banners = banners.filter((b) => b !== row.alert_id);
        changed();
      }, hideAfter);
    }
    scheduleRepeat(row.alert_id);
  }

  /** §8.3 G1-14c: the step-up only when the escalation step arrives before the person has seen the alert. */
  function markEscalated(row: IncomingRow): void {
    if (row.escalation === true && rows.get(row.alert_id)?.seen_by_me !== true) liveOf(row.alert_id).escalated = true;
  }

  function seen(id: string): void {
    const row = rows.get(id);
    if (row === undefined) return;
    if (!row.seen_by_me) rows.set(id, { ...row, seen_by_me: true });
    hideBanner(id);
    scheduleRepeat(id);
  }

  function close(id: string, patch: Partial<AlertRow>): void {
    const row = rows.get(id);
    if (row !== undefined) rows.set(id, { ...row, state: 'closed', ...patch });
    stopRepeat(id);
    hideBanner(id);
  }

  return {
    onAlert(view) {
      const old = rows.get(view.alert_id);
      if (old?.state === 'closed') return; // a late frame after the close
      const row = merge(view, view.card === undefined);
      markEscalated(view);
      const key = `${view.alert_id}:${view.step}`;
      if (!shown.has(key)) {
        shown.add(key);
        if (!isSilent(row)) notify(row); // §8.1: a silent kind is a row and a badge only
      }
      changed();
    },

    onSeen(alertId) {
      seen(alertId);
      changed();
    },

    onClosed(frame) {
      close(frame.alert_id, { close_reason: frame.reason, decision: frame.decision, by_name: frame.by_name, close_note: frame.note ?? null, closed_at: (deps.now ?? Date.now)() });
      changed();
    },

    onCatchUp(incoming) {
      const ids = new Set(incoming.map((r) => r.alert_id));
      // an open alert absent from the complete open set was closed while this socket was away
      for (const row of rows.values()) {
        if (row.state === 'open' && !ids.has(row.alert_id)) close(row.alert_id, {});
      }
      for (const r of incoming) {
        const before = rows.get(r.alert_id);
        const row = merge({ ...r, state: 'open' }, r.card === undefined);
        markEscalated(r);
        const key = `${r.alert_id}:${r.step}`;
        const fresh = !shown.has(key);
        shown.add(key);
        if (isSilent(row) || row.from_business_day !== null) {
          // §8.1 silent: never re-notified; BF-4: an earlier day's row is listed without sound
          stopRepeat(row.alert_id);
          continue;
        }
        // §8.1 m6: urgent / action, not shown before and not seen by me → re-notified once
        if (fresh && !row.seen_by_me && (row.family === 'urgent' || row.family === 'action')) notify(row);
        else if (row.seen_by_me && before?.seen_by_me !== true) seen(row.alert_id); // seen elsewhere meanwhile
        else if (row.family === 'urgent' && live.get(row.alert_id)?.repeat == null) scheduleRepeat(row.alert_id);
      }
      changed();
    },

    onInbox(incoming) {
      for (const r of incoming) {
        // AD-163: the latest server view wins; listing a row is not showing it (m6 shown set untouched)
        // ⚠️ 01d v1.3.48 IB-1: a page read before the close may arrive after it: a closed alert never opens again (as onAlert)
        const late = rows.get(r.alert_id)?.state === 'closed' && r.state !== 'closed';
        const row = merge(late ? { ...r, state: 'closed' } : r, r.card === undefined);
        markEscalated(r);
        if (row.state === 'closed') close(row.alert_id, {});
        else if (row.seen_by_me) hideBanner(row.alert_id);
      }
      changed();
    },

    keepDay(dayStartMs, listed) {
      const keep = new Set(listed);
      let dropped = false;
      for (const [id, row] of rows) {
        if (keep.has(id) || row.raised_at >= dayStartMs || row.state === 'open') continue; // an open alert stays until it closes
        stopRepeat(id);
        hideBanner(id);
        live.delete(id);
        rows.delete(id);
        dropped = true;
      }
      if (dropped) changed();
    },

    open(alertId) {
      seen(alertId);
      changed();
    },

    reset() {
      for (const id of live.keys()) {
        stopRepeat(id);
        hideBanner(id);
      }
      live.clear();
      rows.clear();
      banners = [];
      changed();
    },

    snapshot() {
      if (snap === null) {
        const all = [...rows.values()].sort((a, b) => b.raised_at - a.raised_at);
        snap = Object.freeze({
          rows: Object.freeze(all),
          banners: Object.freeze(banners.map((id) => rows.get(id)).filter((r): r is AlertRow => r !== undefined)),
          unseen: all.filter((r) => r.state === 'open' && !r.seen_by_me).length,
        });
      }
      return snap;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    dispose() {
      for (const id of live.keys()) {
        stopRepeat(id);
        hideBanner(id);
      }
      listeners.clear();
    },
  };
}
