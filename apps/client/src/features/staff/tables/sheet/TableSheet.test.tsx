import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import type { Resolution } from '../../api';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { MapTile, OrdersPartProps, TableMapBody, TablesApi } from '../contracts';
import { createLocalFlags } from '../local-flags';
import { TableSheet } from './TableSheet';

// 02a §8 Open, Table sheet, Offline (02-S06): the sheet of one table, for the seating the tile showed.

const parts: OrdersPartProps[] = [];
vi.mock('../../orders/table-view/OrdersPart', () => ({
  OrdersPart: (p: OrdersPartProps) => {
    parts.push(p);
    return null;
  },
}));

const ME = 'ST-ALI';
const NOW = 1_700_000_000_000;
const allow: Resolution = { grant: 'allowed', scope: 'branch' };

function tile(over: Partial<MapTile> = {}): MapTile {
  return {
    table_id: 'TB4',
    name: 'F4',
    seats: 6,
    archived: false,
    state: 'ORDERED',
    seating_id: 'S1',
    party_size: 9,
    primary_table_id: 'TB4',
    joined_table_names: ['F4', 'F5'],
    holder: { staff_id: ME, name: 'Ali' },
    assignee: null,
    lock: null,
    opened_at: NOW - 32 * 60_000,
    bill_requested_at: null,
    live_order_count: 3,
    ...over,
  };
}

const mapOf = (tiles: MapTile[], as_of_seq = 5): TableMapBody => ({
  as_of_seq,
  floors: [{ floor_id: 'FL1', name: 'Family hall', archived: false, zones: [{ zone_id: 'Z1', name: 'Hall', tables: tiles }] }],
});

type Call = { name: keyof TablesApi; payload: unknown };

function fakeShell(o: { qr?: boolean; perms?: string[]; online?: boolean; maps?: TableMapBody[]; answers?: Partial<Record<keyof TablesApi, Array<HubResult<unknown>>>> }) {
  const calls: Call[] = [];
  const maps = [...(o.maps ?? [mapOf([tile(), tile({ table_id: 'TB5', name: 'F5', seats: 6 })])])];
  const answers = o.answers ?? {};
  const tables = new Proxy({} as TablesApi, {
    get: (_t, name: keyof TablesApi) => async (payload: unknown) => {
      calls.push({ name, payload });
      if (name === 'tableMap') return { ok: true, data: maps.length > 1 ? maps.shift() : maps[0] };
      return answers[name]?.shift() ?? { ok: false, error: { kind: 'network' } };
    },
  });
  const shell: Shell = {
    device: { token: 'T', id: 'DEV1', type: 'tablet' },
    meta: { tenantId: 'TEN', branchId: 'BR', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 },
    api: {} as never,
    tables,
    orders: {} as never,
    live: createLiveBus(),
    config: { snapshot: () => (o.qr === true ? { table_qr: { enabled: true } } : null) } as never,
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
beforeEach(() => {
  parts.length = 0;
  window.location.hash = '/tables/TB4?seating_id=S1';
});
afterEach(() => m?.unmount());

async function render(shell: Shell, seating_id: string | null = 'S1', table_id = 'TB4') {
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <TableSheet table_id={table_id} seating_id={seating_id} />
    </ShellContext.Provider>,
  );
  await flush();
}

const toast = (shell: Shell) => shell.toasts.current()?.text;
/** ⚠️ 02a v1.1.15 DN-22 (#113): a slot's button — Add's own (the order screen; its sub-line is Quick add) */
const slotBtn = (id: 'add' | 'serve' | 'bill' | 'more'): HTMLElement =>
  m.container.querySelector<HTMLElement>(id === 'add' ? '[data-slot="add"] .dn-slot__main, button[data-slot="add"]' : `button[data-slot="${id}"]`)!;
/** ⚠️ 02a v1.1.16 DN-23: the More slot opens More's own sheet (frame SheetMore) in place of the table sheet */
const moreSheet = () => m.container.querySelector<HTMLElement>('[data-frame="SheetMore"]');
function inMore(label: string): HTMLElement {
  if (moreSheet() === null) m.click(slotBtn('more'));
  return m.button(label, moreSheet()!);
}

describe('[02a §8 Table sheet] table sheet', () => {
  it('[02a §8] the sheet header carries data-seating="<seating_id>" (01d v1.3 §3.13.5); a free table has none', async () => {
    const { shell } = fakeShell({});
    await render(shell);
    const head = m.container.querySelectorAll('[data-seating]');
    expect(head.length).toBe(1);
    expect((head[0] as HTMLElement).dataset.seating).toBe('S1');
    expect((head[0] as HTMLElement).classList.contains('tv__h')).toBe(true);
    m.unmount();
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    const f = fakeShell({ maps: [mapOf([free])] });
    await render(f.shell, null);
    // ⚠️ 02a v1.1.14 DN-6: a free table shows the seat sheet (no seating, so no data-seating)
    expect(m.container.querySelector('[data-seat-sheet]')).not.toBeNull();
    expect(m.container.querySelector('[data-seating]')).toBeNull();
  });

  // ⚠️ 02a v1.1.22 DN-73 (QA16-25): offline, a free table's seat sheet says "as of <time>" — never a bare "Free"
  it('[02a v1.1.22 DN-73] QA16-25: offline, the sheet of a FREE tile shows "as of" by "Free"; online the seat sheet, no "as of"', async () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    const off = fakeShell({ online: false, maps: [mapOf([free])] });
    await render(off.shell, null);
    expect(m.container.querySelector('.tv__h')?.textContent).toContain('Free');
    expect(m.container.querySelector('.tv__h [data-as-of]')?.textContent).toMatch(/^as of \d+:\d\d [AP]M$/);
    m.unmount();
    const on = fakeShell({ maps: [mapOf([free])] });
    await render(on.shell, null);
    expect(m.container.querySelector('[data-seat-sheet]')).not.toBeNull();
    expect(m.container.querySelector('[data-as-of]')).toBeNull();
  });

  it('[02a §8 Table sheet] header: joined names, state, open time, guests / seats; the holder\'s view', async () => {
    const { shell } = fakeShell({});
    await render(shell);
    const text = m.text();
    expect(text).toContain('F4 + F5');
    expect(text).toContain('Your table');
    expect(text).toContain('Cooking'); // ⚠️ 02a v1.1.29 DN-86 (QA21-4): the tile's face word (was the state word "Ordered")
    expect(text).toContain('Open 32 min');
    expect(text).toContain('9 guests · 12 seats');
    // ⚠️ 02a v1.1.15 DN-22 (#113): the four slots in their fixed order; Add opens the order screen
    expect([...m.container.querySelectorAll('[data-slot]')].map((x) => x.getAttribute('data-slot'))).toEqual(['add', 'serve', 'bill', 'more']);
    expect(slotBtn('add').textContent).toBe('Add');
    expect(m.container.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('[02a §8 Open] Take order → OpenTable with the shown seating_id, then #/order/dine_in/<seating_id>', async () => {
    const { shell, calls } = fakeShell({
      maps: [mapOf([tile({ live_order_count: 0, state: 'SEATED' })])],
      answers: { openTable: [{ ok: true, data: { seating_id: 'S1', primary_table_id: 'TB4', opened: true, holder_staff_id: ME } }] },
    });
    await render(shell);
    m.click(slotBtn('add'));
    await flush();
    expect(calls.filter((c) => c.name === 'openTable')).toEqual([{ name: 'openTable', payload: { table_id: 'TB4', seating_id: 'S1' } }]);
    expect(window.location.hash).toBe('#/order/dine_in/S1?table=TB4'); // ⚠️ 02b v1.0.45 DN-B42: the route carries the table
  });

  // ⚠️ 02a v1.1.14 §3.2 / 02b v1.0.42 DN-2 (DN-G2, frame SeatParty; QA D2 ghost tables): a free table's tap opens the seat
  // sheet — no OpenTable; nothing is booked until the first Send or "Seat now, order later"
  it('[02a v1.1.14 DN-6] a free table opens the seat sheet — no OpenTable on the tap; 6 guests → Start order → the order screen with nothing booked', async () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    window.location.hash = '/tables/TB4?floor=FL1';
    const { shell, calls } = fakeShell({ maps: [mapOf([free])] });
    await render(shell, null);
    expect(m.text()).toContain('Seat at F4');
    expect(m.text()).toContain('How many guests?');
    // ⚠️ 02a v1.1.29 DN-89 (QA21-24): not disabled — a tap says what is missing
    expect(m.button('Start order').getAttribute('aria-disabled')).toBe('true');
    m.click(m.button('6'));
    m.click(m.button('Start order · 6 guests'));
    await flush();
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
    expect(window.location.hash).toBe('#/order/dine_in/TB4?free=1&guests=6&floor=FL1');
  });

  // ⚠️ 02a v1.1.29 DN-89 (QA21-24): "Start order" without guests did nothing and said nothing
  it('[02a v1.1.29 DN-89, QA21-24] Start order / Seat now with no guests picked: "Pick how many guests first", nothing opens; a pick clears it', async () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    window.location.hash = '/tables/TB4?floor=FL1';
    const { shell, calls } = fakeShell({ maps: [mapOf([free])] });
    await render(shell, null);
    expect(m.container.querySelector('[data-seat-pick-first]')).toBeNull();
    m.click(m.button('Start order'));
    await flush();
    expect(m.container.querySelector('[data-seat-pick-first]')?.textContent).toBe('Pick how many guests first');
    expect(m.container.querySelector('[data-seat-pick-first]')?.getAttribute('role')).toBe('alert');
    expect(window.location.hash).toBe('#/tables/TB4?floor=FL1');
    m.click(m.button('Seat now, order later'));
    await flush();
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
    expect(m.container.querySelector('[data-seat-pick-first]')).not.toBeNull();
    m.click(m.button('2'));
    expect(m.container.querySelector('[data-seat-pick-first]')).toBeNull();
  });

  it('02q B-1, B-14 (QA P4-3): what the guests asked for stands in the sheet with Done, at a taken and at a free table, for whoever opens it', async () => {
    const calls = [
      { alert_id: 'A1', reason: 'shortcut', word: 'Water', dishes: [], raised_at: 0 },
      { alert_id: 'A3', reason: 'bill', word: 'Card', dishes: [], raised_at: 0 },
      { alert_id: 'A4', reason: 'not_sent', word: null, dishes: [{ name: 'Naan', quantity: 6 }], raised_at: 0 },
    ];
    const answer = (list: unknown[]) => ({ ok: true, data: { choosing: null, party: null, paused: false, calls: list } }) as const;
    const at = async (o: Parameters<typeof fakeShell>[0], seating_id: string | null) => {
      // the seat sheet reads the same answer for its own question
      const reads = [answer(calls), answer(calls), answer(calls), answer(calls.slice(1))];
      const f = fakeShell({ ...o, qr: true, answers: { tableGuests: reads.slice(seating_id === null ? 0 : 1), closeGuestCall: [{ ok: true, data: { done: true } }] } });
      await render(f.shell, seating_id); // no alert of his own
      const box = () => m.container.querySelector('[data-guest-calls]')?.textContent;
      expect(box()).toContain('Water');
      expect(box()).toContain('Guest wants the bill · Card');
      expect(box()).toContain('Naan ×6');
      f.shell.live.frame({ type: 'guests', tables: [] } as never);
      await flush();
      expect(m.container.querySelector('[data-done="A3"]')).not.toBeNull();
      m.click(m.container.querySelector('[data-done="A1"]'));
      await flush();
      expect(f.calls.find((c) => c.name === 'closeGuestCall')?.payload).toEqual({ alert_id: 'A1' });
      expect(box(), 'read again after Done').not.toContain('Water');
    };
    await at({}, 'S1');
    m.unmount();
    await at({ maps: [mapOf([tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null })])] }, null);
  });

  it('02q B-14: a call that comes while the sheet of somebody who is not alerted stands open is there within ten seconds', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const answer = (list: unknown[]) => ({ ok: true, data: { choosing: null, party: null, paused: false, calls: list } }) as const;
      const f = fakeShell({ qr: true, answers: { tableGuests: [answer([]), answer([{ alert_id: 'A1', reason: 'shortcut', word: 'Water', dishes: [], raised_at: 0 }])] } });
      await render(f.shell);
      expect(m.container.querySelector('[data-guest-calls]')).toBeNull();
      vi.advanceTimersByTime(10_000);
      await flush();
      expect(m.container.querySelector('[data-guest-calls]')?.textContent).toContain('Water');
    } finally {
      vi.useRealTimers();
    }
  });

  it('02q §3.11 (QA P4-8): the guests said how they pay → the box does not tell the order taker to ask it', async () => {
    const calls = [{ alert_id: 'A3', reason: 'bill', word: 'Card', dishes: [], raised_at: 0 }];
    const asked = mapOf([tile({ state: 'BILL_REQUESTED', bill_requested_at: NOW - 60_000 })]);
    const answer = (list: unknown[]) => ({ ok: true, data: { choosing: null, party: null, paused: false, calls: list } }) as const;
    for (const [list, says] of [[calls, 'Wants to pay: Card'], [[], 'Ask: cash or card?']] as const) {
      await render(fakeShell({ qr: true, maps: [asked], answers: { tableGuests: [answer([...list])] } }).shell);
      const box = m.container.querySelector('[data-promise="bill"]')?.textContent;
      expect(box).toContain(says);
      expect(box?.includes('Ask: cash or card?')).toBe(list.length === 0);
      m.unmount();
    }
  });

  describe('02q V-11, V-12: the phones at a table', () => {
    const party = { visit_id: 'V9', items: 3, phones: [{ member_id: 'M1', name: 'Hamza', here: true }, { member_id: 'M2', name: 'Guest 2', here: false }] };
    const answer = (paused: boolean, o: object = {}) => ({ ok: true, data: { choosing: null, party, paused, ...o } }) as const;

    it('More → Phones: who is there; remove one; stop the table, allow it again', async () => {
      const { shell, calls } = fakeShell({ qr: true, answers: { tableGuests: [answer(false) /* the sheet's calls */, answer(false), answer(false, { party: { ...party, phones: party.phones.slice(0, 1) } }), answer(true)], removeGuestPhone: [{ ok: true, data: { removed: true } }], pauseGuestOrders: [{ ok: true, data: { paused: true } }] } });
      await render(shell);
      m.click(inMore('Phones at this table'));
      await flush();
      expect(m.text()).toMatch(/Phones at F4.*3 items chosen, not sent.*Hamza.*page open.*Guest 2.*page closed/);
      m.click(m.container.querySelector('[data-remove="M2"]'));
      await flush();
      expect(calls.find((c) => c.name === 'removeGuestPhone')?.payload).toEqual({ visit_id: 'V9', member_id: 'M2' });
      expect(m.text()).not.toContain('Guest 2');
      m.click(m.container.querySelector('[data-pause="on"]'));
      await flush();
      expect(calls.find((c) => c.name === 'pauseGuestOrders')?.payload).toEqual({ table_id: 'TB4', paused: true });
      expect(m.text()).toMatch(/Phone orders are stopped here.*Allow phone orders at/);
    });

    it('QA P4-7: while it stands open it shows who came and what was sent', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      try {
        const alone = answer(false, { party: { ...party, phones: party.phones.slice(0, 1) } });
        const [came, sent] = [answer(false), answer(false, { party: { ...party, items: 0 } })];
        const f = fakeShell({ qr: true, answers: { tableGuests: [alone, alone, came, came, sent, sent] } }); // the sheet's calls and the panel read side by side
        await render(f.shell);
        m.click(inMore('Phones at this table'));
        await flush();
        expect(m.text()).not.toContain('Guest 2');
        f.shell.live.frame({ type: 'guests', tables: [] } as never);
        await flush();
        expect(m.text()).toMatch(/3 items chosen.*Guest 2/);
        vi.advanceTimersByTime(10_000);
        await flush();
        expect(m.text()).not.toContain('items chosen');
      } finally {
        vi.useRealTimers();
      }
    });

    it('a free table has them on the seat sheet; without QR neither sheet says a word of phones', async () => {
      const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
      const on = fakeShell({ qr: true, maps: [mapOf([free])], answers: { tableGuests: [{ ok: true, data: { choosing: null, party: null, paused: false } }, { ok: true, data: { choosing: null, party: null, paused: false } }, { ok: true, data: { choosing: null, party: null, paused: false } } /* the sheet's calls, its question, the phones */] } });
      await render(on.shell, null);
      m.click(m.container.querySelector('[data-seat-phones]'));
      await flush();
      expect(m.text()).toMatch(/No phone at this table now.*Stop phone orders at F4/);
      m.unmount();
      const off = fakeShell({ maps: [mapOf([free])] });
      await render(off.shell, null);
      expect(m.text()).not.toMatch(/phone/i);
    });
  });

  describe('02q V-4: phones choose at the free table', () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    const choosing = { visit_id: 'V9', phones: 2, name: 'Hamza', items: 3 };
    const show = async () => {
      window.location.hash = '/tables/TB4?floor=FL1';
      const f = fakeShell({ maps: [mapOf([free])], answers: { tableGuests: [{ ok: true, data: { choosing } }], openTable: [{ ok: true, data: { seating_id: 'S9', primary_table_id: 'TB4', opened: true, holder_staff_id: ME } }] } });
      await render(f.shell, null);
      return f;
    };

    it('asks "Same guests?"; nothing opens before the answer', async () => {
      const { calls } = await show();
      expect(m.text()).toContain('2 phones are choosing here (Hamza, items: 3). Same guests?');
      m.click(m.button('6'));
      m.click(m.button('Start order · 6 guests'));
      m.click(m.button('Seat now, order later'));
      await flush();
      expect(m.container.querySelector('[data-seat-answer-first]')?.getAttribute('role')).toBe('alert');
      expect(calls.some((c) => c.name === 'openTable')).toBe(false);
      expect(window.location.hash).toBe('#/tables/TB4?floor=FL1');
    });

    it.each([['Same guests', '#/order/dine_in/TB4?free=1&guests=6&floor=FL1&visit=V9', { table_id: 'TB4', party_size: 6, guest_visit: 'V9' }], ['Other guests', '#/order/dine_in/TB4?free=1&guests=6&floor=FL1', { table_id: 'TB4', party_size: 6 }]])('%s: to the order screen, and to Seat now', async (label, hash, payload) => {
      const { calls } = await show();
      m.click(m.button('6'));
      m.click(m.button(label));
      m.click(m.button('Start order · 6 guests'));
      expect(window.location.hash).toBe(hash);
      m.click(m.button('Seat now, order later'));
      await flush();
      expect(calls.find((c) => c.name === 'openTable')?.payload).toEqual(payload);
    });
  });

  it('[02a v1.1.25 DN-78 · QA17-7] Bilal has the free table\'s order screen open: "Bilal is ordering at F4 · Seat anyway?" — Cancel is the default and goes back; Seat anyway → the seat sheet', async () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null, ordering: { staff_id: 'ST-BILAL', name: 'Bilal', mine: false } });
    window.location.hash = '/tables/TB4?floor=FL1';
    const { shell, calls } = fakeShell({ maps: [mapOf([free])] });
    await render(shell, null);
    expect(m.text()).toContain('Bilal is ordering at F4 · Seat anyway?');
    expect(m.text()).not.toContain('How many guests?');
    expect(document.activeElement?.textContent).toBe('Cancel');
    m.click(m.button('Seat anyway'));
    await flush();
    expect(m.text()).toContain('How many guests?');
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
    m.unmount();
    window.location.hash = '/tables/TB4?floor=FL1';
    await render(fakeShell({ maps: [mapOf([free])] }).shell, null);
    m.click(m.button('Cancel'));
    await flush();
    expect(window.location.hash).toBe('#/tables'); // the sheet's own close (as its X)
  });

  it('[02a v1.1.14 DN-6] "Seat now, order later" → OpenTable { table_id, party_size }, back to the floor', async () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    window.location.hash = '/tables/TB4?floor=FL1';
    const { shell, calls } = fakeShell({ maps: [mapOf([free])], answers: { openTable: [{ ok: true, data: { seating_id: 'S9', primary_table_id: 'TB4', opened: true, holder_staff_id: ME } }] } });
    await render(shell, null);
    m.click(m.button('4'));
    m.click(m.button('Seat now, order later'));
    await flush();
    expect(calls.filter((c) => c.name === 'openTable').map((c) => c.payload)).toEqual([{ table_id: 'TB4', party_size: 4 }]);
    // ⚠️ 02a v1.1.22 DN-71 (QA16-14): nobody is ordering — the lock OpenTable took is given back ("Owais ordering" never shows)
    expect(calls.filter((c) => c.name === 'releaseTableLock').map((c) => c.payload)).toEqual([{ table_id: 'TB4', seating_id: 'S9' }]);
    expect(window.location.hash).toBe('#/tables?floor=FL1');
  });

  it('[02a v1.1.14 DN-6] a party bigger than the seats is a warning on the sheet only, with a free table of the floor that fits; Start order still works', async () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    const big = tile({ table_id: 'TB7', name: 'F7', seats: 10, state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F7'], party_size: null });
    const { shell, calls } = fakeShell({ maps: [mapOf([free, big])] });
    await render(shell, null);
    m.click(m.button('9'));
    expect(m.text()).toContain('9 guests · 6 seats · Use F7 instead');
    expect(m.button('Start order · 9 guests').hasAttribute('disabled')).toBe(false);
    m.click(m.button('Use F7 instead'));
    await flush();
    expect(window.location.hash).toMatch(/^#\/tables\/TB7/);
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
  });

  it('[02a §8 Table sheet] the sheet acts on the seating it shows: a table freed since the tap shows the seat sheet, never the old seating (review #161)', async () => {
    const free = tile({ state: 'FREE', seating_id: null, holder: null, live_order_count: 0, opened_at: null, joined_table_names: ['F4'], party_size: null });
    const { shell, calls } = fakeShell({ maps: [mapOf([free])] });
    await render(shell, 'S1'); // the tap carried the old seating
    expect(toast(shell)).toBe('This table changed — refreshed');
    expect(m.text()).toContain('Seat at F4');
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
  });

  it('[02a §8 Table sheet] Take over sends the seating the dialog showed; a later change answers 409 → toast + refresh (review #161)', async () => {
    const theirs = tile({ holder: { staff_id: 'ST-BIL', name: 'Bilal' }, assignee: { staff_id: ME, name: 'Ali' }, joined_table_names: ['F4'] });
    const { shell, calls } = fakeShell({
      maps: [mapOf([theirs])],
      answers: { takeOverTable: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_SEATING_CHANGED', details: { table_id: 'TB4', seating_id: 'S2' } } }] },
    });
    await render(shell);
    m.click(m.button('Take over from Bilal'));
    // the table is cleaned and reopened by someone else while the dialog is open
    act(() => shell.live.frame({ type: 'catch_up', as_of_seq: 50, state: { tables: mapOf([{ ...theirs, seating_id: 'S2', holder: { staff_id: 'ST-SAR', name: 'Sara' } }], 50) } }));
    m.click(m.button('Take over', m.container.querySelector('.dlg')!));
    await flush();
    expect(calls.find((c) => c.name === 'takeOverTable')?.payload).toEqual({ table_id: 'TB4', seating_id: 'S1' });
    expect(toast(shell)).toBe('This table changed — refreshed');
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
  });

  it('[02a §8 Table sheet] Take over done but OpenTable fails → the sheet reads the map again (review #161)', async () => {
    const theirs = tile({ holder: { staff_id: 'ST-BIL', name: 'Bilal' }, assignee: { staff_id: ME, name: 'Ali' }, joined_table_names: ['F4'] });
    const { shell, calls } = fakeShell({ maps: [mapOf([theirs])], answers: { takeOverTable: [{ ok: true, data: { changed: true } }] } });
    await render(shell);
    const before = calls.filter((c) => c.name === 'tableMap').length;
    m.click(m.button('Take over from Bilal'));
    m.click(m.button('Take over', m.container.querySelector('.dlg')!));
    await flush();
    expect(calls.some((c) => c.name === 'openTable')).toBe(true); // network: Needs the hub
    expect(toast(shell)).toBe('Needs the hub');
    expect(calls.filter((c) => c.name === 'tableMap').length).toBeGreaterThan(before);
  });

  it("[02q §3.5 H-2] nobody's table: the title says so, I'll take it sends ClaimTable and reads the map again", async () => {
    const nobody = tile({ holder: { staff_id: 'unclaimed', name: null }, joined_table_names: ['F4'] });
    const { shell, calls } = fakeShell({ maps: [mapOf([nobody])], answers: { claimTable: [{ ok: true, data: { holder_staff_id: ME } }] } });
    await render(shell);
    expect(m.text()).toContain("Nobody's table");
    const before = calls.filter((c) => c.name === 'tableMap').length;
    m.click(m.button("I'll take it"));
    await flush();
    expect(calls.find((c) => c.name === 'claimTable')?.payload).toEqual({ table_id: 'TB4', seating_id: 'S1' });
    expect(calls.filter((c) => c.name === 'tableMap').length).toBeGreaterThan(before);
    expect(calls.some((c) => c.name === 'openTable')).toBe(false);
  });

  it('[02q §3.5 H-2] somebody was faster: the toast names him', async () => {
    const nobody = tile({ holder: { staff_id: 'unclaimed', name: null }, joined_table_names: ['F4'] });
    const { shell } = fakeShell({
      maps: [mapOf([nobody])],
      answers: { claimTable: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_ALREADY_CLAIMED', details: { table_id: 'TB4', staff_id: 'ST-BIL', name: 'Bilal' } } }] },
    });
    await render(shell);
    m.click(m.button("I'll take it"));
    await flush();
    expect(toast(shell)).toBe('Bilal has taken F4');
  });

  it('[02a §8 Open] two quick taps send one OpenTable (review #161)', async () => {
    let release: (v: unknown) => void = () => {};
    const { shell, calls } = fakeShell({});
    const slow = new Promise((r) => (release = r));
    const orig = shell.tables;
    shell.tables = new Proxy(orig, { get: (t, name: keyof TablesApi) => (name === 'openTable' ? async (p: unknown) => (calls.push({ name, payload: p }), slow) : t[name]) });
    await render(shell);
    const b = slotBtn('add');
    act(() => {
      b.click();
      b.click();
    });
    expect(calls.filter((c) => c.name === 'openTable')).toHaveLength(1);
    release({ ok: false, error: { kind: 'network' } });
    await flush();
  });

  it('[02a Q-15] 403 PERMISSION_DENIED outside_scope → "This table is outside your floors"', async () => {
    const { shell } = fakeShell({
      answers: { openTable: [{ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: { reason: 'outside_scope', table_ids: ['TB4'] } } }] },
    });
    await render(shell);
    m.click(slotBtn('add'));
    await flush();
    expect(toast(shell)).toBe('This table is outside your floors');
    expect(window.location.hash).toBe('#/tables/TB4?seating_id=S1');
  });

  it('[02a §8 Table sheet] 409 TABLE_SEATING_CHANGED → "This table changed — refreshed" + one map read', async () => {
    const { shell, calls } = fakeShell({
      answers: { openTable: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_SEATING_CHANGED', details: { table_id: 'TB4', seating_id: 'S2' } } }] },
    });
    await render(shell);
    const before = calls.filter((c) => c.name === 'tableMap').length;
    m.click(slotBtn('add'));
    await flush();
    expect(toast(shell)).toBe('This table changed — refreshed');
    expect(calls.filter((c) => c.name === 'tableMap').length).toBe(before + 1);
  });

  it('[02a §8 Table sheet] Take over → TakeOverTable then OpenTable; 403 not_assigned → toast', async () => {
    const theirs = tile({ holder: { staff_id: 'ST-BIL', name: 'Bilal' }, assignee: { staff_id: ME, name: 'Ali' }, joined_table_names: ['F4'] });
    const ok = fakeShell({
      maps: [mapOf([theirs])],
      answers: {
        takeOverTable: [{ ok: true, data: { changed: true } }],
        openTable: [{ ok: true, data: { seating_id: 'S1', primary_table_id: 'TB4', opened: true, holder_staff_id: ME } }],
      },
    });
    await render(ok.shell);
    m.click(m.button('Take over from Bilal'));
    expect(m.text()).toContain('Take over F4 from Bilal?');
    m.click(m.button('Take over', m.container.querySelector('.dlg')!));
    await flush();
    expect(ok.calls.filter((c) => c.name !== 'tableMap')).toEqual([
      { name: 'takeOverTable', payload: { table_id: 'TB4', seating_id: 'S1' } },
      { name: 'openTable', payload: { table_id: 'TB4', seating_id: 'S1' } },
    ]);
    expect(window.location.hash).toBe('#/order/dine_in/S1?table=TB4'); // ⚠️ 02b v1.0.45 DN-B42: the route carries the table
    m.unmount();

    window.location.hash = '/tables/TB4?seating_id=S1';
    const denied = fakeShell({
      maps: [mapOf([theirs])],
      answers: { takeOverTable: [{ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: { reason: 'not_assigned', assigned_staff_id: 'ST-SAR' } } }] },
    });
    await render(denied.shell);
    m.click(m.button('Take over from Bilal'));
    m.click(m.button('Take over', m.container.querySelector('.dlg')!));
    await flush();
    expect(toast(denied.shell)).toBe('This table is not assigned to you');
    expect(denied.calls.some((c) => c.name === 'openTable')).toBe(false);
    expect(m.container.querySelector('.dlg')).toBeNull();
  });

  it('[02a §8 Offline] offline: Take over, Force release disabled "Needs the hub"; Add on my own table stays live (v1.1.16 DN-29)', async () => {
    const theirs = tile({ holder: { staff_id: 'ST-BIL', name: 'Bilal' }, assignee: { staff_id: ME, name: 'Ali' }, lock: { staff_id: 'ST-BIL', name: 'Bilal', mine: false } });
    const { shell, calls } = fakeShell({ online: false, perms: ['take-order', 'force-release-table-lock'], maps: [mapOf([theirs])] });
    await render(shell);
    // ⚠️ 02a v1.1.16 DN-29: the U3 sheet's offline box (SheetOffline) replaces the v1.1.14 line
    expect(m.container.querySelector('[data-offline-box] b')?.textContent).toMatch(/^Hub offline · this is F4 \+ F5 as of \d+:\d\d [AP]M$/);
    const takeOver = m.button('Take over from Bilal');
    expect(takeOver.getAttribute('aria-disabled')).toBe('true');
    m.click(takeOver);
    expect(toast(shell)).toBe('Needs the hub');
    const release = inMore('Release Bilal’s lock');
    expect(release.getAttribute('aria-disabled')).toBe('true');
    shell.toasts.clear();
    m.click(release);
    expect(toast(shell)).toBe('Needs the hub');
    expect(m.container.querySelector('.dlg')).toBeNull();
    m.unmount();

    const mine = fakeShell({ online: false });
    await render(mine.shell);
    // ⚠️ 02a v1.1.16 DN-29 (v1.1.14 DN-14): Add on my own seated table stays live offline — the order screen opens
    // (its Send queues the round); nothing is sent to the hub from the sheet
    expect(slotBtn('add').getAttribute('aria-disabled')).not.toBe('true');
    m.click(slotBtn('add'));
    expect(toast(mine.shell)).not.toBe('Needs the hub');
    expect(window.location.hash).toBe('#/order/dine_in/S1?table=TB4'); // ⚠️ 02b v1.0.45 DN-B42: the route carries the table
    expect(calls.concat(mine.calls).some((c) => c.name !== 'tableMap')).toBe(false);
  });

  it('[02a §8 Table sheet] the orders part mounts OrdersPart with seating_id, table_ids, holder, mine', async () => {
    const { shell } = fakeShell({});
    await render(shell);
    expect(parts.at(-1)).toEqual({ seating_id: 'S1', table_ids: ['TB4', 'TB5'], primary_table_id: 'TB4', holder_staff_id: ME, mine: true, onRounds: expect.any(Function), onOrders: expect.any(Function), u3: true, serveOpen: false, onServeClose: expect.any(Function) }); // ⚠️ 02a v1.1.33 DN-102: the Serve slot's Mark served
    m.unmount();
    parts.length = 0;
    const theirs = fakeShell({ maps: [mapOf([tile({ holder: { staff_id: 'ST-BIL', name: 'Bilal' }, joined_table_names: ['F4'] })])] });
    await render(theirs.shell);
    expect(parts.at(-1)).toMatchObject({ table_ids: ['TB4'], holder_staff_id: 'ST-BIL', mine: false });
    m.unmount();
    parts.length = 0;
    const free = fakeShell({ maps: [mapOf([tile({ state: 'FREE', seating_id: null, holder: null })])] });
    await render(free.shell, null);
    expect(parts).toEqual([]);
  });

  it('[02a §8 Table sheet] a shown button that cannot act now tells why on tap; Close goes back to the map', async () => {
    const { shell, calls } = fakeShell({ maps: [mapOf([tile({ state: 'SEATED', live_order_count: 0, joined_table_names: ['F4'] })])] });
    await render(shell);
    m.click(slotBtn('bill'));
    expect(toast(shell)).toBe('No orders on this table yet');
    expect(calls.some((c) => c.name !== 'tableMap')).toBe(false);
    m.click(m.button('Close'));
    expect(window.location.hash).toBe('#/tables');
  });

  it('[02a v1.1.16 DN-23 #124] More opens its own sheet: "More for F4 + F5", the seating line, the rows in order; Move "split it first"; Let go of the table sends ReleaseTableLock; close returns to the sheet', async () => {
    const { shell, calls } = fakeShell({
      maps: [mapOf([tile({ lock: { staff_id: ME, name: 'Ali', mine: true } }), tile({ table_id: 'TB5', name: 'F5' })])],
      answers: { releaseTableLock: [{ ok: true, data: { released: true } }] },
    });
    await render(shell);
    m.click(slotBtn('more'));
    const sheet = moreSheet()!;
    expect(m.container.querySelector('[data-sheet-foot]')).toBeNull(); // in place of the table sheet
    expect(sheet.querySelector('.dn-sh__t b')?.textContent).toBe('More for F4 + F5');
    expect(sheet.querySelector('.dn-sh__t small')?.textContent).toBe('9 guests · seated 32 min · 3 orders');
    expect([...sheet.querySelectorAll('.tk-mi b')].map((b) => b.textContent)).toEqual([
      'Move to another table',
      'Join a table',
      'Split the party',
      'Give the table to…',
      'Call a helper',
      'Let go of the table',
    ]);
    const move = m.button('Move to another table', sheet);
    expect(move.getAttribute('aria-disabled')).toBe('true');
    expect(move.querySelector('small')?.textContent).toBe('split it first');
    m.click(move);
    expect(toast(shell)).toBe('split it first');
    expect(m.container.querySelector('.dlg')).toBeNull(); // nothing moves under a finger
    m.click(m.button('Close', sheet));
    expect(moreSheet()).toBeNull();
    expect(m.container.querySelector('[data-sheet-foot]')).not.toBeNull();
    m.click(inMore('Let go of the table'));
    await flush();
    expect(calls.find((c) => c.name === 'releaseTableLock')?.payload).toEqual({ table_id: 'TB4', seating_id: 'S1' });
  });

  it('[02a §8 Table map] a table frame re-reads the map once (debounced); TableLockTouched does not', async () => {
    vi.useFakeTimers();
    try {
      const { shell, calls } = fakeShell({});
      await render(shell);
      const reads = () => calls.filter((c) => c.name === 'tableMap').length;
      const before = reads();
      const ev = (seq: number, event_type: string) => ({ type: 'event' as const, seq, event: { event_id: `E${seq}`, event_type, schema_version: 1, payload: {} } });
      shell.live.frame(ev(10, 'TableLockTouched'));
      await vi.advanceTimersByTimeAsync(300);
      expect(reads()).toBe(before);
      shell.live.frame(ev(11, 'TableLocked'));
      shell.live.frame(ev(12, 'OrderPlaced'));
      await vi.advanceTimersByTimeAsync(300);
      expect(reads()).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  // 02a v1.1.9 §8 (05 row T-3 (6), H2-7): SeatingReopened joins the table frames; 02b v1.0.16 (05 rows Q-2, Q-4, G-26):
  // OrdersUnbilled and LineCompRemoved join the order frames, as in the map and table-view lists.
  // 05 row T-3 (7) (H7-3): BillClosedEmpty is a table frame of the hub list too (integrator plan fix, reading 1).
  it.each([
    ['05 row T-3 (6)', 'SeatingReopened'],
    ['05 row T-3 (7)', 'BillClosedEmpty'],
    ['05 row Q-2; G-26', 'OrdersUnbilled'],
    ['05 row Q-4; G-26', 'LineCompRemoved'],
    ['03b v1.0.55 KR4-2', 'FireDispatched'],
    ['03b v1.0.55 KR4-2', 'ItemStarted'],
    ['03b v1.0.55 KR4-2', 'ItemDone'],
    ['03b v1.0.55 KR4-2', 'ItemDoneUndone'],
  ])('[%s] a %s frame re-reads the map once (debounced)', async (_row, event_type) => {
    vi.useFakeTimers();
    try {
      const { shell, calls } = fakeShell({});
      await render(shell);
      const reads = () => calls.filter((c) => c.name === 'tableMap').length;
      const before = reads();
      shell.live.frame({ type: 'event' as const, seq: 20, event: { event_id: 'E20', event_type, schema_version: 1, payload: {} } });
      await vi.advanceTimersByTimeAsync(300);
      expect(reads()).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });
});

// 04 v1.0.5 §8 Cancel table (row S-1, owner Q-VU1-1 (a); §10 #59b): under More for void-item (any grant), while the
// seating has a live round (from the orders part's seating-orders read).
describe('[04 v1.0.5 §8] Cancel table in the More menu', () => {
  const round = { n: 2, order: { order_id: 'O2', order_type: 'dine_in' as const, ident: 'F4 + F5', billed: false, lines: [], seating_id: 'S1', table_id: 'TB4' } };
  const withVoid = (grant: 'allowed' | 'requires_approval') => {
    const { shell } = fakeShell({ perms: ['take-order'] });
    const perms = { 'take-order': allow, 'void-item': grant === 'allowed' ? allow : { grant, approver_role_ids: ['R'], scope: 'branch' as const } };
    return { ...shell, permissions: createPermissions(perms as Record<string, Resolution>), api: { query: vi.fn(async () => ({ ok: true, data: { previews: [] } })) } as never };
  };
  const moreItems = () => [...(moreSheet()?.querySelectorAll('.tk-mi b') ?? [])].map((x) => x.textContent);

  it.each(['allowed', 'requires_approval'] as const)('[04 #59b] void-item %s + a live round: More lists Cancel table, which opens "Cancel the table?"', async (grant) => {
    await render(withVoid(grant));
    act(() => parts.at(-1)!.onRounds!([round]));
    m.click(slotBtn('more'));
    expect(moreItems()).toContain('Cancel this table’s order');
    m.click(m.button('Cancel this table’s order'));
    await flush();
    expect(m.container.querySelector('.dlg--all h2')?.textContent).toBe('Cancel the table?');
  });

  it('[04 §8] the sheet works on the rounds as they were when tapped: a later read with no live round does not close or change it', async () => {
    await render(withVoid('allowed'));
    act(() => parts.at(-1)!.onRounds!([round]));
    m.click(slotBtn('more'));
    m.click(m.button('Cancel this table’s order'));
    await flush();
    act(() => parts.at(-1)!.onRounds!([]));
    await flush();
    expect(m.container.querySelector('.dlg--all .ac__who')?.textContent).toContain('Round 2');
  });

  it('[04 #59b] not for take-order alone, and not on a seating with no live round', async () => {
    const { shell } = fakeShell({ perms: ['take-order'] });
    await render(shell);
    act(() => parts.at(-1)!.onRounds!([round]));
    m.click(slotBtn('more'));
    expect(moreItems()).not.toContain('Cancel this table’s order');
    m.unmount();
    await render(withVoid('allowed'));
    act(() => parts.at(-1)!.onRounds!([]));
    m.click(slotBtn('more'));
    expect(moreItems()).toContain('Move to another table');
    expect(moreItems()).not.toContain('Cancel this table’s order');
  });
});
