import type { EngineState } from '@pos/engine';
import type { PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import type { HubDeps } from '../server.js';

// ⚠️ 03b v1.0.55 KR4-2, KR4-6: the menu name of every open kitchen line, in the hub's memory. The engine keeps no names
// (D7), and the station plan, the table tile and the late facts read the state with 0 statements; so the names come from
// each commit's ItemAdded, and once from `order_lines` when the hub starts.

let names = new Map<string, string>();

/** The line's name, or null when this hub does not hold it (never a guess). 0 statements. */
export function lineName(order_item_id: string): string | null {
  return names.get(order_item_id) ?? null;
}

const OPEN = new Set(['added', 'cooking', 'done']);
const openIds = (state: EngineState): string[] => Object.keys(state.lines ?? {}).filter((id) => OPEN.has(state.lines[id]!.stage));

function load(db: Database.Database, ids: readonly string[]): Map<string, string> {
  if (ids.length === 0) return new Map();
  const rows = db.prepare('SELECT order_item_id, name FROM order_lines WHERE order_item_id IN (SELECT value FROM json_each(?))').all(JSON.stringify(ids)) as Array<{ order_item_id: string; name: string }>;
  return new Map(rows.map((r) => [r.order_item_id, r.name]));
}

/** At the server build, before every hook that reads a name: 1 statement (0 with no open line), then none. */
export function registerLineNames(deps: Pick<HubDeps, 'db' | 'state' | 'writer'>): void {
  names = load(deps.db, openIds(deps.state.get()));
  deps.writer.addAfterCommit((appended) => noteLineNames(deps.state.get(), appended));
}

/** The names of a commit's new lines; the closed day's names go. */
export function noteLineNames(state: EngineState, appended: readonly PosEvent[]): void {
  for (const e of appended) {
    if (e.event_type !== 'ItemAdded') continue;
    const p = e.payload as { order_item_id: string; name?: unknown };
    if (typeof p.name === 'string' && p.name !== '') names.set(p.order_item_id, p.name);
  }
  if (appended.some((e) => e.event_type === 'BusinessDayClosed')) for (const id of names.keys()) if (state.lines?.[id] === undefined) names.delete(id);
}
