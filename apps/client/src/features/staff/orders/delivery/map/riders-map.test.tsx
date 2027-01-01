import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { DeliveryBoard } from '../board/DeliveryBoard';
import type { RiderLive, RiderTripList, TripRow, TripTrail } from './api';
import { OrderRiderLine } from './RiderLine';
import { RidersMap } from './RidersMap';
import { useRiderTripsShown } from './use-riders';

// 12r v0.10 §8.3, 12-Q69: the board's Map (Now | Trips), one trip, the Find line and Manager tools → Rider trips. No map
// file here (404): MP-2, the lists and ages work without it. The map itself is tested in a browser (e2e/12r-map).

const NOW = Date.UTC(2026, 11, 29, 8, 30); // 1:30 PM
const MIN = 60_000;
const owais = { staff_id: 'S_O', name: 'Owais' };
const LIVE: RiderLive = {
  now_ms: NOW,
  restaurant: { lat: 31.36, lng: 74.23 },
  trips: [
    {
      trip_id: 'T1',
      rider: owais,
      dispatched_at: NOW - 28 * MIN,
      point: { lat: 31.37, lng: 74.24, acc: 9, at: NOW - 2 * MIN, mock: false },
      gap: null,
      stop: { from: NOW - 20 * MIN, to: NOW - 2 * MIN, still: true },
      stops: [
        { order_id: 'O10', token_label: 'D10', state: 'delivered', at: NOW - 18 * MIN, point: { lat: 31.371, lng: 74.241 } },
        { order_id: 'O12', token_label: 'D12', state: 'out', at: null, point: null },
      ],
    },
  ],
};
const row = (trip_id: string, o: Partial<TripRow> = {}): TripRow => ({ trip_id, rider: owais, business_date: '2026-12-29', dispatched_at: NOW - 28 * MIN, orders: 2, open: false, tracked: true, gap: null, back_at: NOW, last_outcome_at: NOW, distance_m: 9_400, stops: 1, without_location_ms: 0, ...o });
const TRAIL: TripTrail = {
  trip: { trip_id: 'T1', rider: owais, dispatched_at: NOW - 28 * MIN, back_at: null },
  restaurant: LIVE.restaurant,
  orders: [{ order_id: 'O10', token_label: 'D10', state: 'delivered', came_back_reason: null, at: NOW - 18 * MIN, point: null }],
  segments: [],
  gaps: [],
  stops: [{ from: NOW - 10 * MIN, to: NOW - 2 * MIN, lat: 31.37, lng: 74.24, name: null }],
  distance_m: 0,
  mock_count: 0,
};
const BOARD = {
  deliveries: [{ order_id: 'O12', bill_key: 'delivery:O12', token_label: 'D12', state: 'out', area_name: 'Lake View', customer_name: 'Omar', pay_plan: 'cod', paid: false, cash_due_minor: 1, promised_at: NOW, late: false, ready: { points_ready: 1, points: 1 }, rider: owais, trip_id: 'T1' }],
  riders: [{ staff_id: 'S_A', name: 'Asad', state: 'free', in_since: NOW, out_deliveries: 0, to_hand_in_minor: 0 }],
  paused_areas: [],
};

function harness(o: { app?: boolean; on?: boolean; may?: (p: string) => boolean; live?: () => unknown; pages?: Record<string, { data: RiderTripList; next_cursor: string | null }>; portrait?: boolean } = {}) {
  const live = createLiveBus();
  const reads: string[] = [];
  const snapshot = { delivery: { rider_app_enabled: o.app ?? true, areas: [], ...(o.on === false ? {} : { rider_tracking_enabled: true }) } };
  const shell = {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    meta: { branchName: 'Arif Chatkhara' },
    live,
    api: {
      query: async (path: string) => {
        reads.push(path);
        if (path.startsWith('/queries/rider-live')) return o.live?.() ?? { ok: true, data: LIVE };
        if (path.startsWith('/queries/rider-trail')) return { ok: true, data: TRAIL };
        return { ok: true, data: BOARD };
      },
      page: async (path: string) => {
        reads.push(path);
        return { ok: true, data: (o.pages ?? { '': { data: { today: '2026-12-29', kept: true, trips: [row('T1', { open: true })] }, next_cursor: null } })[path.split('cursor=')[1] ?? ''] };
      },
      command: async () => ({ ok: true, data: {} }),
    },
    config: { subscribe: () => () => {}, snapshot: () => snapshot },
    clock: { nowMs: () => NOW, utcOffsetMs: 5 * 60 * MIN },
    toasts: { show() {}, current: () => null, clear() {}, subscribe: () => () => {}, waitsFor: () => [], left() {} },
    phone: false,
    portrait: o.portrait ?? false,
    permissions: { allowed: o.may ?? (() => true) },
  } as unknown as Shell;
  return { shell, live, reads };
}

let m: Mounted | null = null;
beforeEach(() => vi.stubGlobal('fetch', async () => new Response('', { status: 404 })));
afterEach(() => {
  m?.unmount();
  m = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const q = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const qa = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];
const tap = async (el: HTMLElement | null) => {
  act(() => el!.click());
  await flush();
};
async function render(h: ReturnType<typeof harness>, node: React.ReactNode) {
  m = mount();
  m.render(<ShellContext.Provider value={h.shell}>{node}</ShellContext.Provider>);
  await flush();
}

describe('[12r §8.3] the board as a map', () => {
  it('tracking off and no trail kept: the board is as it was; one question, nothing about where riders are', async () => {
    const h = harness({ on: false, pages: { '': { data: { today: null, kept: false, trips: [] }, next_cursor: null } } });
    await render(h, <DeliveryBoard />);
    expect(q('[data-seg="map"]')).toBeNull();
    expect(h.reads.filter((r) => r.includes('rider'))).toEqual(['/queries/rider-trips']);
  });

  it('[SW-3] the rider app off, a trail still kept: no Map, and nothing is asked', async () => {
    const h = harness({ app: false, on: false, pages: { '': { data: { today: '2026-12-29', kept: true, trips: [row('T1')] }, next_cursor: null } } });
    await render(h, <DeliveryBoard />);
    expect([q('[data-seg="map"]'), h.reads.filter((r) => r.includes('rider'))]).toEqual([null, []]);
  });

  it('[12-Q69] tracking off while a trail is kept: Map shows the trips only, and nothing asks where the riders are', async () => {
    const h = harness({ on: false, pages: { '': { data: { today: '2026-12-29', kept: true, trips: [row('T1')] }, next_cursor: null } } });
    await render(h, <DeliveryBoard />);
    await tap(q('[data-seg="map"]'));
    expect([q('[data-riders-map="trips"]') !== null, q('[data-seg="now"]')]).toEqual([true, null]);
    await tap(q('[data-trip="T1"]'));
    expect(q('[data-trail="T1"]')).not.toBeNull();
    await tap(q('[data-seg="board"]'));
    expect(q('.dl-board')).not.toBeNull();
    expect(h.reads.filter((r) => r.includes('rider-live'))).toEqual([]);
  });

  it('a person who may neither take orders nor send riders has no Map', async () => {
    await render(harness({ may: () => false }), <DeliveryBoard />);
    expect(q('[data-seg="map"]')).toBeNull();
  });

  it('[QA R-45] the map file is there, but this browser cannot draw it: it says so, and not that the map is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('PMTiles', { status: 206 })));
    await render(harness(), <DeliveryBoard />);
    await tap(q('[data-seg="map"]'));
    await vi.waitFor(async () => {
      await flush();
      expect(q('[data-map="none"]')?.textContent).toBe('This device cannot draw the map. The list still shows where the riders are.');
    }, 10_000);
  });

  it('GL-1, MP-2: who is out with the age, done and left, where he stands, who is free; without a map file it says so', async () => {
    const h = harness();
    await render(h, <DeliveryBoard />);
    await tap(q('[data-seg="map"]'));
    const owaisRow = q('[data-list="now"] [data-trip="T1"]')!.textContent!;
    for (const text of ['Owais', '2 min ago', 'D10 delivered 1:12 PM. D12 left', 'Stopped 18 min, since 1:10 PM']) expect(owaisRow).toContain(text);
    expect(q('[data-free="S_A"]')!.textContent).toContain('Free to go');
    expect(q('[data-map="none"]')!.textContent).toContain('No map is installed');
    await tap(q('[data-seg="board"]'));
    expect(q('[data-riders-map]')).toBeNull();
    expect(q('.dl-board')).not.toBeNull();
  });

  it('portrait: Map is one more tab', async () => {
    await render(harness({ portrait: true }), <DeliveryBoard />);
    await tap(qa('.dl-tabs [role="tab"]').at(-1)!);
    expect(q('[data-riders-map="now"]')).not.toBeNull();
  });

  it('[12-Q69] a tap on a rider opens his trip with the time list and the stop; back returns to Now', async () => {
    const h = harness();
    await render(h, <RidersMap at="board" />);
    await tap(q('[data-trip="T1"]'));
    expect(h.reads).toContain('/queries/rider-trail?trip_id=T1');
    expect(q('[data-trail="T1"] h1')!.textContent).toBe('Owais, since 1:02 PM');
    expect(qa('[data-trail] li').map((e) => e.dataset['row'])).toEqual(['start', 'delivered', 'stop']);
    expect(q('[data-trail]')!.textContent).toContain('A stop can be a railway crossing or a slow customer.');
    await tap(q('[data-trips-back]'));
    expect(q('[data-riders-map="now"]')).not.toBeNull();
  });

  it('reads the riders again on rider_moved and every 15 s, not on other frames', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const h = harness();
    await render(h, <RidersMap at="board" />);
    const n = () => h.reads.filter((r) => r === '/queries/rider-live').length;
    expect(n()).toBe(1);
    act(() => h.live.frame({ type: 'bill_hold', bill_id: 'B1' }));
    act(() => h.live.frame({ type: 'rider_moved' }));
    act(() => h.live.frame({ type: 'rider_moved' }));
    await act(async () => void vi.advanceTimersByTime(200));
    expect(n()).toBe(2);
    await act(async () => void vi.advanceTimersByTime(15_000));
    expect(n()).toBe(3);
  });

  it('GL-3: a lost network keeps the last positions with their age; a refusal drops them', async () => {
    const answers: unknown[] = [undefined, { ok: false, error: { kind: 'network' } }, { ok: false, error: { kind: 'api', code: 'PERMISSION_DENIED', details: {} } }];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    await render(harness({ live: () => answers.shift() }), <RidersMap at="board" />);
    await act(async () => void vi.advanceTimersByTime(15_000));
    expect(q('[data-trip="T1"]')!.textContent).toContain('2 min ago');
    await act(async () => void vi.advanceTimersByTime(15_000));
    expect(q('[data-trip="T1"]')).toBeNull();
    expect(q('[role="alert"]')!.textContent).toContain('could not be loaded');
  });
});

describe('[12r GH-1] Rider trips', () => {
  it('the list by rider, more pages, and one trip; the live map is not read here', async () => {
    const h = harness({
      pages: {
        '': { data: { today: '2026-12-29', kept: true, trips: [row('T1', { open: true }), row('T2')] }, next_cursor: 'c2' },
        c2: { data: { today: '2026-12-29', kept: true, trips: [row('T2'), row('T3', { rider: { staff_id: 'S_N', name: 'Naveed' }, business_date: '2026-12-28' })] }, next_cursor: null },
      },
    });
    await render(h, <RidersMap at="manager" />);
    expect(q('[data-map]')).toBeNull(); // the list alone
    await tap(q('[data-more]'));
    expect(qa('[data-list="trips"] [data-trip]').map((e) => e.dataset['trip'])).toEqual(['T1', 'T2', 'T3']);
    expect(q('[data-more]')).toBeNull();
    expect(q('[data-trip="T3"]')!.textContent).toContain('Naveed, 28 Dec');
    await tap(q('[data-seg="S_N"]'));
    expect(qa('[data-list="trips"] [data-trip]').map((e) => e.dataset['trip'])).toEqual(['T3']);
    await tap(q('[data-seg=""]'));
    await tap(q('[data-trip="T1"]'));
    expect(q('[data-trail="T1"]')).not.toBeNull();
    expect(q('[data-map]')).not.toBeNull();
    expect(h.reads).not.toContain('/queries/rider-live');
  });
});

describe('[12r §8.3] Rider trips in Manager tools', () => {
  const Tile = ({ may }: { may: boolean }) => <i data-tile={String(useRiderTripsShown(may))} />;
  const none = { '': { data: { today: null, kept: false, trips: [] }, next_cursor: null } };
  it('stands while riders are tracked, and after that while a trail is still kept', async () => {
    const shown = async (h: ReturnType<typeof harness>, may = true) => {
      m?.unmount();
      await render(h, <Tile may={may} />);
      return [q('[data-tile]')!.dataset['tile'], h.reads.length];
    };
    expect(await shown(harness({ pages: none }))).toEqual(['true', 0]);
    expect(await shown(harness({ on: false }))).toEqual(['true', 1]);
    expect(await shown(harness({ on: false, pages: none }))).toEqual(['false', 1]);
    expect(await shown(harness(), false)).toEqual(['false', 0]);
  });
});

describe('[12r GL-2] the line that answers a call', () => {
  it('in Find, under the delivery that is out; Show on map opens the map with him', async () => {
    await render(harness(), <DeliveryBoard />);
    const input = q('.dl-find input') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'omar');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    const text = q('[data-rider-line="T1"]')!.textContent!;
    for (const x of ['Owais, 2 min ago', 'D10 delivered 1:12 PM. D12 is next', 'Stopped 18 min']) expect(text).toContain(x);
    await tap(q('[data-show-map]'));
    expect(q('[data-list="now"] .is-sel')!.dataset['trip']).toBe('T1');
  });

  it('on the delivery; not once its order is done, and nothing is read with tracking off', async () => {
    await render(harness(), <><OrderRiderLine order_id="O12" /><OrderRiderLine order_id="O10" /></>);
    expect(qa('[data-rider-line]')).toHaveLength(1);
    expect(q('[data-show-map]')).toBeNull();
    m!.unmount();
    const off = harness({ on: false });
    await render(off, <OrderRiderLine order_id="O12" />);
    expect(off.reads).toEqual([]);
  });
});
