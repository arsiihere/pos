import { stockEffects, type EngineState } from '@pos/engine';
import type { EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { branchConfig } from '../sync/branch-config-holder.js';

// ⚠️ 03a v1.2.16 EQ1-6 (D1-1 guard), EQ1-7 (D1-19): the fires tick's last step over its own drafts, before they are
// written. One statement, only when the pass fires a line:
// - EQ1-6: a due line whose part group (02b `part_of`) has a served part, or whose dine-in seating is CLOSED (cleaned,
//   or left; not merged), never fires: it leaves the FireDispatched and gets `ItemServed { source: 'estimated' }`
//   (one per order), so a unit of a served line or of a cleaned table never fires or prints again.
// - EQ1-7: a fired line of a counter-only station is started ~~and done~~ at once (`source: 'inferred'`); ⚠️ 03a v1.2.24
//   LN-10 (owner ruling 17): the Pass's Ready tap does the Done, and the Pass hands it over.
//   ⚠️ 03a v1.2.18 LN-5 (QA2 D2-4 / D2-14; lead ruling 2026-12-07, Option 1 — replaces review H-1): a COUNTER station is
//   one whose config says `is_counter: true` (01a v2.14). Nothing else: a station with no KDS and no printer stays a
//   kitchen station worked from the Pass (03b §3.4, STAB-3). Was (v1.2.16 EQ1-7): no paired KDS and no printer output.
//   ⚠️ 03a v1.2.18 LN-5 (lead H-2): run on EVERY fire a commit writes — the fires tick, the paid fire (billing/unsent.ts
//   firePaidStep) and Give me more (kds/commands/give-me-more.ts).

const GUARD_SQL = `SELECT l.order_item_id AS id, l.order_id,
    (l.part_of IS NOT NULL AND EXISTS (SELECT 1 FROM order_lines g WHERE g.part_of = l.part_of AND g.served_at IS NOT NULL)) AS group_served,
    EXISTS (SELECT 1 FROM seating_orders so JOIN seatings s ON s.seating_id = so.seating_id
             WHERE so.order_id = l.order_id AND s.state = 'CLOSED' AND COALESCE(s.close_reason, '') <> 'merged') AS closed,
    json_extract(j.value, '$.station') AS station_id
  FROM json_each(?) j JOIN order_lines l ON l.order_item_id = json_extract(j.value, '$.id')`;

interface GuardRow {
  id: string;
  order_id: string;
  group_served: number;
  closed: number;
  station_id: string;
}

type FirePayload = { station_id: string; order_item_ids: string[] } & Record<string, unknown>;

/** the station config the guard reads: only `is_counter` (01a v2.14) */
export interface CounterConfig {
  stations: ReadonlyArray<{ station_id: string; is_counter?: boolean }>;
}

export function guardFires(db: Database.Database, state: EngineState, drafts: EventDraft[], now: number, config: CounterConfig | null | undefined = branchConfig()): EventDraft[] {
  const fires = drafts.filter((d) => d.event_type === 'FireDispatched');
  if (fires.length === 0) return drafts;
  const asked = fires.flatMap((d) => {
    const p = d.payload as FirePayload;
    return p.order_item_ids.map((id) => ({ id, station: p.station_id }));
  });
  const rows = db.prepare(GUARD_SQL).all(JSON.stringify(asked)) as GuardRow[];
  const counterStations = new Set((config?.stations ?? []).filter((s) => s.is_counter === true).map((s) => s.station_id));
  const blocked = new Map<string, string>(); // id → order_id
  const counter = new Set<string>();
  for (const r of rows) {
    if (r.group_served === 1 || r.closed === 1) blocked.set(r.id, r.order_id);
    else if (counterStations.has(r.station_id)) counter.add(r.id);
  }
  if (blocked.size === 0 && counter.size === 0) return drafts;
  const stampOf = (d: EventDraft) => ({ occurred_at: d.occurred_at, actor_id: d.actor_id, device_id: d.device_id });
  const started = new Set(
    drafts.filter((d) => d.event_type === 'ItemStarted').map((d) => (d.payload as { order_item_id: string }).order_item_id),
  );
  const out: EventDraft[] = [];
  for (const d of drafts) {
    // a blocked line's inferred Start (and its stock) from this pass goes too: it never fired
    if (blocked.size > 0 && d.event_type !== 'FireDispatched' && blocked.has((d.payload as { order_item_id?: string }).order_item_id ?? '')) continue;
    if (d.event_type !== 'FireDispatched') {
      out.push(d);
      continue;
    }
    const p = d.payload as FirePayload;
    const ids = p.order_item_ids.filter((id) => !blocked.has(id));
    if (ids.length > 0) out.push(ids.length === p.order_item_ids.length ? d : { ...d, payload: { ...p, order_item_ids: ids } });
  }
  const byOrder = new Map<string, string[]>();
  for (const [id, order_id] of blocked) byOrder.set(order_id, [...(byOrder.get(order_id) ?? []), id]);
  for (const [order_id, ids] of byOrder) {
    out.push({ stream_type: 'order', stream_id: order_id, event_type: 'ItemServed', schema_version: 1, payload: { order_item_ids: ids, source: 'estimated' }, ...stampOf(fires[0]!) });
  }
  out.push(...counterStartDrafts(state, [...counter], now, stampOf(fires[0]!), started));
  return out;
}

/** the envelope a counter line's drafts carry */
export interface DraftStamp {
  occurred_at: number;
  actor_id: string | null;
  device_id: string;
}

/**
 * ⚠️ 03a v1.2.18 LN-5 / v1.2.19 LN-9 / ⚠️ v1.2.24 LN-10 (owner ruling 17): the one place for "a counter line starts at
 * once": for each fired line `ids`, `ItemStarted { source: 'inferred' }` (only when not started: neither in `state` nor in
 * `startedIn`, this pass's own drafts) + its stock effects. **No `ItemDone`** (was: done at once): the Pass's Ready tap
 * (DoneItem, no confirm at a counter station) does it, and the line is in flight — late like a dish — until then. Used by
 * the fires guard (at fire) and by the config hook (a station switched to counter, LN-9). Pure: 0 statements.
 */
export function counterStartDrafts(state: EngineState, ids: Iterable<string>, now: number, stamp: DraftStamp, startedIn: ReadonlySet<string> = new Set()): EventDraft[] {
  const out: EventDraft[] = [];
  for (const id of ids) {
    const line = state.lines[id];
    if (line === undefined) continue;
    const base = { stream_type: 'order' as const, stream_id: line.order_id, schema_version: 1, ...stamp };
    if (!startedIn.has(id) && line.started_at === null) {
      const payload = { order_item_id: id, started_at: now, source: 'inferred' };
      const consumes = stockEffects(state, { event_type: 'ItemStarted', payload, occurred_at: now });
      out.push({ ...base, event_type: 'ItemStarted', payload }, ...consumes.map((c) => ({ ...stamp, ...c }) as EventDraft));
    }
  }
  return out;
}
