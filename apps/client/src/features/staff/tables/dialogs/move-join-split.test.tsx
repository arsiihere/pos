import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import type { Resolution } from '../../api';
import type { OrdersApi, SeatingOrder } from '../../orders/contracts';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { HandoverCandidate, MapTile, TableMapBody, TablesApi } from '../contracts';
import { createLocalFlags } from '../local-flags';
import { TableSheet } from '../sheet/TableSheet';

// 02a §8 Table sheet, Offline; §3.10–§3.12, §6.9–§6.11 (02-D09 Move, 02-D10 Join, 02-D11 Split, 02a-D25
// MoveOtherOwner; Q-25).

vi.mock('../../orders/table-view/OrdersPart', () => ({ OrdersPart: () => null }));

const ME = 'ST-ALI';
const NOW = 1_700_000_000_000;
const allow: Resolution = { grant: 'allowed', scope: 'branch' };
const SARA = { staff_id: 'ST-SAR', name: 'Sara' };

function tile(over: Partial<MapTile> & { table_id: string; name: string }): MapTile {
  return {
    seats: 4,
    archived: false,
    state: 'FREE',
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
    ...over,
  };
}
const seated = (table_id: string, name: string, seating_id: string, over: Partial<MapTile> = {}) =>
  tile({ table_id, name, state: 'ORDERED', seating_id, primary_table_id: table_id, joined_table_names: [name], holder: { staff_id: ME, name: 'Ali' }, opened_at: NOW - 60_000, live_order_count: 1, ...over });

const F2 = seated('TB2', 'F2', 'S2', { party_size: 3 });
const F3 = seated('TB3', 'F3', 'S3', { state: 'FOOD_ON_TABLE' });
const F10 = seated('TB10', 'F10', 'S10', { state: 'FOOD_ON_TABLE', holder: SARA });
const F4 = seated('TB4', 'F4', 'S1', { joined_table_names: ['F4', 'F5'], live_order_count: 3 });
const F5 = seated('TB5', 'F5', 'S1', { primary_table_id: 'TB4', joined_table_names: ['F4', 'F5'], live_order_count: 3 });
const F8 = tile({ table_id: 'TB8', name: 'F8', state: 'NEEDS_CLEANING', seating_id: 'S8', primary_table_id: 'TB8', joined_table_names: ['F8'], holder: SARA });
const MAP: TableMapBody = {
  as_of_seq: 3,
  floors: [
    {
      floor_id: 'FL1',
      name: 'Family hall',
      archived: false,
      zones: [
        {
          zone_id: 'Z1',
          name: 'Hall',
          tables: [tile({ table_id: 'TB1', name: 'F1', seats: 6 }), F2, F3, F4, F5, F8, tile({ table_id: 'TB9', name: 'F9', assignee: SARA }), F10],
        },
      ],
    },
    { floor_id: 'FL2', name: 'Ground floor', archived: false, zones: [{ zone_id: null, name: null, tables: [tile({ table_id: 'TT4', name: 'T4', seats: 2, assignee: { staff_id: ME, name: 'Ali' } })] }] },
  ],
};

function order(order_id: string, name: string | null, at: number, totals: number[]): SeatingOrder {
  return {
    order_id,
    placed_by: { staff_id: ME, name },
    placed_at: at,
    follow_up: false,
    cancelled: false,
    billed: false,
    has_phone: false,
    promise_ms: null,
    lines: totals.map((billed_minor, i) => ({ order_item_id: `${order_id}-${i}`, parent_order_item_id: null, billed_minor }) as never),
  };
}

type Call = { name: string; payload: unknown };
function fakeShell(o: { perms?: string[]; online?: boolean; answers?: Record<string, Array<HubResult<unknown>>>; candidates?: HandoverCandidate[]; splitOff?: Array<{ seating_id: string; table_id: string }>; orders?: SeatingOrder[] }) {
  const calls: Call[] = [];
  const answers = o.answers ?? {};
  const tables = new Proxy({} as TablesApi, {
    get: (_t, name: string) => async (payload: unknown) => {
      calls.push({ name, payload });
      if (name === 'tableMap') return { ok: true, data: MAP };
      if (name === 'handoverCandidates') return { ok: true, data: { staff: o.candidates ?? [{ ...SARA, is_assignee: false, working: true, tables_held: 2 }] } };
      return answers[name]?.shift() ?? { ok: false, error: { kind: 'network' } };
    },
  });
  const orders = {
    seatingOrders: async (seating_id: string) => {
      calls.push({ name: 'seatingOrders', payload: seating_id });
      return {
        ok: true,
        data: {
          orders: o.orders ?? [order('O1', 'Ali', NOW - 30 * 60_000, [200_000, 140_000]), order('O2', 'Bilal', NOW - 5 * 60_000, [264_000]), { ...order('O3', 'Ali', NOW, [1]), cancelled: true }],
          total_minor: 604_000,
          ...(o.splitOff === undefined ? {} : { split_off: o.splitOff }),
        },
      };
    },
  } as unknown as OrdersApi;
  const shell: Shell = {
    device: { token: 'T', id: 'DEV1', type: 'tablet' },
    meta: { tenantId: 'TEN', branchId: 'BR', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 },
    api: {} as never,
    tables,
    orders,
    live: createLiveBus(),
    config: { snapshot: () => null } as never,
    permissions: createPermissions(Object.fromEntries((o.perms ?? ['take-order']).map((p) => [p, allow]))),
    toasts: createToastBus(),
    enqueue: {} as never,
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
/** ⚠️ 02a v1.1.15 DN-22 (#113): a slot's button — Add's own (the order screen; its sub-line is Quick add) */
const slotBtn = (id: 'add' | 'serve' | 'bill' | 'more'): HTMLElement =>
  m.container.querySelector<HTMLElement>(id === 'add' ? '[data-slot="add"] .dn-slot__main, button[data-slot="add"]' : `button[data-slot="${id}"]`)!;
/** ⚠️ 02a v1.1.16 DN-23: the More slot opens More's own sheet (frame SheetMore) in place of the table sheet */
const moreSheet = () => m.container.querySelector<HTMLElement>('[data-frame="SheetMore"]');
function inMore(label: string): HTMLElement {
  if (moreSheet() === null) m.click(slotBtn('more'));
  return m.button(label, moreSheet()!);
}
beforeEach(() => {
  window.location.hash = '/tables/TB2?seating_id=S2';
});
afterEach(() => m?.unmount());

async function render(shell: Shell, table_id = 'TB2', seating_id = 'S2') {
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <TableSheet table_id={table_id} seating_id={seating_id} />
    </ShellContext.Provider>,
  );
  await flush();
}
const dlg = () => m.container.querySelector<HTMLElement>('.dlg');
const frame = (name: string) => m.container.querySelector<HTMLElement>(`[data-frame="${name}"]`);
const pickIn = (box: HTMLElement, label: string) => [...box.querySelectorAll<HTMLElement>('.dn-pickt button')].find((b) => b.querySelector('b')?.textContent === label)!;
const pick = (label: string) => [...dlg()!.querySelectorAll<HTMLElement>('.mt')].find((b) => b.querySelector('b')?.textContent === label)!;
const more = (label: string) => m.click(inMore(label));
const other = (sent: Call[]) => sent.filter((c) => !['tableMap', 'handoverCandidates', 'seatingOrders'].includes(c.name));

describe('[02a §8 Table sheet] move, join, split', () => {
  it('[02a v1.1.16 DN-24 #127] MovePick: FREE tables by floor, "6 seats"; fewer seats than the party "too small" and still pickable; "Sara\'s" tag; Move to T4 sends MoveTable without a reason', async () => {
    const { shell, calls } = fakeShell({ answers: { moveTable: [{ ok: true, data: { primary_table_id: 'TT4' } }] } });
    await render(shell);
    more('Move to another table');
    const box = frame('MovePick')!;
    expect(m.container.querySelector('[data-sheet-foot]')).toBeNull(); // in place of the table sheet
    expect(box.querySelector('.dn-sh__t b')?.textContent).toBe('Move F2 to…');
    expect(box.querySelector('.dn-sh__t small')?.textContent).toBe('pick a table');
    expect(box.querySelector('.dn-pick__lead')?.textContent).toBe('Free tables · 3 guests need 3 seats');
    // ⚠️ 02a v1.1.17 DN-39 (QA2 D2-24): same floor only — Ground floor's T4 is not offered (its "too small" hint and
    // my-assignment tag are in the DN-39 test below)
    expect([...box.querySelectorAll('.dn-pick__f')].map((h) => h.textContent)).toEqual(['Family hall']);
    expect([...box.querySelectorAll('.dn-pickt b')].map((b) => b.textContent)).toEqual(['F1', 'F9']);
    expect(pickIn(box, 'F1').querySelector('small')?.textContent).toBe('6 seats');
    expect(pickIn(box, 'F9').querySelector('.own')?.textContent).toBe("Sara's");
    const go = m.button('Move to', box.querySelector('.dn-sh__f')!) as HTMLButtonElement;
    expect(go.disabled).toBe(true); // until a pick
    m.click(pickIn(box, 'F1'));
    expect(pickIn(box, 'F1').getAttribute('aria-pressed')).toBe('true');
    m.click(m.button('Move to F1', box));
    await flush();
    expect(other(calls)).toEqual([{ name: 'moveTable', payload: { from_table_id: 'TB2', seating_id: 'S2', to_table_id: 'TB1' } }]);
    expect(shell.toasts.current()?.text).toBe('Moved to F1');
    expect(frame('MovePick')).toBeNull();
  });

  it('[02a §8 Table sheet] Move sends the seating the dialog showed, even after the map changed (review #161)', async () => {
    const { shell, calls } = fakeShell({ answers: { moveTable: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_SEATING_CHANGED', details: { table_id: 'TB2', seating_id: 'S20' } } }] } });
    await render(shell);
    more('Move to another table');
    const moved = { ...MAP, as_of_seq: 90, floors: MAP.floors.map((f) => ({ ...f, zones: f.zones.map((z) => ({ ...z, tables: z.tables.map((x) => (x.table_id === 'TB2' ? { ...x, seating_id: 'S20' } : x)) })) })) };
    act(() => shell.live.frame({ type: 'catch_up', as_of_seq: 90, state: { tables: moved } }));
    m.click(pickIn(frame('MovePick')!, 'F1'));
    m.click(m.button('Move to F1', frame('MovePick')!));
    await flush();
    expect(other(calls)[0]?.payload).toMatchObject({ seating_id: 'S2' });
    expect(shell.toasts.current()?.text).toBe('This table changed — refreshed');
    expect(frame('MovePick')).toBeNull();
  });

  it('[02a §8 Table sheet] 403 other_owner → "Hand it over to Sara; she moves it", Hand over preset to Sara', async () => {
    const { shell, calls } = fakeShell({
      answers: { moveTable: [{ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: { reason: 'other_owner', table_id: 'TB9', assigned_staff_id: 'ST-SAR', holder_staff_id: ME } } }] },
    });
    await render(shell);
    more('Move to another table');
    m.click(pickIn(frame('MovePick')!, 'F9'));
    m.click(m.button('Move to F9', frame('MovePick')!));
    await flush();
    const box = dlg()!;
    expect(box.textContent).toContain("F9 is Sara's table");
    expect(box.textContent).toContain('Hand F2 over to Sara; she can move it.');
    m.click(m.button('Hand over to Sara', box));
    await flush();
    expect(calls.some((c) => c.name === 'handoverCandidates')).toBe(true);
    const sara = [...frame('GiveTable')!.querySelectorAll('[role="radio"]')].find((r) => r.textContent?.includes('Sara'));
    expect(sara?.getAttribute('aria-checked')).toBe('true');
  });

  it('[02a Q-25] other_owner preset only when assigned_staff_id is set and ≠ me; else the holder text + OK', async () => {
    for (const assigned of [null, ME]) {
      const { shell } = fakeShell({
        perms: ['take-order', 'force-release-table-lock'],
        answers: { mergeTables: [{ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: { reason: 'other_owner', table_id: 'TB10', assigned_staff_id: assigned, holder_staff_id: 'ST-SAR' } } }] },
      });
      await render(shell);
      more('Join a table');
      m.click(pickIn(frame('JoinPick')!, 'F10'));
      m.click(m.button('Join F2 + F10', frame('JoinPick')!));
      await flush();
      const box = dlg()!;
      expect(box.textContent).toContain('Sara has this table. Ask Sara to do it.');
      expect(() => m.button('Hand over to', box)).toThrow();
      m.click(m.button('OK', box));
      expect(dlg()).toBeNull();
      m.unmount();
    }
    m = mount();
  });

  it('[02a v1.1.16 DN-25 #128] JoinPick: only the primary table\'s floor; free tables, my parties "yours · eating", another holder\'s party greyed (pickable with force); "9 seats together"; MergeTables', async () => {
    const { shell, calls } = fakeShell({ answers: { mergeTables: [{ ok: true, data: { seating_id: 'S2', table_ids: ['TB2', 'TB1'] } }, { ok: true, data: { seating_id: 'S2', table_ids: ['TB2', 'TB3'] } }] } });
    await render(shell);
    more('Join a table');
    const box = frame('JoinPick')!;
    expect(box.querySelector('.dn-sh__t b')?.textContent).toBe('Join to F2');
    expect(box.querySelector('.dn-pick__lead')?.textContent).toBe('Join a free table to F2 · same floor only');
    expect([...box.querySelectorAll('.dn-pick__f')].map((h) => h.textContent)).toEqual(['Family hall']); // never Ground floor's T4
    // free tables, then one tile per other seating, never my own or a table to clean
    // ⚠️ 02a v1.1.17 DN-38 (QA2 D2-23): only the parties I hold ("your table"); Sara's F10 is not listed for a waiter
    expect([...box.querySelectorAll('.dn-pickt b')].map((b) => b.textContent)).toEqual(['F1', 'F9', 'F3', 'F4 + F5']);
    expect(pickIn(box, 'F3').querySelector('small')?.textContent).toBe('your table · eating');
    expect(box.querySelector('.tk-hint')?.textContent).toBe('Tables on other floors can’t be joined.');
    m.click(pickIn(box, 'F1'));
    expect(pickIn(box, 'F1').querySelector('small')?.textContent).toBe('6 seats · 10 seats together');
    m.click(m.button('Join F2 + F1 · 10 seats', box));
    await flush();
    expect(other(calls)[0]).toEqual({ name: 'mergeTables', payload: { into_table_id: 'TB2', into_seating_id: 'S2', table_id: 'TB1', table_seating_id: null } });
    more('Join a table');
    m.click(pickIn(frame('JoinPick')!, 'F3'));
    m.click(m.button('Join F2 + F3 · 8 seats', frame('JoinPick')!));
    await flush();
    expect(other(calls)[1]).toEqual({ name: 'mergeTables', payload: { into_table_id: 'TB2', into_seating_id: 'S2', table_id: 'TB3', table_seating_id: 'S3' } });
    m.unmount();

    // with force-release-table-lock another holder's party is pickable
    const manager = fakeShell({ perms: ['take-order', 'force-release-table-lock'] });
    await render(manager.shell);
    more('Join a table');
    expect(pickIn(frame('JoinPick')!, 'F10').getAttribute('aria-disabled')).toBeNull();
  });

  it("[02q §3.5 H-3] JoinPick offers nobody's party to an order taker, by name", async () => {
    const zone = MAP.floors[0]!.zones[0]!;
    const at = zone.tables.indexOf(F10);
    zone.tables[at] = { ...F10, holder: { staff_id: 'unclaimed', name: null } };
    try {
      await render(fakeShell({}).shell);
      more('Join a table');
      expect(pickIn(frame('JoinPick')!, 'F10').querySelector('small')?.textContent).toMatch(/^Nobody's table · /);
    } finally {
      zone.tables[at] = F10;
    }
  });

  it('[02a v1.1.17 DN-39] Split and Move offer the primary table\'s floor only: a party on Ground floor sees T4 ("2 seats · too small", no tag for my own), never Family hall\'s free tables', async () => {
    const G = seated('TG1', 'G1', 'SG', { party_size: 3 });
    const map: TableMapBody = { ...MAP, floors: MAP.floors.map((f) => (f.floor_id === 'FL2' ? { ...f, zones: [{ ...f.zones[0]!, tables: [...f.zones[0]!.tables, G] }] } : f)) };
    const { shell } = fakeShell({});
    const tables = shell.tables;
    const own = new Proxy({} as TablesApi, { get: (_t, name: string) => (name === 'tableMap' ? async () => ({ ok: true, data: map }) : (tables as never)[name]) });
    window.location.hash = '/tables/TG1?seating_id=SG';
    await render({ ...shell, tables: own }, 'TG1', 'SG');
    more('Move to another table');
    const box = frame('MovePick')!;
    expect([...box.querySelectorAll('.dn-pick__f')].map((h) => h.textContent)).toEqual(['Ground floor']);
    expect([...box.querySelectorAll('.dn-pickt b')].map((b) => b.textContent)).toEqual(['T4']);
    const small = pickIn(box, 'T4');
    expect(small.querySelector('small')?.textContent).toBe('2 seats · too small');
    expect(small.getAttribute('aria-disabled')).toBeNull(); // a hint only (review H-6)
    expect(small.querySelector('.own')).toBeNull(); // my own assignment carries no tag
    m.unmount();
    await render({ ...shell, tables: own }, 'TG1', 'SG');
    more('Split the party');
    await flush();
    expect([...dlg()!.querySelectorAll('.mt b')].map((b) => b.textContent)).toEqual(['T4']);
  });

  // ⚠️ 02a v1.1.20 DN-57 (QA14-13 MAJOR): the Join sheet reads the tile's own state word (one state): never "cooking"
  // beside a tile that says Food ready
  it('[02a v1.1.20 DN-57, QA14-13] Join names a party by its tile\'s word: "your table · food ready" / "counter ready" (02a v1.1.21 DN-64: never "Drinks")', async () => {
    const was = { ...F3 };
    try {
      Object.assign(F3, { state: 'ORDERED', ready_lines: 1, ready_units: 2 });
      const { shell } = fakeShell({});
      await render(shell);
      more('Join a table');
      expect(pickIn(frame('JoinPick')!, 'F3').querySelector('small')?.textContent).toBe('your table · food ready');
      m.unmount();
      Object.assign(F3, { ready_lines: 0, ready_units: 0, counter_ready_units: 1 });
      await render(fakeShell({}).shell);
      more('Join a table');
      expect(pickIn(frame('JoinPick')!, 'F3').querySelector('small')?.textContent).toBe('your table · counter ready');
    } finally {
      for (const k of Object.keys(F3)) delete (F3 as unknown as Record<string, unknown>)[k];
      Object.assign(F3, was);
    }
  });

  it('[02a v1.1.17 DN-38] Join lists the FREE same-floor tables first, then only the parties I hold ("your table"); a force-release-table-lock holder also sees another waiter\'s party, greyed "Sara\'s table"', async () => {
    const { shell } = fakeShell({});
    await render(shell);
    more('Join a table');
    let box = frame('JoinPick')!;
    const names = () => [...box.querySelectorAll('.dn-pickt b')].map((b) => b.textContent);
    expect(names()).toEqual(['F1', 'F9', 'F3', 'F4 + F5']); // free first; never Sara's F10, never T4 on another floor
    expect(pickIn(box, 'F1').querySelector('small')?.textContent).toBe('6 seats');
    expect(pickIn(box, 'F4 + F5').querySelector('small')?.textContent).toBe('your table · cooking');
    m.unmount();

    const manager = fakeShell({ perms: ['take-order', 'force-release-table-lock'] });
    await render(manager.shell);
    more('Join a table');
    box = frame('JoinPick')!;
    expect(names()).toEqual(['F1', 'F9', 'F3', 'F4 + F5', 'F10']);
    const f10 = pickIn(box, 'F10');
    expect(f10.querySelector('small')?.textContent).toBe("Sara's table · eating");
    expect(f10.classList.contains('is-theirs')).toBe(true); // greyed
    m.click(f10);
    expect(f10.getAttribute('aria-pressed')).toBe('true'); // still pickable for a manager
  });

  it('[02a v1.1.16 DN-25 #128] a 409 MERGE_OTHER_FLOOR (a stale map) → "F1 is on another floor — …" in the picker, and the map is read again', async () => {
    const { shell, calls } = fakeShell({ answers: { mergeTables: [{ ok: false, error: { kind: 'api', status: 409, code: 'MERGE_OTHER_FLOOR', details: { table_id: 'TB1' } } }] } });
    await render(shell);
    more('Join a table');
    const reads = calls.filter((c) => c.name === 'tableMap').length;
    m.click(pickIn(frame('JoinPick')!, 'F1'));
    m.click(m.button('Join F2 + F1', frame('JoinPick')!));
    await flush();
    const box = frame('JoinPick')!;
    expect(box.querySelector('[role="alert"]')?.textContent).toBe('F1 is on another floor — tables on other floors can’t be joined.');
    expect(calls.filter((c) => c.name === 'tableMap').length).toBe(reads + 1);
    expect((m.button('Join', box.querySelector('.dn-sh__f')!) as HTMLButtonElement).disabled).toBe(true);
  });

  it('[02a §8 Table sheet] Split: tick whole orders from seating-orders (placed_by name, total) or free the joined table only', async () => {
    window.location.hash = '/tables/TB4?seating_id=S1';
    const { shell, calls } = fakeShell({
      answers: { splitSeating: [{ ok: true, data: { new_seating_id: 'S9' } }, { ok: true, data: { new_seating_id: null } }] },
    });
    await render(shell, 'TB4', 'S1');
    more('Split the party');
    let box = dlg()!;
    expect(box.textContent).toContain('Split F4 + F5');
    expect(box.textContent).toContain('Orders move whole. Splitting a bill is at the cashier.');
    // step 1: the target — a joined table of the party (not the primary) or a free table
    // ⚠️ 02a v1.1.17 DN-39 (QA2 D2-24): same floor only — never Ground floor's T4
    expect([...box.querySelectorAll('.mt b')].map((b) => b.textContent)).toEqual(['F5', 'F1', 'F9']);
    m.click(pick('F5'));
    await flush();
    box = dlg()!;
    expect(calls.find((c) => c.name === 'seatingOrders')?.payload).toBe('S1');
    expect(box.textContent).toContain('Tick the orders that go to F5');
    const checks = () => [...box.querySelectorAll<HTMLElement>('[role="checkbox"]')];
    // live orders only, with the placer's name and the order total; then "just free F5"
    expect(checks().map((c) => c.querySelector('b')?.textContent)).toEqual(['Round 1', 'Round 2', 'No orders — just free F5']);
    expect(checks()[0]!.textContent).toContain('Ali');
    expect(checks()[0]!.textContent).toContain('Rs 3,400');
    expect(checks()[1]!.textContent).toContain('Bilal');
    expect(checks()[1]!.textContent).toContain('Rs 2,640');
    const go = m.button('Split', box.querySelector('.acts')!) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    m.click(checks()[0]!);
    m.click(checks()[1]!);
    expect(go.disabled).toBe(true); // every order cannot leave (SPLIT_INVALID all_orders)
    m.click(checks()[0]!);
    expect(box.textContent).toContain('1 order goes to F5. 1 stay on F4.');
    m.click(go);
    await flush();
    expect(other(calls)[0]).toEqual({ name: 'splitSeating', payload: { from_table_id: 'TB4', seating_id: 'S1', to_table_id: 'TB5', order_ids: ['O2'] } });
    expect(shell.toasts.current()?.text).toBe('1 order moved to F5');

    more('Split the party');
    m.click(pick('F5'));
    await flush();
    box = dlg()!;
    m.click(checks()[2]!); // just free F5
    expect(checks()[0]!.getAttribute('aria-checked')).toBe('false');
    m.click(m.button('Split', box.querySelector('.acts')!));
    await flush();
    expect(other(calls)[1]).toEqual({ name: 'splitSeating', payload: { from_table_id: 'TB4', seating_id: 'S1', to_table_id: 'TB5', order_ids: [] } });
    expect(shell.toasts.current()?.text).toBe('F5 is free');

    // a free target has no "just free" row; Back returns to the target step
    more('Split the party');
    m.click(pick('F1'));
    await flush();
    box = dlg()!;
    expect(checks().map((c) => c.querySelector('b')?.textContent)).toEqual(['Round 1', 'Round 2']);
    m.click(m.button('Back', box));
    expect(dlg()!.querySelector('.mt')).not.toBeNull();
  });

  it('[02a v1.1.38 LF-1, LF-2; 02q QA P1-24, P1-35, P1-9] Split lists the unpaid rounds only, numbered as on the sheet; the sum line is there from the start; a bill with a payment is said in words', async () => {
    const paid = { ...order('O0', 'Ali', NOW - 90 * 60_000, [90_000]), billed: true, billed_at: NOW - 60 * 60_000 };
    const { shell } = fakeShell({
      orders: [paid, order('O1', 'Ali', NOW - 30 * 60_000, [200_000]), order('O2', 'Ali', NOW, [100_000])],
      answers: { splitSeating: [{ ok: false, error: { kind: 'api', status: 409, code: 'BILL_HAS_PAYMENTS', details: { bill_id: 'B1' } } }] },
    });
    await render(shell);
    more('Split the party');
    await flush();
    m.click([...dlg()!.querySelectorAll('.mt')].find((x) => x.textContent!.includes('F1'))!);
    await flush();
    const rows = () => [...dlg()!.querySelectorAll('.ckr')];
    expect(rows().map((r) => r.querySelector('b')?.textContent)).toEqual(['Round 1', 'Round 2']);
    expect(rows().map((r) => r.querySelector('.amt')?.textContent)).toEqual(['Rs 2,000', 'Rs 1,000']);
    expect(dlg()!.querySelector('.sumline')?.textContent).toMatch(/^0 order goes to F1/);
    m.click(rows()[1]!);
    m.click(m.button('Split', dlg()!.querySelector('.acts')!));
    await flush();
    expect(shell.toasts.current()?.text).toBe('A bill here has a payment already. Finish that bill at the cash desk first');
  });

  it('[02a v1.1.39 DN-109] after a paid bill: only the rounds not paid can go, with the numbers of the sheet; the list stays still at the first tick', async () => {
    window.location.hash = '/tables/TB4?seating_id=S1';
    const { shell, calls } = fakeShell({
      orders: [
        { ...order('P1', 'Ali', NOW - 60 * 60_000, [340_000]), billed: true, billed_at: NOW - 40 * 60_000 },
        order('O2', 'Ali', NOW - 10 * 60_000, [100_000]),
        { ...order('OX', 'Ali', NOW - 8 * 60_000, [1]), cancelled: true },
        order('O3', 'Bilal', NOW - 5 * 60_000, [264_000]),
      ],
      answers: { splitSeating: [{ ok: true, data: { new_seating_id: 'S9' } }] },
    });
    await render(shell, 'TB4', 'S1');
    more('Split the party');
    m.click(pick('F1'));
    await flush();
    const box = dlg()!;
    const checks = () => [...box.querySelectorAll<HTMLElement>('[role="checkbox"]')];
    const sheet = [...m.container.querySelectorAll('.rnd__h b')].map((b) => b.textContent);
    expect(checks().map((c) => c.querySelector('b')?.textContent)).toEqual(['Round 1', 'Round 3']);
    if (sheet.length > 0) expect(sheet).toEqual(expect.arrayContaining(['Round 1', 'Round 3']));
    const line = () => box.querySelector<HTMLElement>('.sumline')!;
    expect(line().className).toBe('sumline sumline--wait');
    m.click(checks()[1]!);
    expect(line().className).toBe('sumline');
    expect(line().textContent).toBe('1 order goes to F1. 1 stay on F4.');
    m.click(m.button('Split', box.querySelector('.acts')!));
    await flush();
    expect(other(calls)[0]).toEqual({ name: 'splitSeating', payload: { from_table_id: 'TB4', seating_id: 'S1', to_table_id: 'TB1', order_ids: ['O3'] } });
  });

  it('[02a v1.1.16 DN-30 #134] Split reads seating-orders on open; the targets are the joined tables, then split_off ("F3 · split off · 1 order"), then FREE; picking it sends SplitSeating to its primary table; "1 order moved to F3"', async () => {
    const { shell, calls } = fakeShell({ splitOff: [{ seating_id: 'S3', table_id: 'TB3' }, { seating_id: 'S-GONE', table_id: 'TB2' }], answers: { splitSeating: [{ ok: true, data: { new_seating_id: null } }] } });
    await render(shell);
    more('Split the party');
    await flush();
    expect(calls.find((c) => c.name === 'seatingOrders')?.payload).toBe('S2'); // on open, before a pick
    const box = dlg()!;
    // a split_off not on the map now is not offered; ⚠️ 02a v1.1.17 DN-39: never another floor's T4
    expect([...box.querySelectorAll('.mt b')].map((b) => b.textContent)).toEqual(['F3', 'F1', 'F9']);
    expect(pick('F3').querySelector('small')?.textContent).toBe('split off · 1 order');
    m.click(pick('F3'));
    const checks = [...dlg()!.querySelectorAll<HTMLElement>('[role="checkbox"]')];
    m.click(checks[1]!);
    m.click(m.button('Split', dlg()!.querySelector('.acts')!));
    await flush();
    expect(other(calls)).toEqual([{ name: 'splitSeating', payload: { from_table_id: 'TB2', seating_id: 'S2', to_table_id: 'TB3', order_ids: ['O2'] } }]);
    expect(shell.toasts.current()?.text).toBe('1 order moved to F3');
  });

  it('[02q §3.5 H-1, QA P1-13] Split: a round a guest sent has no name — time · items, never an empty place between two dots', async () => {
    const { shell } = fakeShell({ orders: [order('O1', null, NOW, [200_000]), order('O2', 'Bilal', NOW, [264_000])] });
    await render(shell);
    more('Split the party');
    await flush();
    m.click(pick('F1'));
    const rows = [...dlg()!.querySelectorAll('[role="checkbox"] small')].map((x) => x.textContent ?? '');
    expect(rows[0]!.split('·').map((x) => x.trim())).toEqual([expect.stringMatching(/\d/), '1 item']);
    expect(rows[1]).toContain('· Bilal ·');
  });

  it('[02a §8 Offline] Hand over, Force move, Move, Join, Split disabled "Needs the hub"', async () => {
    const { shell, calls } = fakeShell({ online: false, perms: ['take-order', 'force-release-table-lock'] });
    await render(shell);
    // ⚠️ 02a v1.1.15 DN-22: Hand over and the party moves are under the More slot; offline it still opens, every item
    // greyed and saying why on tap
    for (const label of ['Give the table to…', 'Move to another table', 'Join a table']) {
      const b = inMore(label);
      expect(b.getAttribute('aria-disabled')).toBe('true');
      m.click(b);
      expect(shell.toasts.current()?.text).toBe('Needs the hub');
      shell.toasts.clear();
    }
    expect([...moreSheet()!.querySelectorAll('.tk-mi')].every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true); // every item under More needs the hub
    m.unmount();

    // Force move (a manager on someone else's table) and the items under More, opened while online then offline
    const manager = fakeShell({ online: false, perms: ['take-order', 'force-release-table-lock'] });
    const theirs = { ...manager.shell };
    await render(theirs, 'TB10', 'S10');
    const fm = inMore('Give the table to…');
    expect(fm.getAttribute('aria-disabled')).toBe('true');
    m.click(fm);
    expect(theirs.toasts.current()?.text).toBe('Needs the hub');
    expect(dlg()).toBeNull();
    expect(other(calls.concat(manager.calls))).toEqual([]);
  });
});
