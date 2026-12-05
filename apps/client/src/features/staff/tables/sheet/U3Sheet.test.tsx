import { act, useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import type { Resolution } from '../../api';
import { pendingVoidsOf } from '../../../voids/pending';
import type { SeatingLine, SeatingOrder } from '../../orders/contracts';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { Enqueue, EnqueueResult, MapTile, OrdersPartProps, TableMapBody, TablesApi } from '../contracts';
import { createLocalFlags } from '../local-flags';
import { billHold } from './bill-hold';
import { TableSheet } from './TableSheet';

// ⚠️ 02a v1.1.15 §8 DN-22 / §3.13 DN-19c (desk lead U3 brief; tests #113 – #120, #101 – #109; 05 v1.0.64 D3): the U3
// table sheet as drawn — the promise box, "Served all n", the bill part (cash / card, the 5 s ask, Print check bill),
// the locked and approval states, Quick add's entry. The orders part is mocked: it hands the sheet `rounds` through
// `onOrders`, as the real one hands it each seating-orders body.

let rounds: SeatingOrder[] = [];
vi.mock('../../orders/table-view/OrdersPart', () => ({
  OrdersPart: (p: OrdersPartProps) => {
    useEffect(() => p.onOrders?.(rounds), [p]);
    return null;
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
    const { shell, calls } = fakeShell({ queue: [{ status: 'sent', result: { served: 3, skipped: 0, table_label: 'F4' } }] });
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
    const { shell } = fakeShell();
    await render(shell);
    const box = m.container.querySelector('.dn-prom')!;
    expect(box.classList.contains('dn-prom--late')).toBe(true);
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
    expect(toast(shell)?.text).toBe('Printed at Counter printer');
  });

  it('[#101 #107 DN-19c] the sheet closing inside the 5 s sends the held ask at once — never dropped', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell();
    await render(shell);
    m.click(slotBtn('bill'));
    m.click(m.container.querySelector('[data-ask-bill]'));
    expect(toast(shell)?.text).toBe('Bill asked for F4');
    // held: the Bill slot already reads asked, the promise box "Bill asked"
    expect(slotBtn('bill').textContent).toBe('Billasked · 0 min');
    expect(sent(calls)).toEqual([]);
    m.unmount();
    await flush();
    expect(sent(calls)).toEqual([{ name: 'enqueue:RequestBill', payload: { table_id: 'TB4', seating_id: 'S1' }, meta: { table_id: 'TB4', seating_id: 'S1', label: 'Ask for bill · F4' } }]);
    expect(billHold().pending('S1')).toBe(false);
  });

  it('[#109 D1-40] asked from another device: Bill "asked · 6 min", the part says nothing to send; Ask sends nothing and offers no Undo (the hold is this tablet\'s own)', async () => {
    rounds = [round('O1', [line('karahi', { stage: 'served', served_at: NOW - MIN })])];
    const { shell, calls } = fakeShell({ tile: tile({ bill_requested_at: NOW - 6 * MIN }) });
    await render(shell);
    expect(m.container.querySelector('.dn-prom')!.textContent).toContain('waiting 6 min');
    expect(slotBtn('bill').textContent).toBe('Billasked · 6 min');
    m.click(slotBtn('bill'));
    const ask = m.container.querySelector<HTMLElement>('[data-ask-bill]')!;
    expect(ask.getAttribute('aria-disabled')).toBe('true');
    expect(m.container.querySelector('[data-bill-part]')!.textContent).toContain('Asked again? Nothing to send — the counter already has it.');
    m.click(ask);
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
});
