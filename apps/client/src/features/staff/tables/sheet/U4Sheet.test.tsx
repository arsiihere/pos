import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import type { Resolution } from '../../api';
import type { OrdersApi } from '../../orders/contracts';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { Enqueue, EnqueueResult, MapTile, TableMapBody, TablesApi } from '../contracts';
import { createLocalFlags } from '../local-flags';
import { TableSheet } from './TableSheet';

// ⚠️ 02a v1.1.16 §8 (desk lead U4 brief; DN-23 – DN-30): the table sheet's More sheet and what it opens, drawn in place of
// the table sheet. The orders part is mocked (the sheet's own seating-orders read is the U3 tests').

vi.mock('../../orders/table-view/OrdersPart', () => ({ OrdersPart: () => null }));

const ME = 'ST-ALI';
const NOW = 1_700_000_000_000;
const MIN = 60_000;
const allow: Resolution = { grant: 'allowed', scope: 'branch' };
const OWAIS = { staff_id: 'ST-OWA', name: 'Owais' };

function tile(over: Partial<MapTile> & { table_id?: string; name?: string } = {}): MapTile {
  return {
    table_id: 'TB5',
    name: 'G5',
    seats: 4,
    archived: false,
    state: 'SEATED',
    seating_id: 'S5',
    party_size: 3,
    primary_table_id: 'TB5',
    joined_table_names: ['G5'],
    holder: { staff_id: ME, name: 'Ali' },
    assignee: null,
    lock: null,
    opened_at: NOW - 4 * MIN,
    bill_requested_at: null,
    live_order_count: 0,
    ...over,
  };
}
const mapOf = (tiles: MapTile[]): TableMapBody => ({
  as_of_seq: 5,
  floors: [{ floor_id: 'FL1', name: 'Ground', archived: false, zones: [{ zone_id: 'Z1', name: 'Hall', tables: tiles }] }],
});

type Call = { name: string; payload: unknown };

function fakeShell(o: { tiles?: MapTile[]; perms?: string[]; online?: boolean; queue?: EnqueueResult[]; answers?: Record<string, Array<HubResult<unknown>>> } = {}) {
  const calls: Call[] = [];
  const answers = o.answers ?? {};
  const queue = [...(o.queue ?? [])];
  const tables = new Proxy({} as TablesApi, {
    get: (_t, name: string) => async (payload: unknown) => {
      calls.push({ name, payload });
      if (name === 'tableMap') return { ok: true, data: mapOf(o.tiles ?? [tile()]) };
      return answers[name]?.shift() ?? { ok: false, error: { kind: 'network' } };
    },
  });
  const send = async (type: string, payload: unknown) => {
    calls.push({ name: `enqueue:${type}`, payload });
    return queue.shift() ?? { status: 'sent', result: {} };
  };
  const enqueue = Object.assign(send, { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} }) as unknown as Enqueue;
  const shell: Shell = {
    device: { token: 'T', id: 'DEV1', type: 'tablet' },
    meta: { tenantId: 'TEN', branchId: 'BR', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 },
    api: {} as never,
    tables,
    orders: {} as OrdersApi,
    live: createLiveBus(),
    config: { snapshot: () => null } as never,
    permissions: createPermissions(Object.fromEntries((o.perms ?? ['take-order', 'clean-table']).map((p) => [p, allow]))),
    toasts: createToastBus(),
    enqueue,
    localFlags: createLocalFlags(),
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    me: { staff_id: ME, name: 'Ali' },
    online: o.online ?? true,
    phone: false,
    portrait: false,
  };
  return { shell, calls };
}

let m: Mounted;
afterEach(() => {
  m?.unmount();
  window.location.hash = '';
});
async function render(shell: Shell, table_id = 'TB5', seating_id = 'S5') {
  window.location.hash = `/tables/${table_id}?seating_id=${seating_id}`;
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <TableSheet table_id={table_id} seating_id={seating_id} />
    </ShellContext.Provider>,
  );
  await flush();
}
const frame = (name: string) => m.container.querySelector<HTMLElement>(`[data-frame="${name}"]`);
const slotBtn = (id: 'add' | 'serve' | 'bill' | 'more'): HTMLElement =>
  m.container.querySelector<HTMLElement>(id === 'add' ? '[data-slot="add"] .dn-slot__main, button[data-slot="add"]' : `button[data-slot="${id}"]`)!;
const rowsOf = () => [...(frame('SheetMore')?.querySelectorAll<HTMLElement>('.tk-mi') ?? [])];
const rowTexts = () => rowsOf().map((r) => [r.querySelector('b')?.textContent, r.querySelector('small')?.textContent ?? null, r.getAttribute('aria-disabled') === 'true']);

describe('[02a v1.1.16 DN-23] More as its own sheet', () => {
  it('#124 #125 a holder\'s seated table with no order: "More for G5", "3 guests · seated 4 min · no order yet", the rows in order; Split greyed, Guests left live, no Cancel', async () => {
    const { shell } = fakeShell();
    await render(shell);
    m.click(slotBtn('more'));
    const sheet = frame('SheetMore')!;
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.querySelector('.dn-code')?.textContent).toBe('G5');
    expect(sheet.querySelector('.dn-sh__t b')?.textContent).toBe('More for G5');
    expect(sheet.querySelector('.dn-sh__t small')?.textContent).toBe('3 guests · seated 4 min · no order yet');
    expect(rowTexts()).toEqual([
      ['Move to another table', 'same party, bigger / quieter table', false],
      ['Join a table', 'push two tables together · same floor', false],
      ['Split the party', 'needs an order to split', true],
      ['Give the table to…', 'another order taker takes it over', false],
      ['Call a helper', 'water, plates, clean-up', false],
      ['Guests left — free the table', 'only when nothing was ordered', false],
    ]);
    // a greyed row says why on tap, nothing opens
    m.click(m.button('Split the party', sheet));
    expect(shell.toasts.current()?.text).toBe('needs an order to split');
    expect(m.container.querySelector('.dlg')).toBeNull();
  });

  it('#125 with an order: Guests left greyed with its text, Split live; "· 2 orders"', async () => {
    const { shell } = fakeShell({ tiles: [tile({ state: 'ORDERED', live_order_count: 2 })] });
    await render(shell);
    m.click(slotBtn('more'));
    expect(frame('SheetMore')!.querySelector('.dn-sh__t small')?.textContent).toBe('3 guests · seated 4 min · 2 orders');
    const t = rowTexts();
    expect(t.find((r) => r[0] === 'Split the party')).toEqual(['Split the party', 'move orders to another table', false]);
    expect(t.find((r) => r[0] === 'Guests left — free the table')).toEqual(['Guests left — free the table', 'only when nothing was ordered', true]);
  });

  it('#126 offline: every row greyed "Needs the hub" except Guests left, which queues CleanTable', async () => {
    const { shell, calls } = fakeShell({ online: false, queue: [{ status: 'queued', entry_id: 'Q1' }] });
    await render(shell);
    m.click(slotBtn('more'));
    for (const [name, sub, off] of rowTexts()) {
      if (name === 'Guests left — free the table') expect(off).toBe(false);
      else expect([sub, off]).toEqual(['Needs the hub', true]);
    }
    m.click(m.button('Move to another table', frame('SheetMore')!));
    expect(shell.toasts.current()?.text).toBe('Needs the hub');
    m.click(m.button('Guests left — free the table', frame('SheetMore')!));
    expect(frame('SheetMore')).toBeNull();
    m.click(m.button('Mark clean', m.container.querySelector('.dlg')!));
    await flush();
    expect(calls.filter((c) => c.name.startsWith('enqueue:'))).toEqual([{ name: 'enqueue:CleanTable', payload: { table_id: 'TB5', seating_id: 'S5' } }]);
  });

  it('#135 the assignee keeps "Take over" as the primary above the slots; no Move · Join · Split · Give · Cancel rows', async () => {
    const { shell } = fakeShell({ tiles: [tile({ holder: OWAIS, assignee: { staff_id: ME, name: 'Ali' }, state: 'ORDERED', live_order_count: 1 })] });
    await render(shell);
    const primary = m.container.querySelector<HTMLElement>('.tv__main .btn--primary')!;
    expect(primary.textContent).toBe('Take over from Owais');
    // above the four slots
    expect(primary.compareDocumentPosition(slotBtn('more')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    m.click(slotBtn('more'));
    expect(rowTexts().map((r) => r[0])).toEqual(['Call a helper', 'Guests left — free the table']);
  });

  it('#135 a NEEDS_CLEANING seating keeps the Clean sheet (Mark clean primary), no More slot', async () => {
    const { shell } = fakeShell({ tiles: [tile({ state: 'NEEDS_CLEANING', live_order_count: 1 })] });
    await render(shell);
    expect(m.container.querySelector('.tv__main .btn--primary')?.textContent).toBe('Mark clean');
    expect(m.container.querySelector('[data-slot="more"]')).toBeNull();
  });
});
