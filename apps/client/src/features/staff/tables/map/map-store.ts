import type { Timers } from '../../../alerts/store';
import type { LiveBus } from '../../shell/live';
import type { MapStore, MapTile, TableMapBody, TablesApi } from '../contracts';
import { primaryFirst } from './filters';

// 02a v1.1.6 §8 Table map (Q-5, Q-35), §6.17: the map is the catch-up `tables` part, then one debounced `table-map`
// read per trigger. No timer polls: a read happens only after a frame, a reconnect or a visible page.

/**
 * The table frames (tables/audiences.ts TABLE_EVENT_TYPES) minus TableLockTouched, which changes no tile (Q-5).
 * ⚠️ 02a v1.1.8 (05 row T-3 (6), H2-7): SeatingReopened and BillClosed join; so does 05's BillClosedEmpty, a table
 * frame of the hub list (§8: any table frame except TableLockTouched).
 */
const TABLE_FRAMES: ReadonlySet<string> = new Set([
  'TableOpened',
  'TableLocked',
  'TableLockReleased',
  'TableHolderChanged',
  'TableMoved',
  'TablesMerged',
  'SeatingSplit',
  'BillRequested',
  'TableCleaned',
  'SeatingReopened',
  'BillClosed',
  'BillClosedEmpty',
  // ⚠️ 02a v1.1.9 (05 row T-4): a tile mark of an open seating may have changed; the map re-reads once (debounced)
  'TableMarksChanged',
  // ⚠️ 02a v1.1.25 DN-78 (QA17-7): "<name> ordering" on a free tile
  'TableOrderingStarted',
  'TableOrderingEnded',
]);

/**
 * The order frames of orders/audiences.ts (ORDER_EVENT_TYPES, OrderContactSet, LineComped) minus the kitchen-progress
 * frames: those that change a tile are KITCHEN_FRAMES below; SlipWarned changes none (Q-35). Zone stock frames are no order frames. ⚠️ 02b v1.0.16 (05 rows Q-2, Q-4, G-26): OrdersUnbilled
 * and LineCompRemoved join, as OrdersBilled and LineComped are here; 05's OrdersCarriedOver does not (it changes no
 * tile).
 */
const ORDER_FRAMES: ReadonlySet<string> = new Set([
  'OrderPlaced',
  'ItemAdded',
  'OrderLinesAdded',
  'ItemRemoved',
  'ItemVoided',
  'ItemServed',
  'ItemReturned',
  'ItemsReleased',
  'OrderBoosted',
  'OrderCancelled',
  'OrderLinesMoved', // 21 §4
  'OrderEmptied',
  'OrderFoodServed',
  'OrderFoodCleared',
  'OrdersBilled',
  'OrdersUnbilled',
  'LineWeightSet',
  'LinePriceSet', // ⚠️ 12 v1.4 (02b row Q-1 (f)): a delivery charge re-priced
  'OrderContactSet',
  'LineComped',
  'LineCompRemoved',
]);

/**
 * ⚠️ 02a v1.1.19 DN-52 (QA13-1 MAJOR): a "Ready at once" line is done at its fire — the hub's `ItemDone { source:
 * 'inferred' }` (03a LN-5) — and the tile counts it ready from then on (it never waits on the Pass): that one kitchen
 * frame re-reads the map (Q-35 still holds for a cook's tap).
 */
// ⚠️ 02a v1.1.32 DN-98 (QA24-4): a dish done at the Pass is Food ready (Ready tapped or not), so every ItemDone and
// ItemDoneUndone re-reads the map now.
// ⚠️ 03b v1.0.55 KR4-2 (changes Q-35): a dish's due time comes from its fire and its Start, so these two do as well; a dish
// of many pieces sends one frame per piece, so they never drop a reply on its way (`lastTrigger`): a read follows it
// ⚠️ 23 v0.2 E-13: and the branch's new settings (a dish's late times)
const TIMES: ReadonlySet<string> = new Set(['FireDispatched', 'ItemStarted', 'BranchConfigApplied']);
const counterDone = (e: { event_type: string; payload: unknown }): boolean => e.event_type === 'ItemDone' || e.event_type === 'ItemDoneUndone';

export const MAP_REFRESH_DEBOUNCE_MS = 250;
/** ⚠️ QA19-4: the alerts that change a tile's Food ready (03b §3.5) */
const READY_ALERTS: ReadonlySet<string> = new Set(['ready_to_serve', 'served_card']);

/**
 * ⚠️ QA19-4 (regression of QA13-1 / QA14-13): the Pass's Ready to serve and Hand over send no frame a waiter's socket
 * gets — only their alerts (`ready_to_serve` raised, closed by a hand-over; `served_card`). The page's map re-reads when
 * the open set of those alerts changes, so the tile's Food ready follows the Pass live (it waited for a tab switch).
 */
export function followReadyAlerts(alerts: { subscribe(l: () => void): () => void; snapshot(): { rows: readonly { alert_id: string; kind: string; state: string }[] } }, refresh: () => void): () => void {
  const keyOf = () =>
    alerts
      .snapshot()
      .rows.filter((r) => r.state === 'open' && READY_ALERTS.has(r.kind))
      .map((r) => r.alert_id)
      .sort()
      .join(',');
  let key = keyOf();
  return alerts.subscribe(() => {
    const next = keyOf();
    if (next === key) return;
    key = next;
    refresh();
  });
}

export interface MapStoreDeps {
  tables: Pick<TablesApi, 'tableMap'>;
  live: LiveBus;
  /** defaults to the global timers; tests pass a fake clock */
  timers?: Timers;
}

export function createMapStore(deps: MapStoreDeps): MapStore & { dispose(): void } {
  const timers: Timers = deps.timers ?? { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const listeners = new Set<() => void>();
  // ⚠️ 02a-DINE DN-G15 (D1-33): every reader gets one label order (the primary table first)
  const tidy = (m: TableMapBody | undefined | null): TableMapBody | null => (m === undefined || m === null ? null : primaryFirst(m));
  let map = tidy(deps.live.part('tables') as TableMapBody | undefined);
  // ⚠️ 00 v1.16 CR-6 (QA14-3 BLOCKER): the seq of the map shown — a catch-up or a read older than it is dropped (a slow
  // read that lands after a fresher catch-up showed an occupied table as Free)
  let mapSeq = map?.as_of_seq ?? -1;
  let timer: unknown = null;
  let reading = false;
  let follow = false;
  // seq of the last frame that triggers a read (Q-5/Q-35); a kitchen frame or a lock touch is no reason to drop a reply
  let lastTrigger = -1;
  let disposed = false;

  const changed = () => {
    for (const l of [...listeners]) l();
  };

  async function read(): Promise<void> {
    reading = true;
    const answer = await deps.tables.tableMap();
    reading = false;
    if (disposed) return;
    // a failed read keeps the last map; the next frame or reconnect asks again. A reply older than a read-triggering
    // frame seen meanwhile is dropped, and that frame's read follows (IR-6).
    if (answer.ok && answer.data.as_of_seq >= lastTrigger && answer.data.as_of_seq >= mapSeq) {
      map = tidy(answer.data);
      mapSeq = answer.data.as_of_seq;
      changed();
    }
    if (follow) {
      follow = false;
      refresh();
    }
  }

  function refresh(): void {
    if (disposed) return;
    if (reading) {
      follow = true;
      return;
    }
    if (timer !== null) return;
    timer = timers.setTimeout(() => {
      timer = null;
      if (reading) {
        follow = true;
        return;
      }
      void read();
    }, MAP_REFRESH_DEBOUNCE_MS);
  }

  const off = deps.live.subscribe((message) => {
    switch (message.kind) {
      case 'catch_up': {
        const tables = message.state.tables as TableMapBody | undefined;
        if (tables !== undefined && message.as_of_seq >= mapSeq) {
          map = tidy(tables);
          mapSeq = message.as_of_seq;
          changed();
        }
        break;
      }
      case 'event':
        if (TABLE_FRAMES.has(message.event.event_type) || ORDER_FRAMES.has(message.event.event_type) || counterDone(message.event)) {
          lastTrigger = message.seq;
          refresh();
        } else if (TIMES.has(message.event.event_type)) refresh();
        break;
      case 'reconnect':
      case 'visible':
        refresh();
        break;
      case 'forget':
        // BUG-12: the next person's catch-up starts the map again
        mapSeq = -1;
        lastTrigger = -1;
        break;
    }
  });

  return {
    current: () => map,
    tile(table_id): MapTile | null {
      for (const floor of map?.floors ?? []) {
        for (const zone of floor.zones) {
          const found = zone.tables.find((t) => t.table_id === table_id);
          if (found !== undefined) return found;
        }
      }
      return null;
    },
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      off();
      if (timer !== null) timers.clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}

const shared = new WeakMap<LiveBus, ReturnType<typeof createMapStore>>();

/**
 * The page's one map store (per live bus): the map, the table sheet and the top bar read the same tiles and the same
 * debounced read. Lives as long as the page.
 */
export function sharedMapStore(tables: Pick<TablesApi, 'tableMap'>, live: LiveBus): MapStore {
  let store = shared.get(live);
  if (store === undefined) {
    store = createMapStore({ tables, live });
    shared.set(live, store);
  }
  return store;
}

/** ⚠️ 02a v1.1.21 DN-63 (QA15-2): the page's map store if the page made one (never creates one: no extra reads) */
export function pageMapStore(live: LiveBus): MapStore | null {
  return shared.get(live) ?? null;
}
