import { stationView, type EngineState } from '@pos/engine';
import type { KdsStationBody, WsKdsLines } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { buildLineDetails } from '../kds/contracts.js';
import { stationHasPrinter } from '../print/api.js';
import type { HubDeps } from '../server.js';
import { registerCatchUp, type CatchUpPart } from './catch-up.js';
import { wsHubFor } from './server.js';
import { heldWithNewRule } from '../sync/order-rules.js';

// 03b §6.14, §6.16 (task b18): the `kds_station` catch-up part (station sockets, own station) and the `kds_lines` frame.
// - Body: day_open, sound_volume (default 70, §3.8), lanes (station_lanes, else all on over the labelled kds devices,
//   §3.7), Now = stationView(...).now with details, details = every planned line,
//   Next first (⚠️ 03b v1.0.55 KR4-6: Later too, was the Next lines only), so a reload can name a Later dish and what waits.
//   ⚠️ Changed by v1.0.6 (owner 2026-11-12, Q-20): has_printer from 03c's stationHasPrinter (03c v1.0.6 §3.8), so
//   the KDS shows its Reprint action only when true. 4 statements: settings + lanes 1, buildLineDetails 2,
//   stationHasPrinter 1 (was 3).
// - Frame: after every commit, per connected station socket, the details of the lines its station shows (Now and every
//   planned line) that this socket has not been given yet (by its catch-up or an earlier frame): once per id per socket.
//   The record is per session id and each catch-up (a new socket) replaces it.
//   ⚠️ Changed by v1.0.4 (owner 2026-11-11, B3-3): a line whose live units changed in the commit (ItemRemoved,
//   ItemVoided, LineWeightSet) is sent again to the sockets that already hold it, so its units and options
//   ("2 x No onion", §4.4) follow a partial removal.
//   One buildLineDetails (2 statements) per commit that adds or changes shown lines; 0 statements otherwise. Registered
//   after the engine host's hook, so a commit's `station_plan` goes first and the KDS shows a placeholder until the
//   details arrive (§3.3).

/**
 * ⚠️ Changed by v1.0.5 (owner 2026-11-12, B2-3) §3.3, §6.14: a Now row's `done_undone`, copied from the engine line
 * (03a v1.2.2: set by ItemDoneUndone, never cleared), so the KDS shows a "tap Done" cue on an undone `auto_done` line.
 * Memory only. Shared with the Pass catch-up's takeover bodies (§6.15).
 */
export const doneUndone = (state: EngineState, order_item_id: string): boolean => state.lines[order_item_id]?.done_undone ?? false;

/** §3.8: sound volume of a station with no StationScreenSet. */
export const DEFAULT_SOUND_VOLUME = 70;

const isEngineState = (s: unknown): s is EngineState =>
  typeof s === 'object' && s !== null && typeof (s as Partial<EngineState>).stations === 'object' && typeof (s as Partial<EngineState>).lines === 'object';

const SETTINGS_SQL = `
SELECT (SELECT sound_volume FROM kds_station_settings WHERE station_id = @id) AS sound_volume,
       (SELECT lane_count FROM station_lanes WHERE station_id = @id) AS lane_count,
       (SELECT lanes_on FROM station_lanes WHERE station_id = @id) AS lanes_on,
       (SELECT COUNT(*) FROM station_lanes WHERE station_id = @id) AS has_lanes,
       (SELECT COUNT(*) FROM devices WHERE station_id = @id AND device_type = 'kds' AND lane_label IS NOT NULL AND revoked_at IS NULL) AS labelled`;

/**
 * ⚠️ 03b v1.0.55 KR4-6: every planned line of the station (what the `kds_lines` frame sends, `shownLineIds`, without Now):
 * the Next lines first, then the later ones by their fire. Memory; shared with the Pass catch-up's takeover bodies.
 */
export function plannedLineIds(state: EngineState, station_id: string, view: Pick<ReturnType<typeof stationView>, 'now' | 'next'>): string[] {
  const next = view.next.map((l) => l.order_item_id);
  const seen = new Set([...next, ...view.now.map((l) => l.order_item_id)]);
  const later = [...(shownLineIds(state).get(station_id) ?? [])].filter((id) => !seen.has(id));
  later.sort((a, b) => (state.lines[a]!.fire_ms ?? 0) - (state.lines[b]!.fire_ms ?? 0) || (a < b ? -1 : 1));
  return [...next, ...later];
}

/** §6.14: the `kds_station` body (also the takeover frame's `view`, §3.6); 4 statements (v1.0.6 Q-20). */
export function kdsStationBody(db: Database.Database, state: EngineState, station_id: string, now: number): KdsStationBody {
  const s = db.prepare(SETTINGS_SQL).get({ id: station_id }) as {
    sound_volume: number | null;
    lane_count: number | null;
    lanes_on: number | null;
    has_lanes: number;
    labelled: number;
  };
  const view = stationView(state, station_id, now);
  const planned = plannedLineIds(state, station_id, view);
  const details = buildLineDetails(db, state, [...view.now.map((l) => l.order_item_id), ...planned]);
  const lane_count = s.has_lanes === 1 ? s.lane_count! : Math.max(1, s.labelled);
  return {
    station_id,
    day_open: state.business_day !== null && state.business_day.closed_at === null,
    sound_volume: s.sound_volume ?? DEFAULT_SOUND_VOLUME,
    has_printer: stationHasPrinter(db, [station_id]).has(station_id),
    lanes: { lanes_on: s.has_lanes === 1 ? s.lanes_on : lane_count, lane_count },
    now: view.now.flatMap((l) => {
      const d = details.get(l.order_item_id);
      // ⚠️ 03b v1.0.13 §3.3 (STAB-6, STAB-7): + the view's load_id (the round) and priority (the chip), memory
      return d === undefined
        ? []
        : [{ ...d, stage: l.stage, fired_at: l.fired_at, started_at: l.started_at, mark: l.mark, done_undone: doneUndone(state, l.order_item_id), load_id: l.load_id, priority: l.priority ?? null, planned_ready_ms: l.planned_ready_ms }]; // ⚠️ 03b v1.0.18 (owner 2026-11-28, BUG-25)
    }),
    details: planned.flatMap((id) => {
      const d = details.get(id);
      return d === undefined ? [] : [d];
    }),
  };
}

/** B3-3: the events that change a line's live units (02b §3.4: units − removed − voided; LineWeightSet re-reads it). */
const UNIT_CHANGES: ReadonlySet<string> = new Set(['ItemRemoved', 'ItemVoided', 'LineWeightSet', 'LinePriceSet']); // ⚠️ 12 v1.4 Q-1 (f)

/**
 * ⚠️ Changed by v1.0.8 (owner 2026-11-13, Q-47) §6.16: a table move changes the identifier a line shows (02a currentTableOf), so
 * the lines of the moved seatings are sent again to the sockets that hold them. The seatings come from the commit's TableMoved /
 * TablesMerged / SeatingSplit payloads (memory) — ⚠️ 03b v1.0.27 KQ12-1: and TableCleaned (reason 'cleaned'); the orders of those seatings are one `seating_orders` read (`orders` has no
 * seating id), made only in a commit with such an event: 1 statement, else 0. Shared with the Pass hook (point-catch-up.ts).
 */
export function tableMovedOrderIds(db: Database.Database, appended: readonly { event_type: string; payload: unknown }[]): Set<string> {
  const seatings = new Set<string>();
  for (const e of appended) {
    const p = e.payload as Record<string, string | null | undefined>;
    const ids =
      e.event_type === 'TableMoved'
        ? [p.seating_id]
        : e.event_type === 'TablesMerged'
          ? [p.into_seating_id, p.absorbed_seating_id]
          : e.event_type === 'SeatingSplit'
            ? [p.from_seating_id, p.new_seating_id]
            : // ⚠️ 03b v1.0.27 KQ12-1: a cleaned table's food not served is re-sent labelled "table cleared"
              e.event_type === 'TableCleaned' && p.reason === 'cleaned'
              ? [p.seating_id]
              : [];
    for (const id of ids) if (typeof id === 'string') seatings.add(id);
  }
  if (seatings.size === 0) return new Set();
  const rows = db.prepare('SELECT order_id FROM seating_orders WHERE seating_id IN (SELECT value FROM json_each(?))').all(JSON.stringify([...seatings])) as Array<{ order_id: string }>;
  return new Set(rows.map((r) => r.order_id));
}

/** The held ids (still shown) whose engine line belongs to one of `orders`: sent again after a table move. */
export function heldOfOrders(state: EngineState, had: ReadonlySet<string>, orders: ReadonlySet<string>): string[] {
  if (orders.size === 0) return [];
  return [...had].filter((id) => {
    const l = state.lines[id];
    return l !== undefined && orders.has(l.order_id);
  });
}

/**
 * ⚠️ 03b v1.0.54 TR-1 (08e QA P9-67): when a business day begins, a token of an earlier day gets its date (`tokenDate`), so
 * the held lines of every order without a table are sent again, once. A screen that stays signed in over the night would
 * else show the old Token 7 like today's. Memory; the details are the commit's one buildLineDetails. Shared with the Pass hook.
 */
export function heldOverDay(state: EngineState, had: ReadonlySet<string>, appended: readonly { event_type: string }[]): string[] {
  if (!appended.some((e) => e.event_type === 'BusinessDayOpened')) return [];
  return [...had].filter((id) => {
    const l = state.lines[id];
    return l !== undefined && state.orders[l.order_id]?.order_type !== 'dine_in';
  });
}

/** Per station, the lines it shows or will show: Now and every planned (unfired) line, in memory; one pass (03a HD-2). */
export function shownLineIds(state: EngineState): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const id in state.lines) {
    const l = state.lines[id]!;
    if (l.stage !== 'added' && l.stage !== 'cooking') continue;
    // ⚠️ 03b v1.0.26 KQ2-1 (QA2 D2-3): a held order's lines reach no KDS / Pass frame until sent (or fired by Paid)
    if (state.orders[l.order_id]?.held === true) continue;
    const ids = out.get(l.station_id);
    if (ids === undefined) out.set(l.station_id, new Set([id]));
    else ids.add(id);
  }
  return out;
}

export function kdsStationPart(deps: Pick<HubDeps, 'clock'>, onBuilt?: (sessionId: string, ids: readonly string[]) => void): CatchUpPart {
  return {
    part: 'kds_station',
    appliesTo: (socket) => socket.kind === 'station' && socket.stationId !== null,
    build: (db, raw, socket) => {
      if (!isEngineState(raw) || socket.stationId === null) return null;
      const body = kdsStationBody(db, raw, socket.stationId, deps.clock.branchNow());
      onBuilt?.(socket.sessionId, [...body.now.map((l) => l.order_item_id), ...body.details.map((l) => l.order_item_id)]);
      return body;
    },
  };
}

/** Called once per server from lane B3's register(). */
export function registerKdsCatchUp(app: FastifyInstance, deps: HubDeps): void {
  // Per station socket (session id): the ids whose details it holds. Host memory; a closed socket's entry is dropped
  // at the next commit. With two hubs in one process (tests only) the module-global catch-up registry builds every
  // hub's part, as engine-host/station-plan.ts notes; production runs one hub per process.
  const given = new Map<string, Set<string>>();
  const stopPart = registerCatchUp(
    // A catch-up starts a new socket (also a reconnect on the same session token): it replaces the record, so the
    // next commit sends that socket every shown line its catch-up did not carry (review of #30, item 1).
    kdsStationPart(deps, (sessionId, ids) => given.set(sessionId, new Set(ids))),
  );
  app.addHook('onClose', async () => stopPart());

  deps.writer.addAfterCommit((appended) => {
    const sessions = wsHubFor(app)
      .connectedSessions()
      .filter((s) => s.kind === 'station' && s.stationId !== null);
    const live = new Set(sessions.map((s) => s.sessionId));
    for (const id of given.keys()) if (!live.has(id)) given.delete(id);
    if (sessions.length === 0) return;
    const state = deps.state.get();
    if (!isEngineState(state)) return;

    // B3-3: lines whose live units changed in this commit (in memory, no statement).
    const changed = new Set<string>();
    for (const e of appended) {
      if (UNIT_CHANGES.has(e.event_type)) changed.add((e.payload as { order_item_id: string }).order_item_id);
    }

    // Q-47: the orders of the seatings a table event of this commit touched (1 statement, only with such an event).
    const moved = tableMovedOrderIds(deps.db, appended);

    const byStation = shownLineIds(state); // ⚠️ 03a HD-2: was one pass for each station with a screen
    const missing = new Map<string, string[]>(); // sessionId → ids to send
    const all = new Set<string>();
    for (const s of sessions) {
      const station_id = s.stationId!;
      const shown = byStation.get(station_id) ?? new Set<string>();
      const had = given.get(s.sessionId) ?? new Set<string>();
      // Keep only what the station still shows, so the memory stays bounded by the engine's lines.
      for (const id of had) if (!shown.has(id)) had.delete(id);
      given.set(s.sessionId, had);
      const gained = [...shown].filter((id) => !had.has(id));
      // Held and still shown (pruned above) with changed units → sent again.
      const resend = [...changed].filter((id) => had.has(id));
      const send = [...new Set([...gained, ...resend, ...heldOfOrders(state, had, moved), ...heldOverDay(state, had, appended), ...heldWithNewRule(had, appended)])].sort();
      if (send.length === 0) continue;
      missing.set(s.sessionId, send);
      for (const id of send) all.add(id);
    }
    if (all.size === 0) return;

    const details = buildLineDetails(deps.db, state, [...all]);
    const ws = wsHubFor(app);
    for (const s of sessions) {
      const ids = missing.get(s.sessionId);
      if (ids === undefined) continue;
      const lines = ids.flatMap((id) => {
        const d = details.get(id);
        return d === undefined ? [] : [d];
      });
      // Marked given even without details (a line 02b's tables do not hold yet): the KDS keeps its placeholder, and a
      // commit never re-reads it, so the 2-statement bound holds per commit.
      const had = given.get(s.sessionId)!;
      for (const id of ids) had.add(id);
      if (lines.length === 0) continue;
      const frame: WsKdsLines = { type: 'kds_lines', station_id: s.stationId!, lines };
      ws.sendToSessions([s.sessionId], frame);
    }
  });
}
