import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStaffApi, type Device, type PageMeta } from '../../api';
import { createLiveBus } from '../../shell/live';
import { createIdbQueueStore } from './idb-store';
import { createEnqueue, primaryTablesOf, queueOf } from './enqueue';
import { createMemoryQueueStore } from './memory-store';
import type { DraftStore } from '../contracts';
import { createMemoryDraftStore, type MemoryDraftBacking } from '../drafts/memory-drafts';

// 02b v1.0.11 §3.12; 02a §8 Offline (Q-3) (25b): the Enqueue interface over the real queue, as the shell builds it.

const device: Device = { token: 'DEV-TOKEN', id: 'dev-1', type: 'tablet' };
const meta: PageMeta = { tenantId: 'ten', branchId: 'br', branchName: 'Gulberg', hubNowMs: 0, utcOffsetMs: 0 };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function setup(o: { idb?: boolean; drafts?: DraftStore } = {}) {
  const answers: Array<Response | 'network'> = [];
  const paths: string[] = [];
  const bodies: unknown[] = [];
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input === '/auth/pin') return json(200, { data: { session_token: 'TOK', session_id: 'S', staff_id: 'ali', display_name: 'Ali', role_ids: [], idle_ttl_ms: 1 } });
    paths.push(input);
    bodies.push(init?.body === undefined ? null : JSON.parse(String(init.body)));
    const next = answers.shift();
    if (next === undefined || next === 'network') throw new TypeError('Failed to fetch');
    return next;
  });
  const api = createStaffApi({ device, meta, fetch, onSignedOut: () => {} });
  const live = createLiveBus();
  let revoked = 0;
  const enqueue = createEnqueue({
    api,
    device,
    clock: () => ({ nowMs: () => 50_000, utcOffsetMs: 0 }),
    live,
    ...(o.idb === true ? {} : { store: createMemoryQueueStore(), onDeviceRevoked: () => (revoked += 1) }),
    ...(o.drafts === undefined ? {} : { drafts: o.drafts }),
    presence: () => ({ ownedElsewhere: async () => new Set<string>(), announceRemoved: () => {}, onRemoved: () => () => {}, dispose: () => {} }),
  });
  return { api, live, enqueue, answers, paths, bodies, revoked: () => revoked };
}

function reconnect(live: ReturnType<typeof createLiveBus>) {
  live.connection(true);
  live.connection(false);
  live.connection(true);
}

function idbRead(db: string, store: string): Promise<Array<[IDBValidKey, unknown]>> {
  return new Promise((resolve) => {
    const open = indexedDB.open(db);
    open.onupgradeneeded = () => open.result.createObjectStore(store);
    open.onsuccess = () => {
      const tx = open.result.transaction(store);
      const keys = tx.objectStore(store).getAllKeys();
      const values = tx.objectStore(store).getAll();
      tx.oncomplete = () => {
        open.result.close();
        resolve(keys.result.map((k, i) => [k, values.result[i]]));
      };
    };
  });
}

afterEach(async () => {
  for (const name of ['pos-queue', 'pos-device'])
    await new Promise<void>((resolve) => {
      const del = indexedDB.deleteDatabase(name);
      del.onsuccess = () => resolve();
      del.onerror = () => resolve();
    });
});

describe('[02b §3.12] Enqueue', () => {
  it('[02b §3.12] only SubmitOrder, MarkServed, RequestBill, CleanTable are queueable; others → needs_hub', async () => {
    const s = setup();
    await s.api.signIn('ali', '1', false);
    for (const type of ['CallWaiter', 'CompLine', 'RemoveItems', 'OpenTable']) {
      expect(await s.enqueue(type as 'SubmitOrder', {}, { label: type })).toEqual({ status: 'needs_hub' });
    }
    expect(s.paths).toEqual([]);
    for (const type of ['SubmitOrder', 'MarkServed', 'RequestBill', 'CleanTable'] as const) {
      expect((await s.enqueue(type, {}, { label: type })).status).toBe('queued');
    }
    expect(s.enqueue.pendingCount()).toBe(4);
  });

  it('[02b §3.12] nobody signed in → needs_hub, nothing stored', async () => {
    const s = setup();
    expect(await s.enqueue('RequestBill', { table_id: 'T4', seating_id: 'S1' }, { table_id: 'T4', seating_id: 'S1', label: 'Ask for bill' })).toEqual({ status: 'needs_hub' });
    expect(s.enqueue.pendingCount()).toBe(0);
  });

  it('[02a §8 Offline] Enqueue queues RequestBill / CleanTable with seating_id; TABLE_SEATING_CHANGED on replay → dropped into the log', async () => {
    const s = setup();
    await s.api.signIn('ali', '1', false);
    const heard = vi.fn();
    s.enqueue.subscribe(heard);
    const bill = await s.enqueue('RequestBill', { table_id: 'T4', seating_id: 'S1' }, { table_id: 'T4', seating_id: 'S1', label: 'Ask for bill · T4' });
    const clean = await s.enqueue('CleanTable', { table_id: 'T5', seating_id: 'S2' }, { table_id: 'T5', seating_id: 'S2', label: 'Clean · T5' });
    expect([bill.status, clean.status]).toEqual(['queued', 'queued']);
    expect(heard).toHaveBeenCalled();
    expect([s.enqueue.pendingFor('T4'), s.enqueue.pendingFor('T5'), s.enqueue.pendingFor('T9'), s.enqueue.pendingCount()]).toEqual([1, 1, 0, 2]);
    const queue = queueOf(s.enqueue)!;
    expect(queue.queued().map((e) => [e.command_type, e.table_id, e.seating_id, (e.payload as { seating_id: string }).seating_id])).toEqual([
      ['RequestBill', 'T4', 'S1', 'S1'],
      ['CleanTable', 'T5', 'S2', 'S2'],
    ]);
    s.answers.push(json(409, { error: { code: 'TABLE_SEATING_CHANGED', message: 'x', details: { table_id: 'T4', seating_id: 'S1' } } }), json(200, { data: { command_id: 'x', event_ids: [], result: { reason: 'cleaned' } } }));
    reconnect(s.live);
    await queue.drain();
    expect(s.paths.slice(-2)).toEqual(['/commands/request-bill', '/commands/clean-table']);
    expect(queue.log().map((e) => [e.label, e.log_reason])).toEqual([['Ask for bill · T4', 'TABLE_SEATING_CHANGED']]);
    expect(s.enqueue.pendingCount()).toBe(0);
    // 02a v1.1.16 §8 #91: the dropped one is "1 not sent" on T4's tile until it is discarded from the queue log
    expect([s.enqueue.notSentFor?.('T4'), s.enqueue.notSentFor?.('T5')]).toEqual([1, 0]);
    await queue.discard(queue.log()[0]!.entry_id);
    expect(s.enqueue.notSentFor?.('T4')).toBe(0);
  });

  it('[02b QA19-33] a dine-in round refused on replay (its bill paid) is "1 order not sent" on its tile, never a plain "not sent"', async () => {
    const s = setup();
    await s.api.signIn('ali', '1', false);
    s.answers.push('network');
    const r = await s.enqueue('SubmitOrder', { order_id: 'O9', order_type: 'dine_in', table_id: 'T9', seating_id: 'S9', bill_order_id: 'R1', lines: [{ order_item_id: 'a', item_id: 'kheer', quantity: 1 }] }, { table_id: 'T9', seating_id: 'S9', label: 'T9' });
    expect(r.status).toBe('queued');
    const queue = queueOf(s.enqueue)!;
    s.answers.push(json(409, { error: { code: 'TABLE_NEEDS_CLEANING', message: 'x', details: { table_id: 'T9' } } }));
    reconnect(s.live);
    await queue.drain();
    expect(queue.log().map((e) => e.log_reason)).toEqual(['TABLE_NEEDS_CLEANING']);
    expect([s.enqueue.ordersNotSentFor?.('T9'), s.enqueue.notSentFor?.('T9'), s.enqueue.ordersNotSentFor?.('T5')]).toEqual([1, 0, 0]);
    await queue.discard(queue.log()[0]!.entry_id);
    expect(s.enqueue.ordersNotSentFor?.('T9')).toBe(0);
  });

  it('[02b §3.12] online: a 2xx is sent at once', async () => {
    const s = setup();
    await s.api.signIn('ali', '1', false);
    s.answers.push(json(200, { data: { command_id: 'x', event_ids: [], result: { requested: true } } }));
    expect(await s.enqueue('RequestBill', { table_id: 'T4', seating_id: 'S1' }, { table_id: 'T4', seating_id: 'S1', label: 'Ask for bill' })).toEqual({ status: 'sent', result: { requested: true } });
    expect(s.enqueue.pendingFor('T4')).toBe(0);
  });

  it('[02b §3.12] 403 DEVICE_REVOKED wipes pos-device keys but keeps every pos-queue entry', async () => {
    // the pairing page's keys (apps/hub/src/auth/pair-page.ts)
    await new Promise<void>((resolve) => {
      const open = indexedDB.open('pos-device', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('device');
      open.onsuccess = () => {
        const tx = open.result.transaction('device', 'readwrite');
        for (const [k, v] of [['token', 'DEV-TOKEN'], ['device_id', 'dev-1'], ['device_type', 'tablet'], ['other', 'kept']]) tx.objectStore('device').put(v, k);
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
      };
    });
    const s = setup({ idb: true });
    await s.api.signIn('ali', '1', false);
    await s.enqueue('SubmitOrder', { order_id: 'O1', order_type: 'takeaway', lines: [] }, { label: 'Takeaway' });
    await s.enqueue('RequestBill', { table_id: 'T4', seating_id: 'S1' }, { table_id: 'T4', seating_id: 'S1', label: 'Ask for bill' });
    s.answers.push(json(403, { error: { code: 'DEVICE_REVOKED', message: 'x', details: {} } }));
    await queueOf(s.enqueue)!.drain();
    await vi.waitFor(async () => expect((await idbRead('pos-device', 'device')).map(([k]) => k)).toEqual(['other']));
    const kept = await createIdbQueueStore().list();
    expect(kept.map((e) => [e.command_type, e.state])).toEqual([
      ['SubmitOrder', 'queued'],
      ['RequestBill', 'queued'],
    ]);
  });

  it('[02b v1.0.44 DN-B35] the shell queue re-targets a queued dine-in round from one table-map read (seating → its primary table)', async () => {
    const s = setup();
    await s.api.signIn('ali', '1234', false);
    const round = (order_id: string) => ({ order_id, order_type: 'dine_in', table_id: 'T5', seating_id: 'S1', lines: [] });
    await s.enqueue('SubmitOrder', round('O1'), { label: 'T5', table_id: 'T5', seating_id: 'S1' });
    await s.enqueue('SubmitOrder', round('O2'), { label: 'T5', table_id: 'T5', seating_id: 'S1' });
    const map = { as_of_seq: 1, floors: [{ zones: [{ tables: [{ table_id: 'T8', seating_id: 'S1', primary_table_id: null }, { table_id: 'T9', seating_id: 'S1', primary_table_id: 'T8' }] }] }] };
    const done = { data: { command_id: 'x', event_ids: [], result: { order_id: 'x', lines: [], groups: [] } } };
    const before = s.paths.length;
    s.answers.push(json(200, done), json(200, { data: map }), json(200, done));
    await queueOf(s.enqueue)!.drain();
    expect(s.paths.slice(before)).toEqual(['/commands/submit-order', '/queries/table-map', '/commands/submit-order']);
    expect((s.bodies.at(-1) as { payload: unknown }).payload).toEqual({ ...round('O2'), table_id: 'T8' });
  });

  it('[02b v1.0.44 DN-B35] primaryTablesOf: each seating → its primary tile (a joined table names it)', () => {
    const tile = (table_id: string, seating_id: string | null, primary_table_id: string | null) => ({ table_id, seating_id, primary_table_id });
    const body = { as_of_seq: 1, floors: [{ zones: [{ tables: [tile('T9', 'S1', 'T8'), tile('T8', 'S1', 'T8'), tile('T2', 'S2', null), tile('T3', null, null)] }] }] };
    expect([...primaryTablesOf(body as never)]).toEqual([
      ['S1', 'T8'],
      ['S2', 'T2'],
    ]);
  });

  it('[02b v1.0.44 DN-B34] the karahi round discarded from the log → the linked naan round’s lines back in the seating’s device draft, not sent · depends_refused', async () => {
    const backing: MemoryDraftBacking = new Map();
    const s = setup({ drafts: createMemoryDraftStore(backing) });
    await s.api.signIn('ali', '1234', false);
    const round = { order_id: 'O1', order_type: 'dine_in', table_id: 'T5', seating_id: 'S1', lines: [{ order_item_id: 'L1', item_id: 'karahi', quantity: 1 }] };
    const naan = { order_id: 'O2', order_type: 'dine_in', table_id: 'T5', seating_id: 'S1', bill_order_id: 'O1', hold: true, lines: [{ order_item_id: 'L2', item_id: 'naan', quantity: 4 }] };
    const first = await s.enqueue('SubmitOrder', round, { label: 'T5', table_id: 'T5', seating_id: 'S1' });
    if (first.status !== 'queued') throw new Error('expected queued');
    await s.enqueue('SubmitOrder', naan, { label: 'Held · T5', table_id: 'T5', seating_id: 'S1', depends_on: first.entry_id });
    s.answers.push(json(422, { error: { code: 'ITEM_UNAVAILABLE', message: 'x', details: {} } }));
    const q = queueOf(s.enqueue)!;
    await q.drain();
    expect(q.log().map((e) => e.entry_id)).toEqual([first.entry_id]);
    await q.discard(first.entry_id);
    expect(q.queued()).toEqual([]);
    expect([...backing.values()]).toEqual([
      expect.objectContaining({ staff_id: 'ali', seating_id: 'S1', held: false, cart: { lines: [expect.objectContaining({ key: 'L2', item_id: 'naan', after_karahi: true, not_sent: { code: 'depends_refused', bill_order_id: 'O1' } })] } }),
    ]);
  });
});
