import { describe, expect, it } from 'vitest';
import type { Draft, DraftStore } from '../contracts';
import { holdLeftDrafts } from './hold-left';
import { createMemoryDraftStore } from './memory-drafts';

// ⚠️ 02b v1.0.62 DN-B83 (QA25T-2 MAJOR): a kill or a restart runs no unmount, so the page's start holds every draft this
// device left (neither held nor a first Send in flight): the floor's "{n} held", Held and Open orders show it.
const base = (over: Partial<Draft>): Draft => ({
  draft_id: 'DR',
  device_id: 'D-T1',
  staff_id: 'S-1',
  order_type: 'dine_in',
  cart: { lines: [{ key: 'L1', item_id: 'I-CHAI', quantity: 2 }] },
  updated_at: 1,
  held: false,
  ...over,
});

describe('[02b v1.0.62 DN-B83, QA25T-2] holdLeftDrafts', () => {
  it('holds every left draft of this device (free table, seated, takeaway, any person); keeps the cart; skips held, in flight and other devices', async () => {
    const store = createMemoryDraftStore();
    const t4 = base({ draft_id: 'T4', table_id: 'TBL-4', table_name: 'T4', free_table: true, party_size: 2 });
    const seated = base({ draft_id: 'SEAT', seating_id: 'SEAT-3', table_id: 'TBL-3', staff_id: 'S-2' });
    const tk = base({ draft_id: 'TK', order_type: 'takeaway' });
    const held = base({ draft_id: 'HELD', held: true, updated_at: 5 });
    const flying = base({ draft_id: 'FLY', free_table: true, table_id: 'TBL-7', inflight: { command_id: 'C', payload: {} } as unknown as Draft['inflight'] });
    const other = base({ draft_id: 'OTHER', device_id: 'D-T2' });
    for (const d of [t4, seated, tk, held, flying, other]) await store.put(d);

    expect(await holdLeftDrafts(store, 'D-T1')).toBe(3);

    const byId = new Map((await store.listDevice!('D-T1')).map((d) => [d.draft_id, d]));
    expect(byId.get('T4')).toEqual({ ...t4, held: true });
    expect(byId.get('SEAT')).toEqual({ ...seated, held: true });
    expect(byId.get('TK')).toEqual({ ...tk, held: true });
    expect(byId.get('HELD')).toEqual(held);
    expect(byId.get('FLY')).toEqual(flying);
    expect((await store.listDevice!('D-T2'))[0]).toEqual(other);
  });

  it('a store without a device list, or one that cannot be read, holds nothing and never throws', async () => {
    const plain = createMemoryDraftStore();
    const noDevice: DraftStore = { put: plain.put, list: plain.list, remove: plain.remove };
    await plain.put(base({}));
    expect(await holdLeftDrafts(noDevice, 'D-T1')).toBe(0);
    expect(await holdLeftDrafts({ ...plain, listDevice: () => Promise.reject(new Error('idb')) }, 'D-T1')).toBe(0);
  });
});

// ⚠️ 12 v1.6 (QA R3-21): the board drawer's Add items writes `{ lines: [], adds_to }`; one left with nothing added is
// no unsent order — it is removed at the page's start, never held as an empty order
describe('[12 v1.6, QA R3-21] an empty addition is not held', () => {
  it('is removed; an addition with lines is held', async () => {
    const store = createMemoryDraftStore();
    const empty = base({ draft_id: 'ADD0', order_type: 'delivery', cart: { lines: [], adds_to: { order_id: 'O3', token: 3 } } });
    const added = base({ draft_id: 'ADD1', order_type: 'delivery', cart: { lines: [{ key: 'L1', item_id: 'I-NAAN', quantity: 1 }], adds_to: { order_id: 'O3', token: 3 } } });
    for (const d of [empty, added]) await store.put(d);
    expect(await holdLeftDrafts(store, 'D-T1')).toBe(1);
    const byId = new Map((await store.listDevice!('D-T1')).map((d) => [d.draft_id, d]));
    expect(byId.has('ADD0')).toBe(false);
    expect(byId.get('ADD1')).toEqual({ ...added, held: true });
  });
});
