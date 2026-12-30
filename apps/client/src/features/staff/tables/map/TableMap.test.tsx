import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { createHubClock } from '../../../../app/hub-clock';
import { setLanguage } from '../../../../i18n';
import type { Resolution } from '../../api';
import { ShellContext, type Shell } from '../../shell/hooks';
import type { ScreenKey } from '@pos/domain';
import { createContextSlot } from '../../shell/context-slot';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { Enqueue, MapTile, TableMapBody, TablesApi } from '../contracts';
import { createLocalFlags } from '../local-flags';
import type { MapAlertRow } from './filters';
import { TableMap } from './TableMap';

// 02a v1.1.6 §8 Table map (02-S03): zones, tiles, Mine, Needs you, the dock.

const ALI = { staff_id: 'ST-ALI', name: 'Ali' };
const BILAL = { staff_id: 'ST-BILAL', name: 'Bilal' };
const SARA = { staff_id: 'ST-SARA', name: 'Sara' };
const NOW = 5_000_000;
const OPENED = NOW - 32 * 60_000;

function tile(table_id: string, over: Partial<MapTile> = {}): MapTile {
  return {
    table_id,
    name: table_id,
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

const TAKE: Record<string, Resolution> = { 'take-order': { grant: 'allowed', scope: 'branch' } };

const MAP: TableMapBody = {
  as_of_seq: 5,
  floors: [
    {
      floor_id: 'FL1',
      name: 'Family hall',
      archived: false,
      zones: [
        {
          zone_id: 'Z1',
          name: 'Family hall',
          tables: [
            tile('F1', { assignee: ALI }),
            tile('F4', { name: 'F4', joined_table_names: ['F4', 'F5'], state: 'ORDERED', seating_id: 'S4', opened_at: OPENED, holder: ALI, assignee: ALI, party_size: 9 }),
            tile('F6', { state: 'BILL_REQUESTED', seating_id: 'S6', opened_at: OPENED, holder: ALI, assignee: ALI, bill_requested_at: NOW - 4 * 60_000 }),
            tile('F7', { state: 'SEATED', seating_id: 'S7', opened_at: NOW - 3 * 60_000, holder: BILAL, assignee: ALI, lock: { ...BILAL, mine: false } }),
          ],
        },
        { zone_id: 'Z2', name: 'Cabins', tables: [tile('F8', { state: 'NEEDS_CLEANING', seating_id: 'S8', assignee: SARA }), tile('F9', { assignee: ALI })] },
        { zone_id: null, name: null, tables: [tile('X1')] },
      ],
    },
    { floor_id: 'FL2', name: 'Rooftop', archived: false, zones: [{ zone_id: 'Z3', name: 'Roof', tables: [tile('R1')] }] },
    { floor_id: '', name: null, archived: true, zones: [{ zone_id: null, name: null, tables: [tile('OLD', { archived: true, state: 'FOOD_ON_TABLE', seating_id: 'S0', opened_at: OPENED, seats: null })] }] },
  ],
};

function setup(
  o: {
    map?: TableMapBody | null;
    perms?: Record<string, Resolution>;
    device?: 'tablet' | 'cashier_kiosk' | 'phone';
    me?: { staff_id: string; name: string };
    phone?: boolean;
    portrait?: boolean;
    pending?: Record<string, number>;
    online?: boolean;
    screens?: ScreenKey[];
  } = {},
) {
  const live = createLiveBus();
  if (o.map !== null) live.frame({ type: 'catch_up', as_of_seq: 5, state: { tables: o.map ?? MAP } });
  const enqueue = Object.assign(async () => ({ status: 'needs_hub' as const }), {
    pendingFor: (id: string) => o.pending?.[id] ?? 0,
    pendingCount: () => Object.values(o.pending ?? {}).reduce((a, b) => a + b, 0),
    subscribe: () => () => {},
  }) as unknown as Enqueue;
  const toasts = createToastBus();
  const localFlags = createLocalFlags();
  const contextSlot = createContextSlot();
  const shell = {
    contextSlot,
    ...(o.screens === undefined ? {} : { screens: o.screens }),
    device: { token: 'D', id: 'DEV', type: o.device ?? 'tablet' },
    tables: { tableMap: vi.fn(async () => ({ ok: true as const, data: MAP })) } as unknown as TablesApi,
    live,
    permissions: createPermissions(o.perms ?? TAKE),
    toasts,
    enqueue,
    localFlags,
    clock: createHubClock({ now_ms: NOW, utc_offset_ms: 0 }, () => 0),
    me: o.me ?? { staff_id: 'ST-ALI', name: 'Ali' },
    online: o.online ?? true,
    phone: o.phone ?? false,
    portrait: o.portrait ?? false,
  } as unknown as Shell;
  return { shell, live, toasts, localFlags, contextSlot };
}

let m: Mounted;
function show(s: ReturnType<typeof setup>, props: Parameters<typeof TableMap>[0] = {}) {
  m = mount();
  m.render(
    <ShellContext.Provider value={s.shell}>
      <TableMap {...props} />
    </ShellContext.Provider>,
  );
  return m.container;
}
async function hashTo(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    await new Promise((r) => setTimeout(r, 0));
  });
}
const names = (c: Element) => [...c.querySelectorAll('.zones .tt__n')].map((e) => e.textContent);

beforeEach(() => {
  window.localStorage.clear(); // the floor's remembered Mine / Everyone (per device)
  window.location.hash = '#/tables';
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});


const dn = (c: Element) => [...c.querySelectorAll('.dn-map .dn-t__code')].map((e) => e.textContent);
const tileOf = (c: Element, code: string) => [...c.querySelectorAll<HTMLElement>('.dn-t')].find((e) => e.querySelector('.dn-t__code')?.textContent === code);
const rowsOf = (c: Element) => [...c.querySelectorAll('.dn-nyr')].map((e) => `${e.querySelector('.dn-code')?.textContent}|${e.querySelector('b')?.textContent}|${e.querySelector('small')?.textContent ?? ''}`);
// ⚠️ 02a v1.1.14 DN-G3 (U1b): late comes from the hub's `late_min` on the tile (Q-17's slip rows replaced)
const LATE_MAP: TableMapBody = {
  ...MAP,
  floors: MAP.floors.map((f) => ({ ...f, zones: f.zones.map((z) => ({ ...z, tables: z.tables.map((x) => (x.table_id === 'F4' ? { ...x, late_min: 6 } : x)) })) })),
};

// ⚠️ 02a-DINE (lane U1a; frames Floor*, FloorRush*, FloorEmpty*, FloorOffline*, FloorKiosk): the Dine in floor on a
// tablet and the kiosk.
describe('[02a-DINE U1a] the Dine in floor (tablet, kiosk)', () => {
  it('[02a-DINE DN-1 G17] headings: the floor name, then the zone — never "No zone"; archived last; the floor in the route', async () => {
    const c = show(setup());
    expect([...c.querySelectorAll('.dn-zone__h')].map((h) => `${h.querySelector('b')?.textContent}|${h.querySelector('small')?.textContent ?? ''}`)).toEqual([
      'Family hall|', // a zone named like its floor is not repeated
      'Family hall|Cabins',
      'Family hall|',
      'Rooftop|Roof',
      'Archived tables|',
    ]);
    expect(c.textContent).not.toContain('No zone');
    expect(c.querySelector('.dn-zone__h .end')?.textContent).toBe('4 tables · 1 free');
    expect(dn(c)).toEqual(['F1', 'F4 + F5', 'F6', 'F7', 'F8', 'F9', 'X1', 'R1', 'OLD']);
    // the floor bar: All floors + each floor; a floor keeps its zones and the archived group
    expect([...c.querySelectorAll('.dn-floors button')].map((b) => b.textContent)).toEqual(['All floors 8', expect.stringMatching(/^Family hall 7/), 'Rooftop 1']);
    m.click(m.button('Rooftop'));
    await hashTo(window.location.hash);
    expect(window.location.hash).toBe('#/tables?floor=FL2');
    expect(dn(c)).toEqual(['R1', 'OLD']);
    expect(c.querySelector('.dn-floors .is-sel')?.textContent).toContain('Rooftop');
  });

  it('[02a-DINE DN-2] tiles: code, guests, state word, one number from today\'s data, the full holder name', () => {
    const c = show(setup());
    const f6 = tileOf(c, 'F6');
    expect(f6?.className).toContain('dn-t--bill');
    expect(f6?.querySelector('.dn-t__st')?.textContent).toBe('Bill asked');
    expect(f6?.querySelector('.dn-t__n')?.textContent).toBe('Bill4 min');
    expect(f6?.querySelector('.dn-t__who')?.textContent).toBe('You');
    expect(f6?.querySelector('.dn-t__who')?.classList.contains('is-me')).toBe(true);
    // a free table: solid tile, "4 seats", no person
    const f1 = tileOf(c, 'F1');
    expect(f1?.className).toContain('dn-t--free');
    expect(f1?.querySelector('.dn-t__n')?.textContent).toBe('4 seats');
    expect(f1?.querySelector('.dn-t__who')).toBeNull();
    // seated, no order yet, someone else ordering on it: their name in full (never one letter)
    const f7 = tileOf(c, 'F7');
    expect(f7?.querySelector('.dn-t__n')?.textContent).toBe('No order3 min');
    expect(f7?.querySelector('.dn-t__who bdi')?.textContent).toBe('Bilal ordering');
    expect(f7?.querySelector('.dn-t__who .dn-av--as')?.textContent).toBe('A'); // Q-25: Ali is its assignee
    // cooking: guests and minutes seated
    const f4 = tileOf(c, 'F4 + F5');
    expect(f4?.querySelector('.dn-t__st')?.textContent).toBe('Cooking');
    expect(f4?.querySelector('.dn-t__g')?.textContent).toBe('9');
    expect(f4?.querySelector('.dn-t__n')?.textContent).toBe('32 min');
    // no ring anywhere
    expect(c.querySelector('.dn-map svg circle')).toBeNull();
    // the accessible name starts with the code and a comma (the e2e tile() and deep links)
    expect(f6?.getAttribute('aria-label')).toMatch(/^F6, Bill asked, Bill 4 min/);
  });

  it('[02a-DINE DN-G15] a merged party is ONE wide tile, primary first', () => {
    const merged: TableMapBody = {
      as_of_seq: 2,
      floors: [
        {
          floor_id: 'FL1',
          name: 'Family hall',
          archived: false,
          zones: [
            {
              zone_id: null,
              name: null,
              tables: [
                tile('T1', { state: 'ORDERED', seating_id: 'S7', primary_table_id: 'T7', joined_table_names: ['T1', 'T7'], opened_at: OPENED, holder: ALI }),
                tile('T7', { state: 'ORDERED', seating_id: 'S7', primary_table_id: 'T7', joined_table_names: ['T1', 'T7'], opened_at: OPENED, holder: ALI }),
              ],
            },
          ],
        },
      ],
    };
    const c = show(setup({ map: merged }));
    expect(dn(c)).toEqual(['T7 + T1']);
    expect(tileOf(c, 'T7 + T1')?.className).toContain('dn-t--wide');
    expect(tileOf(c, 'T7 + T1')?.getAttribute('data-table')).toBe('T7');
  });

  it('[02a v1.1.14 DN-G3] late from the tile\'s late_min (Q-17 replaced): red tile "Late 6 min"; Needs you sorted late → bill → ordering', () => {
    // ⚠️ 02a v1.1.22 DN-72 (QA16-13): this is Mine's list (Everyone adds every seating's rows)
    window.localStorage.setItem('pos.staff.dine_filter.DEV', 'mine');
    const c = show(setup({ map: LATE_MAP }));
    const f4 = tileOf(c, 'F4 + F5');
    expect(f4?.className).toContain('dn-t--late');
    expect(f4?.querySelector('.dn-t__st')?.textContent).toBe('Late');
    expect(f4?.querySelector('.dn-t__n')?.textContent).toBe('Late6 min');
    expect(c.textContent).not.toContain('Void waiting');
    expect(c.textContent).not.toContain('Bill paid');
    expect(rowsOf(c)).toEqual(['F4+F5|Late 6 min|', 'F6|Bill asked 4 min|Ask cash or card · they pay at the counter', 'F7|Bilal is ordering|Your zone · his table']);
    expect(c.querySelector('.dn-ny__h .tk-chip')?.textContent).toBe('3');
    // ⚠️ 02a v1.1.22 DN-72 (QA16-13): the Bill asked chip = the list's Bill asked rows
    const bill = [...c.querySelectorAll<HTMLButtonElement>('.dn-lgd button')].find((b) => b.textContent?.startsWith('Bill asked'));
    expect(bill?.querySelector('b')?.textContent).toBe(String(rowsOf(c).filter((r) => r.includes('Bill asked')).length));
  });

  it('[02a-DINE DN-4] nothing for me: "All your tables are fine"', () => {
    window.localStorage.setItem('pos.staff.dine_filter.DEV', 'mine'); // ⚠️ 02a v1.1.22 DN-72: Mine's list
    const c = show(setup({ me: { staff_id: 'ST-NOBODY', name: 'Zed' } }));
    expect(c.querySelector('.dn-side .tk-empty')?.textContent).toContain('All your tables are fine');
    expect(c.querySelectorAll('.dn-nyr')).toHaveLength(0);
  });

  it('[02a Q-17, Q-16] marks in words: "Waiting to send" (the queue) and "Call sent · n min" (this device)', () => {
    const s = setup({ pending: { F6: 1 } });
    const c = show(s);
    expect(tileOf(c, 'F6')?.querySelector('.dn-t__mark--q')?.textContent).toBe('Waiting to send');
    expect(c.textContent).not.toContain('Call sent');
    const flag = () => tileOf(c, 'F4 + F5')?.querySelector('.dn-t__marks')?.textContent ?? '';
    act(() => s.localFlags.markCallSent('F4', NOW - 2 * 60_000, 'S4'));
    expect(flag()).toBe('Call sent · 2 min');
    // ⚠️ 02a v1.1.38 LF-3 (02q QA P1-20): the hub's call is over after 5 minutes; a call for earlier guests never shows
    act(() => s.localFlags.markCallSent('F4', NOW - 5 * 60_000, 'S4'));
    expect(flag()).not.toContain('Call sent');
    act(() => s.localFlags.markCallSent('F4', NOW - 60_000, 'S-EARLIER'));
    expect(flag()).not.toContain('Call sent');
    expect(tileOf(c, 'OLD')?.hasAttribute('data-archived')).toBe(true);
  });

  it('[02a §8, DN-1] a tile tap opens #/tables/<id> with its seating; the chosen floor travels with it', async () => {
    const c = show(setup());
    m.click(tileOf(c, 'F6'));
    expect(window.location.hash).toBe('#/tables/F6?seating_id=S6');
    m.click(tileOf(c, 'F1'));
    expect(window.location.hash).toBe('#/tables/F1');
    m.unmount();
    window.location.hash = '#/tables?floor=FL1';
    const c2 = show(setup());
    m.click(tileOf(c2, 'F6'));
    expect(window.location.hash).toBe('#/tables/F6?seating_id=S6&floor=FL1');
    await hashTo(window.location.hash);
    // the sheet's route keeps the floor on the map behind it
    expect(dn(c2)).not.toContain('R1');
    m.click(c2.querySelector<HTMLElement>('.dn-nyr'));
    expect(window.location.hash).toBe('#/tables/F6?seating_id=S6&floor=FL1');
  });

  it('[02a-DINE] Mine keeps my tables and the free ones; the legend buttons filter by state; density', () => {
    const c = show(setup());
    m.click(m.button('Mine'));
    // ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): the free tables on my floors only — never Rooftop's R1
    expect(dn(c)).toEqual(['F1', 'F4 + F5', 'F6', 'F7', 'F9', 'X1']);
    m.click(m.button('Everyone'));
    const legend = [...c.querySelectorAll('.dn-lgd button')];
    // ⚠️ 02a v1.1.17 DN-42 (QA2 D2-36): Late and Ready are legend chips too
    expect(legend.map((b) => b.textContent)).toEqual(['Free 4', 'Seated 1', 'Cooking 1', 'Late 0', 'Food ready 0', 'Eating 0', 'Bill asked 1', 'To clean 1']);
    m.click(legend[6]);
    expect(dn(c)).toEqual(['F6']);
    expect(legend[6]?.getAttribute('aria-pressed')).toBe('true');
    m.click(legend[6]);
    expect(dn(c)).toHaveLength(9);
    m.click(m.button('Dense tiles'));
    expect(c.querySelector('.dn-tiles--dense')).not.toBeNull();
  });

  it('[02a-DINE DN-G1] the context slot names the screen: "Dine in · All floors · your N tables"', async () => {
    const s = setup();
    show(s);
    // ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): the tables I hold (F4 + F5, F6), not the ones only assigned to me
    expect(s.contextSlot.get()).toMatchObject({ label: 'Dine in', sub: 'All floors · your 2 tables', screen: 'dine_in' });
    await hashTo('#/tables?floor=FL2');
    expect(s.contextSlot.get()?.sub).toBe('Rooftop · your 0 tables');
    m.unmount();
    expect(s.contextSlot.get()).toBeNull();
    const k = setup({ perms: {}, device: 'cashier_kiosk', me: { staff_id: 'ST-SANA', name: 'Sana' } });
    await hashTo('#/tables');
    show(k);
    expect(k.contextSlot.get()?.sub).toBe('All floors · 8 tables · 4 seated');
  });

  it('[02a-DINE DN-G1] a Dine-in-only profile: "Seat a table" picks a free table and opens its sheet (no OpenTable); no Open orders', () => {
    const s = setup({ screens: ['dine_in'] });
    const openTable = vi.fn();
    (s.shell.tables as unknown as { openTable: unknown }).openTable = openTable;
    const c = show(s, { onNewOrder: () => {} });
    expect(c.textContent).not.toContain('New order');
    expect(c.textContent).not.toContain('Open orders');
    m.click(m.button('Seat a table'));
    const dialog = document.querySelector('[role="dialog"]');
    // ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): my floors only — Ali has no table on Rooftop
    expect([...(dialog?.querySelectorAll('.dn-pick__f') ?? [])].map((e) => e.textContent)).toEqual(['Family hall']);
    expect([...(dialog?.querySelectorAll('.dn-pickt button') ?? [])].map((e) => e.textContent)).toEqual(['F14 seats', 'F94 seats', 'X14 seats']);
    m.click(dialog?.querySelector<HTMLElement>('.dn-pickt button'));
    expect(window.location.hash).toBe('#/tables/F1');
    expect(openTable).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('[02a §8 Table map] other profiles keep New order, Open orders and Held; a waiter has none, and a free tile only toasts', () => {
    const onNewOrder = vi.fn();
    show(setup(), { onNewOrder });
    m.click(m.button('New order'));
    expect(onNewOrder).toHaveBeenCalledTimes(1);
    m.click(m.button('Open orders'));
    // ⚠️ 02b v1.0.45 DN-B46 (QA2 D2-19): the Dine in floor's Open orders lists dine-in orders (its tab stays selected)
    expect(window.location.hash).toBe('#/orders?type=dine_in');
    m.click(m.button('Held'));
    expect(window.location.hash).toBe('#/held');
    m.unmount();
    window.location.hash = '#/tables';
    const call: MapAlertRow = { alert_id: 'C1', kind: 'call_waiter', state: 'open', raised_at: NOW - 2 * 60_000, lock: { kind_label_key: 'alert.call_waiter.lock', table_code: 'F5', point_code: null, requester_name: 'Ali' } };
    const w = setup({ perms: {}, me: { staff_id: 'ST-RASHID', name: 'Rashid' } });
    const cw = show(w, { alertRows: [call], onNewOrder });
    expect(cw.textContent).not.toContain('New order');
    expect(cw.querySelector('.dn-dock')).toBeNull();
    expect(rowsOf(cw)).toEqual(['F4+F5|Call|Ali · 2 min ago', 'F8|To clean|']);
    m.click(tileOf(cw, 'F1'));
    expect(w.toasts.current()?.text).toBe('F1 is free · Only order takers can seat a table'); // [02a v1.1.36 DN-106]
    expect(window.location.hash).toBe('#/tables');
  });

  it('[02a-DINE DN-G18] the kiosk: "Floor now · every order taker" with every Bill asked (who holds it) and To clean', () => {
    const c = show(setup({ perms: {}, device: 'cashier_kiosk', me: { staff_id: 'ST-SANA', name: 'Sana' } }));
    expect(c.querySelector('.dn-ny__h')?.textContent).toBe('Floor now2every order taker');
    expect(rowsOf(c)).toEqual(['F6|Bill asked 4 min|Ali', 'F8|To clean|']);
    expect(c.querySelector('main')?.className).toContain('dn-floor--k');
  });

  it('[02a-DINE DN-20] loading skeleton; empty; offline: the banner row says "Floor as of", rows say "as of", Waiting to send', () => {
    const c = show(setup({ map: null }));
    expect(c.querySelectorAll('.dn-sk').length).toBeGreaterThan(0);
    expect(c.querySelector('main')?.getAttribute('aria-busy')).toBe('true');
    m.unmount();
    const empty = show(setup({ map: { as_of_seq: 1, floors: [] } }));
    expect(empty.textContent).toContain('No tables yet');
    expect(empty.textContent).toContain('Ask the owner to add floors and tables.');
    m.unmount();
    const off = show(setup({ online: false, pending: { F6: 2 }, map: LATE_MAP }));
    // ⚠️ 02a QA19-15: it says what can wait (a round on an open bill) and what can't (a new table)
    expect(off.querySelector('.dn-bannerrow')?.textContent).toMatch(/^Hub offline — a round on an open bill waits here and goes when it’s back; a new table needs the hub\. Floor as of \d+:\d\d [AP]M\.$/);
    expect(off.querySelector('.dn-map')?.classList.contains('is-stale')).toBe(true);
    expect(off.querySelector('.dn-nyr small')?.textContent).toMatch(/^as of \d+:\d\d [AP]M — may have changed$/);
    expect([...off.querySelectorAll('.dn-dock .tk-btn')].map((b) => b.textContent)).toEqual(['Open orders', 'Waiting to send2']);
  });

  it('[02a §8 Rules] the tile grid stays LTR in Urdu; headings and words in Urdu', () => {
    setLanguage('ur');
    const c = show(setup());
    for (const grid of c.querySelectorAll('.dn-tiles')) expect(grid.getAttribute('dir')).toBe('ltr');
    expect(dn(c).slice(0, 3)).toEqual(['F1', 'F4 + F5', 'F6']);
    expect(c.querySelector('.dn-zone__h .end')?.textContent).toContain('میزیں');
    expect(tileOf(c, 'F6')?.querySelector('.dn-t__st')?.textContent).toBe('بل مانگا');
  });

  it('[02a-DINE portrait] Needs you as a strip (two rows + n), the legend over the map, Mine / Everyone + Held + the primary in a bottom bar', () => {
    const c = show(setup({ portrait: true, screens: ['dine_in'], map: LATE_MAP }));
    expect(c.querySelector('main')?.className).toContain('dn-floor--p');
    expect(c.querySelectorAll('.dn-nys .dn-nyr')).toHaveLength(2);
    expect(c.querySelector('.dn-nys__more')?.textContent).toBe('+1');
    m.click(c.querySelector<HTMLElement>('.dn-nys__more'));
    expect(c.querySelectorAll('.dn-nys .dn-nyr')).toHaveLength(3);
    expect([...c.querySelectorAll('.dn-pbar button')].map((b) => b.textContent)).toEqual(['Mine', 'Everyone', 'Held', 'Seat a table']);
    expect(c.querySelector('.dn-fbar .dn-seg')).toBeNull();
    expect(c.querySelector('.dn-side')).toBeNull();
  });

  it('[02a-DINE rotation] portrait ↔ landscape re-lays out without re-mounting: the same map element, filter and scroll', () => {
    const s = setup();
    const c = show(s);
    const legend = () => [...c.querySelectorAll<HTMLElement>('.dn-lgd button')];
    m.click(legend()[6]); // Bill asked (⚠️ 02a v1.1.17 DN-42: after Late and Ready)
    const mapEl = c.querySelector<HTMLElement>('.dn-map');
    if (mapEl !== null) mapEl.scrollTop = 120;
    const rotate = (portrait: boolean) =>
      m.render(
        <ShellContext.Provider value={{ ...s.shell, portrait }}>
          <TableMap />
        </ShellContext.Provider>,
      );
    rotate(true);
    expect(c.querySelector('.dn-map')).toBe(mapEl);
    expect(c.querySelector('.dn-nys')).not.toBeNull();
    expect(dn(c)).toEqual(['F6']);
    rotate(false);
    expect(c.querySelector('.dn-map')).toBe(mapEl);
    expect(mapEl?.scrollTop).toBe(120);
    expect(c.querySelector('.dn-side')).not.toBeNull();
  });
});

// ⚠️ 02a v1.1.17 DN-41 (QA2 D2-31): Mine = my tables + the free tables on my floors; the header counts the tables I
// hold; Seat a table offers my floors. "My floors" = floors with a table I hold or am assigned; none → every floor.
// ⚠️ 02a v1.1.17 DN-42 (QA2 D2-36): the legend has Late and Ready; each tile is counted once, by its face (late, ready,
// then its state word), so the chips add up to the tiles; a chip keeps those tiles on the floor
describe('[02a v1.1.17 DN-42] the floor legend', () => {
  it('[02a v1.1.17 DN-42] a late cooking table counts as Late, a table with food at the pass as Food ready — never Cooking too; the chips add up', () => {
    const map: TableMapBody = {
      ...MAP,
      floors: MAP.floors.map((f) => ({
        ...f,
        zones: f.zones.map((z) => ({ ...z, tables: z.tables.map((x) => (x.table_id === 'F4' ? { ...x, late_min: 6 } : x.table_id === 'F6' ? { ...x, ready_units: 2 } : x)) })),
      })),
    };
    const c = show(setup({ map }));
    m.click(m.button('Everyone'));
    const legend = [...c.querySelectorAll<HTMLElement>('.dn-lgd button')];
    // ⚠️ Changed by 02a v1.1.20 DN-60 (QA14-22): F6's bill was asked — its face reads Food ready, and the Bill asked
    // chip counts it too (= Needs you); every other chip still counts each tile once, by its face
    expect(legend.map((b) => b.textContent)).toEqual(['Free 4', 'Seated 1', 'Cooking 0', 'Late 1', 'Food ready 1', 'Eating 0', 'Bill asked 1', 'To clean 1']);
    const total = legend.filter((b) => !b.textContent?.startsWith('Bill asked')).reduce((n, b) => n + Number(b.querySelector('b')?.textContent), 0);
    expect(total).toBe(8); // every tile on the floors, once by its face (the archived group is not counted)
    expect(legend[3]?.className).toContain('s-late');
    expect(legend[4]?.className).toContain('s-ready');
    m.click(legend[3]!);
    expect(dn(c)).toEqual(['F4 + F5']);
    m.click(legend[4]!);
    expect(dn(c)).toEqual(['F6']);
  });
});

describe('[02a v1.1.17 DN-41] my floors', () => {
  it('[02a v1.1.17 DN-41] a waiter with no table anywhere: Mine and Seat a table cover every floor; "your 0 tables"', () => {
    const s = setup({ screens: ['dine_in'], me: { staff_id: 'ST-NEW', name: 'Nadia' } });
    const c = show(s, { onNewOrder: () => {} });
    m.click(m.button('Mine'));
    expect(dn(c)).toEqual(['F1', 'F9', 'X1', 'R1']);
    expect(s.contextSlot.get()?.sub).toBe('All floors · your 0 tables');
    m.click(m.button('Seat a table'));
    const dialog = document.querySelector('[role="dialog"]');
    expect([...(dialog?.querySelectorAll('.dn-pick__f') ?? [])].map((e) => e.textContent)).toEqual(['Family hall', 'Rooftop']);
  });

  it('[02a v1.1.17 DN-41] a table only assigned to me makes its floor mine: Sara (F8 on Family hall) never sees Rooftop\'s free R1', () => {
    const s = setup({ screens: ['dine_in'], me: SARA });
    const c = show(s, { onNewOrder: () => {} });
    m.click(m.button('Mine'));
    expect(dn(c)).toEqual(['F1', 'F8', 'F9', 'X1']);
    expect(s.contextSlot.get()?.sub).toBe('All floors · your 0 tables'); // F8 is assigned, not held
    m.click(m.button('Seat a table'));
    const dialog = document.querySelector('[role="dialog"]');
    expect([...(dialog?.querySelectorAll('.dn-pick__f') ?? [])].map((e) => e.textContent)).toEqual(['Family hall']);
  });
});

describe('[02a §8 Table map] the phone view', () => {
  it('[02a §8 Table map] phone has floor chips, Mine, and one New order bar', async () => {
    expect(show(setup({ phone: true })).querySelector('.phbar')).toBeNull();
    m.unmount();
    const ph = show(setup({ phone: true }), { onNewOrder: () => {} });
    expect([...ph.querySelectorAll('.chipsx .chip')].map((e) => e.textContent)).toEqual(['Family hall 7', 'Rooftop 1']);
    expect(ph.querySelector('.phbar .btn--primary')?.textContent).toContain('New order');
    expect(names(ph)).toEqual(['F1', 'F4 + F5', 'F6', 'F7', 'F8', 'F9', 'X1', 'OLD']); // first floor only, archived group last
    m.click(ph.querySelectorAll<HTMLElement>('.chipsx .chip')[1]);
    await hashTo(window.location.hash);
    expect(names(ph)).toEqual(['R1', 'OLD']);
  });

  it('[02a v1.1.36 DN-106] phone: a free tile tapped without Order taker says why and does not open', () => {
    const w = setup({ phone: true, perms: {}, me: { staff_id: 'ST-RASHID', name: 'Rashid' } });
    const ph = show(w);
    const f1 = [...ph.querySelectorAll<HTMLElement>('.tt')].find((e) => e.querySelector('.tt__n')?.textContent === 'F1')!;
    m.click(f1);
    expect(w.toasts.current()?.text).toBe('F1 is free · Only order takers can seat a table');
    expect(window.location.hash).toBe('#/tables');
  });

  it('[02a §8 Table map] phone: Mine = tables I hold or am assigned; late and waiting flags on the tiles', () => {
    const ph = show(setup({ phone: true, pending: { F6: 1 }, map: LATE_MAP }));
    const tt = (n: string) => [...ph.querySelectorAll('.tt')].find((e) => e.querySelector('.tt__n')?.textContent === n);
    expect(tt('F4 + F5')?.querySelector('.fl')?.textContent).toBe('6 min late');
    expect(tt('F6')?.querySelector('.fl--q')?.textContent).toBe('Waiting to send');
    m.click(m.button('Mine'));
    expect(names(ph)).toEqual(['F1', 'F4 + F5', 'F6', 'F7', 'F9']);
  });
});

describe('[02a-DINE U1a] owner rulings on the U1a report', () => {
  const pressed = () => [...m.container.querySelectorAll('button[aria-pressed="true"]')].map((b) => b.textContent).filter((x) => x === 'Mine' || x === 'Everyone');
  const MGR: Record<string, Resolution> = { ...TAKE, 'force-release-table-lock': { grant: 'allowed', scope: 'branch' } };

  it('[ruling 1] Mine by default on an order taker\'s one-screen tablet; Everyone on the kiosk, for a manager and on a many-screen tablet', () => {
    show(setup({ screens: ['dine_in'] }));
    expect(pressed()).toEqual(['Mine']);
    m.unmount();
    window.localStorage.clear();
    show(setup({ screens: ['dine_in'], perms: MGR }));
    expect(pressed()).toEqual(['Everyone']);
    m.unmount();
    show(setup({ device: 'cashier_kiosk', screens: ['dine_in'] }));
    expect(pressed()).toEqual(['Everyone']);
    m.unmount();
    show(setup({ screens: ['dine_in', 'takeaway'] }));
    expect(pressed()).toEqual(['Everyone']);
  });

  it('[ruling 1] the device remembers its last choice', () => {
    show(setup({ screens: ['dine_in'] }));
    m.click(m.button('Everyone'));
    expect(pressed()).toEqual(['Everyone']);
    m.unmount();
    show(setup({ screens: ['dine_in'] }));
    expect(pressed()).toEqual(['Everyone']);
    expect(window.localStorage.getItem('pos.staff.dine_filter.DEV')).toBe('all');
  });

  it('[ruling 6, Q-25] the heading names the zone\'s one assignee; a taken tile with another assignee shows the hollow avatar; a free tile "for …"', () => {
    const c = show(setup({ me: SARA }));
    const heads = [...c.querySelectorAll('.dn-zone__h')];
    // Family hall: every tile assigned to Ali; Cabins: Sara and Ali → no name
    expect(heads[0]?.querySelector('.dn-zone__as')?.textContent).toBe("AAli's zone");
    expect(heads[1]?.querySelector('.dn-zone__as')).toBeNull();
    const dt = (id: string) => c.querySelector(`.dn-t[data-table="${id}"]`)!;
    // F7: Bilal holds it, Ali is its assignee → the hollow avatar, the holder's full name stays
    expect(dt('F7').querySelector('.dn-av--as')?.textContent).toBe('A');
    expect(dt('F7').getAttribute('aria-label')).toContain('for Ali');
    // F4: Ali holds and is assigned → no avatar
    expect(dt('F4').querySelector('.dn-av--as')).toBeNull();
    // free tables: the assignee muted
    expect(dt('F1').querySelector('.dn-t__for')?.textContent).toBe('for Ali');
    expect(dt('R1').querySelector('.dn-t__for')).toBeNull();
    m.unmount();
    const a = show(setup());
    expect(a.querySelector('.dn-zone__h .dn-zone__as')?.textContent).toBe('Ayour zone');
    expect(a.querySelector('.dn-t[data-table="F1"] .dn-t__for')?.textContent).toBe('for you');
  });
});
