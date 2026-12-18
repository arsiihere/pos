import { stationView, type EngineState } from '@pos/engine';
import type { WsNoTicketLines, WsNotPrintedLines, WsPrintedLines, WsPrintJob } from '@pos/events';
import { stationPrintModes } from '../print/api.js';
import { onPrintJobSettled } from '../print/settled.js';
import { KITCHEN_NOT_PRINTED, NOT_PRINTED_WHEN } from '../print/not-printed.js';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { devicePoint } from '../kds/contracts.js';
import type { SentJob } from '../print/worker.js';
import type { HubDeps } from '../server.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { registerCatchUp, type CatchUpPart, type SocketCtx } from './catch-up.js';
import { pointLineIds } from './point-catch-up.js';
import { wsHubFor, type WsHub } from './server.js';

// 03c §3.8, §6.9 (task c21): the `printed` tag data for 03b's screens.
// - Catch-up part `kds_printed` `{ order_item_ids }`: station sockets → their station; Pass sockets (staff sockets on a
//   device with a point, devicePoint) → their point's stations (branchConfig().stations[].point_id). The ids are every
//   line of each printed ticket (§3.1: an uncancelled kitchen / reprint job with sent_at set) that still has a line in
//   Now (stationView, memory) — done lines included, so a reconnecting Pass keeps their tag. 1 statement.
// - Frame `printed_lines { station_id, order_item_ids }` after each ack of a `kitchen` / `reprint` job: the ticket's
//   lines (1 statement), to the station's sockets and the Pass sockets of the station's point. Sent from the print
//   worker's `acked` hook (printedLinesAcked(db)), outside every transaction; a failed send is logged, never thrown.

const isEngineState = (s: unknown): s is EngineState =>
  typeof s === 'object' && s !== null && typeof (s as Partial<EngineState>).stations === 'object' && typeof (s as Partial<EngineState>).lines === 'object';

const PRINTED_NOW_SQL = `
SELECT all_l.order_item_id FROM ticket_lines all_l
 WHERE all_l.ticket_id IN (
   SELECT tl.ticket_id FROM json_each(?) j JOIN ticket_lines tl ON tl.order_item_id = j.value
    WHERE EXISTS (SELECT 1 FROM print_jobs p WHERE p.ticket_id = tl.ticket_id AND p.kind IN ('kitchen', 'reprint')
                     AND p.cancelled_at IS NULL AND p.sent_at IS NOT NULL))
 ORDER BY all_l.ticket_id, all_l.order_item_id`;

const TICKET_LINES_SQL = 'SELECT station_id, order_item_id FROM ticket_lines WHERE ticket_id = ? ORDER BY order_item_id';

const pointOfStation = (station_id: string): string | null => branchConfig()?.stations.find((s) => s.station_id === station_id)?.point_id ?? null;

const passPoint = (socket: Pick<SocketCtx, 'kind' | 'deviceId'>): string | null => {
  if (socket.kind !== 'staff') return null;
  try {
    return devicePoint(socket.deviceId);
  } catch {
    return null; // 03b's device map not built: not a Pass socket for us
  }
};

/** The stations a socket's `printed` tags cover (memory). */
function stationsOf(socket: SocketCtx): string[] {
  if (socket.kind === 'station') return socket.stationId === null ? [] : [socket.stationId];
  const point_id = passPoint(socket);
  if (point_id === null) return [];
  return (branchConfig()?.stations ?? []).filter((s) => s.point_id === point_id).map((s) => s.station_id).sort();
}

const nowIds = (state: EngineState, station_ids: readonly string[], now: number): string[] => station_ids.flatMap((id) => stationView(state, id, now).now.map((l) => l.order_item_id));

/** every line of the printed tickets with a line among `ids`; 1 statement (0 when `ids` is empty) */
function printedOf(db: Database.Database, ids: readonly string[]): string[] {
  if (ids.length === 0) return [];
  return db.prepare(PRINTED_NOW_SQL).pluck().all(JSON.stringify(ids)) as string[];
}

/** §3.8 `kds_printed` body: every line of the printed tickets with a Now line at `station_ids`; 1 statement (0 when nothing is in Now). */
export function printedNowIds(db: Database.Database, state: EngineState, station_ids: readonly string[], now: number): string[] {
  return printedOf(db, nowIds(state, station_ids, now));
}

/**
 * ⚠️ 03c v1.0.27 PQ15-1 (QA15-5 MAJOR): the lines a socket's tags cover — the stations' Now lines and, on a Pass socket,
 * every line still on its point (03b pointLineIds: a done line waiting at the Pass too). A card whose lines the Pass
 * finished (a screenless station's own Start / Done) kept no tag after a reconnect: it is in no station's Now.
 */
function tagIds(state: EngineState, socket: SocketCtx, station_ids: readonly string[], now: number): string[] {
  const ids = new Set(nowIds(state, station_ids, now));
  const point_id = passPoint(socket);
  if (point_id !== null) for (const id of pointLineIds(state, point_id, now)) ids.add(id);
  return [...ids];
}

// ⚠️ 03c v1.0.22 PQ10-2 (05 v1.0.65 QA10-2): the lines of unacked kitchen / reprint jobs that are NOT PRINTED (03c's
// one rule, NOT_PRINTED_WHEN) — of the given lines (catch-up: the Now lines) or of one printer (a failed send). 1 statement.
const NOT_PRINTED_LINES_SQL = (where: string): string => `
SELECT tl.station_id, tl.order_item_id, p.name AS printer_name
  FROM print_jobs pj
  JOIN ticket_lines tl ON tl.ticket_id = pj.ticket_id
  LEFT JOIN station_outputs so ON so.station_id = pj.station_id
  JOIN printers p ON p.printer_id = COALESCE(pj.printer_id, so.printer_id)
  LEFT JOIN printer_runtime pr ON pr.printer_id = p.printer_id
 WHERE pj.kind IN ('kitchen', 'reprint')
   AND ${KITCHEN_NOT_PRINTED('pj', NOT_PRINTED_WHEN('pj', 'pr'))} AND ${where}
   AND NOT EXISTS (SELECT 1 FROM print_jobs ok WHERE ok.ticket_id = pj.ticket_id AND ok.kind IN ('kitchen', 'reprint')
                     AND ok.acked_at IS NOT NULL AND ok.cancelled_at IS NULL AND ok.created_at >= pj.created_at)
 ORDER BY p.name, tl.order_item_id`;
const NOT_PRINTED_OF_LINES = NOT_PRINTED_LINES_SQL(`tl.order_item_id IN (SELECT value FROM json_each(?))`);
const NOT_PRINTED_OF_PRINTER = NOT_PRINTED_LINES_SQL(`p.printer_id = ?`);

const byPrinter = (rows: ReadonlyArray<{ order_item_id: string; printer_name: string }>): Array<{ printer_name: string; order_item_ids: string[] }> => {
  const by = new Map<string, string[]>();
  for (const r of rows) by.set(r.printer_name, [...(by.get(r.printer_name) ?? []), r.order_item_id]);
  return [...by].map(([printer_name, order_item_ids]) => ({ printer_name, order_item_ids }));
};

/** ⚠️ 03c v1.0.22 PQ10-2: `kds_printed.not_printed` — the Now lines at `station_ids` whose ticket did not print */
export function notPrintedNow(db: Database.Database, state: EngineState, station_ids: readonly string[], now: number): Array<{ printer_name: string; order_item_ids: string[] }> {
  return notPrintedOf(db, nowIds(state, station_ids, now));
}

function notPrintedOf(db: Database.Database, ids: readonly string[]): Array<{ printer_name: string; order_item_ids: string[] }> {
  if (ids.length === 0) return [];
  return byPrinter(db.prepare(NOT_PRINTED_OF_LINES).all(JSON.stringify(ids)) as Array<{ order_item_id: string; printer_name: string }>);
}

// ⚠️ 03c v1.0.30 PQ18-15 (QA18-15): of the given lines, those whose ticket ended with no paper because its lines were
// finished on a screen — a kitchen / reprint job cancelled `empty`, with no fold skip (not "Not printed") and no later
// job of the ticket printed or waiting. 1 statement.
const NO_TICKET_SQL = `
SELECT DISTINCT tl.order_item_id FROM json_each(?) j
  JOIN ticket_lines tl ON tl.order_item_id = j.value
  JOIN print_jobs pj ON pj.ticket_id = tl.ticket_id
 WHERE pj.kind IN ('kitchen', 'reprint') AND pj.cancelled_at IS NOT NULL AND pj.last_error = 'empty'
   AND NOT EXISTS (SELECT 1 FROM print_fold_skips nk WHERE nk.event_id = pj.job_id)
   AND NOT EXISTS (SELECT 1 FROM print_jobs o WHERE o.ticket_id = pj.ticket_id AND o.kind IN ('kitchen', 'reprint') AND o.cancelled_at IS NULL)
 ORDER BY tl.order_item_id`;

function noTicketOf(db: Database.Database, ids: readonly string[]): string[] {
  if (ids.length === 0) return [];
  return db.prepare(NO_TICKET_SQL).pluck().all(JSON.stringify(ids)) as string[];
}

export function printedPart(deps: Pick<HubDeps, 'clock'>): CatchUpPart {
  return {
    part: 'kds_printed',
    appliesTo: (socket) => (socket.kind === 'station' && socket.stationId !== null) || passPoint(socket) !== null,
    build: (db, raw, socket) => {
      if (!isEngineState(raw)) return null;
      const stations = stationsOf(socket);
      const now = deps.clock.branchNow();
      // ⚠️ 03c v1.0.22 PQ10-2: + the Now lines whose ticket did not print, by printer (additive)
      // ⚠️ 03c v1.0.27 PQ15-1: a Pass socket's lines are every line still on its point (tagIds)
      const ids = tagIds(raw, socket, stations, now);
      const body = { order_item_ids: printedOf(db, ids), not_printed: notPrintedOf(db, ids) };
      // ⚠️ 03c v1.0.28 PQ16-1 (QA16-26): a Pass socket also learns which of its point's stations print (1 statement), so
      // a line there with no ticket on paper yet (a batch line before its load starts, a line still in Next) shows
      // "Prints when started" (neutral) — never no chip at all
      if (passPoint(socket) === null) return body;
      // ⚠️ 03b v1.0.32 KQ17-2 (QA17-3, lead ruling 9 Dec): + `printer_only` — the printing stations with no screen output
      // (mode 'printer': paper is the cook's only notice), where the Pass asks "Not printed yet" (same statement)
      const modes = stationPrintModes(db, stations);
      // ⚠️ 03c v1.0.30 PQ18-15 (QA18-15): + `no_ticket` — the lines whose ticket will never print (done on a screen)
      return { ...body, printing: [...modes.keys()].sort(), printer_only: [...modes].filter(([, m]) => m === 'printer').map(([id]) => id).sort(), no_ticket: noTicketOf(db, ids) };
    },
  };
}

interface PrintedHost {
  db: Database.Database;
  ws: () => WsHub;
  log: { error(obj: Record<string, unknown>, msg: string): void } | null;
}

const hosts = new WeakMap<Database.Database, PrintedHost>();

/** §3.8 frame: after an ack of a kitchen / reprint job, `printed_lines` to the station's and its point's sockets. */
function sendPrinted(host: PrintedHost, job: Pick<SentJob, 'kind' | 'ticket_id'>): void {
  if ((job.kind !== 'kitchen' && job.kind !== 'reprint') || job.ticket_id === null) return;
  const rows = host.db.prepare(TICKET_LINES_SQL).all(job.ticket_id) as Array<{ station_id: string; order_item_id: string }>;
  if (rows.length === 0) return;
  const station_id = rows[0]!.station_id;
  const point_id = pointOfStation(station_id);
  const ws = host.ws();
  const sessions = ws
    .connectedSessions()
    .filter((s) => (s.kind === 'station' && s.stationId === station_id) || (point_id !== null && passPoint(s) === point_id))
    .map((s) => s.sessionId);
  if (sessions.length === 0) return;
  const frame: WsPrintedLines = { type: 'printed_lines', station_id, order_item_ids: rows.map((r) => r.order_item_id) };
  ws.sendToSessions(sessions, frame);
}

/**
 * ⚠️ 03c v1.0.22 PQ10-2 (05 v1.0.65 QA10-2): after a failed send of a kitchen / reprint job, `not_printed_lines` for every
 * line waiting on that printer, to each station's sockets and its point's Pass sockets (1 statement).
 */
function sendNotPrinted(host: PrintedHost, job: Pick<SentJob, 'kind' | 'printer_id'>): void {
  if (job.kind !== 'kitchen' && job.kind !== 'reprint') return;
  const rows = host.db.prepare(NOT_PRINTED_OF_PRINTER).all(job.printer_id) as Array<{ station_id: string; order_item_id: string; printer_name: string }>;
  if (rows.length === 0) return;
  const ws = host.ws();
  const connected = ws.connectedSessions();
  const stations = new Map<string, Array<{ order_item_id: string; printer_name: string }>>();
  for (const r of rows) stations.set(r.station_id, [...(stations.get(r.station_id) ?? []), r]);
  for (const [station_id, lines] of stations) {
    const point_id = pointOfStation(station_id);
    const sessions = connected.filter((c) => (c.kind === 'station' && c.stationId === station_id) || (point_id !== null && passPoint(c) === point_id)).map((c) => c.sessionId);
    if (sessions.length === 0) continue;
    for (const g of byPrinter(lines)) {
      const frame: WsNotPrintedLines = { type: 'not_printed_lines', station_id, order_item_ids: g.order_item_ids, printer_name: g.printer_name };
      ws.sendToSessions(sessions, frame);
    }
  }
}

/** ⚠️ 03c v1.0.30 PQ18-15: after a job cancelled `empty` (done on a screen), `no_ticket_lines` to the station and its point */
function sendNoTicket(host: PrintedHost, job: Pick<SentJob, 'kind' | 'ticket_id'>): void {
  if ((job.kind !== 'kitchen' && job.kind !== 'reprint') || job.ticket_id === null) return;
  const rows = host.db.prepare(TICKET_LINES_SQL).all(job.ticket_id) as Array<{ station_id: string; order_item_id: string }>;
  if (rows.length === 0) return;
  const station_id = rows[0]!.station_id;
  const point_id = pointOfStation(station_id);
  const ws = host.ws();
  const sessions = ws
    .connectedSessions()
    .filter((s) => (s.kind === 'station' && s.stationId === station_id) || (point_id !== null && passPoint(s) === point_id))
    .map((s) => s.sessionId);
  if (sessions.length === 0) return;
  const frame: WsNoTicketLines = { type: 'no_ticket_lines', station_id, order_item_ids: rows.map((r) => r.order_item_id) };
  ws.sendToSessions(sessions, frame);
}

/** ⚠️ 03c v1.0.30 PQ18-15: the print worker's `noTicket` hook for this hub db (no-op when c21 is not registered). */
export function noTicketLinesCancelled(db: Database.Database): (job: SentJob, at: number) => void {
  return (job) => {
    const host = hosts.get(db);
    if (host === undefined) return;
    try {
      sendNoTicket(host, job);
    } catch (err) {
      host.log?.error({ job_id: (job as Partial<SentJob>).job_id ?? null, err: (err as Error).message }, 'print.no_ticket_lines_failed');
    }
  };
}

/** The print worker's `failed` hook for this hub db (no-op when the server did not register c21). */
export function notPrintedLinesFailed(db: Database.Database): (job: SentJob, at: number) => void {
  return (job) => {
    const host = hosts.get(db);
    if (host === undefined) return;
    try {
      sendNotPrinted(host, job);
    } catch (err) {
      host.log?.error({ job_id: (job as Partial<SentJob>).job_id ?? null, err: (err as Error).message }, 'print.not_printed_lines_failed');
    }
  };
}

/** The print worker's `acked` hook for this hub db (no-op when the server did not register c21). */
export function printedLinesAcked(db: Database.Database): (job: SentJob, at: number) => void {
  return (job) => {
    const host = hosts.get(db);
    if (host === undefined) return;
    try {
      sendPrinted(host, job);
    } catch (err) {
      host.log?.error({ job_id: (job as Partial<SentJob>).job_id ?? null, err: (err as Error).message }, 'print.printed_lines_failed');
    }
  };
}

/** Called once per server from lane C4's register(): the catch-up part (removed on close) and the frame host. */
export function registerPrintCatchUp(app: FastifyInstance, deps: Pick<HubDeps, 'db' | 'clock'>): void {
  const stop = registerCatchUp(printedPart(deps));
  app.addHook('onClose', async () => stop());
  hosts.set(deps.db, { db: deps.db, ws: () => wsHubFor(app), log: app.log });
  // ⚠️ 03c v1.0.22 PQ10-4: a document job's final state to the staff sockets (the queuing screen ends its toast with it)
  const printerName = deps.db.prepare('SELECT name FROM printers WHERE printer_id = ?').pluck();
  const orderOf = deps.db.prepare('SELECT order_id FROM print_jobs WHERE job_id = ?').pluck();
  const off = onPrintJobSettled((job, _at, acked) => {
    if (job.kind === 'test') return; // a document, a kitchen ticket, a reprint: every screen that shows its state re-reads
    const ws = wsHubFor(app);
    const sessions = ws.connectedSessions().filter((c) => c.kind === 'staff').map((c) => c.sessionId);
    if (sessions.length === 0) return;
    // ⚠️ 03c v1.0.23 PQ11-1 (05 v1.0.68 QA11-2): a kitchen ticket's frame names its order (the counter's Send toast follows it)
    const order_id = job.kind === 'kitchen' || job.kind === 'reprint' ? ((orderOf.get(job.job_id) as string | null | undefined) ?? null) : null;
    const frame: WsPrintJob = { type: 'print_job', job_id: job.job_id, state: acked ? 'printed' : 'not_printed', printer_name: (printerName.get(job.printer_id) as string | undefined) ?? null, order_id };
    ws.sendToSessions(sessions, frame);
  });
  app.addHook('onClose', async () => off());
}
