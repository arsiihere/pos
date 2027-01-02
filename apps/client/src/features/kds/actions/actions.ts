import { UNDO_DONE_MS } from '@pos/domain';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HubError, HubResult } from '../../../api/hub-admin';
import { reloadFirstError } from '../../../app/new-version';
import { newUlid } from '../../../app/ulid';
import { toKebab, type PageMeta } from '../../staff/api';
import type { KdsApi } from '../contracts';
import { answerWithin, SEND_ANSWER_MS } from '../../staff/orders/send/no-answer';
import { sendOrder } from '../station/parts';
import type { KdsRow } from '../store';
import { CONFIRM_MS } from './tap-rule';

// 03b v1.0.8 §3.2, §6.1–§6.5, §8, #72 (K3): the station commands on the station session, and the rules that turn a
// row's stage and a command's error into what the cook sees. Station commands are never queued (03b P5): a tap with
// no reply shows nothing (the Reconnecting banner, B06, covers a socket that is down).

export interface StationApiOptions {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  meta: PageMeta;
  deviceId: string;
  deviceToken: string;
  sessionToken: string;
  /** hub clock (S47) for the envelope's occurred_at */
  nowMs: () => number;
  newCommandId?: () => string;
  /** ⚠️ 03b v1.0.28 KQ13-4: how long one command waits for the hub (default SEND_ANSWER_MS, ≤ 10 s) */
  answerMs?: number;
  /** ⚠️ 12 v1.6 (QA, owner D-18; QA R3-22): true while the page is on an old build — every tap is refused on the screen */
  reloadFirst?: () => boolean;
}

/**
 * 00 §6.3 envelope on the station session: actor_id null (commands/route.ts: a station session has no staff).
 * D32 / M47: a tap whose reply was lost (no answer, or a 2xx without a body) is sent again with the **same**
 * command_id, so the hub replays its stored answer instead of acting twice — GiveMeMore is not stage-guarded, a second
 * id would pull a second line. The id is kept per command type + payload until the hub answers (any 2xx with a
 * result, or any error code); the next tap after that gets a new id. (KdsApi in contracts.ts has no command_id
 * parameter, so the api holds it.)
 */
export interface KdsStationApi extends KdsApi {
  /**
   * IR-15: any command on the station session (03c's `ReprintTicket`). With `commandId` the envelope carries exactly
   * that id — the caller keeps it across a lost reply (03c's reprinter, 00 M47), so a retry prints once; without it,
   * the id is kept per command type + payload until the hub answers, as for the station commands.
   */
  command<T>(commandType: string, payload: Record<string, unknown>, commandId?: string): Promise<HubResult<T>>;
  /** 12 v1.6 D-18: commands sent and not answered yet (the new-version reload waits for 0) */
  inFlight(): number;
}

export function createKdsApi(o: StationApiOptions): KdsStationApi {
  const pending = new Map<string, string>();
  /**
   * ⚠️ 03b v1.0.28 KQ13-4 (QA13-4 MAJOR): a command never waits forever — after `answerMs` with no answer (a stalled
   * link: no error, no reply) it ends as "no answer" (network) and its fetch is aborted; the id stays kept, so the next
   * try is the same command (D32 / M47: the hub replays, never acts twice).
   */
  let inFlight = 0;
  function command<T>(commandType: string, payload: object, given?: string): Promise<HubResult<T>> {
    if (o.reloadFirst?.() === true) return Promise.resolve({ ok: false, error: reloadFirstError() });
    const ctl = new AbortController();
    inFlight += 1;
    const answer = answerWithin(send<T>(commandType, payload, given, ctl.signal), o.answerMs ?? SEND_ANSWER_MS);
    void answer.then((r) => {
      inFlight -= 1;
      if (!r.ok && r.error.kind === 'network') ctl.abort();
    });
    return answer;
  }
  async function send<T>(commandType: string, payload: object, given: string | undefined, signal: AbortSignal): Promise<HubResult<T>> {
    const key = `${commandType} ${JSON.stringify(payload)}`;
    let commandId = given ?? pending.get(key);
    if (commandId === undefined) pending.set(key, (commandId = (o.newCommandId ?? newUlid)()));
    const answered = <R,>(r: HubResult<R>): HubResult<R> => {
      if (given === undefined && (r.ok || r.error.kind !== 'network')) pending.delete(key);
      return r;
    };
    let response: Response;
    try {
      response = await o.fetch(`/commands/${toKebab(commandType)}`, {
        method: 'POST',
        signal,
        headers: { Authorization: `Bearer ${o.deviceToken}`, 'X-Session-Token': o.sessionToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command_id: commandId,
          tenant_id: o.meta.tenantId,
          branch_id: o.meta.branchId,
          command_type: commandType,
          payload,
          occurred_at: Math.round(o.nowMs()),
          actor_id: null,
          device_id: o.deviceId,
        }),
      });
    } catch {
      return { ok: false, error: { kind: 'network' } };
    }
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) {
      const data = (body as { data?: { result?: T } } | null)?.data;
      if (data === undefined || data === null || !('result' in data)) return { ok: false, error: { kind: 'network' } };
      return answered({ ok: true, data: data.result as T });
    }
    const err = (body as { error?: { code?: unknown; details?: unknown } } | null)?.error;
    const code = typeof err?.code === 'string' ? err.code : 'INTERNAL_ERROR';
    const details = (typeof err?.details === 'object' && err.details !== null ? err.details : {}) as Record<string, unknown>;
    return answered({ ok: false, error: { kind: 'api', status: response.status, code, details } });
  }
  return {
    command: (commandType, payload, commandId) => command(commandType, payload, commandId),
    inFlight: () => inFlight,
    startItem: (p) => command('StartItem', p),
    doneItem: (p) => command('DoneItem', p),
    undoDone: (p) => command('UndoDone', p),
    giveMeMore: (p) => command('GiveMeMore', p),
    setLaneState: (p) => command('SetLaneState', p),
  };
}

/** 03b §3.3 completion modes (01a station config); null = not known yet (K4 reads it): Start, then Done */
export type CompletionMode = 'two_tap' | 'single_tap' | 'auto_done' | null;

export type RowButton = 'start' | 'done' | 'undo' | null;
/** a row's tap; ⚠️ 03b v1.0.43 KQ25-7: `start_done` = "Start and mark done" on a line not started */
export type RowAction = 'start' | 'done' | 'undo' | 'start_done';

/**
 * The one action a card shows (handoff PROMPT: "Start, then Done, then Undo m:ss"). From-stock lines and single-tap /
 * auto-done stations have Done only; a two-tap station starts first. A Done row inside UNDO_DONE_MS (from its hub
 * done_at) shows Undo.
 */
export function buttonFor(row: KdsRow, mode: CompletionMode, nowMs: number): RowButton {
  if (row.stage === 'done') return row.done_at !== null && nowMs - row.done_at < UNDO_DONE_MS ? 'undo' : null;
  if (row.stage === 'cooking') return 'done';
  if (row.stage !== 'added') return null;
  if (row.detail?.from_stock === true) return 'done';
  return mode === 'single_tap' || mode === 'auto_done' ? 'done' : 'start';
}

/** what is left of the Undo window, ms (≥ 0) */
export function undoLeft(row: KdsRow, nowMs: number): number {
  return row.done_at === null ? 0 : Math.max(0, UNDO_DONE_MS - (nowMs - row.done_at));
}

export type RowMessage =
  | { kind: 'confirm'; elapsed_ms: number; cook_ms: number }
  /** ⚠️ 03b v1.0.43 KQ25-7: Done on a line not started → "Not started yet · Start and mark done / Cancel" (was "Tap Start first") */
  | { kind: 'not_started'; fired: boolean }
  | { kind: 'line'; key: 'kds.gone' | 'kds.handed_over' | 'kds.undo_closed' | 'kds.not_this_station' | 'kds.not_saved'; tone: 'danger' | 'mute' }
  | { kind: 'changed'; stage: 'served' | 'removed' }
  | { kind: 'code'; code: string };

/**
 * ⚠️ 03b v1.0.43 KQ25-7 (QA25-7): THE rule for a Done the hub refused because the line is not started
 * (`409 ITEM_WRONG_STAGE { stage: 'added' }`, fired or not): the screen asks "Not started yet · Start and mark done /
 * Cancel" — never "Start now?" from a Done tap, never a silent no-op. `fired: false` = the line has not fired yet: its
 * Start is the early Start (KQ18-4: fires it with its ticket). Used by the KDS row, the Pass takeover row and the Pass line.
 */
export function notStartedOf(error: HubError): { kind: 'not_started'; fired: boolean } | null {
  if (error.kind !== 'api' || error.code !== 'ITEM_WRONG_STAGE' || error.details['stage'] !== 'added') return null;
  return { kind: 'not_started', fired: error.details['fired'] !== false };
}

/**
 * ⚠️ 03b v1.0.43 KQ25-7: a Done on this line needs a Start first — the hub's DoneItem rule (§3.2: a line not started is
 * done only when fired and from stock or at an `auto_done` station), read on the screen so the tap asks "Not started yet"
 * at once (and never "Not printed yet" first: its Start prints its ticket). `fired_at` absent (an older hub) = fired;
 * `mode` null (not known) = not auto_done.
 */
export function doneNeedsStart(line: { stage: string; from_stock: boolean; fired_at?: number | null }, mode: CompletionMode): boolean {
  if (line.stage !== 'added') return false;
  const fired = line.fired_at !== null;
  return !(fired && (line.from_stock || mode === 'auto_done'));
}

/**
 * 03b §3.2, brief §3.1.9 table: a refused tap → the row's inline line, or null for nothing. `409 ITEM_WRONG_STAGE
 * { stage: 'done' }` after this screen's own Done (the loser of two taps, #72) and `{ stage: 'cooking' }` on Start
 * (another screen started it; the event already moved the row) show nothing; so does a lost reply (B06).
 */
export function messageFor(action: 'start' | 'done' | 'undo', error: HubError): RowMessage | null {
  if (error.kind !== 'api') return null;
  const stage = typeof error.details['stage'] === 'string' ? error.details['stage'] : null;
  switch (error.code) {
    case 'ITEM_DONE_CONFIRM_REQUIRED': {
      const e = error.details['elapsed_ms'];
      const c = error.details['cook_ms'];
      return { kind: 'confirm', elapsed_ms: typeof e === 'number' ? e : 0, cook_ms: typeof c === 'number' ? c : 0 };
    }
    case 'ITEM_UNDO_WINDOW_CLOSED':
      return { kind: 'line', key: 'kds.undo_closed', tone: 'mute' };
    case 'ORDER_NOT_FOUND':
      return { kind: 'line', key: 'kds.gone', tone: 'danger' };
    case 'PERMISSION_DENIED':
      return { kind: 'line', key: 'kds.not_this_station', tone: 'danger' };
    case 'ITEM_WRONG_STAGE':
      if (stage === 'done' && action === 'done') return null;
      if (stage === 'cooking' && action === 'start') return null;
      if (stage === 'added' && action === 'done') return notStartedOf(error);
      if (stage === 'handed_over') return { kind: 'line', key: 'kds.handed_over', tone: 'mute' };
      if (stage === 'out_of_engine') return { kind: 'line', key: 'kds.gone', tone: 'danger' };
      if (stage === 'served') return { kind: 'changed', stage: 'served' };
      if (stage === 'removed' || stage === 'voided' || stage === 'returned') return { kind: 'changed', stage: 'removed' };
      return null;
    default:
      return { kind: 'code', code: error.code };
  }
}

// ------------------------------------------------------------------------------------------------ row state (React)

/** an inline line stays this long (⚠️ v1.0.42 KQ24-7: the early-Done ask: CONFIRM_MS, tap-rule.ts), then goes (brief §3.1.9: "gone after a few seconds"; B01 goes back after 5 s) */
export const MESSAGE_MS = 5_000;

export interface RowState {
  /** a tap was sent and has no reply yet: that button only shows busy, other rows still work */
  busy: 'start' | 'done' | 'undo' | null;
  msg: RowMessage | null;
}

const IDLE: RowState = { busy: null, msg: null };

export interface ActionTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** ⚠️ 03b v1.0.21 (QA-R3): the tap clock of the Done double tap (default: the device clock) */
  now?(): number;
}

/**
 * ⚠️ 03b v1.0.21 §3.2 (owner 2026-11-28 QA-R3, UX): a second Done tap within this long of the first counts as the
 * "Done already?" confirm — also when it lands while the first tap's answer is still on its way (the button stays
 * live while it is busy), so a double tap never needs a third.
 */
export const DONE_AGAIN_MS = 3_000;

/** ⚠️ 03b v1.0.55 KR4-7 (QA KR-7): after the last answer the hub's events may still be on their way: the parts stay one card */
export const SETTLE_MS = 1_000;

/** the result of a tap that acted on more than the tapped line (a batch load, §3.2) */
export type LoadResult = { kind: 'started' | 'done'; ids: string[] };

export function useKdsActions(api: KdsApi, timers: ActionTimers, onLoad: (r: LoadResult) => void) {
  const [rows, setRows] = useState<ReadonlyMap<string, RowState>>(() => new Map());
  const clears = useRef(new Map<string, unknown>());
  /** rows with a tap in flight: a second tap before the reply sends nothing (a ref, not render state) */
  const inFlight = useRef(new Set<string>());
  /** ⚠️ 03b v1.0.21 (QA-R3): when each row's plain Done tap in flight was made, and the rows tapped Done again in time */
  const doneAt = useRef(new Map<string, number>());
  const again = useRef(new Set<string>());
  /** ⚠️ 03b v1.0.26 KQ2-3: a confirm tap that landed while the row's refused Done was still in flight */
  const confirmNext = useRef(new Set<string>());
  const now = useCallback(() => timers.now?.() ?? Date.now(), [timers]);
  /** ⚠️ 03b v1.0.55 KR4-7 (QA KR-7): the parts of each grouped tap on its way, by the tapped row */
  const [moving, setMoving] = useState<ReadonlyMap<string, readonly string[]>>(() => new Map());
  const settles = useRef(new Set<unknown>());
  const loadRef = useRef(onLoad);
  loadRef.current = onLoad;
  useEffect(
    () => () => {
      for (const h of clears.current.values()) timers.clearTimeout(h);
      clears.current.clear();
      for (const h of settles.current) timers.clearTimeout(h);
      settles.current.clear();
    },
    [timers],
  );

  const set = useCallback(
    (id: string, next: Partial<RowState>) => {
      setRows((m) => new Map(m).set(id, { ...(m.get(id) ?? IDLE), ...next }));
      // ⚠️ KQ25-7: "Not started yet" is a dialog — it stays until answered (Cancel or Start and mark done)
      if (next.msg !== undefined && next.msg !== null) {
        const old = clears.current.get(id);
        if (old !== undefined) timers.clearTimeout(old);
        clears.current.delete(id);
      }
      if (next.msg !== undefined && next.msg !== null && next.msg.kind !== 'not_started') {
        clears.current.set(
          id,
          timers.setTimeout(
            () => {
              clears.current.delete(id);
              setRows((m) => new Map(m).set(id, { ...(m.get(id) ?? IDLE), msg: null }));
            },
            // ⚠️ 03b v1.0.42 KQ24-7: the ask's life is the one tap rule's (the Pass reads the same CONFIRM_MS)
            next.msg.kind === 'confirm' ? CONFIRM_MS : MESSAGE_MS,
          ),
        );
      }
    },
    [timers],
  );

  /**
   * 03b v1.0.11 §3.3 (STAB-5, owner Q1 = b): a grouped row's tap sends one command per part, in `sendOrder`, each
   * with its own command_id (the api keeps it per payload until the hub answers). A Done that needs a confirm stops
   * there: the row asks once and nothing else is sent. The row shows the first refusal; the batch notice shows when
   * an answer names more than its own part.
   */
  const run = useCallback(
    async (id: string, ids: readonly string[], action: RowAction, confirm: boolean, fired = true): Promise<void> => {
      set(id, { busy: action === 'start_done' ? 'done' : action, msg: null });
      let msg: RowMessage | null = null;
      let load: LoadResult | null = null;
      // ⚠️ 03b v1.0.22 §3.2 P4-2 (QA-R4): the load notice only when the answer names a line of another card (row)
      const named = (kind: LoadResult['kind'], _part: string, got: string[]) => {
        if (got.some((x) => !ids.includes(x))) load = { kind, ids: [...new Set([...(load?.ids ?? []), ...got])] };
      };
      // ⚠️ 03b v1.0.28 KQ13-4 (QA13-4): no answer → asked again once with the same command id (the api keeps it: the
      // hub's stored answer, never a second action); still none → "Not saved · try again" and the button is live again
      const twice = async <R,>(send: () => Promise<HubResult<R>>): Promise<HubResult<R>> => {
        const first = await send();
        if (first.ok || first.error.kind !== 'network') return first;
        const second = await send();
        if (!second.ok && second.error.kind === 'network') msg ??= { kind: 'line', key: 'kds.not_saved', tone: 'danger' };
        return second;
      };
      for (const part of ids) {
        // ⚠️ KQ13-4: one part not saved (no answer, twice) — the link is down: the rest of a grouped row is not tried now
        if (msg?.kind === 'line' && msg.key === 'kds.not_saved') break;
        if (action === 'start_done') {
          // ⚠️ 03b v1.0.43 KQ25-7: "Start and mark done" — Start (the early Start of a line not fired yet), then Done with
          // its confirm (the cook said it is done); a part another screen started meanwhile is simply marked done
          const st = await twice(() => api.startItem(fired ? { order_item_id: part } : { order_item_id: part, early: true }));
          const startedElsewhere = !st.ok && st.error.kind === 'api' && st.error.code === 'ITEM_WRONG_STAGE' && st.error.details['stage'] === 'cooking';
          if (!st.ok && !startedElsewhere) {
            msg ??= messageFor('start', st.error);
            continue;
          }
          if (st.ok) named('started', part, st.data.started);
          const r = await twice(() => api.doneItem({ order_item_id: part, confirm: true }));
          if (r.ok) named('done', part, r.data.done);
          else msg ??= messageFor('done', r.error);
        } else if (action === 'start') {
          const r = await twice(() => api.startItem({ order_item_id: part }));
          if (r.ok) named('started', part, r.data.started);
          else msg ??= messageFor('start', r.error);
        } else if (action === 'done') {
          const r = await twice(() => api.doneItem(confirm ? { order_item_id: part, confirm: true } : { order_item_id: part }));
          if (r.ok) named('done', part, r.data.done);
          else {
            const m = messageFor('done', r.error);
            if (m?.kind === 'confirm') {
              msg = m;
              break;
            }
            msg ??= m;
          }
        } else {
          const r = await twice(() => api.undoDone({ order_item_id: part }));
          if (!r.ok) msg ??= messageFor('undo', r.error);
        }
      }
      // ⚠️ 03b v1.0.21 (QA-R3): the row was tapped Done again within DONE_AGAIN_MS while this one was on its way: that
      // tap is the confirm — sent now, the inline question never shown
      if (action === 'done' && !confirm && msg?.kind === 'confirm' && again.current.delete(id)) return run(id, ids, 'done', true);
      set(id, { busy: null, msg });
      if (load !== null) loadRef.current(load);
    },
    [api, set],
  );

  /** one command per row at a time: a second tap before the reply sends nothing (a ref, independent of renders) */
  const tap = useCallback(
    async (row: KdsRow, action: RowAction, confirm = false, fired = true) => {
      const id = row.order_item_id;
      if (inFlight.current.has(id)) {
        // ⚠️ 03b v1.0.26 KQ2-3 (QA2 D2-28): the first tap on a shown "Done already?" is never lost — one landing while
        // the refused Done is still settling is sent as soon as it has
        if (action === 'done' && confirm) {
          confirmNext.current.add(id);
          return;
        }
        const first = doneAt.current.get(id);
        if (action === 'done' && first !== undefined && now() - first <= DONE_AGAIN_MS) again.current.add(id);
        return;
      }
      inFlight.current.add(id);
      if (action === 'done' && !confirm) doneAt.current.set(id, now());
      const ids = sendOrder(row, action === 'start_done' ? 'start' : action);
      if (ids.length > 1) setMoving((m) => new Map(m).set(id, ids));
      try {
        await run(id, ids, action, confirm, fired);
      } finally {
        if (ids.length > 1) {
          const h = timers.setTimeout(() => {
            settles.current.delete(h);
            // a newer tap on the row keeps its own
            setMoving((m) => (m.get(id) === ids ? new Map([...m].filter(([k]) => k !== id)) : m));
          }, SETTLE_MS);
          settles.current.add(h);
        }
        inFlight.current.delete(id);
        doneAt.current.delete(id);
        again.current.delete(id);
      }
      if (confirmNext.current.delete(id)) await tapRef.current(row, 'done', true);
    },
    [run, now, timers],
  );

  const tapRef = useRef(tap);
  tapRef.current = tap;

  /** ⚠️ KQ25-7: Cancel on "Not started yet" — the row as it was */
  const dismiss = useCallback((id: string) => set(id, { msg: null }), [set]);

  return { stateOf: (id: string): RowState => rows.get(id) ?? IDLE, tap, dismiss, together: [...moving.values()] };
}
