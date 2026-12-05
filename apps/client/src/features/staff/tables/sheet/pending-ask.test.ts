import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { MapTile } from '../contracts';
import { createIdbPendingAskStore, createMemoryPendingAskStore, judgePendingAsk, PAGE_SESSION, sweepPendingAsks, type PendingAsk, type PendingAskStore } from './pending-ask';

// ⚠️ 02a v1.1.15 §3.13 DN-19d (desk lead 2026-12-05; tests #121 – #123): the pending bill ask on the tablet's disk — the
// store (memory and IndexedDB, the same contract; "open again" = the same tablet after a power cut), what a left-behind
// record means against its table's tile, and the app-start sweep.

const ask = (o: Partial<PendingAsk> = {}): PendingAsk => ({ seating_id: 'S1', table_id: 'TB4', table_code: 'G4', asked_at: 1_700_000_000_000, page: 'an-earlier-page', ...o });
type TileBits = Pick<MapTile, 'table_id' | 'seating_id' | 'bill_requested_at' | 'state'>;
const tile = (o: Partial<TileBits> = {}): TileBits => ({ table_id: 'TB4', seating_id: 'S1', bill_requested_at: null, state: 'FOOD_ON_TABLE', ...o });

const impls: Array<[string, () => { open: () => PendingAskStore }]> = [
  [
    'memory',
    () => {
      const backing = new Map<string, PendingAsk>();
      return { open: () => createMemoryPendingAskStore(backing) };
    },
  ],
  [
    'IndexedDB',
    () => {
      const factory = new IDBFactory();
      return { open: () => createIdbPendingAskStore({ indexedDB: factory }) };
    },
  ],
];

describe.each(impls)('[02a v1.1.15 DN-19d] the pending-ask store (%s)', (_name, make) => {
  it('a written ask survives a reopen (power cut) and is gone once removed; one record per seating', async () => {
    const dev = make();
    await dev.open().put(ask());
    await dev.open().put(ask({ asked_at: 1_700_000_000_500 })); // the same seating again → still one
    const again = dev.open();
    expect(await again.get('S1')).toEqual(ask({ asked_at: 1_700_000_000_500 }));
    expect(await again.list()).toHaveLength(1);
    await again.remove('S1');
    expect(await dev.open().get('S1')).toBeUndefined();
    expect(await dev.open().list()).toEqual([]);
  });

  it('only the ask fields are stored (a copy: a later change to the caller\'s object changes nothing)', async () => {
    const dev = make();
    const mine = { ...ask(), token: 'secret' } as PendingAsk;
    await dev.open().put(mine);
    mine.table_code = 'changed';
    expect(await dev.open().get('S1')).toEqual(ask());
  });
});

describe('[02a v1.1.15 DN-19d] what a left-behind ask means (#121, #123)', () => {
  it('its seating still open, not asked → shown ("Bill not asked yet")', () => {
    expect(judgePendingAsk(ask(), tile())).toBe('show');
  });
  it('#123 the seating closed (the table free, or now another seating) or paid (To clean) → stale', () => {
    expect(judgePendingAsk(ask(), tile({ seating_id: null, state: 'FREE' }))).toBe('stale');
    expect(judgePendingAsk(ask(), tile({ seating_id: 'S2' }))).toBe('stale');
    expect(judgePendingAsk(ask(), tile({ state: 'NEEDS_CLEANING' }))).toBe('stale');
  });
  it('#123 a newer ask exists (bill_requested_at on the seating) → stale', () => {
    expect(judgePendingAsk(ask(), tile({ bill_requested_at: 1_700_000_001_000, state: 'BILL_REQUESTED' }))).toBe('stale');
  });
  it('a table not on this map (another person\'s scope) → left alone; this page\'s own record is a live hold, never lost', () => {
    expect(judgePendingAsk(ask(), undefined)).toBe('unknown');
    expect(judgePendingAsk(ask({ page: PAGE_SESSION }), tile())).toBe('unknown');
  });
});

describe('[02a v1.1.15 DN-19d] the app-start sweep (the floor\'s first map)', () => {
  it('#123 deletes closed and asked seatings\' asks; keeps a live one, one off this map, and this page\'s own', async () => {
    const backing = new Map<string, PendingAsk>();
    const store = createMemoryPendingAskStore(backing);
    await store.put(ask({ seating_id: 'S_CLOSED', table_id: 'T1' }));
    await store.put(ask({ seating_id: 'S_ASKED', table_id: 'T2' }));
    await store.put(ask({ seating_id: 'S_LIVE', table_id: 'T3' }));
    await store.put(ask({ seating_id: 'S_ELSEWHERE', table_id: 'T9' }));
    await store.put(ask({ seating_id: 'S_MINE', table_id: 'T4', page: PAGE_SESSION }));
    await sweepPendingAsks(
      [
        tile({ table_id: 'T1', seating_id: null, state: 'FREE' }),
        tile({ table_id: 'T2', seating_id: 'S_ASKED', bill_requested_at: 1_700_000_001_000, state: 'BILL_REQUESTED' }),
        tile({ table_id: 'T3', seating_id: 'S_LIVE' }),
        tile({ table_id: 'T4', seating_id: 'S_MINE' }),
      ],
      store,
    );
    expect([...backing.keys()].sort()).toEqual(['S_ELSEWHERE', 'S_LIVE', 'S_MINE']);
  });
});
