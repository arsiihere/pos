import type { EngineState } from '@pos/engine';
import type { PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import type { HubDeps } from '../server.js';

// ⚠️ 03b v1.0.55 KR4-2, KR4-6: the menu name of every open kitchen line, in the hub's memory. The engine keeps no names
// (D7), and the station plan, the table tile and the late facts read the state with 0 statements; so the names come from
// each commit's ItemAdded, and once from `order_lines` when the hub starts.

let names = new Map<string, string>();
/** ⚠️ 23 v0.2 E-11a: the dish (item) of every open kitchen line, kept the same way */
let items = new Map<string, string>();

/** The line's name, or null when this hub does not hold it (never a guess). 0 statements. */
export function lineName(order_item_id: string): string | null {
  return names.get(order_item_id) ?? null;
}

/** The line's dish (item id), or null when this hub does not hold it. 0 statements. */
export function lineItem(order_item_id: string): string | null {
  return items.get(order_item_id) ?? null;
}

const OPEN = new Set(['added', 'cooking', 'done']);
const openIds = (state: EngineState): string[] => Object.keys(state.lines ?? {}).filter((id) => OPEN.has(state.lines[id]!.stage));

interface Loaded {
  order_item_id: string;
  name: string;
  item_id: string | null;
}
function load(db: Database.Database, ids: readonly string[]): Loaded[] {
  if (ids.length === 0) return [];
  return db.prepare('SELECT order_item_id, name, item_id FROM order_lines WHERE order_item_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(ids)) as Loaded[];
}

/** At the server build, before every hook that reads a name: 1 statement (0 with no open line), then none. */
export function registerLineNames(deps: Pick<HubDeps, 'db' | 'state' | 'writer'>): void {
  const rows = load(deps.db, openIds(deps.state.get()));
  names = new Map(rows.map((r) => [r.order_item_id, r.name]));
  items = new Map(rows.flatMap((r) => (r.item_id === null ? [] : [[r.order_item_id, r.item_id] as const])));
  deps.writer.addAfterCommit((appended) => noteLineNames(deps.state.get(), appended));
}

/** The names of a commit's new lines; the closed day's names go. */
export function noteLineNames(state: EngineState, appended: readonly PosEvent[]): void {
  for (const e of appended) {
    if (e.event_type !== 'ItemAdded') continue;
    const p = e.payload as { order_item_id: string; name?: unknown; item_id?: unknown };
    if (typeof p.name === 'string' && p.name !== '') names.set(p.order_item_id, p.name);
    if (typeof p.item_id === 'string') items.set(p.order_item_id, p.item_id);
  }
  if (appended.some((e) => e.event_type === 'BusinessDayClosed')) for (const map of [names, items]) for (const id of map.keys()) if (state.lines?.[id] === undefined) map.delete(id);
}
