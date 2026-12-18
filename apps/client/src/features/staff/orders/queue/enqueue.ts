// owned by lane Q, task 25b (was the W0.6 stub)
import type { HubClock } from '../../../../app/hub-clock';
import type { Device, StaffApi } from '../../api';
import type { LiveBus } from '../../shell/live';
import type { Enqueue, EnqueueMeta, EnqueueResult, QueueableCommand, TableMapBody } from '../../tables/contracts';
import type { DraftStore, QueueStore } from '../contracts';
import { createIdbDraftStore } from '../drafts/idb-drafts';
import { putBackDependsRefused } from '../send/depends-refused';
import { createIdbQueueStore } from './idb-store';
import { wipeDeviceKeys } from '../../../../api/hub-admin';
import { createBroadcastPresence, createCommandQueue, type CommandQueue, type Presence } from './queue';

// 02b v1.0.11 §3.12, §8 Queue; 02a §8 Offline (Q-3): the one queue behind the `Enqueue` interface 02a and 02b send
// queueable commands through (queue.ts has the rules). The shell builds it once (StaffApp); the queue log and the
// sign-in hooks (25c) reach the queue behind it with `queueOf(enqueue)`.
export interface EnqueueDeps {
  api: StaffApi;
  device: Device;
  clock: () => HubClock;
  live: LiveBus;
  /** default: IndexedDB `pos-queue` (Q-1) */
  store?: QueueStore;
  /** branch `queue_auto_send_max_ms` (the shell passes its config's); null / absent = the 01a default */
  maxAgeMs?: () => number | null;
  /** the shell: wipe the pairing keys and show Pair again (StaffApp). Default: hub-admin `wipeDeviceKeys` (20a's path), pos-queue kept */
  onDeviceRevoked?: () => void;
  /** default: BroadcastChannel `pos-queue` (one tab sends its own entries) */
  presence?: (mine: () => string[]) => Presence;
  /** ⚠️ 02b v1.0.44 DN-B34: the device draft store a `depends_refused` round's lines go back to. Default: IndexedDB (25a) */
  drafts?: DraftStore;
}

const queues = new WeakMap<Enqueue, CommandQueue>();

/** ⚠️ 02b v1.0.44 DN-B35: seating_id → its primary table on a table-map read (the primary tile, as 02a §6.17 marks it). */
export function primaryTablesOf(body: TableMapBody): Map<string, string> {
  const out = new Map<string, string>();
  for (const tile of body.floors.flatMap((f) => f.zones.flatMap((z) => z.tables))) {
    if (tile.seating_id === null || out.has(tile.seating_id)) continue;
    out.set(tile.seating_id, tile.primary_table_id ?? tile.table_id);
  }
  return out;
}

/** The queue behind an Enqueue built by createEnqueue (the W0.6-style stub of a test has none). */
export function queueOf(enqueue: Enqueue): CommandQueue | null {
  return queues.get(enqueue) ?? null;
}

export const createEnqueue: (deps: EnqueueDeps) => Enqueue = (deps) => {
  const queue = createCommandQueue({
    api: deps.api,
    device: deps.device,
    clock: deps.clock,
    live: deps.live,
    store: deps.store ?? createIdbQueueStore(),
    ...(deps.maxAgeMs === undefined ? {} : { maxAgeMs: deps.maxAgeMs }),
    onDeviceRevoked: deps.onDeviceRevoked ?? (() => void wipeDeviceKeys().catch(() => {})),
    presence: deps.presence ?? ((mine) => createBroadcastPresence(mine)),
    // DN-B35: one fresh table-map read per drain pass (made only when a queued dine-in round is due)
    primaryTables: async () => {
      const map = await deps.api.query<TableMapBody>('/queries/table-map');
      return map.ok ? primaryTablesOf(map.data) : null;
    },
  });
  // DN-B34: a dependent that left unsent — its lines back in the seating's device draft (or its open screen's cart)
  let drafts = deps.drafts ?? null;
  queue.onDependsRefused((entry) => putBackDependsRefused({ drafts: (drafts ??= createIdbDraftStore()), entry, nowMs: Math.floor(deps.clock().nowMs()) }));
  const send = <R>(type: QueueableCommand, payload: unknown, meta: EnqueueMeta): Promise<EnqueueResult<R>> => queue.enqueue<R>(type, payload, meta);
  const enqueue: Enqueue = Object.assign(send, {
    pendingFor: (table_id: string) => queue.pendingFor(table_id),
    notSentFor: (table_id: string) => queue.notSentFor(table_id),
    ordersNotSentFor: (table_id: string) => queue.ordersNotSentFor(table_id),
    pendingCount: () => queue.pendingCount(),
    subscribe: (listener: () => void) => queue.subscribe(listener),
  });
  queues.set(enqueue, queue);
  return enqueue;
};
