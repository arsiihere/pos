import { dishDue, dishLateAt, LATE_RULE_DEFAULTS, lateMinutes, pressStartAt } from '@pos/domain';
import { isOrderInEngine, type EngineLine, type EngineState } from '@pos/engine';
import { AlertDetailsBase, type AlertTarget, type PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { defineAlertKind } from '../alerts/kinds.js';
import { alerts, type CloseItem, type RaiseInput } from '../alerts/raise.js';
import type { TickDef } from '../alerts/tick.js';
import { tableLabel } from '../kds/details.js';
import { readOnlyDb } from './read-only-tx.js';
import { slipReaders } from './slip-readers.js';
import { screenStations } from '../kds/device-roles.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { lateDish } from '../orders/round-late.js';
import { lineLateRule } from '../sync/order-rules.js';
import { readSlipFacts } from './kinds.js';

// ⚠️ 03a v1.2.20 EF-2 (owner rulings 10 Dec 2026: record the truth, never fill data with an assumption, make problems
// visible). §3.3 and F §4.7 D33 stay (planning only, no event is invented): a fired line nobody has started counts from
// now, and a cooking line past its cook time occupies until now. A person is told instead, on the existing alert path
// (AlertRaised / AlertClosed, no new event):
// - `line_not_started`: a fired line of a two_tap station (a person taps Start: the cook on its KDS, or the Pass for a
//   printer-only station) still not started its "Press Start" minutes (`late.press_start_min`, usually 2) after its fire → "<table> · <item> not started" to whoever
//   operates the station: its KDS (a `device` target, the station's first paired KDS) when it has one, and the Pass point
//   that owns the station (step `point` from values.point_id).
// - `station_not_started`: once such a line is still not started its own cook time after its fire (never before
//   those minutes) → ONE manager notice per station grouping its lines, "Tandoor: 3 lines not started · 6 min"
//   (the oldest line's minutes since its fire, at the raise). A line joining the group raises it again (the old card
//   closes `obsolete`); it closes `done` once none is left.
// - `line_cooking_long`: ⚠️ Changed by 03b v1.0.55 KR4-3 (was: past twice its cook time): a started line on any station past
//   the alert of its own time (+ 50 %, at least 3 minutes, never before the branch's orange) → "<table> · <item> n min late
//   · <station>", or "… not served yet · n min late …" for a dish with nothing to cook, to the same people as above. Its
//   minutes count live from `late_since_ms`, the Pass's number.
// Each closes `done` once its condition no longer holds (started, done, served, removed, voided, out of the engine); a
// day close expires the rest (expires_at_day_close). One tick, `line_not_started`, registered right after fires_alerts
// (boot-steps.ts), in a transaction of its own:
// - due (in memory, 0 statements): the wanted set (the three rules on the engine state at now) differs from the host's
//   open set. The open set is read at the first pass with work after a start or a day close (something wanted, or a
//   commit that moved a line on).
// - intents: listOpen per kind (3) + the wanted lines' ItemAdded facts (1, only with a line to raise) + ⚠️ 03a v1.2.22
//   NS-2: the dine-in lines' current seating (1, only with a dine-in line to raise) + closeMany + raiseMany.

export const LINE_NOT_STARTED_KIND = 'line_not_started';
export const STATION_NOT_STARTED_KIND = 'station_not_started';
export const LINE_COOKING_LONG_KIND = 'line_cooking_long';

const KINDS = [LINE_NOT_STARTED_KIND, STATION_NOT_STARTED_KIND, LINE_COOKING_LONG_KIND] as const;

export const KitchenLineValues = z.object({
  order_id: z.string().min(1),
  /** ⚠️ 03a v1.2.21 NS-1: the cart line (part 1's id when 02b §3.2 step 4a split it into one-unit parts) */
  order_item_id: z.string().min(1),
  station_id: z.string().min(1),
  point_id: z.string().min(1),
  /** ⚠️ 03a v1.2.21 NS-1 (QA19-8): the cart line's parts on the card at its raise (absent on a card raised before v1.2.21) */
  order_item_ids: z.array(z.string().min(1)).min(1).optional(),
});
export type KitchenLineValues = z.infer<typeof KitchenLineValues>;
// ⚠️ 03a v1.2.21 NS-1 (QA19-8): + station_name — "Token 1 · 3 × Garlic Naan · Tandoor · not started"
// ⚠️ 03b v1.0.55 KR4-3: + the late dish's minutes, since when they count, and why (line_cooking_long only)
export const KitchenLineDetails = AlertDetailsBase.pick({ identifier: true, lines: true, station_name: true, minutes_late: true, late_since_ms: true, late_why: true });
export type KitchenLineDetails = z.infer<typeof KitchenLineDetails>;

export const StationNotStartedValues = z.object({
  station_id: z.string().min(1),
  order_item_ids: z.array(z.string().min(1)).min(1),
});
export type StationNotStartedValues = z.infer<typeof StationNotStartedValues>;
// ⚠️ 03a v1.2.22 (QA21-8): + lines — each cart line still not started, "T5 · Garlic Naan" × its units (the manager's
// Answer lists which tables and items, never only the time); absent on a card raised before v1.2.22
export const StationNotStartedDetails = AlertDetailsBase.pick({ station_name: true, quantity: true, minutes_late: true, lines: true });
/** ⚠️ 03a v1.2.22 (QA21-8): at most this many lines on the card (the oldest first); `quantity` keeps the whole count */
export const STATION_NOTICE_MAX_LINES = 12;
export type StationNotStartedDetails = z.infer<typeof StationNotStartedDetails>;

function lineKind(kind: string) {
  return defineAlertKind<KitchenLineValues, KitchenLineDetails>({
    kind,
    family: 'action',
    subject: 'order',
    // The station's KDS (raised target) and the Pass point that owns it (values.point_id); a station with no KDS raises
    // at the point itself, so its second recipient is the same Pass.
    steps: [{ at: { ms: 0 }, to: [{ target: 'raised_target', set: 'recipient' }, { target: { kind: 'point', from_value: 'point_id' }, set: 'recipient' }] }],
    closes_on: 'owner',
    values_schema: KitchenLineValues,
    details_schema: KitchenLineDetails,
    lead_fallback: false,
    expires_at_day_close: true,
    silent: false,
    labels: { card: `alert.${kind}.card`, lock: `alert.${kind}.lock` },
    link: (v) => ({ type: 'order_line', order_id: v.order_id, order_item_id: v.order_item_id }),
    request: null,
  });
}

export const LINE_NOT_STARTED = lineKind(LINE_NOT_STARTED_KIND);
export const LINE_COOKING_LONG = lineKind(LINE_COOKING_LONG_KIND);

export const STATION_NOT_STARTED = defineAlertKind<StationNotStartedValues, StationNotStartedDetails>({
  kind: STATION_NOT_STARTED_KIND,
  family: 'action',
  subject: 'station',
  steps: [{ at: { ms: 0 }, to: [{ target: 'raised_target', set: 'recipient' }] }],
  closes_on: 'owner',
  values_schema: StationNotStartedValues,
  details_schema: StationNotStartedDetails,
  lead_fallback: false,
  expires_at_day_close: true,
  silent: false,
  labels: { card: 'alert.station_not_started.card', lock: 'alert.station_not_started.lock' },
  link: () => null,
  request: null,
});

interface OpenNotice {
  alert_id: string;
  /** station_not_started: the lines on the card at its raise; [] for a line notice. */
  ids: readonly string[];
}

// The host's open notices, dedupe_key → notice; null = not loaded (a start, or after a day close).
let open: Map<string, OpenNotice> | null = null;
// Keys whose notice could not be built (values / details failing the schema): not tried again until a restart, so they
// never keep the tick due every pass.
let skipped = new Set<string>();
// While the open set is not loaded: a commit moved a line on, so a notice raised before a restart may need closing.
let touched = false;

export function resetNotStarted(): void {
  open = null;
  skipped = new Set();
  touched = false;
}

const MOVES_ON: ReadonlySet<string> = new Set(['ItemStarted', 'ItemDone', 'ItemServed', 'ItemRemoved', 'ItemVoided']);

/** The writer's after-commit hook: a day close expires the notices (the open set is read again); a line moving on. */
export function noteNotStartedFacts(appended: readonly PosEvent[]): void {
  if (appended.some((e) => e.event_type === 'BusinessDayClosed')) {
    open = null;
    touched = false;
  }
  // ⚠️ 23 v0.2 E-13: new late times may end a notice too
  if (open === null && appended.some((e) => MOVES_ON.has(e.event_type) || e.event_type === 'BranchConfigApplied')) touched = true;
}

const isEngineState = (s: unknown): s is EngineState =>
  typeof s === 'object' && s !== null && typeof (s as Partial<EngineState>).stations === 'object' && typeof (s as Partial<EngineState>).lines === 'object';

function stationCfg(state: EngineState, station_id: string) {
  return state.config?.stations.find((s) => s.station_id === station_id);
}

/** A fired line nobody has started, of a two_tap station with a point, in the engine at now. Memory. */
function waitingStart(state: EngineState, line: EngineLine, now: number): boolean {
  if (line.stage !== 'added' || line.fired_at === null) return false;
  const cfg = stationCfg(state, line.station_id);
  return (cfg?.completion_mode ?? 'two_tap') === 'two_tap' && (cfg?.point_id ?? null) !== null && isOrderInEngine(state, line.order_id, now);
}

/** A started dish late enough for the alert by its own time (`@pos/domain` dishLateAt), a "Ready at once" one too, on a
 *  station with a point, in the engine at now. */
function cookingLong(state: EngineState, line: EngineLine, now: number): boolean {
  if (line.stage !== 'cooking') return false;
  const at = dishLateAt(lateDish(line));
  if (at === null || at.alert === null || now < at.alert) return false;
  return (stationCfg(state, line.station_id)?.point_id ?? null) !== null && isOrderInEngine(state, line.order_id, now);
}

/** ⚠️ 03b v1.0.55 KR4-3: the minutes of a cart line's pieces: the one due first. */
function lateOf(state: EngineState, ids: readonly string[], now: number): Pick<KitchenLineDetails, 'minutes_late' | 'late_since_ms' | 'late_why'> {
  const dishes = ids.map((id) => lateDish(state.lines[id]!));
  const due = Math.min(...dishes.map((d) => dishDue(d)!));
  return { minutes_late: lateMinutes(now, due), late_since_ms: due, late_why: dishes[0]!.cooked ? 'cooking' : 'not_served' };
}

interface Wanted {
  kind: (typeof KINDS)[number];
  /** a line notice: its cart line (part 1's id); a station notice: its station. */
  id: string;
  /** its engine lines, sorted: the station's (station_not_started), the cart line's parts in this state (a line notice). */
  ids: string[];
}

// ⚠️ 03a v1.2.21 NS-1 (QA19-8): 02b §3.2 step 4a sends a cart line of quantity n as n one-unit parts, part k = `<id>-p<k>`
// (expand-parts.ts partId); a notice is per cart line, not per piece. A line is a part of `<id>` when `<id>` is a line of
// the same order on the same station. Memory.
const PART = /^(.+)-p([2-9]|[1-9][0-9]+)$/;
function cartLineOf(state: EngineState, line: EngineLine): string {
  const m = PART.exec(line.order_item_id);
  const first = m === null ? undefined : state.lines[m[1]!];
  return first !== undefined && first.order_id === line.order_id && first.station_id === line.station_id ? first.order_item_id : line.order_item_id;
}

/** The usual "Press Start" instant, for a dish whose own is switched off. */
const usualPressStart = (fired_at: number): number => pressStartAt(fired_at, LATE_RULE_DEFAULTS)!;

/** ⚠️ 23 v0.2 E-13: the dish has not moved on, only its limit has: such a notice closes as `obsolete`, never as "done". */
function stillThere(state: EngineState, key: string, notice: OpenNotice, now: number): boolean {
  const cooking = key.startsWith(`${LINE_COOKING_LONG_KIND}:`);
  return notice.ids.some((id) => {
    const line = state.lines[id];
    return line !== undefined && (cooking ? line.stage === 'cooking' && isOrderInEngine(state, line.order_id, now) : waitingStart(state, line, now));
  });
}

/** The notices the state wants at now, by dedupe_key. Memory, one read of the lines. */
function wanted(state: EngineState, now: number): Map<string, Wanted> {
  const out = new Map<string, Wanted>();
  const byStation = new Map<string, string[]>();
  const add = (kind: typeof LINE_NOT_STARTED_KIND | typeof LINE_COOKING_LONG_KIND, line: EngineLine): void => {
    const root = cartLineOf(state, line);
    const key = `${kind}:${root}`;
    const w = out.get(key);
    if (w === undefined) out.set(key, { kind, id: root, ids: [line.order_item_id] });
    else w.ids.push(line.order_item_id);
  };
  for (const id of Object.keys(state.lines).sort()) {
    const line = state.lines[id]!;
    if (waitingStart(state, line, now)) {
      // ⚠️ 23 v0.2 E-10, E-11: the dish's own "Press Start" minutes; off = no notice of the line, and the station's comes at
      // the dish's own time, at least the usual minutes
      const rule = lineLateRule(id);
      const press = pressStartAt(line.fired_at!, rule);
      if (press !== null && now >= press) add(LINE_NOT_STARTED_KIND, line);
      if (now >= Math.max(line.fired_at! + line.cook_ms, press ?? usualPressStart(line.fired_at!))) {
        const list = byStation.get(line.station_id) ?? [];
        list.push(id);
        byStation.set(line.station_id, list);
      }
    } else if (cookingLong(state, line, now)) add(LINE_COOKING_LONG_KIND, line);
  }
  for (const [station_id, ids] of byStation) out.set(`${STATION_NOT_STARTED_KIND}:${station_id}`, { kind: STATION_NOT_STARTED_KIND, id: station_id, ids });
  return out;
}

/**
 * An open notice the wanted set no longer keeps as is: gone, or a card missing a line now in its group (a station card;
 * ⚠️ 03a v1.2.21 NS-1: a cart line's card missing a part — a card raised before v1.2.21 lists none, so it counts as the
 * line itself).
 */
function stale(notice: OpenNotice, want: Wanted | undefined, key: string): boolean {
  if (want === undefined) return true;
  const has = notice.ids.length === 0 && !key.startsWith(`${STATION_NOT_STARTED_KIND}:`) ? [want.id] : notice.ids;
  return want.ids.some((id) => !has.includes(id));
}

// The card's table: a dine-in order's table name (the client shows "T12"), a takeaway token ("#7") or a car number —
// as the slip's table_code (fires-alerts-tick tableCodeOf). Memory.
// ⚠️ 03a v1.2.22 NS-2 (QA21-7): a dine-in order seated at joined tables names them all, primary first ("T5 + T6", 02a
// currentTableOf as the slip's table_label reads it); one table stays its name ("12", shown "T12").
type Seats = ReadonlyMap<string, { primary_table_id: string; table_ids: readonly string[] }>;
function tableCodeOf(state: EngineState, order_id: string, idents: ReadonlyMap<string, string>, seats: Seats): string | null {
  const order = state.orders[order_id];
  if (order?.order_type !== 'dine_in') return idents.get(order_id) ?? null;
  const names = new Map((branchConfig()?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  const current = seats.get(order_id);
  if (current !== undefined && current.table_ids.length > 1) {
    const ids = [current.primary_table_id, ...current.table_ids.filter((t) => t !== current.primary_table_id)];
    return ids.map((t) => tableLabel(names.get(t) ?? t)).join(' + ');
  }
  const table_id = current?.primary_table_id ?? order.table_id;
  if (table_id === null) return null;
  return names.get(table_id) ?? table_id;
}

/** ⚠️ 03a v1.2.22 NS-2: the current seating of the dine-in orders among `order_ids` — 1 statement, none without one
 *  (or with the 02a readers not registered, §4.4 stub). */
function seatsOf(db: Database.Database, state: EngineState, order_ids: readonly string[]): Seats {
  const readers = slipReaders();
  const ids = [...new Set(order_ids.filter((id) => state.orders[id]?.order_type === 'dine_in'))];
  if (readers === null || ids.length === 0) return new Map();
  return readers.currentTableOf(readOnlyDb(db), ids);
}

/**
 * ⚠️ 03a v1.2.22 (QA21-8): the station notice's lines — one per cart line (a line's one-unit parts `<id>-p<k>` together),
 * "<table> · <item>" × its units, oldest fire first, at most STATION_NOTICE_MAX_LINES. 0 statements (the tick's read).
 */
function stationLines(state: EngineState, ids: readonly string[], read: ReturnType<typeof readSlipFacts>, seats: Seats): Array<{ name: string; quantity: number; state: string }> {
  const byCart = new Map<string, { name: string; quantity: number; state: string; fired: number }>();
  for (const id of ids) {
    const line = state.lines[id];
    if (line === undefined) continue;
    const base = id.replace(/-p\d+$/, '');
    const item = read.facts.get(id)?.name || read.facts.get(base)?.name || id;
    const code = tableCodeOf(state, line.order_id, read.idents, seats); // lead merge QA21: joined tables (NS-2) on station lines too
    const where = code === null ? null : state.orders[line.order_id]?.order_type === 'dine_in' ? tableLabel(code) : code;
    const key = `${line.order_id}:${base}`;
    const had = byCart.get(key);
    const units = Math.max(1, line.units);
    if (had !== undefined) {
      had.quantity += units;
      had.fired = Math.min(had.fired, line.fired_at ?? had.fired);
    } else byCart.set(key, { name: (where === null ? item : `${where} · ${item}`).slice(0, 60), quantity: units, state: line.stage, fired: line.fired_at ?? 0 });
  }
  return [...byCart.values()]
    .sort((a, b) => a.fired - b.fired || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, STATION_NOTICE_MAX_LINES)
    .map(({ name, quantity, state }) => ({ name, quantity, state }));
}

/** The station's KDS when it has one (its first paired device), else the Pass point itself. */
function operatorTarget(station_id: string, point_id: string): AlertTarget {
  const kds = [...(screenStations().get(station_id) ?? [])].sort()[0];
  return kds === undefined ? { kind: 'point', point_id } : { kind: 'device', device_id: kds };
}

export const notStartedTick: TickDef = {
  name: 'line_not_started',
  due(_db, state, now) {
    if (!isEngineState(state)) return false;
    const want = wanted(state, now);
    // Not loaded (a start, a day close): read it only when there is work — something wanted, or a line that moved on
    // (01d idle rule: an idle pass opens no transaction).
    if (open === null) return touched || [...want.keys()].some((key) => !skipped.has(key));
    for (const [key, notice] of open) if (stale(notice, want.get(key), key)) return true;
    for (const key of want.keys()) if (!open.has(key) && !skipped.has(key)) return true;
    return false;
  },
  intents(tx, state, now) {
    if (!isEngineState(state)) return [];
    const ctx = alerts.tickCtx(tx, now);
    const current = new Map<string, OpenNotice>();
    for (const kind of KINDS) {
      for (const a of alerts.listOpen(tx.db, { kind })) {
        const ids = (a.values as { order_item_ids?: unknown }).order_item_ids;
        current.set(a.dedupe_key ?? a.alert_id, { alert_id: a.alert_id, ids: Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [] });
      }
    }
    const want = wanted(state, now);
    const closes: CloseItem[] = [];
    const closedKeys = new Set<string>();
    for (const [key, notice] of current) {
      const w = want.get(key);
      if (!stale(notice, w, key)) continue;
      closes.push({ alert_id: notice.alert_id, reason: w === undefined && !stillThere(state, key, notice, now) ? 'done' : 'obsolete' });
      closedKeys.add(key);
    }
    const toRaise = [...want].filter(([key]) => (!current.has(key) || closedKeys.has(key)) && !skipped.has(key));
    const failed: string[] = [];
    const inputs: RaiseInput[] = [];
    const raisedKeys: Array<{ key: string; ids: string[] }> = [];
    // ⚠️ 03a v1.2.22 (QA21-8): a station notice names its lines too — their facts in the same one read
    const lineIds = toRaise.flatMap(([, w]) => (w.kind === STATION_NOT_STARTED_KIND ? w.ids : [w.id]));
    const read = lineIds.length > 0 ? readSlipFacts(tx.db as Database.Database, state, lineIds.map((id) => state.lines[id]!.order_id)) : null;
    const seats = lineIds.length > 0 ? seatsOf(tx.db as Database.Database, state, lineIds.map((id) => state.lines[id]!.order_id)) : new Map();
    for (const [key, w] of toRaise) {
      if (w.kind === STATION_NOT_STARTED_KIND) {
        const cfg = stationCfg(state, w.id);
        const oldest = Math.min(...w.ids.map((id) => state.lines[id]!.fired_at!));
        const values: StationNotStartedValues = { station_id: w.id, order_item_ids: w.ids };
        const details: StationNotStartedDetails = {
          station_name: (cfg?.name ?? w.id).slice(0, 40),
          quantity: w.ids.length,
          minutes_late: Math.max(0, Math.floor((now - oldest) / 60_000)),
          lines: stationLines(state, w.ids, read!, seats),
        };
        if (!STATION_NOT_STARTED.values_schema.safeParse(values).success || !STATION_NOT_STARTED.details_schema!.safeParse(details).success) {
          failed.push(key);
          continue;
        }
        inputs.push({
          kind: STATION_NOT_STARTED_KIND,
          subject: { stream_type: 'station', stream_id: w.id },
          target: { kind: 'managers' },
          values,
          display: { kind_label_key: STATION_NOT_STARTED.labels.lock },
          details,
          dedupe_key: key,
        });
        raisedKeys.push({ key, ids: w.ids });
        continue;
      }
      const line = state.lines[w.id]!;
      const cfg = stationCfg(state, line.station_id)!;
      const point_id = cfg.point_id!;
      const values: KitchenLineValues = { order_id: line.order_id, order_item_id: w.id, station_id: line.station_id, point_id, order_item_ids: w.ids };
      const table_code = tableCodeOf(state, line.order_id, read!.idents, seats);
      const identifier = table_code === null ? null : state.orders[line.order_id]?.order_type === 'dine_in' ? table_code.split(' + ').map(tableLabel).join(' + ') : table_code;
      // ⚠️ 03a v1.2.21 NS-1 (QA19-8): the pieces of the cart line in this state ("3 × Garlic Naan") and the station
      const quantity = w.ids.reduce((n, id) => n + Math.max(1, state.lines[id]!.units), 0);
      const details: KitchenLineDetails = {
        ...(identifier === null ? {} : { identifier }),
        lines: [{ name: read!.facts.get(w.id)?.name || w.id, quantity, state: line.stage }],
        station_name: (cfg.name ?? line.station_id).slice(0, 40),
        ...(w.kind === LINE_COOKING_LONG_KIND ? lateOf(state, w.ids, now) : {}),
      };
      const kind = w.kind === LINE_NOT_STARTED_KIND ? LINE_NOT_STARTED : LINE_COOKING_LONG;
      if (!kind.values_schema.safeParse(values).success || !kind.details_schema!.safeParse(details).success) {
        failed.push(key);
        continue;
      }
      inputs.push({
        kind: w.kind,
        subject: { stream_type: 'order', stream_id: line.order_id },
        target: operatorTarget(line.station_id, point_id),
        values,
        display: { kind_label_key: kind.labels.lock, table_code },
        details,
        dedupe_key: key,
      });
      raisedKeys.push({ key, ids: w.ids });
    }
    const drafts = closes.length > 0 ? alerts.closeMany(ctx, closes) : [];
    if (drafts.length > 0 && inputs.length > 0) {
      tx.append(drafts);
      drafts.length = 0;
    }
    const results = inputs.length > 0 ? alerts.raiseMany(ctx, inputs) : [];
    const next = new Map(current);
    for (const key of closedKeys) next.delete(key);
    results.forEach((r, i) => {
      drafts.push(...r.events);
      next.set(raisedKeys[i]!.key, { alert_id: r.alert_id, ids: raisedKeys[i]!.ids });
    });
    tx.onCommit(() => {
      open = next;
      touched = false;
      for (const key of failed) skipped.add(key);
    });
    return drafts;
  },
};
