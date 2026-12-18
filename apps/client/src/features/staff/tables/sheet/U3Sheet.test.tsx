import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import type { Resolution } from '../../api';
import { pendingVoidsOf } from '../../../voids/pending';
import { pendingCompsOf } from '../../orders/actions/pending-comps';
import type { SeatingLine, SeatingOrder } from '../../orders/contracts';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { Enqueue, EnqueueResult, MapTile, OrdersPartProps, TableMapBody, TablesApi } from '../contracts';
import { createLocalFlags } from '../local-flags';
import { billHold } from './bill-hold';
import { createMemoryPendingAskStore, PAGE_SESSION, setPendingAsks, type PendingAsk, type PendingAskStore } from './pending-ask';
import { TableSheet } from './TableSheet';

// ⚠️ 02a v1.1.15 §8 DN-22 / §3.13 DN-19c (desk lead U3 brief; tests #113 – #120, #101 – #109; 05 v1.0.64 D3): the U3
// table sheet as drawn — the promise box, "Served all n", the bill part (cash / card, the 5 s ask, Print check bill),
// the locked and approval states, Quick add's entry. The orders part is mocked: it hands the sheet `rounds` through
// `onOrders`, as the real one hands it each seating-orders body.

let rounds: SeatingOrder[] = [];
vi.mock('../../orders/table-view/OrdersPart', () => ({
  OrdersPart: (p: OrdersPartProps) => {
    useEffect(() => p.onOrders?.(rounds), [p]);
    // ⚠️ 02a v1.1.33 DN-102: the part draws Mark served while the sheet asks for it
    return p.serveOpen === true ? (
      <button type="button" data-serve-open="" onClick={() => p.onServeClose?.()}>
        Mark served
      </button>
    ) : null;
  },
}));

const ME = 'ST-ALI';
const NOW = 1_700_000_000_000;
const MIN = 60_000;
const allow: Resolution = { grant: 'allowed', scope: 'branch' };

function tile(over: Partial<MapTile> = {}): MapTile {
  return {
    table_id: 'TB4',
    name: 'F4',
    seats: 4,
    state: 'EATING',
    seating_id: 'S1',
    primary_table_id: 'TB4',
    joined_table_names: ['F4'],
    party_size: 3,
    opened_at: NOW - 20 * MIN,
    holder: { staff_id: ME, name: 'Ali' },
    assignee: { staff_id: ME, name: 'Ali' },
    lock: null,
    live_order_count: 1,
    bill_requested_at: null,
    check_printed_at: null,
    ...over,
  } as MapTile;
}
const mapOf = (tiles: MapTile[]): TableMapBody =>
  ({ as_of_seq: 5, floors: [{ floor_id: 'FL1', name: 'Family Hall', zones: [{ zone_id: 'Z1', name: 'Hall', tables: tiles }] }] }) as unknown as TableMapBody;

function line(id: string, o: Partial<SeatingLine> = {}): SeatingLine {
  return {
    order_item_id: id,
    order_id: 'O1',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: `I_${id}`,
    deal_id: null,
    name: id,
    sale_unit: 'piece',
    quantity: 1,
    units: 1,
    live_units: 1,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 100,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 100,
    billed_minor: 100,
    return_of: null,
    part_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: NOW - 15 * MIN,
    served_at: null,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    stage: 'cooking',
    fired: true,
    ...o,
  } as SeatingLine;
}
function round(order_id: string, lines: SeatingLine[], o: Partial<SeatingOrder> = {}): SeatingOrder {
  return {
    order_id,
    placed_by: { staff_id: ME, name: 'Ali' },
    placed_at: NOW - 15 * MIN,
    follow_up: false,
    cancelled: false,
    billed: false,
    billed_at: null,
    held: false,
    has_phone: false,
    order_note: null,
    promise_ms: NOW + 8 * MIN,
    lines: lines.map((l) => ({ ...l, order_id })),
    ...o,
  } as SeatingOrder;
}

type Call = { name: string; payload: unknown; meta?: unknown };

function fakeShell(o: { tile?: MapTile; online?: boolean; queue?: EnqueueResult[]; commands?: Array<HubResult<unknown>>; queries?: Record<string, HubResult<unknown>> } = {}) {
  const calls: Call[] = [];
  const queue = [...(o.queue ?? [])];
  const commands = [...(o.commands ?? [])];
  const tables = new Proxy({} as TablesApi, {
    get: (_t, name: keyof TablesApi) => async (payload: unknown) => {
      calls.push({ name, payload });
      if (name === 'tableMap') return { ok: true, data: mapOf([o.tile ?? tile()]) };
      return { ok: false, error: { kind: 'network' } };
    },
  });
  const send = async (type: string, payload: unknown, meta: unknown) => {
    calls.push({ name: `enqueue:${type}`, payload, meta });
    return queue.shift() ?? { status: 'sent', result: {} };
  };
  const enqueue = Object.assign(send, { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} }) as unknown as Enqueue;
  const api = {
    query: async (path: string) => {
      calls.push({ name: 'query', payload: path });
      const hit = Object.entries(o.queries ?? {}).find(([p]) => path.startsWith(p));
      return hit?.[1] ?? { ok: false, error: { kind: 'network' } };
    },
    command: async (type: string, payload: unknown) => {
      calls.push({ name: `command:${type}`, payload });
      return commands.shift() ?? { ok: false, error: { kind: 'network' } };
    },
  };
  const shell: Shell = {
    device: { token: 'T', id: 'DEV1', type: 'tablet' },
    meta: { tenantId: 'TEN', branchId: 'BR', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 },
    api: api as never,
    tables,
    orders: {} as never,
    live: createLiveBus(),
    config: { snapshot: () => null } as never,
    permissions: createPermissions(Object.fromEntries(['take-order', 'mark-served'].map((p) => [p, allow]))),
    toasts: createToastBus(),
    enqueue,
    localFlags: createLocalFlags(),
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    me: { staff_id: ME, name: 'Ali' },
    online: o.online ?? true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, calls };
}

let m: Mounted;
afterEach(() => {
  m?.unmount();
  rounds = [];
  window.location.hash = '';
});

async function render(shell: Shell) {
  window.location.hash = '/tables/TB4?seating_id=S1';
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <TableSheet table_id="TB4" seating_id="S1" />
    </ShellContext.Provider>,
  );
  await flush();
}
const slotBtn = (id: 'add' | 'serve' | 'bill' | 'more'): HTMLElement =>
  m.container.querySelector<HTMLElement>(id === 'add' ? '[data-slot="add"] .dn-slot__main, button[data-slot="add"]' : `button[data-slot="${id}"]`)!;
const toast = (shell: Shell) => shell.toasts.current();
const sent = (calls: Call[]) => calls.filter((c) => c.name !== 'tableMap' && c.name !== 'query');

describe('[02a v1.1.15 DN-22] the U3 table sheet', () => {
  it('[#113 #114 #115] food at the pass: the promise box "3 dishes", Serve "3 ready", "Served all 3 to F4" sends one MarkServed for exactly the ready, weighed lines', async () => {
    rounds = [
      round('O1', [
        line('tikka', { stage: 'done' }),
        line('naan', { stage: 'done', units: 2, live_units: 2 }),
        line('fish', { stage: 'done', sale_unit: 'g', quantity: null, line_total_minor: null }),
        line('lassi', { is_food: false, stage: 'done' }),
      ]),
    ];
    // ⚠️ 02a v1.1.29 DN-86 (QA21-4): the box reads the tile's face — the Pass Ready dishes are the tile's ready_units
    const { shell, calls } = fakeShell({ tile: tile({ ready_units: 3 }), queue: [{ status: 'sent', result: { served: 3, skipped: 0, table_label: 'F4' } }] });
    await render(shell);
    const box = m.container.querySelector('.dn-prom')!;
    expect(box.classList.contains('dn-prom--ready')).toBe(true);
    expect(box.textContent).toContain('Food ready at the pass');
    expect(box.textContent).toContain('3 dishes');
    expect(slotBtn('serve').textContent).toBe('Serve3 ready');
    expect(slotBtn('serve').getAttribute('aria-disabled')).toBeNull();
    const bar = m.container.querySelector<HTMLElement>('[data-serve-all]')!;
    expect(bar.textContent).toBe('Served all 3 to F4');
    m.click(bar);
    await flush();
    expect(sent(calls)).toEqual([{ name: 'enqueue:MarkServed', payload: { lines: [{ order_id: 'O1', order_item_ids: ['tikka', 'naan'] }] }, meta: { label: 'Served all 3 to F4' } }]);
    expect(toast(shell)?.text).toBe('Served 3 to F4');
  });

  it('[02a v1.1.33 DN-102, QA25T-15] the Serve slot opens Mark served (the orders part draws it); closing it clears the slot; a greyed Serve opens nothing', async () => {
    rounds = [round('O1', [line('tikka', { stage: 'done' })])];
    const { shell } = fakeShell({ tile: tile({ ready_units: 1 }) });
    await render(shell);
    expect(m.container.querySelector('[data-serve-open]')).toBeNull();
    m.click(slotBtn('serve'));
    await flush();
    expect(m.container.querySelector('[data-serve-open]')).not.toBeNull();
    m.click(m.container.querySelector('[data-serve-open]'));
    await flush();
    expect(m.container.querySelector('[data-serve-open]')).toBeNull();
    m.unmount();
    rounds = [round('O1', [line('mutton', { stage: 'cooking' })])];
    await render(fakeShell().shell);
    expect(slotBtn('serve').getAttribute('aria-disabled')).toBe('true');
    m.click(slotBtn('serve'));
    await flush();
    expect(m.container.querySelector('[data-serve-open]')).toBeNull();
  });

  it('[#115; 02b DN-9] a stale 409 ITEM_WRONG_STAGE weight_pending reads "Weigh it first — then mark it served"', async () => {
    rounds = [round('O1', [line('tikka', { stage: 'done' })])];
    const { shell } = fakeShell({ queue: [{ status: 'refused', error: { kind: 'api', status: 409, code: 'ITEM_WRONG_STAGE', details: { stage: 'weight_pending' } } }] });
    await render(shell);
    m.click(m.container.querySelector('[data-serve-all]'));
    await flush();
    expect(toast(shell)?.text).toBe('Weigh it first — then mark it served');
  });

  it('[#114] Late wins: "Late — was due …", "6 min late"; nothing ready → Serve greyed "nothing ready", no bar', async () => {
    rounds = [round('O1', [line('mutton', { stage: 'cooking' })], { promise_ms: NOW - 6 * MIN })];
    const { shell } = fakeShell({ tile: tile({ late_promise_ms: NOW - 6 * MIN }) }); // ⚠️ 02a v1.1.29 DN-86: the tile's Late
    await render(shell);
    const box = m.container.querySelector('.dn-prom')!;
    expect(box.classList.contains('dn-prom--late')).toBe(true);
    expect(m.container.querySelector('.tv__m .st')?.textContent).toBe('Late'); // the header = the tile's face
    expect(box.textContent).toContain('6 min late');
    expect(slotBtn('serve').getAttribute('aria-disabled')).toBe('true');
    expect(slotBtn('serve').textContent).toBe('Servenothing ready');
    expect(m.container.querySelector('[data-serve-all]')).toBeNull();
  });

  it('[#118; 05 v1.0.64 D3] Bill: cash / card totals and "Pay at the counter"; Print check bill sends PrintCheckBill with the desk\'s bill_ref { seating_id }, never RequestBill', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const view = { totals_by_mode: [{ mode_id: 'cash', class: 'cash', tax_rate_bp: 1600, total_minor: 421_000 }, { mode_id: 'card', class: 'digital', tax_rate_bp: 500, total_minor: 397_400 }] };
    const { shell, calls } = fakeShell({
      queries: { '/queries/bill?': { ok: true, data: view } },
      commands: [{ ok: true, data: { printed: true, printer_name: 'Counter printer', job_id: 'J1' } }],
    });
    await render(shell);
    m.click(slotBtn('bill'));
    await flush();
    const part = m.container.querySelector<HTMLElement>('[data-bill-part]')!;
    expect(part.querySelector('[data-pay="cash"]')!.textContent).toContain('tax 16%');
    expect(part.querySelector('[data-pay="card"]')!.textContent).toContain('tax 5%');
    expect(part.textContent).toContain('Pay at the counter');
    expect(calls.find((c) => c.name === 'query')?.payload).toBe('/queries/bill?seating_id=S1');
    m.click(part.querySelector('[data-print-check]'));
    await flush();
    expect(sent(calls)).toEqual([{ name: 'command:PrintCheckBill', payload: { bill_ref: { seating_id: 'S1' } } }]);
    // ⚠️ 05 v1.0.71 QA13-7: the reply means queued — "sent", never "Printed at …" (the printer may be off)
    expect(toast(shell)?.text).toBe('Check bill sent to Counter printer');
  });

  it('[05 v1.0.93 D7F-2] Bill: a line removed while the part is open → the cash / card totals re-read (never the old Rs 3,828 / 3,465)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
      const queries: Record<string, HubResult<unknown>> = {
        '/queries/bill?': { ok: true, data: { totals_by_mode: [{ mode_id: 'cash', class: 'cash', tax_rate_bp: 1600, total_minor: 382_800 }, { mode_id: 'card', class: 'digital', tax_rate_bp: 500, total_minor: 346_500 }] } },
      };
      const { shell } = fakeShell({ queries });
      await render(shell);
      m.click(slotBtn('bill'));
      await flush();
      const part = () => m.container.querySelector<HTMLElement>('[data-bill-part]')!;
      expect(part().querySelector('[data-pay="cash"]')!.textContent).toContain('3,828');
      queries['/queries/bill?'] = { ok: true, data: { totals_by_mode: [{ mode_id: 'cash', class: 'cash', tax_rate_bp: 1600, total_minor: 255_000 }, { mode_id: 'card', class: 'digital', tax_rate_bp: 500, total_minor: 231_000 }] } };
      act(() => {
        shell.live.frame({ type: 'event', seq: 9, event: { event_id: 'E9', event_type: 'ItemRemoved', schema_version: 1, payload: { order_id: 'O1' } } } as never);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
      });
      await flush();
      expect(part().querySelector('[data-pay="cash"]')!.textContent).toContain('2,550');
      expect(part().querySelector('[data-pay="card"]')!.textContent).toContain('2,310');
    } finally {
      vi.useRealTimers();
    }
  });

  it('[05 v1.0.71 QA13-7] printer off: "sent" → "Not printed · Counter printer" from the hub\'s job state; the late ack → "Check bill printed"', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const job = { job_id: 'J1', doc_kind: 'check', state: 'failed', printer_name: 'Counter printer', last_error: 'offline' };
    const view = { totals_by_mode: [{ mode_id: 'cash', class: 'cash', tax_rate_bp: 1600, total_minor: 421_000 }], prints: [job] };
    const { shell } = fakeShell({
      queries: { '/queries/bill?': { ok: true, data: view } },
      commands: [{ ok: true, data: { printed: true, printer_name: 'Counter printer', job_id: 'J1' } }],
    });
    await render(shell);
    m.click(slotBtn('bill'));
    await flush();
    m.click(m.container.querySelector('[data-print-check]'));
    await flush();
    await flush();
    expect(toast(shell)?.text).toBe('Not printed · Counter printer');
    // the printer comes back: its ack frame (late) → Printed
    act(() => shell.live.frame({ type: 'print_job', job_id: 'J1', state: 'printed', printer_name: 'Counter printer', order_id: null } as never));
    await flush();
    expect(toast(shell)?.text).toBe('Check bill printed');
  });

  it('[#101 #107 DN-19c] the sheet closing inside the 5 s sends the held ask at once — never dropped', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell();
    await render(shell);
    m.click(slotBtn('bill'));
    m.click(m.container.querySelector('[data-ask-bill]'));
    await flush(); // ⚠️ DN-19d: the toast shows once the pending ask is on disk
    expect(toast(shell)?.text).toBe('Bill asked for F4');
    // ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): held: "Asking…" with Undo, never "the counter has it"
    expect(slotBtn('bill').textContent).toBe('BillAsking…');
    expect(m.container.querySelector('.dn-prom')!.textContent).toContain('Asking…');
    expect(m.container.querySelector('.dn-prom')!.textContent).not.toContain('the counter has it');
    expect(sent(calls)).toEqual([]);
    m.unmount();
    await flush();
    expect(sent(calls)).toEqual([{ name: 'enqueue:RequestBill', payload: { table_id: 'TB4', seating_id: 'S1' }, meta: { table_id: 'TB4', seating_id: 'S1', label: 'Ask for bill · F4' } }]);
    expect(billHold().pending('S1')).toBe(false);
  });

  it('[02a v1.1.19 DN-56, QA13-8] Add on my seated table: OpenTable gets no answer (a stalled link) → the order screen opens anyway (as offline, DN-29); never a dead Add', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell();
    const stalled = new Proxy(shell.tables, { get: (tbl, name: keyof TablesApi) => (name === 'openTable' ? (p: unknown) => (calls.push({ name: 'openTable', payload: p }), new Promise(() => undefined)) : tbl[name]) });
    (shell as { tables: TablesApi }).tables = stalled;
    await render(shell);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      m.click(m.container.querySelector<HTMLElement>('[data-slot="add"] .dn-slot__main, button[data-slot="add"]')!);
      await flush();
      expect(calls.filter((c) => c.name === 'openTable')).toHaveLength(1);
      await act(async () => {
        vi.advanceTimersByTime(10_000);
      });
      await flush();
    } finally {
      vi.useRealTimers();
    }
    expect(window.location.hash).toBe('#/order/dine_in/S1?table=TB4');
  });

  it('[02a v1.1.19 DN-55, QA13-22] the first Ask for bill never says "Asked again": no note after it; a double tap (slow link) keeps the Undo toast and sends one ask; after Undo a tap asks again', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell();
    await render(shell);
    m.click(slotBtn('bill'));
    const ask = () => m.container.querySelector<HTMLElement>('[data-ask-bill]')!;
    m.click(ask());
    m.click(ask());
    await flush();
    expect(m.container.querySelector('[data-bill-part]')!.textContent).not.toContain('Asked again');
    m.click(ask());
    await flush();
    expect(toast(shell)?.text).toBe('Bill asked for F4');
    expect(toast(shell)?.action?.label).toBe('Undo');
    toast(shell)!.action!.run();
    await flush();
    expect(billHold().pending('S1')).toBe(false);
    m.click(ask());
    await flush();
    expect(billHold().pending('S1')).toBe(true);
    expect(m.container.querySelector('[data-bill-part]')!.textContent).not.toContain('Asked again');
    m.unmount();
    await flush();
    expect(sent(calls).filter((c) => c.name === 'enqueue:RequestBill')).toHaveLength(1);
  });

  it('[02a v1.1.17 DN-33] during the 5 s the box reads "Asking… · Undo"; its Undo drops the ask — nothing is sent', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell();
    await render(shell);
    m.click(slotBtn('bill'));
    m.click(m.container.querySelector('[data-ask-bill]'));
    await flush();
    const box = m.container.querySelector<HTMLElement>('[data-promise="asking"]')!;
    expect(box.textContent).toContain('Asking…');
    m.click(box.querySelector<HTMLElement>('[data-undo-ask]'));
    await flush();
    expect(billHold().pending('S1')).toBe(false);
    expect(m.container.querySelector('[data-promise="asking"]')).toBeNull();
    expect(slotBtn('bill').textContent).toBe('Billask · no print');
    m.unmount();
    await flush();
    expect(sent(calls)).toEqual([]);
  });

  it('[#109 D1-40; 02a v1.1.20 DN-61] asked from another device: Bill "asked · 6 min"; no "Asked again?" until a real second ask — Ask then says nothing to send, sends nothing and offers no Undo (the hold is this tablet\'s own)', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell({ tile: tile({ bill_requested_at: NOW - 6 * MIN }) });
    await render(shell);
    expect(m.container.querySelector('.dn-prom')!.textContent).toContain('waiting 6 min');
    expect(slotBtn('bill').textContent).toBe('Billasked · 6 min');
    m.click(slotBtn('bill'));
    const ask = m.container.querySelector<HTMLElement>('[data-ask-bill]')!;
    expect(ask.getAttribute('aria-disabled')).toBe('true');
    expect(m.container.querySelector('[data-bill-part]')!.textContent).not.toContain('Asked again');
    m.click(ask);
    expect(m.container.querySelector('[data-bill-part]')!.textContent).toContain('Asked again? Nothing to send — the counter already has it.');
    expect(toast(shell)?.action).toBeUndefined();
    expect(billHold().pending('S1')).toBe(false);
    m.unmount();
    await flush();
    expect(sent(calls)).toEqual([]);
  });

  it('[#119] locked by Bilal: the lock card, Add greyed "Bilal is ordering"; Serve and Bill stay live', async () => {
    rounds = [round('O1', [line('tikka', { stage: 'done' })])];
    const { shell } = fakeShell({ tile: tile({ lock: { staff_id: 'ST-BIL', name: 'Bilal', mine: false } }) });
    await render(shell);
    expect(m.text()).toContain('Bilal is taking an order here');
    expect(m.text()).toContain('You can look, serve and ask for the bill.');
    expect(slotBtn('add').getAttribute('aria-disabled')).toBe('true');
    expect(slotBtn('add').textContent).toBe('AddBilal is ordering');
    expect(slotBtn('serve').getAttribute('aria-disabled')).toBeNull();
    expect(slotBtn('bill').getAttribute('aria-disabled')).toBeNull();
  });

  it('[#120] a void waiting for a manager: "Void waiting · 1 tikka", asked by me → Take back sends WithdrawRequest', async () => {
    rounds = [round('O1', [line('tikka', { stage: 'cooking' })])];
    const pending = { alert_id: 'AL9', order_item_id: 'tikka', units: 1, touched_ids: [], refund_minor: 0, comp_voided_minor: 0, requester_staff_id: ME, raised_at: NOW - MIN, blocked: null };
    const { shell, calls } = fakeShell({ queries: { '/queries/pending-voids': { ok: true, data: { orders: [{ order_id: 'O1', voids: [pending] }] } } }, commands: [{ ok: true, data: {} }] });
    shell.orders = {} as never;
    await pendingVoidsOf(shell).load(['O1']);
    await render(shell);
    const card = m.container.querySelector<HTMLElement>('[data-approval="AL9"]')!;
    expect(card.textContent).toContain('Void waiting · 1 tikka');
    expect(card.textContent).toContain('Asked by Ali');
    m.click(m.button('Take back', card));
    await flush();
    expect(sent(calls)).toEqual([{ name: 'command:WithdrawRequest', payload: { alert_id: 'AL9' } }]);
    expect(m.container.querySelector('[data-approval]')).toBeNull();
  });

  it('[02a v1.1.33 DN-101, QA25T-9] a comp waiting for a manager has the card at the top too: "Comp waiting · 1 raita", Take back', async () => {
    rounds = [round('O1', [line('raita', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell({ commands: [{ ok: true, data: {} }] });
    shell.orders = {} as never;
    pendingCompsOf(shell).remember({ alert_id: 'AC1', order_item_id: 'raita', units: 1, value_minor: 12_000, reason: null }, true);
    await render(shell);
    const card = m.container.querySelector<HTMLElement>('[data-approval="AC1"]')!;
    expect(card.textContent).toContain('Comp waiting · 1 raita');
    expect(card.textContent).toContain('Asked by Ali');
    m.click(m.button('Take back', card));
    await flush();
    expect(sent(calls)).toEqual([{ name: 'command:WithdrawRequest', payload: { alert_id: 'AC1' } }]);
    expect(m.container.querySelector('[data-approval]')).toBeNull();
  });

  it('[#116] the Add slot\'s sub-line "aur 4 naan…" opens Quick add in place of the sheet; Close comes back', async () => {
    rounds = [round('O1', [line('naan', { stage: 'served', served_at: NOW - MIN })])];
    const { shell } = fakeShell();
    await render(shell);
    m.click(m.container.querySelector('[data-quick-add-open]'));
    await flush();
    expect(m.container.querySelector('[data-quick-add]')).not.toBeNull();
    expect(m.container.querySelector('.dn-slots')).toBeNull();
    act(() => m.button('Close', m.container.querySelector('[data-quick-add]')!).click());
    expect(m.container.querySelector('.dn-slots')).not.toBeNull();
  });

  // ⚠️ 02a v1.1.26 DN-79 (QA18-16): in English the sub-line read "aur 4 naan…" (Roman Urdu), even on a table with no order
  it('[02a v1.1.26 DN-79] QA18-16: in English the Add slot\'s sub-line reads "Quick add…", never Roman Urdu', async () => {
    rounds = [];
    const { shell } = fakeShell();
    await render(shell);
    const sub = m.container.querySelector('[data-quick-add-open]')?.textContent ?? '';
    expect(sub).toBe('Quick add…');
    expect(sub).not.toMatch(/\baur\b|naan/i);
  });
});

// ⚠️ 02a v1.1.15 §3.13 DN-19d (desk lead 2026-12-05; tests #121 – #123): a lost hold. The pending ask is on the tablet's
// disk before the toast; a power cut / killed app inside the 5 s leaves it there: the reopened sheet shows "Bill not
// asked yet" with Ask now, never sends it by itself, and drops it when the seating is closed or already asked.
describe('[02a v1.1.15 DN-19d] a lost bill-ask hold', () => {
  let disk: Map<string, PendingAsk>;
  beforeEach(() => {
    disk = new Map();
    setPendingAsks(createMemoryPendingAskStore(disk));
  });
  afterEach(() => setPendingAsks(null));
  const lost = (o: Partial<PendingAsk> = {}): PendingAsk => ({ seating_id: 'S1', table_id: 'TB4', table_code: 'F4', asked_at: NOW - 3 * MIN, page: 'the-killed-page', ...o });
  const served = () => [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
  const note = () => m.container.querySelector<HTMLElement>('[data-lost-ask]');

  it('#121 the ask is written before its toast shows; the app killed inside the 5 s → nothing sent; reopened, F4\'s sheet shows "Bill not asked yet" with Ask now, and still sends nothing', async () => {
    rounds = served();
    let release: () => void = () => undefined;
    const slow: PendingAskStore = { ...createMemoryPendingAskStore(disk), put: (a) =>
        new Promise<void>((done) => {
          release = () => {
            disk.set(a.seating_id, a);
            done();
          };
        }),
    };
    setPendingAsks(slow);
    const first = fakeShell();
    await render(first.shell);
    m.click(slotBtn('bill'));
    m.click(m.container.querySelector('[data-ask-bill]'));
    await flush();
    expect(toast(first.shell)).toBeNull(); // not on disk yet → no toast
    release();
    await flush();
    expect(toast(first.shell)?.text).toBe('Bill asked for F4');
    expect(disk.get('S1')).toMatchObject({ seating_id: 'S1', table_id: 'TB4', table_code: 'F4', page: PAGE_SESSION });
    // the kill: the hold's timer dies with the page (no page hide, no send); the record stays; a new page starts
    billHold().undo('S1');
    disk.set('S1', { ...disk.get('S1')!, page: 'the-killed-page' });
    m.unmount();
    await flush();
    expect(sent(first.calls)).toEqual([]);

    setPendingAsks(createMemoryPendingAskStore(disk));
    const again = fakeShell();
    await render(again.shell);
    expect(note()!.textContent).toContain('Bill not asked yet');
    expect(note()!.textContent).toContain('You tapped Ask for bill at');
    expect(note()!.querySelector('[data-ask-now]')!.textContent).toBe('Ask now');
    await flush();
    m.unmount();
    await flush();
    expect(sent(again.calls)).toEqual([]); // never sent by itself
    expect(disk.has('S1')).toBe(true);
  });

  it('#122 Ask now (tapped twice) → one RequestBill at once, the note and the record gone', async () => {
    rounds = served();
    disk.set('S1', lost());
    const { shell, calls } = fakeShell();
    await render(shell);
    const now = note()!.querySelector<HTMLElement>('[data-ask-now]')!;
    m.click(now);
    m.click(now);
    await flush();
    expect(sent(calls)).toEqual([{ name: 'enqueue:RequestBill', payload: { table_id: 'TB4', seating_id: 'S1' }, meta: { table_id: 'TB4', seating_id: 'S1', label: 'Ask for bill · F4' } }]);
    expect(note()).toBeNull();
    expect(disk.has('S1')).toBe(false);
  });

  it('#122 a sent ask (the 5 s end) and an Undo leave no record behind', async () => {
    rounds = served();
    const { shell, calls } = fakeShell();
    await render(shell);
    m.click(slotBtn('bill'));
    m.click(m.container.querySelector('[data-ask-bill]'));
    await flush();
    expect(disk.has('S1')).toBe(true);
    billHold().flush(); // what the 5 s end does
    await flush();
    expect(sent(calls).map((c) => c.name)).toEqual(['enqueue:RequestBill']);
    expect(disk.has('S1')).toBe(false);

    m.unmount();
    const two = fakeShell();
    await render(two.shell);
    m.click(slotBtn('bill'));
    m.click(m.container.querySelector('[data-ask-bill]'));
    await flush();
    expect(disk.has('S1')).toBe(true);
    act(() => toast(two.shell)!.action!.run());
    await flush();
    expect(disk.has('S1')).toBe(false);
    m.unmount();
    await flush();
    expect(sent(two.calls)).toEqual([]);
  });

  it('#123 the seating closed (the table now has another seating) → no note, the record deleted', async () => {
    rounds = served();
    disk.set('S0', lost({ seating_id: 'S0' }));
    const { shell } = fakeShell();
    await render(shell);
    await flush();
    expect(note()).toBeNull();
    expect(disk.has('S0')).toBe(false);
  });

  it('#123 paid (To clean) → no note, the record deleted', async () => {
    disk.set('S1', lost());
    const { shell } = fakeShell({ tile: tile({ state: 'NEEDS_CLEANING', live_order_count: 0 }) });
    await render(shell);
    await flush();
    expect(note()).toBeNull();
    expect(disk.has('S1')).toBe(false);
  });

  it('#123 a newer ask exists (bill_requested_at) → no note, the record deleted, nothing sent', async () => {
    rounds = served();
    disk.set('S1', lost());
    const { shell, calls } = fakeShell({ tile: tile({ state: 'BILL_REQUESTED', bill_requested_at: NOW - MIN }) });
    await render(shell);
    await flush();
    expect(note()).toBeNull();
    expect(disk.has('S1')).toBe(false);
    expect(sent(calls)).toEqual([]);
  });
});

// ⚠️ 02a v1.1.17 DN-40 (QA2 D2-29): More's sub-line names only the rows this person can use now (never a fixed
// "move · join · give")
describe('[02a v1.1.17 DN-40] the More slot sub-line', () => {
  const moreSub = () => slotBtn('more').querySelector('small')?.textContent;

  it('[02a v1.1.17 DN-40] my table: the first offered, enabled rows — "move · join · split"', async () => {
    const { shell } = fakeShell();
    await render(shell);
    expect(moreSub()).toBe('move · join · split');
  });

  it('[02a v1.1.17 DN-40] my joined table: Move is greyed ("split it first"), so it is not named', async () => {
    const { shell } = fakeShell({ tile: tile({ joined_table_names: ['F4', 'F5'] }) });
    await render(shell);
    expect(moreSub()).toBe('join · split · give');
  });

  it('[02a v1.1.17 DN-40] another waiter\'s table: only "call a helper"', async () => {
    const { shell } = fakeShell({ tile: tile({ holder: { staff_id: 'ST-OWA', name: 'Owais' }, assignee: { staff_id: 'ST-OWA', name: 'Owais' } }) });
    await render(shell);
    expect(moreSub()).toBe('call a helper');
  });

  it('[02a v1.1.17 DN-40] offline: no row can act — the sub-line says why ("Needs the hub")', async () => {
    const { shell } = fakeShell({ online: false });
    await render(shell);
    expect(moreSub()).toBe('Needs the hub');
  });
});

// ⚠️ 02a v1.1.18 DN-48 / DN-50 (QA12-1, QA12-6): paying closes the bill, never the table — the paid seating keeps the U3
// sheet: Start a new bill · Serve · Bill "Paid" · Clean; the rounds and the promise box stay; "Paid · N coming" / "Paid"
describe('[02a v1.1.18 DN-48] the paid sheet', () => {
  const grant = (shell: Shell) =>
    ((shell as { permissions: Shell['permissions'] }).permissions = createPermissions(Object.fromEntries(['take-order', 'mark-served', 'clean-table'].map((p) => [p, allow]))));
  const slotOf = (id: string) => m.container.querySelector<HTMLElement>(`button[data-slot="${id}"], [data-slot="${id}"] .dn-slot__main`);
  const stateWord = () => m.container.querySelector('.tv__m .st')?.textContent;
  const paidRound = (lines: SeatingLine[], o: Partial<SeatingOrder> = {}) => round('O1', lines, { billed: true, billed_at: NOW - MIN, promise_ms: NOW - 5 * MIN, ...o });

  it('[02a v1.1.18 DN-48] "Paid · 1 coming": the header says so; Start a new bill · Serve "1 ready" · Bill greyed "Paid" · Clean; no More, no Mark clean on top; the promise box stays', async () => {
    rounds = [paidRound([line('karahi', { stage: 'done' }), line('naan', { stage: 'served', served_at: NOW - 2 * MIN })])];
    const { shell } = fakeShell({ tile: tile({ state: 'NEEDS_CLEANING', unserved_count: 1, food_pending: true, live_order_count: 0 }) });
    grant(shell);
    await render(shell);
    expect(stateWord()).toBe('Paid · 1 coming');
    expect([...m.container.querySelectorAll('[data-slot]')].map((x) => x.getAttribute('data-slot'))).toEqual(['add', 'serve', 'bill', 'clean']);
    expect(slotOf('add')!.textContent).toContain('Start a new bill');
    expect(slotOf('serve')!.getAttribute('aria-disabled')).toBeNull();
    expect(slotOf('serve')!.textContent).toContain('1 ready');
    expect(slotOf('bill')!.getAttribute('aria-disabled')).toBe('true');
    expect(slotOf('bill')!.textContent).toContain('Paid');
    expect(slotOf('clean')!.getAttribute('aria-disabled')).toBeNull();
    expect(m.container.querySelector('.tv__main')).toBeNull();
    // ⚠️ 02a v1.1.29 DN-86 (QA21-4): the box is the tile's face — no Pass Ready on the tile, no "ready" box (the Serve slot
    // still offers the done dish); with the Pass's Ready the header and the box read "Food ready" + the Paid chip
    expect(m.container.querySelector('.dn-prom--ready')).toBeNull();
  });

  it('[QA21-4 T7] paid with 2 dishes ready at the Pass: the header reads "Food ready" + Paid (the tile\'s face), never "Paid · 2 coming"', async () => {
    rounds = [paidRound([line('karahi', { stage: 'done' }), line('naan', { stage: 'done' })])];
    const { shell } = fakeShell({ tile: tile({ state: 'NEEDS_CLEANING', unserved_count: 2, food_pending: true, live_order_count: 0, ready_units: 2 }) });
    grant(shell);
    await render(shell);
    expect(stateWord()).toBe('Food ready');
    expect(m.container.querySelector('.tv__m [data-paid-mark]')?.textContent).toBe('Paid');
    expect(m.container.querySelector('.dn-prom--ready')?.textContent).toContain('2 dishes');
  });

  // ⚠️ 02a v1.1.19 DN-53 (QA13-14): "1 coming" → Clean asks the hub at once (its CleanWarn is the one warning); was a
  // plain "Mark F4 clean?" first
  it('[02a v1.1.18 DN-48] Start a new bill opens the order screen for the seating with no OpenTable; Clean asks the hub at once (v1.1.19 DN-53)', async () => {
    rounds = [paidRound([line('karahi', { stage: 'cooking' })], { promise_ms: NOW + 5 * MIN })];
    const unserved = { status: 'refused', error: { kind: 'api', status: 409, code: 'TABLE_HAS_UNSERVED', details: { table_id: 'TB4', count: 1, lines: [{ order_item_id: 'karahi', name: 'Chicken karahi', units: 1 }] } } };
    const { shell, calls } = fakeShell({ tile: tile({ state: 'NEEDS_CLEANING', unserved_count: 1, food_pending: true, live_order_count: 0 }), queue: [unserved as never] });
    grant(shell);
    await render(shell);
    m.click(slotOf('clean'));
    expect(m.container.querySelector('.dlg')?.textContent ?? '').not.toContain('Mark F4 clean?');
    await flush();
    expect(calls.filter((c) => c.name === 'enqueue:CleanTable').map((c) => c.payload)).toEqual([{ table_id: 'TB4', seating_id: 'S1' }]);
    const warn = m.container.querySelector<HTMLElement>('[data-frame="CleanWarn"]')!;
    m.click(m.button('Cancel', warn.querySelector<HTMLElement>('.dn-sh__f')!));
    m.click(slotOf('add'));
    await flush();
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
    expect(window.location.hash).toBe('#/order/dine_in/S1?table=TB4');
  });

  it('[02a v1.1.18 DN-48] "Paid" (everything served): the header says "Paid", Mark clean is the main button, the Clean slot too', async () => {
    rounds = [paidRound([line('karahi', { stage: 'served', served_at: NOW - 2 * MIN })])];
    const { shell } = fakeShell({ tile: tile({ state: 'NEEDS_CLEANING', unserved_count: 0, food_pending: false, live_order_count: 0 }) });
    grant(shell);
    await render(shell);
    expect(stateWord()).toBe('To clean'); // ⚠️ 02a v1.1.33 DN-100 (QA25T-7): one label, was "Paid"
    expect(m.container.querySelector('.tv__main')?.textContent).toBe('Mark clean');
    expect(slotOf('clean')).not.toBeNull();
    expect(slotOf('serve')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('[02a v1.1.18 DN-50] a held naan round fired by Paid: the sheet says "Held naan sent: bill paid"; a plain one "Held items sent: bill paid"', async () => {
    rounds = [paidRound([line('karahi', { stage: 'served', served_at: NOW - 2 * MIN })]), round('O2', [line('naan', { stage: 'cooking' })], { billed: true, billed_at: NOW - MIN, held: false, held_after: null, held_paid: 'after_karahi' })];
    const { shell } = fakeShell({ tile: tile({ state: 'NEEDS_CLEANING', unserved_count: 1, food_pending: true, live_order_count: 0 }) });
    grant(shell);
    await render(shell);
    expect(m.container.querySelector('[data-paid-sent]')?.textContent).toBe('Held naan sent: bill paid');
    m.unmount();
    rounds = [round('O2', [line('kheer', { stage: 'cooking' })], { billed: true, billed_at: NOW - MIN, held: false, held_paid: 'plain' })];
    await render(shell);
    expect(m.container.querySelector('[data-paid-sent]')?.textContent).toBe('Held items sent: bill paid');
  });

  it('[02a v1.1.18 DN-48] the bill part open when the bill is paid (golden service 9): it closes at the BillClosed frame; the Serve bar shows', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'done' })])];
    const { shell } = fakeShell();
    grant(shell);
    await render(shell);
    m.click(slotOf('bill'));
    expect(m.container.querySelector('[data-ask-bill]')).not.toBeNull();
    act(() => {
      shell.live.frame({ type: 'event', seq: 9, event: { event_id: 'E9', event_type: 'BillClosed', schema_version: 1, payload: { seating_id: 'S1' } } } as never);
    });
    await flush();
    expect(m.container.querySelector('[data-ask-bill]')).toBeNull();
    expect(m.buttons().some((b) => (b.textContent ?? '').startsWith('Served all 1 to F4'))).toBe(true);
  });

  it('[05 v1.0.72 QA14-12] the counter removed the held round at pay (hub `held_removed`): the sheet says "4 items removed at the counter"; none → no line', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'done' })]), round('O2', [line('naan', { stage: 'added', fired: false })], { cancelled: true, held: true, held_removed: 4 })];
    const { shell } = fakeShell();
    await render(shell);
    expect(m.container.querySelector('[data-held-removed]')?.textContent).toBe('4 items removed at the counter');
    m.unmount();
    rounds = [round('O1', [line('karahi', { stage: 'done' })])];
    await render(shell);
    expect(m.container.querySelector('[data-held-removed]')).toBeNull();
  });

  it('[02a v1.1.18 DN-50] an unpaid seating never shows the line', async () => {
    rounds = [round('O2', [line('naan', { stage: 'added', fired: false })], { held: true, held_after: 'karahi' })];
    const { shell } = fakeShell();
    await render(shell);
    expect(m.container.querySelector('[data-paid-sent]')).toBeNull();
  });
});

// ⚠️ 02a v1.1.17 DN-46 (lead 2026-12-07, golden service 1 markClean flake): the bill paid while the sheet is open — the
// sheet turns To clean at the BillClosed frame, not after its own re-read, and stays put while (older) reads answer
describe('[02a v1.1.17 DN-46] a paid table\'s sheet', () => {
  const markClean = () => m.buttons().find((b) => (b.textContent ?? '').includes('Mark clean')) ?? null;
  const more = () => m.container.querySelector('button[data-slot="more"]');
  const frame = (seq: number, event_type: string, payload: unknown) =>
    act(() => {
      shellNow.live.frame({ type: 'event', seq, event: { event_id: `E${seq}`, event_type, schema_version: 1, payload } } as never);
    });
  let shellNow: Shell;
  afterEach(() => vi.useRealTimers());

  it('[02a v1.1.17 DN-46] BillClosed for the shown seating → To clean at once (no More); the same Mark clean stays mounted for 5 s while stale reads answer', async () => {
    rounds = [round('O1', [line('L1', { stage: 'served', served_at: NOW - MIN })])];
    // the hub's reads lag: every map read still answers the seated tile at as_of_seq 5
    const { shell, calls } = fakeShell();
    (shell as { permissions: Shell['permissions'] }).permissions = createPermissions(Object.fromEntries(['take-order', 'mark-served', 'clean-table'].map((p) => [p, allow])));
    shellNow = shell;
    await render(shell);
    expect(more()).not.toBeNull();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    frame(9, 'BillClosed', { seating_id: 'S1' });
    // at once: no debounce, no read needed
    expect(more()).toBeNull();
    const btn = markClean();
    expect(btn).not.toBeNull();
    const reads = calls.filter((c) => c.name === 'tableMap').length;
    // 5 s of frames (each re-reads the map; every read answers the older, seated body)
    for (let i = 0; i < 10; i++) {
      frame(10 + i, 'ItemServed', { order_item_id: 'L1' });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(more(), `${(i + 1) * 500} ms`).toBeNull();
      expect(markClean(), `${(i + 1) * 500} ms`).toBe(btn);
      expect(btn!.isConnected).toBe(true);
    }
    expect(calls.filter((c) => c.name === 'tableMap').length).toBeGreaterThan(reads);
  });

  it('[02a v1.1.17 DN-46] BillClosed for another seating changes nothing', async () => {
    const { shell } = fakeShell();
    shellNow = shell;
    await render(shell);
    frame(9, 'BillClosed', { seating_id: 'S-OTHER' });
    frame(10, 'BillClosedEmpty', { bill_id: 'B1', seating_id: null, credit_invoice_ids: [] });
    await flush();
    expect(more()).not.toBeNull();
    expect(markClean()).toBeNull();
  });
});
