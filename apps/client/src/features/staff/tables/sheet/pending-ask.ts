import { factoryOf, WRITE_OPTIONS, type IdbOptions } from '../../orders/queue/idb-store';
import type { MapTile } from '../contracts';

// ⚠️ 02a v1.1.15 §3.13 DN-19d (desk lead 2026-12-05): a lost hold. Ask for bill writes the pending ask here before its
// Undo toast shows and deletes it once RequestBill is handed to the queue or Undo is tapped. A record left behind (power
// cut / app killed inside the 5 s) is shown on its table's sheet as "Bill not asked yet" with Ask now — never sent by
// itself — and deleted when its seating is closed or already asked. Its own database (never `pos-queue`: a new store
// there would bump that database's version, and a tab still open on the old one would block the queue). Device-local.

export const PENDING_ASK_DB = 'pos-bill-ask';
export const PENDING = 'pending';

export interface PendingAsk {
  seating_id: string;
  table_id: string;
  table_code: string;
  /** device clock (ms) of the tap */
  asked_at: number;
  /** the page session that wrote it: a record of the running page is a live hold, never a lost one */
  page: string;
}

/** This page load's id (a reload or a killed app starts a new one). */
export const PAGE_SESSION = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export interface PendingAskStore {
  put(ask: PendingAsk): Promise<void>;
  get(seating_id: string): Promise<PendingAsk | undefined>;
  list(): Promise<PendingAsk[]>;
  remove(seating_id: string): Promise<void>;
}

const record = (a: PendingAsk): PendingAsk => ({ seating_id: a.seating_id, table_id: a.table_id, table_code: a.table_code, asked_at: a.asked_at, page: a.page });

export function createMemoryPendingAskStore(backing: Map<string, PendingAsk> = new Map()): PendingAskStore {
  return {
    put: async (a) => void backing.set(a.seating_id, record(a)),
    get: async (id) => {
      const a = backing.get(id);
      return a === undefined ? undefined : record(a);
    },
    list: async () => [...backing.values()].map(record),
    remove: async (id) => void backing.delete(id),
  };
}

function open(o: IdbOptions): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      const factory = factoryOf(o)();
      if (factory === undefined) throw new Error('IndexedDB is not available');
      request = factory.open(PENDING_ASK_DB, 1);
    } catch (e) {
      reject(e instanceof Error ? e : new Error('IndexedDB open failed'));
      return;
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PENDING)) request.result.createObjectStore(PENDING, { keyPath: 'seating_id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

async function run<T>(o: IdbOptions, mode: IDBTransactionMode, body: (s: IDBObjectStore) => IDBRequest, read?: (r: IDBRequest) => T): Promise<T> {
  const db = await open(o);
  try {
    return await new Promise<T>((resolve, reject) => {
      // a write resolves only once committed to disk, like a draft (a power cut right after the tap keeps it)
      const tx = mode === 'readwrite' ? db.transaction(PENDING, mode, WRITE_OPTIONS) : db.transaction(PENDING, mode);
      const req = body(tx.objectStore(PENDING));
      tx.oncomplete = () => resolve(read === undefined ? (undefined as T) : read(req));
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
  } finally {
    db.close();
  }
}

export function createIdbPendingAskStore(o: IdbOptions = {}): PendingAskStore {
  return {
    put: (a) => run<void>(o, 'readwrite', (s) => s.put(record(a))),
    get: (id) => run(o, 'readonly', (s) => s.get(id), (r) => (r.result === undefined ? undefined : record(r.result as PendingAsk))),
    list: () => run(o, 'readonly', (s) => s.getAll(), (r) => (r.result as PendingAsk[]).map(record)),
    remove: (id) => run<void>(o, 'readwrite', (s) => s.delete(id)),
  };
}

let shared: PendingAskStore | null = null;
/** The page's one store (IndexedDB); tests swap in a memory store. */
export function pendingAsks(): PendingAskStore {
  shared ??= createIdbPendingAskStore();
  return shared;
}
export function setPendingAsks(store: PendingAskStore | null): void {
  shared = store;
}

/**
 * DN-19d: what a left-behind record means against the map's tile of its table. `stale` (delete): its seating is closed
 * (the table now shows no seating or another one, or it is paid) or it already has an ask (a newer ask). `show`: the note. `unknown`:
 * the table is not on this map (another person's scope) — left alone.
 */
export function judgePendingAsk(ask: PendingAsk, tile: Pick<MapTile, 'table_id' | 'seating_id' | 'bill_requested_at' | 'state'> | undefined): 'stale' | 'show' | 'unknown' {
  if (tile === undefined || ask.page === PAGE_SESSION) return 'unknown';
  if (tile.seating_id !== ask.seating_id) return 'stale';
  // a paid seating (To clean) is closed for its bill: Paid ended the ask (§3.1), so it never needs one again
  if (tile.state === 'NEEDS_CLEANING' || tile.state === 'FREE') return 'stale';
  if (tile.bill_requested_at !== null && tile.bill_requested_at !== undefined) return 'stale';
  return 'show';
}

/** DN-19d on app start (the floor's first map): delete every left-behind record whose seating is closed or asked. */
export async function sweepPendingAsks(tiles: ReadonlyArray<Pick<MapTile, 'table_id' | 'seating_id' | 'bill_requested_at' | 'state'>>, store: PendingAskStore = pendingAsks()): Promise<void> {
  const byTable = new Map(tiles.map((x) => [x.table_id, x]));
  const bySeating = new Map(tiles.filter((x) => x.seating_id !== null).map((x) => [x.seating_id, x]));
  for (const ask of await store.list()) {
    if (judgePendingAsk(ask, bySeating.get(ask.seating_id) ?? byTable.get(ask.table_id)) === 'stale') await store.remove(ask.seating_id);
  }
}
