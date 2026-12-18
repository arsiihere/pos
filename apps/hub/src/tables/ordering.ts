import type { EventDraft, PosEvent, TableOpenedPayload, TableOrderingEndedPayload, TableOrderingStartedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CommandCtx } from '../commands/registry.js';
import { defineCommand } from '../commands/registry.js';
import { commandRegistry } from '../commands/route.js';
import { rawDbOf } from '../engine-host/read-only-tx.js';
import type { Projection } from '../projections/registry.js';

// ⚠️ 02a v1.1.25 DN-78 (QA17-7, lead ruling 9 Dec): "<name> ordering" before the first send. A waiter who opens the
// order screen on a FREE table takes a light "ordering" presence; every other tablet and the desk show "<name> ordering"
// on that tile (table-map `ordering`). It has nothing to do with seats (DN-6: guests are set at the first send) and it
// never blocks anything: another waiter is asked "<name> is ordering at T1 · Seat anyway?" (client), a send or a seat
// goes through as before.
// - `MarkTableOrdering { table_id, on }` (take-order, device session, never queued): `on: true` on open and on each
//   heartbeat (the order screen's lock Touch period, 02a §8 D61) → `TableOrderingStarted`; `on: false` on leaving →
//   `TableOrderingEnded { reason: 'left' }`, only by the presence's own staff on its own device. A table with an open
//   seating has no presence: `{ ordering: false }`, no event. Someone else's live presence is kept (the first waiter
//   keeps it; the same staff on another device takes it over, T15): `{ ordering: false, staff_id }`, no event.
//   1 statement (the table's open seating).
// - Ends: `left`; a send or a seat (`TableOpened` on the table clears it in the fold, no event of its own); `silent` —
//   the existing `table_locks` tick (no new timer): no live staff session of (staff, device), or no heartbeat within
//   ORDERING_SILENT_MS. ⚠️ 02a v1.1.29 DN-92 (QA21-29): was the lock TTL (`engine_settings.table_lock_ttl_ms`, 10 – 60
//   min, owner-set) — a lost "off" (a tablet asleep, a reload) kept "<name> ordering" on a free table that long.
// - Kept in memory, per hub (keyed by its database file), folded from the live events only: a light presence, not a
//   record. A hub restart forgets it; the screen's next heartbeat takes it again. No table, no migration.

export interface OrderingPresence {
  staff_id: string;
  device_id: string;
  /** hub-clock ms of the last TableOrderingStarted (the heartbeat) */
  seen_at: number;
}

const stores = new Map<string, Map<string, OrderingPresence>>();

/** the hub's presences by table_id (one per hub: its database file; every connection and read-only view shares it) */
export function orderingOf(db: Database.Database): Map<string, OrderingPresence> {
  const key = rawDbOf(db).name;
  let store = stores.get(key);
  if (store === undefined) {
    store = new Map();
    stores.set(key, store);
  }
  return store;
}

export const ORDERING_EVENT_TYPES = ['TableOrderingStarted', 'TableOrderingEnded', 'TableOpened'] as const;

/** the in-memory fold; live events only (a replay at boot rebuilds nothing: a presence is never a record) */
export function tableOrderingProjection(): Projection {
  return {
    name: 'table_ordering',
    eventTypes: [...ORDERING_EVENT_TYPES],
    apply(tx, event: PosEvent, mode) {
      if (mode !== 'live') return;
      const store = orderingOf(tx);
      switch (event.event_type) {
        case 'TableOrderingStarted': {
          const p = event.payload as TableOrderingStartedPayload;
          store.set(p.table_id, { staff_id: p.staff_id, device_id: event.device_id, seen_at: event.recorded_at });
          return;
        }
        case 'TableOrderingEnded':
          store.delete((event.payload as TableOrderingEndedPayload).table_id);
          return;
        case 'TableOpened':
          store.delete((event.payload as TableOpenedPayload).table_id);
          return;
      }
    },
    reset(tx) {
      orderingOf(tx).clear();
    },
  };
}

const MarkPayload = z.object({ table_id: z.string().min(1), on: z.boolean() }).strict();
type Mark = z.infer<typeof MarkPayload>;

const SEATED = `SELECT 1 FROM seating_tables WHERE table_id = ?`;

function mark(ctx: CommandCtx, p: Mark): { events: EventDraft[]; result: { ordering: boolean; staff_id?: string } } {
  const actor = ctx.actor.staffId!; // permission take-order: the route refuses a session with no staff
  const store = orderingOf(ctx.tx.db);
  const had = store.get(p.table_id);
  const mine = had !== undefined && had.staff_id === actor && had.device_id === ctx.actor.deviceId;
  const draft = (event_type: string, payload: TableOrderingStartedPayload | TableOrderingEndedPayload): EventDraft => ({
    stream_type: 'table',
    stream_id: p.table_id,
    event_type,
    schema_version: 1,
    payload,
    occurred_at: ctx.clock.branchNow(),
    actor_id: actor,
    device_id: ctx.actor.deviceId,
  });
  if (!p.on) {
    if (!mine) return { events: [], result: { ordering: false } };
    return { events: [draft('TableOrderingEnded', { table_id: p.table_id, staff_id: actor, reason: 'left' })], result: { ordering: false } };
  }
  if (ctx.tx.db.prepare(SEATED).get(p.table_id) !== undefined) return { events: [], result: { ordering: false } }; // 1
  if (had !== undefined && had.staff_id !== actor) return { events: [], result: { ordering: false, staff_id: had.staff_id } };
  return { events: [draft('TableOrderingStarted', { table_id: p.table_id, staff_id: actor })], result: { ordering: true } };
}

export function registerTableOrdering(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'MarkTableOrdering',
      payloadSchema: MarkPayload,
      sessionKind: 'device',
      permission: 'take-order',
      handle: (ctx, payload) => mark(ctx, payload),
    }),
  );
}

// ---- silent: the table_locks tick's rule over the presence (tick.ts calls these)

/**
 * ⚠️ 02a v1.1.29 DN-92 (QA21-29): a presence with no heartbeat for 3 of the screen's 60 s heartbeats (the lock's Touch
 * period, client TOUCH_EVERY_MS) is silent, whatever the lock TTL.
 */
export const ORDERING_SILENT_MS = 3 * 60_000;

const LIVE = `SELECT 1 FROM staff_sessions s WHERE s.device_id = ? AND s.staff_id = ? AND s.kind IN ('staff','station') AND s.ended_at IS NULL LIMIT 1`;

function silentOnes(db: Database.Database, now: number): Array<[string, OrderingPresence]> {
  const store = orderingOf(db);
  if (store.size === 0) return [];
  const live = db.prepare(LIVE);
  return [...store].filter(([, o]) => now - o.seen_at > ORDERING_SILENT_MS || live.get(o.device_id, o.staff_id) === undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** due: a presence gone silent (0 statements while nobody is ordering; ≤ 1 per presence) */
export function orderingDue(db: Database.Database, now: number): boolean {
  return silentOnes(db, now).length > 0;
}

/** one `TableOrderingEnded { reason: 'silent' }` per silent presence; envelope as the lock tick's (actor null, device 'hub') */
export function orderingIntents(db: Database.Database, now: number): EventDraft[] {
  return silentOnes(db, now).map(([table_id, o]) => ({
    stream_type: 'table' as const,
    stream_id: table_id,
    event_type: 'TableOrderingEnded',
    schema_version: 1,
    payload: { table_id, staff_id: o.staff_id, reason: 'silent' } satisfies TableOrderingEndedPayload,
    occurred_at: now,
    actor_id: null,
    device_id: 'hub',
  }));
}
