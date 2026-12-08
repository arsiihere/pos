import { describe, expect, it, vi } from 'vitest';
import type { HubClock } from '../../../../app/hub-clock';
import { createStaffApi, type Device, type PageMeta, type StaffApi } from '../../api';
import { createLiveBus } from '../../shell/live';
import type { QueueEntry, QueueStore } from '../contracts';
import { createMemoryQueueStore, type MemoryQueueBacking } from './memory-store';
import { createCommandQueue, type CommandQueue } from './queue';

// ⚠️ 02b v1.0.44 DN-B34 (review H-1, H-2): `depends_on` — the dependent is released only when its first is accepted
// (cleared in the same store step); linked and skipped while the first is queued or in the log; the first gone with no
// accept → the dependent leaves unsent (`depends_refused`, never the log). A reload keeps the link.
// ⚠️ 02b v1.0.44 DN-B35 (review H-3, H-21): before the first replay of a queued dine-in SubmitOrder the queue re-targets
// it to its seating's primary table from one table-map read per drain pass, stored before the send.

const device: Device = { token: 'DEV-TOKEN', id: 'dev-1', type: 'tablet' };
const meta: PageMeta = { tenantId: 'ten', branchId: 'br', branchName: 'Gulberg', hubNowMs: 0, utcOffsetMs: 0 };

interface Call {
  path: string;
  body: { command_id?: string; payload?: { table_id?: string; seating_id?: string; order_id?: string } } | null;
  /** the stored entry of this command_id at the moment the command left */
  stored: QueueEntry | undefined;
}
type Answer = { status: number; body: unknown } | 'network' | Promise<{ status: number; body: unknown }>;

const ok = (result: unknown = { order_id: 'x', lines: [], groups: [] }): Answer => ({ status: 200, body: { data: { command_id: 'x', event_ids: [], result } } });
const err = (status: number, code: string, details: Record<string, unknown> = {}): Answer => ({ status, body: { error: { code, message: code, details } } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Rig {
  api: StaffApi;
  backing: MemoryQueueBacking;
  script: Answer[];
  calls: Call[];
  ops: string[];
  queue: CommandQueue;
  reads: { n: number };
  tables: { answer: ReadonlyMap<string, string> | null | 'throw' | 'stall' };
  reload(): CommandQueue;
}

function rig(o: { answerMs?: number } = {}): Rig {
  const backing: MemoryQueueBacking = new Map();
  const script: Answer[] = [];
  const calls: Call[] = [];
  const ops: string[] = [];
  const fetch = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
    const body = init?.body === undefined ? null : (JSON.parse(String(init.body)) as Call['body']);
    if (input === '/auth/pin') {
      const staff = (body as unknown as { staff_id: string }).staff_id;
      return json(200, { data: { session_token: `TOK-${staff}`, session_id: `SES-${staff}`, staff_id: staff, display_name: staff, role_ids: [], idle_ttl_ms: 600_000 } });
    }
    if (!input.startsWith('/commands/')) return json(200, { data: {} });
    const id = body?.command_id ?? '';
    calls.push({ path: input, body, stored: backing.get(id) === undefined ? undefined : structuredClone(backing.get(id)) });
    ops.push(`send ${id}`);
    const next = script.shift();
    if (next === undefined || next === 'network') throw new TypeError('Failed to fetch');
    const a = await next;
    return json(a.status, a.body);
  });
  const api = createStaffApi({ device, meta, fetch, onSignedOut: () => {} });
  const live = createLiveBus();
  const clock = (): HubClock => ({ nowMs: () => 1_000_000, utcOffsetMs: 0 });
  const mem = createMemoryQueueStore(backing);
  const store: QueueStore = {
    put: async (e) => {
      ops.push(`put ${e.entry_id}${e.depends_on === undefined ? '' : ` depends_on=${e.depends_on}`}`);
      await mem.put(e);
    },
    list: () => mem.list(),
    remove: async (id) => {
      ops.push(`remove ${id}`);
      await mem.remove(id);
    },
  };
  const reads = { n: 0 };
  const tables: Rig['tables'] = { answer: null };
  let n = 0;
  const make = () =>
    createCommandQueue({
      api,
      device,
      clock,
      live,
      store,
      onDeviceRevoked: () => {},
      newId: () => `01ENTRY${String(++n).padStart(4, '0')}`,
      ...(o.answerMs === undefined ? {} : { answerMs: o.answerMs }),
      primaryTables: async () => {
        reads.n += 1;
        if (tables.answer === 'throw') throw new Error('offline');
        if (tables.answer === 'stall') return new Promise<never>(() => undefined);
        return tables.answer;
      },
    });
  const r = { api, backing, script, calls, ops, reads, tables, queue: make(), reload: make } as Rig;
  return r;
}

const dine = (order_id: string, o: { hold?: boolean; table_id?: string; seating_id?: string } = {}) => ({
  order_id,
  order_type: 'dine_in',
  table_id: o.table_id ?? 'T5',
  seating_id: o.seating_id ?? 'S1',
  ...(o.hold === true ? { hold: true } : {}),
  lines: [{ order_item_id: `${order_id}-L1`, item_id: o.hold === true ? 'naan' : 'karahi', quantity: 1 }],
});
const FIRST = '01ENTRY0001';
const SECOND = '01ENTRY0002';
const karahi = { label: 'Table T5', table_id: 'T5', seating_id: 'S1' };
const naan = { label: 'Held · T5', table_id: 'T5', seating_id: 'S1', depends_on: FIRST };
const sentIds = (r: Rig) => r.calls.map((c) => c.body?.command_id);

/** (1) the karahi round, queued (the hub did not answer); (2) the held naan round linked to it */
async function chained(r: Rig): Promise<void> {
  await r.api.signIn('ali', '1234', false);
  r.script.push('network');
  expect(await r.queue.enqueue('SubmitOrder', dine('O1'), karahi)).toEqual({ status: 'queued', entry_id: FIRST });
  expect(await r.queue.enqueue('SubmitOrder', dine('O2', { hold: true }), naan)).toEqual({ status: 'queued', entry_id: SECOND });
}

describe('[02b v1.0.44 DN-B34] depends_on', () => {
  it('no answer for (1) → neither is sent; (2) is stored with its link', async () => {
    const r = rig();
    await chained(r);
    r.script.push('network');
    await r.queue.drain();
    expect(new Set(sentIds(r))).toEqual(new Set([FIRST]));
    expect(r.queue.queued().map((e) => [e.entry_id, e.depends_on])).toEqual([
      [FIRST, undefined],
      [SECOND, FIRST],
    ]);
    expect(r.backing.get(SECOND)?.depends_on).toBe(FIRST);
  });

  it('(1) 2xx → (2) released in the same store step (before (1) leaves the store) and sent next', async () => {
    const r = rig();
    await chained(r);
    r.ops.length = 0;
    r.script.push(ok(), ok());
    await r.queue.drain();
    expect(sentIds(r).slice(-2)).toEqual([FIRST, SECOND]);
    expect(r.ops).toEqual([`send ${FIRST}`, `put ${SECOND}`, `remove ${FIRST}`, `send ${SECOND}`, `remove ${SECOND}`]);
    expect(r.backing.size).toBe(0);
  });

  it('(1) answered ORDER_ITEM_ID_IN_USE for its own order = accepted → (2) is sent', async () => {
    const r = rig();
    await chained(r);
    r.script.push(err(409, 'ORDER_ITEM_ID_IN_USE', { order_id: 'O1' }), ok());
    await r.queue.drain();
    expect(sentIds(r).slice(-2)).toEqual([FIRST, SECOND]);
    expect(r.queue.queued()).toEqual([]);
  });

  it('(1) refused on replay → (1) in the log, (2) still queued, linked and skipped; Send again of (1) accepted → (2) sent', async () => {
    const r = rig();
    const refused: QueueEntry[] = [];
    r.queue.onDependsRefused((e) => void refused.push(e));
    await chained(r);
    r.script.push(err(422, 'ITEM_UNAVAILABLE', { item_id: 'karahi' }));
    await r.queue.drain();
    expect(r.queue.log().map((e) => e.entry_id)).toEqual([FIRST]);
    expect(r.queue.queued().map((e) => [e.entry_id, e.depends_on])).toEqual([[SECOND, FIRST]]);
    await r.queue.drain();
    expect(sentIds(r)).not.toContain(SECOND);
    r.script.push(ok(), ok());
    expect(await r.queue.sendAgain(FIRST)).toMatchObject({ status: 'sent' });
    await r.queue.drain();
    expect(sentIds(r).slice(-2)).toEqual([FIRST, SECOND]);
    expect(r.queue.queued()).toEqual([]);
    expect(refused).toEqual([]);
  });

  it('Discard (1) from the log → (2) leaves the queue unsent (never the log), depends_refused', async () => {
    const r = rig();
    const refused: QueueEntry[] = [];
    r.queue.onDependsRefused((e) => void refused.push(e));
    await chained(r);
    r.script.push(err(422, 'ITEM_UNAVAILABLE'));
    await r.queue.drain();
    await r.queue.discard(FIRST);
    expect(refused.map((e) => e.entry_id)).toEqual([SECOND]);
    expect(refused[0]!.payload).toMatchObject({ order_id: 'O2', hold: true });
    expect(r.queue.queued()).toEqual([]);
    expect(r.queue.log()).toEqual([]);
    expect(r.backing.size).toBe(0);
    await r.queue.drain();
    expect(sentIds(r)).not.toContain(SECOND);
  });

  it('[H-1] (1) refused to its waiting caller → (2) leaves unsent, depends_refused (never sent as if accepted)', async () => {
    const r = rig();
    const refused: QueueEntry[] = [];
    r.queue.onDependsRefused((e) => void refused.push(e));
    await r.api.signIn('ali', '1234', false);
    let answer!: (a: { status: number; body: unknown }) => void;
    r.script.push(new Promise((res) => (answer = res)));
    const first = r.queue.enqueue('SubmitOrder', dine('O1'), karahi);
    await vi.waitFor(() => expect(r.calls.length).toBe(1));
    const second = r.queue.enqueue('SubmitOrder', dine('O2', { hold: true }), naan);
    await vi.waitFor(() => expect(r.backing.has(SECOND)).toBe(true));
    answer(err(422, 'ITEM_UNAVAILABLE') as { status: number; body: unknown });
    expect(await first).toMatchObject({ status: 'refused' });
    await second;
    expect(refused.map((e) => e.entry_id)).toEqual([SECOND]);
    expect(sentIds(r)).toEqual([FIRST]);
    expect(r.queue.queued()).toEqual([]);
    expect(r.queue.log()).toEqual([]);
    expect(r.backing.size).toBe(0);
  });

  it('a reload in between keeps depends_on: (2) still waits for (1), then goes after it', async () => {
    const r = rig();
    await chained(r);
    r.api.drop();
    r.queue.dispose();
    const reloaded = r.reload();
    await reloaded.ready;
    expect(reloaded.queued().map((e) => [e.entry_id, e.depends_on])).toEqual([
      [FIRST, undefined],
      [SECOND, FIRST],
    ]);
    await r.api.signIn('ali', '1234', false);
    r.script.push('network');
    await reloaded.drain();
    expect(sentIds(r)).not.toContain(SECOND);
    r.script.push(ok(), ok());
    await reloaded.drain();
    expect(sentIds(r).slice(-2)).toEqual([FIRST, SECOND]);
  });

  it('[H-1] (1) gone across a reload with no accept → (2) leaves unsent, depends_refused', async () => {
    const r = rig();
    await chained(r);
    r.backing.delete(FIRST); // refused to its caller in the earlier page life, the dependent not yet settled
    r.api.drop();
    r.queue.dispose();
    const reloaded = r.reload();
    const refused: QueueEntry[] = [];
    reloaded.onDependsRefused((e) => void refused.push(e));
    await reloaded.ready;
    expect(refused.map((e) => e.entry_id)).toEqual([SECOND]);
    expect(reloaded.queued()).toEqual([]);
    expect(reloaded.log()).toEqual([]);
    expect(r.backing.size).toBe(0);
  });

  it('the dependent is removed from the store only after the listener kept its lines', async () => {
    const r = rig();
    let seen: boolean | null = null;
    r.queue.onDependsRefused(async () => {
      await Promise.resolve();
      seen = r.backing.has(SECOND);
    });
    await chained(r);
    r.script.push(err(422, 'ITEM_UNAVAILABLE'));
    await r.queue.drain();
    await r.queue.discard(FIRST);
    expect(seen).toBe(true);
    expect(r.backing.has(SECOND)).toBe(false);
  });

  it('a session that ends while (1) waits keeps the linked (2) queued (never the log)', async () => {
    const r = rig();
    await chained(r);
    r.script.push(err(401, 'SESSION_EXPIRED'));
    await r.queue.drain();
    expect(r.queue.queued().map((e) => [e.entry_id, e.depends_on])).toEqual([[SECOND, FIRST]]);
    expect(r.queue.log().map((e) => e.entry_id)).toEqual([FIRST]);
  });
});

describe('[02b v1.0.44 DN-B35] re-target before the first replay', () => {
  it('the seating moved T5 → T8 while offline (the map read says T8) → replayed with table_id T8, seating unchanged, stored before the send; an attempted entry keeps its payload', async () => {
    const r = rig();
    await chained(r);
    r.tables.answer = new Map([['S1', 'T8']]);
    r.script.push(ok(), ok());
    await r.queue.drain();
    const [again, held] = r.calls.slice(-2);
    // (1) was attempted (its own send): never re-targeted
    expect(again!.body?.payload).toMatchObject({ table_id: 'T5', seating_id: 'S1' });
    expect(held!.body?.payload).toEqual({ ...dine('O2', { hold: true }), table_id: 'T8' });
    expect(held!.stored?.payload).toMatchObject({ table_id: 'T8', seating_id: 'S1' });
    expect(held!.stored?.table_id).toBe('T8');
    expect(r.reads.n).toBe(1);
  });

  it('one table-map read per drain pass for every due entry (a reloaded queue)', async () => {
    const r = rig();
    await chained(r);
    r.api.drop();
    r.queue.dispose();
    const reloaded = r.reload();
    await reloaded.ready;
    await r.api.signIn('ali', '1234', false);
    r.tables.answer = new Map([['S1', 'T8']]);
    r.script.push(ok(), ok());
    await reloaded.drain();
    expect(r.calls.slice(-2).map((c) => [c.body?.command_id, c.body?.payload?.table_id])).toEqual([
      [FIRST, 'T8'],
      [SECOND, 'T8'],
    ]);
    expect(r.reads.n).toBe(1);
  });

  it('the seating absent from the map, no answer, or the same table → the payload is kept', async () => {
    for (const answer of [new Map([['S9', 'T8']]), null, 'throw' as const, new Map([['S1', 'T5']])]) {
      const r = rig();
      await chained(r);
      r.tables.answer = answer;
      r.ops.length = 0;
      r.script.push(ok(), ok());
      await r.queue.drain();
      expect(r.calls.at(-1)!.body?.payload).toMatchObject({ table_id: 'T5', seating_id: 'S1' });
      expect(r.ops.filter((o) => o.startsWith(`put ${SECOND}`))).toEqual([`put ${SECOND}`]); // only the release
    }
  });

  it('a waiting caller’s own online send, a takeaway and other commands are not re-targeted (no read)', async () => {
    const r = rig();
    await r.api.signIn('ali', '1234', false);
    r.tables.answer = new Map([['S1', 'T8']]);
    r.script.push(ok());
    await r.queue.enqueue('SubmitOrder', dine('O1'), karahi);
    expect(r.calls[0]!.body?.payload?.table_id).toBe('T5');
    r.script.push('network');
    await r.queue.enqueue('MarkServed', { table_id: 'T5', seating_id: 'S1', lines: [] }, karahi);
    await r.queue.enqueue('SubmitOrder', { order_id: 'TK', order_type: 'takeaway', lines: [] }, { label: 'Takeaway' });
    const before = r.calls.length;
    r.script.push(ok(), ok());
    await r.queue.drain();
    expect(r.calls.slice(before).map((c) => c.body?.payload?.table_id)).toEqual(['T5', undefined]);
    expect(r.reads.n).toBe(0);
  });
});

describe('[02b v1.0.47 DN-B51, QA13-2 review H-1] a stalled table-map read never blocks the drain', () => {
  it('the re-target read gets no answer → after the answer window the round is sent unchanged (no re-target), the drain ends', async () => {
    const r = rig({ answerMs: 30 });
    await r.api.signIn('ali', '1234', false);
    r.script.push('network');
    expect(await r.queue.enqueue('SubmitOrder', dine('O1'), karahi)).toEqual({ status: 'queued', entry_id: FIRST });
    // a reload: the adopted round was never attempted by this queue, so its first replay re-targets
    r.api.drop();
    r.queue.dispose();
    const reloaded = r.reload();
    await reloaded.ready;
    await r.api.signIn('ali', '1234', false);
    r.tables.answer = 'stall';
    r.script.push(ok());
    await reloaded.drain();
    expect(r.reads.n).toBe(1);
    expect(reloaded.queued()).toEqual([]);
    expect(r.calls.at(-1)?.body?.payload?.table_id).toBe('T5');
  });
});
