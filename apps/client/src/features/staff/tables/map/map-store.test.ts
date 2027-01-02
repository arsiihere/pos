import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../alerts/test-fakes';
import { createLiveBus } from '../../shell/live';
import type { TableMapBody, TablesApi } from '../contracts';
import { createMapStore, followReadyAlerts } from './map-store';

// 02a v1.1.6 §8 Table map (Q-5, Q-35): the map from catch-up and frame-driven `table-map` reads; no timer.

const tile = (table_id: string) => ({
  table_id,
  name: table_id,
  seats: 4,
  archived: false,
  state: 'FREE' as const,
  seating_id: null,
  party_size: null,
  primary_table_id: null,
  joined_table_names: [],
  holder: null,
  assignee: null,
  lock: null,
  opened_at: null,
  bill_requested_at: null,
  live_order_count: 0,
});
const body = (as_of_seq: number, ...ids: string[]): TableMapBody => ({
  as_of_seq,
  floors: [{ floor_id: 'F1', name: 'Ground', archived: false, zones: [{ zone_id: null, name: null, tables: ids.map(tile) }] }],
});

const ev = (seq: number, event_type: string) => ({ type: 'event' as const, seq, event: { event_id: `E${seq}`, event_type, schema_version: 1, payload: {} } });

function setup() {
  const timers = fakeTimers();
  const live = createLiveBus();
  const reads: Array<(b: TableMapBody) => void> = [];
  const tables = {
    tableMap: () =>
      new Promise((resolve) => {
        reads.push((data) => resolve({ ok: true, data }));
      }),
  } as unknown as TablesApi;
  const store = createMapStore({ tables, live, timers });
  live.connection(true);
  live.frame({ type: 'catch_up', as_of_seq: 10, state: { tables: body(10, 'T1') } });
  return { timers, live, reads, store };
}
const settle = async () => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
};

describe('[02a §8 Table map] map store', () => {
  it('[02a §8 Table map] catch_up.state.tables replaces the map', () => {
    const { live, store } = setup();
    expect(store.current()?.as_of_seq).toBe(10);
    expect(store.tile('T1')?.name).toBe('T1');
    expect(store.tile('T9')).toBeNull();
    live.frame({ type: 'catch_up', as_of_seq: 30, state: { tables: body(30, 'T2') } });
    expect(store.tile('T1')).toBeNull();
    expect(store.tile('T2')).not.toBeNull();
  });

  it('[02a Q-5] [05 row T-3 (6)] [02a #66] [05 row T-4] any table frame except TableLockTouched (SeatingReopened, BillClosed, BillClosedEmpty included), any order frame of orders/audiences.ts → one table-map read, debounced 250 ms', () => {
    const types = [
      'TableOpened', 'TableLocked', 'TableLockReleased', 'TableHolderChanged', 'TableMoved', 'TablesMerged', 'SeatingSplit', 'BillRequested', 'TableCleaned',
      // ⚠️ 02a v1.1.8 (05 row T-3 (6), H2-7): the table frames SeatingReopened, BillClosed and 05's BillClosedEmpty
      'SeatingReopened', 'BillClosedEmpty',
      'OrderPlaced', 'ItemAdded', 'OrderLinesAdded', 'ItemRemoved', 'ItemVoided', 'ItemServed', 'ItemsTakenBack', 'ItemReturned', 'ItemsReleased', 'OrderBoosted',
      'OrderCancelled', 'OrderFoodServed', 'OrderFoodCleared', 'OrdersBilled', 'LineWeightSet', 'OrderContactSet', 'LineComped', 'BillClosed',
      // ⚠️ 02b v1.0.16 (05 rows Q-2, Q-4, G-26)
      'OrdersUnbilled', 'LineCompRemoved',
      // ⚠️ 02a v1.1.9 (05 row T-4): the frame that makes the map re-read a tile mark
      'TableMarksChanged',
    ];
    for (const type of types) {
      const { live, reads, timers } = setup();
      live.frame(ev(11, type));
      live.frame(ev(12, type));
      live.frame(ev(13, type));
      timers.advance(249);
      expect(reads, type).toHaveLength(0);
      timers.advance(1);
      expect(reads, type).toHaveLength(1);
    }
  });

  it('[05 row Q-5, G-26] 05\'s OrdersCarriedOver triggers no read (it changes no tile)', () => {
    const { live, reads, timers } = setup();
    live.frame(ev(11, 'OrdersCarriedOver'));
    timers.advance(10_000);
    expect(reads).toHaveLength(0);
  });

  it('[02a Q-5] TableLockTouched triggers no read', () => {
    const { live, reads, timers } = setup();
    live.frame(ev(11, 'TableLockTouched'));
    timers.advance(10_000);
    expect(reads).toHaveLength(0);
  });

  // ⚠️ 03b v1.0.55 KR4-2 (changes Q-35): a fire and a Start move the dish's due time, which the tile counts from
  it('[03b v1.0.55 KR4-2] FireDispatched and ItemStarted re-read the map, 18 pieces started one by one in one read; a reply on its way is shown, one read follows', async () => {
    const { live, reads, timers, store } = setup();
    live.frame(ev(11, 'FireDispatched'));
    for (let i = 0; i < 18; i += 1) live.frame(ev(12 + i, 'ItemStarted'));
    timers.advance(250);
    expect(reads).toHaveLength(1);
    live.frame(ev(30, 'ItemStarted'));
    reads[0]?.(body(29, 'SHOWN'));
    await settle();
    expect(store.tile('SHOWN')).not.toBeNull();
    timers.advance(250);
    expect(reads).toHaveLength(2);
  });

  it('[02a Q-35; 02a v1.1.32 DN-98; changed by 03b v1.0.55 KR4-2] SlipWarned triggers no read', () => {
    const { live, reads, timers } = setup();
    ['SlipWarned', 'ZoneStockSet', 'AlertRaised'].forEach((t, i) => live.frame(ev(11 + i, t)));
    timers.advance(10_000);
    expect(reads).toHaveLength(0);
  });

  // ⚠️ 02a v1.1.32 DN-98 (QA24-4): a dish done at the Pass is Food ready on the tile — a cook's Done (and its undo) re-reads
  it('[02a v1.1.32 DN-98, QA24-4] a cook\'s ItemDone and ItemDoneUndone each re-read the map (debounced: one read)', () => {
    const { live, reads, timers } = setup();
    live.frame(ev(11, 'ItemDone'));
    live.frame(ev(12, 'ItemDoneUndone'));
    timers.advance(250);
    expect(reads).toHaveLength(1);
  });

  it('[02a v1.1.19 DN-52, QA13-1] a "Ready at once" line done at its fire (ItemDone { source: inferred }) → one read: the tile turns Food ready', () => {
    const { live, reads, timers } = setup();
    live.frame({ type: 'event', seq: 11, event: { event_id: 'E11', event_type: 'ItemDone', schema_version: 1, payload: { order_item_id: 'L1', done_at: 1, source: 'inferred' } } });
    timers.advance(250);
    expect(reads).toHaveLength(1);
  });

  it('[02a Q-5] reconnect and visibilitychange→visible each trigger one read', async () => {
    const { live, reads, timers } = setup();
    live.connection(false);
    live.connection(true);
    timers.advance(250);
    expect(reads).toHaveLength(1);
    reads[0]?.(body(10, 'T1'));
    await settle();
    live.visibility('hidden');
    timers.advance(250);
    expect(reads).toHaveLength(1);
    live.visibility('visible');
    timers.advance(250);
    expect(reads).toHaveLength(2);
  });

  it('[02a Q-5] a reply older than a read-triggering frame seen meanwhile is dropped; a lock touch or kitchen frame does not drop it', async () => {
    const { live, reads, timers, store } = setup();
    let notified = 0;
    store.subscribe(() => (notified += 1));
    live.frame(ev(11, 'TableOpened'));
    timers.advance(250);
    live.frame(ev(12, 'TableLockTouched'));
    live.frame(ev(13, 'ItemStarted'));
    reads[0]?.(body(11, 'OK'));
    await settle();
    expect(store.tile('OK')).not.toBeNull();
    expect(notified).toBe(1);
    // a triggering frame in flight: the reply is dropped
    live.frame(ev(14, 'TableOpened'));
    timers.advance(250);
    live.frame(ev(15, 'TableCleaned'));
    reads[1]?.(body(14, 'STALE'));
    await settle();
    expect(store.tile('STALE')).toBeNull();
    expect(notified).toBe(1);
  });

  it('[02a Q-5] a triggering frame during a read schedules exactly one follow-up read after it', async () => {
    const { live, reads, timers, store } = setup();
    live.frame(ev(11, 'TableOpened'));
    timers.advance(250);
    live.frame(ev(12, 'TableOpened'));
    live.frame(ev(13, 'TableMoved'));
    timers.advance(1000);
    expect(reads).toHaveLength(1); // not while the first is in flight
    reads[0]?.(body(11, 'A'));
    await settle();
    expect(store.tile('A')).toBeNull(); // 11 < 13
    expect(reads).toHaveLength(1);
    timers.advance(250);
    expect(reads).toHaveLength(2);
    reads[1]?.(body(13, 'B'));
    await settle();
    expect(store.tile('B')).not.toBeNull();
    timers.advance(10_000);
    expect(reads).toHaveLength(2);
  });

  it('[02a Q-5] no timer: no read while no frame arrives (fake clock, 10 min)', () => {
    const { reads, timers } = setup();
    timers.advance(10 * 60_000);
    expect(reads).toHaveLength(0);
    expect(timers.pending()).toBe(0);
  });

  it('[02a Q-5] a failed read keeps the last map; dispose stops the store', async () => {
    const timers = fakeTimers();
    const live = createLiveBus();
    let calls = 0;
    const tables = { tableMap: async () => { calls += 1; return { ok: false, error: { kind: 'network' } }; } } as unknown as TablesApi;
    const store = createMapStore({ tables, live, timers });
    live.frame({ type: 'catch_up', as_of_seq: 5, state: { tables: body(5, 'T1') } });
    live.frame(ev(6, 'TableOpened'));
    timers.advance(250);
    await settle();
    expect(calls).toBe(1);
    expect(store.tile('T1')).not.toBeNull();
    store.dispose();
    live.frame(ev(7, 'TableOpened'));
    timers.advance(250);
    expect(calls).toBe(1);
  });

  it('[02a §8 Table map] a screen that mounts after the catch-up starts from the last tables part', () => {
    const live = createLiveBus();
    live.frame({ type: 'catch_up', as_of_seq: 4, state: { tables: body(4, 'T7') } });
    const store = createMapStore({ tables: {} as TablesApi, live, timers: fakeTimers() });
    expect(store.tile('T7')).not.toBeNull();
  });
});

// ⚠️ 00 v1.16 CR-6 (QA14-3 BLOCKER): the map never goes backwards; a read with no answer never blocks every later read.
describe('[00 v1.16 CR-6; QA14-3] map store never backwards', () => {
  it('a table-map reply older than the catch-up the map already shows is dropped', async () => {
    const { live, reads, store, timers } = setup();
    live.frame({ type: 'catch_up', as_of_seq: 10, state: { tables: body(10, 'T1') } });
    live.connection(false);
    live.connection(true); // a reconnect → one read (slow)
    timers.advance(250);
    expect(reads).toHaveLength(1);
    // meanwhile the fresh socket's catch-up shows T3 at seq 40
    live.frame({ type: 'catch_up', as_of_seq: 40, state: { tables: body(40, 'T3') } });
    reads[0]!(body(20, 'T1'));
    await settle();
    expect(store.current()?.as_of_seq).toBe(40);
    expect(store.tile('T3')).not.toBeNull();
  });

  it('a catch-up older than the map is dropped (a stale socket\'s late catch-up)', () => {
    const { live, store } = setup();
    live.frame({ type: 'catch_up', as_of_seq: 50, state: { tables: body(50, 'T5') } });
    live.frame({ type: 'catch_up', as_of_seq: 30, state: { tables: body(30, 'T1') } });
    expect(store.current()?.as_of_seq).toBe(50);
  });

  it('a read that never answers (aborted at the time limit: not ok) lets the next frame read again', async () => {
    const timers = fakeTimers();
    const live = createLiveBus();
    const answers: Array<(r: unknown) => void> = [];
    const tables = { tableMap: () => new Promise((resolve) => answers.push(resolve)) } as unknown as TablesApi;
    const store = createMapStore({ tables, live, timers });
    live.connection(true);
    live.frame({ type: 'catch_up', as_of_seq: 10, state: { tables: body(10, 'T1') } });
    live.frame(ev(11, 'TableOpened'));
    timers.advance(250);
    expect(answers).toHaveLength(1);
    answers[0]!({ ok: false, error: { kind: 'network' } }); // CR-1: no answer in 10 s
    await settle();
    live.frame(ev(12, 'TableOpened'));
    timers.advance(250);
    expect(answers).toHaveLength(2);
    answers[1]!({ ok: true, data: body(12, 'T7') });
    await settle();
    expect(store.current()?.as_of_seq).toBe(12);
  });
});

// ⚠️ QA19-4: the Pass's Ready / Hand over reach a waiter's tablet only as alerts — the floor re-reads on them, live
describe('[QA19-4] the floor follows the Pass', () => {
  it('an open ready_to_serve / served_card alert arriving or closing re-reads the map; another kind does not', () => {
    let rows: Array<{ alert_id: string; kind: string; state: string }> = [];
    const listeners = new Set<() => void>();
    const alerts = { subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)), snapshot: () => ({ rows }) };
    const set = (next: typeof rows) => {
      rows = next;
      for (const l of listeners) l();
    };
    let reads = 0;
    const off = followReadyAlerts(alerts, () => (reads += 1));
    set([{ alert_id: 'C1', kind: 'call_waiter', state: 'open' }]);
    expect(reads).toBe(0);
    set([...rows, { alert_id: 'R1', kind: 'ready_to_serve', state: 'open' }]);
    expect(reads).toBe(1);
    set(rows.map((r) => (r.alert_id === 'R1' ? { ...r, state: 'closed' } : r)));
    expect(reads).toBe(2);
    set([...rows, { alert_id: 'S1', kind: 'served_card', state: 'open' }]);
    expect(reads).toBe(3);
    set([...rows]);
    expect(reads).toBe(3);
    off();
  });
});
