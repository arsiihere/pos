import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { StrictMode, act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../../i18n';
import { flush, mount } from '../../../../../test/dom';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus, type LiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import type { LockBannerProps, LockBannerState, MapTile, SeatingRef, TableMapBody } from '../../tables/contracts';
import type { Draft, DraftStore, EtaDraft, EtaPreviewBody } from '../contracts';
import { createMemoryDraftStore } from '../drafts/memory-drafts';
import { DraftStoreContext, OrderScreen } from './OrderScreen';
import { anyBusy } from '../../../../app/new-version';

// 02a's lock hook and banner and the offline bar are other lanes' (23a, 23c): the screen is tested against fakes of
// their W0.4 / W0.6 contracts (integrator ruling: 26b stacks before 23a merges).
const lockFake = vi.hoisted(() => ({ refs: [] as Array<SeatingRef | null>, banner: null as LockBannerState | null, canSend: true }));
vi.mock('../../tables/lock/useTableLock', () => ({
  useTableLock: (ref: SeatingRef | null) => {
    lockFake.refs.push(ref);
    return { banner: lockFake.banner, canSend: lockFake.canSend, release: async () => {} };
  },
}));
vi.mock('../../tables/lock/LockBanner', () => ({
  LockBanner: ({ state }: LockBannerProps) => (state === null ? null : <div data-fake="lock-banner">{state.kind}</div>),
}));
vi.mock('../../tables/offline/OfflineBar', () => ({
  OfflineBar: ({ variant }: { variant: string }) => <div data-fake="offline-bar">Reconnecting… 2 orders waiting to send ({variant})</div>,
}));

const HOUR = 3_600_000;
const T = Date.UTC(2025, 9, 20, 15);

// C1 "Karahi": I1 Half / I3 Full (variants, K1 stock), I2 Mutton; C2 "Sides": I4 Raita (zone item), I5 Naan (stock).
function cfg(): BranchConfig {
  const base = aBranchConfig();
  const plain = (id: string, name: string, category_id: string, o: Record<string, unknown> = {}) => ({ ...base.items.find((i) => i.item_id === 'I2')!, item_id: id, name, category_id, ...o });
  return {
    ...base,
    categories: [...base.categories, { category_id: 'C2', name: 'Sides', sort_order: 2, availability_windows: [] }],
        // Raita is also counted in the kitchen pot K1 (sold_out): a refill moves it to the zone counter
    items: [
      ...base.items,
      plain('I4', 'Raita', 'C2', { price_minor: 8_000, out_of_stock_behaviour: 'sold_out', stock_time_ms: 60_000, stock_draws: [{ stock_item_id: 'K1', quantity_per_sale_unit: 1 }] }),
      plain('I5', 'Naan', 'C2', { price_minor: 4_000 }),
    ],
  };
}

const MAP: TableMapBody = {
  as_of_seq: 1,
  floors: [
    {
      floor_id: 'F1',
      name: 'Ground',
      archived: false,
      zones: [
        {
          zone_id: 'Z1',
          name: 'Family hall',
          tables: [
            {
              table_id: 'TB4',
              name: 'F4',
              seats: 4,
              archived: false,
              state: 'ORDERED',
              seating_id: 'SE1',
              party_size: 4,
              primary_table_id: null,
              joined_table_names: [],
              holder: null,
              assignee: null,
              lock: null,
              opened_at: T - HOUR,
              bill_requested_at: null,
              live_order_count: 1,
            },
          ],
        },
      ],
    },
  ],
};

interface RenderOptions {
  order_type?: 'dine_in' | 'takeaway';
  id?: string;
  online?: boolean;
  phone?: boolean;
  drafts?: Draft[];
  /** a draft store of the test's own (failing reads) */
  store?: DraftStore;
  map?: TableMapBody;
  /** React StrictMode (dev builds mount effects twice) */
  strict?: boolean;
  /** ⚠️ 02b v1.0.45 DN-B42: the route's `?table=` */
  table?: string;
  /** ⚠️ 02b v1.0.51 DN-B58 (QA16-7): the hub cannot be reached — every read fails (network) */
  down?: boolean;
}

interface Harness {
  live: LiveBus;
  previews: EtaDraft[];
  toasts: string[];
  reply: { current: (d: EtaDraft) => EtaPreviewBody | null };
  /** ⚠️ 02b v1.0.45 DN-B42: what the screen put in the shell's context slot (last = now) */
  slots: unknown[];
  /** OpenTable payloads sent */
  opened: unknown[];
  /** a BranchConfigApplied: the shell's config read answers with a new snapshot */
  setConfig(c: BranchConfig): void;
  render(o?: RenderOptions): ReturnType<typeof mount> & { again(o?: Partial<RenderOptions>): void };
}

function harness(): Harness {
  const live = createLiveBus();
  let config = cfg();
  const configListeners = new Set<() => void>();
  const previews: EtaDraft[] = [];
  const toasts: string[] = [];
  const reply: Harness['reply'] = { current: () => null };
  const slots: unknown[] = [];
  const opened: unknown[] = [];
  return {
    live,
    previews,
    toasts,
    reply,
    slots,
    opened,
    setConfig(c) {
      config = c;
      act(() => {
        for (const l of [...configListeners]) l();
      });
    },
    render(first = {}) {
      const drafts = first.store ?? createMemoryDraftStore();
      for (const d of first.drafts ?? []) void drafts.put(d);
      // the shell object (and its `me`) is new on every StaffApp render, as StaffApp builds it
      const shellOf = (o: RenderOptions) =>
        ({
          device: { token: 'tok', id: 'DV1', type: o.phone === true ? 'phone' : 'tablet' },
          live,
          config: {
            config: () => null,
            snapshot: () => config,
            refresh: async () => {},
            subscribe: (l: () => void) => {
              configListeners.add(l);
              return () => void configListeners.delete(l);
            },
            dispose: () => {},
          },
          orders: {
            etaPreview: async (d: EtaDraft) => {
              previews.push(d);
              const body = reply.current(d);
              return body === null ? { ok: false, error: { kind: 'network' } } : { ok: true, data: body };
            },
            seatingOrders: async () => (o.down === true ? { ok: false, error: { kind: 'network' } } : { ok: true, data: { orders: [{}], total_minor: 0 } }),
          },
          tables: {
            tableMap: async () => (o.down === true ? { ok: false, error: { kind: 'network' } } : { ok: true, data: o.map ?? MAP }),
            openTable: async (p: { table_id: string; seating_id?: string }) => (opened.push(p), { ok: true, data: { seating_id: p.seating_id ?? 'NEW' } }),
          },
          contextSlot: { set: (v: unknown) => void slots.push(v) },
          toasts: { show: (x: { text: string }) => toasts.push(x.text) },
          // 02b-TK C3-1: the takeaway cart reads take-payment (none here: the one Send to kitchen)
          permissions: createPermissions(null),
          clock: { nowMs: () => T, utcOffsetMs: 5 * HOUR },
          me: { staff_id: 'ST1', name: 'Ali' },
          online: o.online ?? true,
          phone: o.phone === true,
          portrait: false,
        }) as unknown as Shell;
      const m = mount();
      const draw = (o: RenderOptions) => {
        const tree = (
          <ShellContext.Provider value={shellOf(o)}>
            <DraftStoreContext.Provider value={drafts}>
              <OrderScreen order_type={o.order_type ?? 'dine_in'} id={o.id ?? 'SE1'} {...(o.table === undefined ? {} : { table: o.table })} />
            </DraftStoreContext.Provider>
          </ShellContext.Provider>
        );
        m.render(o.strict === true ? <StrictMode>{tree}</StrictMode> : tree);
      };
      draw(first);
      return Object.assign(m, { again: (o: Partial<RenderOptions> = {}) => draw({ ...first, ...o }) });
    },
  };
}

const tile = (m: ReturnType<typeof mount>, name: string) => m.container.querySelector<HTMLElement>(`.mi[aria-label="${name}"]`)!;
const pick = (m: ReturnType<typeof mount>, category: string) => m.click(m.button(category, m.container.querySelector('.cats, .pills')!));
const tick = async (ms = 300) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
};

describe('[02b §8 Ordering screen] order screen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    lockFake.refs = [];
    lockFake.banner = null;
    lockFake.canSend = true;
  });
  afterEach(() => {
    vi.useRealTimers();
    setLanguage('en');
    document.body.innerHTML = '';
  });

  it('[03a To 02 #9, 02b-tk C3-3] every tile shows its wait (an estimate) for its order type — takeaway "17 min" (L-CLIENT-6a, frame HomeKiosk), dine-in "about N min"; amber at 20 min; Now for a ready item', async () => {
    const h = harness();
    const base = cfg();
    h.setConfig({ ...base, items: base.items.map((i) => (i.item_id === 'I5' ? { ...i, cook_time_ms: 10 * 60_000 } : i.item_id === 'I4' ? { ...i, is_ready_item: true } : i)) });
    h.live.frame({ type: 'catch_up', as_of_seq: 1, state: { stations_live: { stations: [{ station_id: 'S1', wait_ms: 4 * 60_000 }] } } });
    const chip = (m: ReturnType<typeof mount>, name: string) => tile(m, name).querySelector('.tag')!;
    // takeaway: wait 4 + Naan's cook 10 + takeaway padding 3 = 17; Mutton Karahi 4 + 20 + 3 = 27 (amber)
    const m = h.render({ order_type: 'takeaway', id: 'D1' });
    await flush();
    pick(m, 'Sides');
    expect(chip(m, 'Naan').textContent).toBe('17 min');
    expect(chip(m, 'Naan').classList.contains('c-warn')).toBe(false);
    expect(chip(m, 'Naan').getAttribute('title')).toBe('Estimate — the cart shows the promised time');
    expect(chip(m, 'Raita').textContent).toBe('Now');
    expect(chip(m, 'Raita').classList.contains('c-ok')).toBe(true);
    pick(m, 'Karahi');
    expect(chip(m, 'Mutton Karahi').textContent).toBe('27 min');
    expect(chip(m, 'Mutton Karahi').classList.contains('c-warn')).toBe(true);
    m.unmount();
    // dine-in: no padding
    const d = h.render();
    await flush();
    pick(d, 'Sides');
    expect(chip(d, 'Naan').textContent).toBe('about 14 min');
    d.unmount();
  });

  it('[02b §8 Zone items] zone tile "Raita · 6 here"; a tap adds or increments one from_zone line', async () => {
    const h = harness();
    h.live.frame({ type: 'catch_up', as_of_seq: 1, state: { orders: { orders: [], zone_stock: [{ zone_id: 'Z1', name: 'Family hall counter', items: [{ item_id: 'I4', name: 'Raita', on_hand: 6, threshold: 2 }] }] } } });
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    expect(tile(m, 'Raita').textContent).toContain('Family hall counter');
    expect(tile(m, 'Raita').textContent).toContain('6 here');
    m.click(tile(m, 'Raita'));
    m.click(tile(m, 'Raita'));
    await tick();
    expect(h.previews.at(-1)!.lines).toEqual([{ key: expect.any(String), item_id: 'I4', quantity: 2, from_zone: true }]);
    expect(h.previews.at(-1)).toMatchObject({ order_type: 'dine_in', table_id: 'TB4', seating_id: 'SE1' });
    expect(m.container.querySelector('.qty')?.textContent).toBe('2');
    m.unmount();
  });

  it('[02b §8 Ordering screen] a line problem marks the line; Send says "Fix n item first"', async () => {
    const h = harness();
    // Naan's station is paused; Raita is fine
    h.reply.current = (d) => ({
      as_of_seq: 2,
      groups: d.lines.filter((l) => l.item_id === 'I4').map((l) => ({ promise_ms: T + 20 * 60_000, keys: [l.key] })),
      lines: d.lines.map((l) =>
        l.item_id === 'I5'
          ? { key: l.key, eta_ms: null, from_stock: false, zone_served: false, refused: { code: 'STATION_PAUSED', details: { station_id: 'S1' } } }
          : { key: l.key, eta_ms: T + 18 * 60_000, from_stock: false, zone_served: false },
      ),
    });
    const m = h.render({ order_type: 'takeaway', id: 'D1' });
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    m.click(tile(m, 'Raita'));
    await tick();
    const lines = [...m.container.querySelectorAll('.ln')];
    expect(lines.filter((l) => l.classList.contains('prob')).map((l) => l.textContent)).toEqual([expect.stringContaining('Kitchen station paused')]);
    expect(m.text()).toContain("1 item can't be sent — fix it first");
    const send = m.button('Fix 1 item first');
    expect(send.hasAttribute('disabled')).toBe(true);
    // Remove from the problem row clears it
    m.click(lines.find((l) => l.classList.contains('prob'))!.querySelector('[aria-label="Remove"]'));
    await tick();
    expect(m.button('Send to kitchen').hasAttribute('disabled')).toBe(false);
    m.unmount();
  });

  it('[02b §8 Ordering screen] preview failed / offline → "—", "Times show when the hub is back"; Send stays on (queues)', async () => {
    const h = harness();
    const m = h.render({ order_type: 'takeaway', id: 'D1', online: false });
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await tick();
    expect(h.previews).toHaveLength(0);
    expect(m.container.querySelector('.ln .eta.none')?.textContent).toBe('—');
    expect(m.text()).toContain('Times show when the hub is back'); // L-CLIENT-6a item 11 (frame HomeOffline): offline says why
    expect(m.button('Send to kitchen').hasAttribute('disabled')).toBe(false);
    m.unmount();
  });

  it('[02b §8 Queue] offline: OrderScreen mounts OfflineBar "Reconnecting… n orders waiting to send"', async () => {
    const h = harness();
    const m = h.render({ online: false });
    await flush();
    expect(m.container.querySelector('[data-fake="offline-bar"]')?.textContent).toContain('(order)');
    m.unmount();
    const online = harness().render();
    await flush();
    expect(online.container.querySelector('[data-fake="offline-bar"]')).toBeNull();
    online.unmount();
  });

  it('[02b QA19-5] "Your table was released · kept as a draft" never shows with nothing in the cart to keep', async () => {
    const h = harness();
    lockFake.banner = { kind: 'released_by', table: 'F4', by_name: null, reason: null } as LockBannerState;
    const m = h.render();
    await flush();
    expect(m.container.querySelector('[data-fake="lock-banner"]')).toBeNull();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await tick();
    expect(m.container.querySelector('[data-fake="lock-banner"]')?.textContent).toBe('released_by');
    m.unmount();
    lockFake.banner = null;
  });

  it('[02b §8 Ordering screen] dine-in mounts useTableLock + LockBanner for the seating; Send follows canSend', async () => {
    const h = harness();
    lockFake.canSend = false;
    lockFake.banner = { kind: 'other_device', table: 'F4' };
    const m = h.render();
    await flush();
    expect(lockFake.refs.at(-1)).toEqual({ table_id: 'TB4', seating_id: 'SE1' });
    expect(m.container.querySelector('[data-fake="lock-banner"]')?.textContent).toBe('other_device');
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await tick();
    expect(m.button('Send to F4').hasAttribute('disabled')).toBe(true);
    m.unmount();
    // a takeaway order has no table lock
    lockFake.refs = [];
    const t2 = harness().render({ order_type: 'takeaway', id: 'D2' });
    await flush();
    expect(lockFake.refs.every((r) => r === null)).toBe(true);
    t2.unmount();
  });

  it('[02b #35] after sign-in the draft comes back ("Your unsent order is back")', async () => {
    const h = harness();
    const draft: Draft = {
      draft_id: 'DR1',
      device_id: 'DV1',
      staff_id: 'ST1',
      order_type: 'dine_in',
      table_id: 'TB4',
      seating_id: 'SE1',
      cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 6, options: [] }] },
      updated_at: T + 9 * 60_000, // 8:09 PM hub time
      held: false,
    };
    const someoneElse = { ...draft, draft_id: 'DR2', staff_id: 'ST2', cart: { lines: [{ key: 'L9', item_id: 'I4', quantity: 1, options: [] }] } };
    const m = h.render({ drafts: [draft, someoneElse] });
    await flush();
    expect(m.text()).toContain('Your unsent order is back');
    expect(m.text()).toContain('Kept on this screen since 8:09 PM');
    expect(m.container.querySelector('.ln')?.textContent).toContain('Naan');
    expect(m.container.querySelectorAll('.ln')).toHaveLength(1);
    expect(m.text()).toContain('Rs 240');
    m.click(m.button('OK'));
    expect(m.text()).not.toContain('Your unsent order is back');
    m.unmount();
  });

  // ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; R3-22 attempt 2): the cart with lines is the busy mark the new-version watch
  // reads (no self-reload while it is set) — a tapped line, a draft that comes back; the screen leaving (a sign-out shows
  // the sign-in screen) clears it, the draft itself stays on the device
  it('[12 v1.6 D-18] a cart with lines marks the page busy (no self-reload): a tapped line, a draft that comes back; leaving the screen clears it', async () => {
    const h = harness();
    expect(anyBusy()).toBe(false);
    const m = h.render({ order_type: 'takeaway', id: 'D1' });
    await flush();
    expect(anyBusy()).toBe(false);
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await flush();
    expect(anyBusy()).toBe(true);
    m.unmount();
    expect(anyBusy()).toBe(false);
    const draft: Draft = {
      draft_id: 'DR1',
      device_id: 'DV1',
      staff_id: 'ST1',
      order_type: 'dine_in',
      table_id: 'TB4',
      seating_id: 'SE1',
      cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 1, options: [] }] },
      updated_at: T,
      held: false,
    };
    const back = harness().render({ drafts: [draft] });
    await flush();
    expect(back.container.querySelectorAll('.ln')).toHaveLength(1);
    expect(anyBusy()).toBe(true);
    back.unmount();
    expect(anyBusy()).toBe(false);
  });

  it('[02b QA19-29] "Your unsent order is back" goes once that order is sent (never over the sent dialog)', async () => {
    const h = harness();
    const draft: Draft = { draft_id: 'DR1', device_id: 'DV1', staff_id: 'ST1', order_type: 'dine_in', table_id: 'TB4', seating_id: 'SE1', cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 6, options: [] }] }, updated_at: T, held: false };
    const m = h.render({ drafts: [draft] });
    await flush();
    expect(m.text()).toContain('Your unsent order is back');
    m.click(m.button('Send to F4'));
    await flush();
    expect(m.text()).not.toContain('Your unsent order is back');
    m.unmount();
  });

  // ⚠️ QA19-34 / QA19-5: a tablet reloaded opens the order screen before the menu config is read — "Loading…", then the
  // menu; the screen's hooks are the same on both renders (it crashed with React #310: hooks after the loading return)
  it('[02b QA19-34, QA19-5] the screen opens while the config loads, then shows the menu (no hook-order crash)', async () => {
    const h = harness();
    const loaded = cfg();
    h.setConfig(null as unknown as BranchConfig);
    const m = h.render();
    await flush();
    expect(m.text()).toContain('Loading');
    h.setConfig(loaded);
    await flush();
    expect(m.text()).not.toContain('Loading');
    expect(m.container.querySelector('.cats, .pills')).not.toBeNull();
    m.unmount();
  });

  it('[02b §8 Rules] phone Menu / Cart tabs + sticky Send; Urdu rail on the right, prices and times LTR', async () => {
    const h = harness();
    const phone = h.render({ order_type: 'takeaway', id: 'D1', phone: true });
    await flush();
    const tabs = phone.container.querySelectorAll('.ptabs button');
    expect([...tabs].map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['Menu', 'true'],
      ['Cart 0', 'false'],
      // 02b-TK C2-1 (frame PhoneQueue): a takeaway phone has the Queue tab too
      ['Queue', 'false'],
    ]);
    expect(phone.container.querySelector('.sbar .btn--primary')?.textContent).toBe('Send');
    expect(phone.container.querySelector('.cats')).toBeNull();
    phone.click(phone.button('Sides', phone.container.querySelector('.pills')!));
    phone.click(tile(phone, 'Naan'));
    phone.click(tabs[1]!);
    expect(phone.container.querySelector('.ln')?.textContent).toContain('Naan');
    expect(phone.container.querySelector('.sbar')?.textContent).toContain('Rs 40');
    phone.unmount();

    setLanguage('ur');
    const ur = harness().render({ order_type: 'takeaway', id: 'D3' });
    await flush();
    expect(ur.container.querySelector('.order')?.getAttribute('dir')).toBe('rtl');
    expect(ur.container.querySelector('.order .osc--tk-tablet .pills')).not.toBeNull(); // tablet categories stay in the RTL menu column
    expect([...ur.container.querySelectorAll('.price')].every((p) => p.getAttribute('dir') === 'ltr')).toBe(true);
    expect(ur.container.querySelector('.cart__foot strong')?.getAttribute('dir')).toBe('ltr');
    ur.unmount();
  });

  it('[02b #35] a re-render with a new person object never brings the draft back over the cart being typed', async () => {
    const h = harness();
    const draft: Draft = { draft_id: 'DR1', device_id: 'DV1', staff_id: 'ST1', order_type: 'takeaway', cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 6, options: [] }] }, updated_at: T, held: false };
    const m = h.render({ order_type: 'takeaway', id: 'DR1', drafts: [draft] });
    await flush();
    m.click(m.button('OK'));
    pick(m, 'Sides');
    m.click(tile(m, 'Naan')); // 7 now
    m.again(); // StaffApp re-renders (15 s tick): a new shell and a new `me`
    await flush();
    m.again();
    await flush();
    expect(m.text()).not.toContain('Your unsent order is back');
    expect(m.container.querySelector('.ln .step output')?.textContent).toBe('7'); // L-CLIENT-6a: every takeaway line has its stepper
    m.unmount();
  });

  it('[02b #35] a draft store that cannot be read still saves the cart', async () => {
    const h = harness();
    const puts: Draft[] = [];
    const store: DraftStore = { list: () => Promise.reject(new Error('idb')), put: async (d) => void puts.push(d), remove: async () => {} };
    const m = h.render({ order_type: 'takeaway', id: 'D9', store });
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await flush();
    expect(puts.at(-1)).toMatchObject({ draft_id: 'D9', staff_id: 'ST1', cart: { lines: [{ item_id: 'I5', quantity: 1 }] } });
    m.unmount();
  });

  it('[02b §3.10] after a refill the kitchen is sold out but the zone has 6: zone taps are not capped, no problem, Send on', async () => {
    const h = harness();
    const day = { business_date: '2025-10-20', opened_at: T - HOUR, closed_at: null, stock_units: { K1: 'g' }, draws: {} };
    h.live.frame({
      type: 'catch_up',
      as_of_seq: 1,
      state: {
        stock: { business_day: day, business_day_started_at: T - HOUR, items: { K1: { on_hand: 0, reserved: 0, set_at: T - 60_000, unit: 'g', available: 0, level: 'out' } } },
        orders: { orders: [], zone_stock: [{ zone_id: 'Z1', name: 'Family hall counter', items: [{ item_id: 'I4', name: 'Raita', on_hand: 6, threshold: 2 }] }] },
      },
    });
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    expect(tile(m, 'Raita').classList.contains('off')).toBe(false);
    expect(tile(m, 'Raita').textContent).not.toContain('Sold out');
    for (let i = 0; i < 7; i += 1) m.click(tile(m, 'Raita'));
    await tick();
    // 6 at the counter; a 7th would make the whole line a kitchen line, and the kitchen has none
    expect(m.container.querySelector('.ln__q')?.textContent).toBe('6×');
    expect(m.container.querySelector('.ln.prob')).toBeNull();
    expect(m.button('Send to F4').hasAttribute('disabled')).toBe(false);
    m.unmount();
  });

  it('[02b §3.10] a removed zone-served line goes back to the zone count', async () => {
    const h = harness();
    const line = { order_item_id: 'ZL1', served_from_zone_id: 'Z1', item_id: 'I4', live_units: 2 };
    h.live.frame({ type: 'catch_up', as_of_seq: 1, state: { orders: { orders: [{ order_id: 'O1', lines: [line] }], zone_stock: [{ zone_id: 'Z1', name: 'Counter', items: [{ item_id: 'I4', name: 'Raita', on_hand: 6, threshold: 2 }] }] } } });
    const m = h.render();
    await flush();
    pick(m, 'Sides');
    expect(tile(m, 'Raita').textContent).toContain('6 here');
    act(() => h.live.frame({ type: 'event', seq: 2, event: { event_id: 'E2', event_type: 'ItemRemoved', schema_version: 1, payload: { order_item_id: 'ZL1', units: 1 } } }));
    expect(tile(m, 'Raita').textContent).toContain('7 here');
    act(() => h.live.frame({ type: 'event', seq: 3, event: { event_id: 'E3', event_type: 'ItemRemoved', schema_version: 1, payload: { order_item_id: 'ZL1' } } }));
    expect(tile(m, 'Raita').textContent).toContain('8 here');
    m.unmount();
  });

  it('[02b §8 Ordering screen] the link drops after a good preview: times and "All ready by" go at once', async () => {
    const h = harness();
    h.reply.current = (d) => ({ as_of_seq: 2, groups: [{ promise_ms: T + 27 * 60_000, keys: d.lines.map((l) => l.key) }], lines: d.lines.map((l) => ({ key: l.key, eta_ms: T + 20 * 60_000, from_stock: false, zone_served: false })) });
    const m = h.render({ order_type: 'takeaway', id: 'D1' });
    await flush();
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await tick();
    expect(m.text()).toContain('Ready by · Tell the customer');
    expect(m.container.querySelector('.ln .eta')?.textContent).toBe('8:20 PM');
    m.again({ online: false });
    expect(m.text()).not.toContain('Ready by · Tell the customer');
    expect(m.text()).toContain('Times show when the hub is back');
    expect(m.container.querySelector('.ln .eta.none')?.textContent).toBe('—');
    m.unmount();
  });

  // ⚠️ 02b v1.0.51 DN-B58 (QA16-7 MAJOR): offline, Add from the floor on a seated table opens its order screen from the map
  // the page last had — never "This table changed" (nothing changed); the round sends through the queue
  it('[02b v1.0.51 DN-B58] QA16-7: offline, a seated table on the last known map opens for a new round — no "This table changed", Send queues', async () => {
    const h = harness();
    h.live.frame({ type: 'catch_up', as_of_seq: 1, state: { tables: MAP } } as never);
    const m = h.render({ online: false, down: true });
    await flush();
    await tick(1_000);
    expect(h.toasts).not.toContain('This table changed — refreshed');
    expect(m.text()).not.toContain('This table changed');
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await tick();
    expect(m.button('Send to F4').hasAttribute('disabled')).toBe(false);
    m.unmount();
  });

  it('[02b §8 Ordering screen] dine-in: a seating not on the map → toast, one more read, then Send off with a message', async () => {
    const h = harness();
    const m = h.render({ map: { as_of_seq: 1, floors: [] } });
    await flush();
    expect(h.toasts).toEqual(['This table changed — refreshed']);
    expect(m.text()).toContain('This table changed. Go back to the tables to take the order.');
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    expect(m.button('Send to kitchen').hasAttribute('disabled')).toBe(true);
    m.unmount();
  });

  // ⚠️ 02b v1.0.45 DN-B42 (QA2 D2-5 / D2-25): every order-screen state has a visible way back to the floor
  const T1 = (o: Partial<MapTile> = {}): TableMapBody => ({
    as_of_seq: 2,
    floors: [{ ...MAP.floors[0]!, zones: [{ ...MAP.floors[0]!.zones[0]!, tables: [{ ...MAP.floors[0]!.zones[0]!.tables[0]!, table_id: 'TB1', name: 'T1', seating_id: null, state: 'FREE', ...o }] }] }],
  });
  const lostDraft: Draft = { draft_id: 'DR1', device_id: 'DV1', staff_id: 'ST1', order_type: 'dine_in', table_id: 'TB1', seating_id: 'SE1', cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 4, options: [] }] }, updated_at: T, held: false };
  type Slot = { label: string; back_to: { route: string; label: string } | null } | null;
  const lastSlot = (h: Harness) => h.slots[h.slots.length - 1] as Slot;

  it('[02b v1.0.45 DN-B42] table changed: the slot still has "‹ Floor"; the message names the table; Back to the floor; the cart is a held draft named with its table', async () => {
    const h = harness();
    const store = createMemoryDraftStore();
    window.location.hash = '#/order/dine_in/SE1?table=TB1';
    const m = h.render({ map: T1(), table: 'TB1', store, drafts: [lostDraft] });
    await flush();
    await flush();
    expect(m.text()).toContain('T1 changed — joined, split or moved. Your cart is kept in Held.');
    expect(lastSlot(h)).toMatchObject({ label: 'Table T1', back_to: { route: '/tables', label: 'Floor' } });
    const kept = (await store.list('DV1', 'ST1')).find((d) => d.draft_id === 'DR1')!;
    expect(kept).toMatchObject({ held: true, table_id: 'TB1', table_name: 'T1', seating_id: 'SE1' });
    m.click(m.button('Back to the floor'));
    await flush();
    expect(window.location.hash).toBe('#/tables');
    m.unmount();
  });

  it('[02b v1.0.45 DN-B42] table changed with no table known: the slot reads "Table changed" with "‹ Floor"', async () => {
    const h = harness();
    const m = h.render({ map: { as_of_seq: 1, floors: [] } });
    await flush();
    await flush();
    expect(lastSlot(h)).toMatchObject({ label: 'Table changed', back_to: { route: '/tables' } });
    expect(m.button('Back to the floor')).toBeDefined();
    m.unmount();
  });

  it('[02b v1.0.45 DN-B42 H-9] the route seating is gone but its table has an open seating: "Open T1\'s order" carries the cart there', async () => {
    const h = harness();
    const store = createMemoryDraftStore();
    const m = h.render({ map: T1({ seating_id: 'SE9', state: 'ORDERED', holder: { staff_id: 'ST1', name: 'Ali' } }), table: 'TB1', store, drafts: [lostDraft] });
    await flush();
    await flush();
    m.click(m.button("Open T1's order"));
    await flush();
    expect(h.opened).toEqual([{ table_id: 'TB1', seating_id: 'SE9' }]);
    expect(window.location.hash).toBe('#/order/dine_in/SE9?table=TB1');
    const moved = (await store.list('DV1', 'ST1')).find((d) => d.seating_id === 'SE9')!;
    expect(moved).toMatchObject({ held: false, table_id: 'TB1' });
    expect((moved.cart as { lines: unknown[] }).lines).toHaveLength(1);
    m.unmount();
  });

  it('[02b v1.0.45 DN-B42 H-9] a seating whose primary table was split away still opens on its other table (never "table changed")', async () => {
    const h = harness();
    const m = h.render({ map: T1({ seating_id: 'SE1', state: 'ORDERED', primary_table_id: 'TB3' }), table: 'TB1' });
    await flush();
    await flush();
    expect(h.toasts).toEqual([]);
    expect(m.text()).not.toContain('changed');
    expect(lastSlot(h)).toMatchObject({ label: 'Table T1' });
    m.unmount();
  });

  it('[02b #35] under StrictMode (dev) the draft still comes back and later changes are saved', async () => {
    const h = harness();
    const store = createMemoryDraftStore();
    await store.put({ draft_id: 'D5', device_id: 'DV1', staff_id: 'ST1', order_type: 'takeaway', cart: { lines: [{ key: 'L1', item_id: 'I5', quantity: 2, options: [] }] }, updated_at: T, held: false });
    const m = h.render({ order_type: 'takeaway', id: 'D5', store, strict: true });
    await flush();
    expect(m.text()).toContain('Your unsent order is back');
    expect(m.container.querySelector('.ln .step output')?.textContent).toBe('2');
    pick(m, 'Sides');
    m.click(tile(m, 'Naan'));
    await flush();
    expect((await store.list('DV1', 'ST1'))[0]!.cart).toMatchObject({ lines: [{ item_id: 'I5', quantity: 3 }] });
    m.unmount();
  });

  it('[02b §8 Ordering screen] the screen prices and weighs by the day-frozen sale unit from the stock mirror (01c V20)', async () => {
    const h = harness();
    // the open day froze Naan (a piece item in the config, Rs 40) in g
    const day = { business_date: '2025-10-20', opened_at: T - HOUR, closed_at: null, stock_units: {}, draws: { I5: { sale_unit: 'g', stock_draws: [] } } };
    h.live.frame({ type: 'catch_up', as_of_seq: 1, state: { stock: { business_day: day, business_day_started_at: T - HOUR, items: {} } } });
    const m = h.render({ order_type: 'takeaway', id: 'D6' });
    await flush();
    pick(m, 'Sides');
    expect(tile(m, 'Naan').textContent).toContain('By weight');
    expect(tile(m, 'Naan').textContent).toContain('/ kg');
    m.click(tile(m, 'Naan')); // a weighed item opens the options sheet (26c)
    // ⚠️ L-CLIENT-6b item 3 (frame ItemSheetKg): the takeaway sheet's weight pad and its primary
    for (const k of ['0', '.', '5']) m.click([...m.container.querySelectorAll<HTMLElement>('.tk-keypad button')].find((b) => b.textContent === k)!);
    m.click(m.container.querySelector<HTMLButtonElement>('.tk-sheet__go'));
    // lineTotalMinor(4 000, 500, 'g') = Rs 20 on the line and in the total
    expect(m.container.querySelector('.ln__q')?.textContent).toBe('0.5 kg'); // ⚠️ 02b v1.0.64 DN-B91: the one quantity text
    expect(m.container.querySelector('.ln__p')?.textContent).toBe('Rs 20');
    expect(m.container.querySelector('.cart__foot strong')?.textContent).toBe('Rs 20');
    m.unmount();
  });

  it('[02b §8 Ordering screen] a menu change removing the open sheet\'s item closes it: "This item changed — pick again"', async () => {
    const h = harness();
    // 02b-TK A2 item 3 (frame TileStates): a takeaway variant tile adds Half / Full in one tap; a variant that needs a
    // choice (a required group here) still opens the variants sheet
    const c = cfg();
    const spice = { modifier_group_id: 'G9', name: 'Spice', min_choices: 1, max_choices: 1, sort_order: 1, has_plain_options: true, options: [{ option_id: 'OP9', name: 'Mild', price_minor: 0, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: 1 }] };
    h.setConfig({ ...c, modifier_groups: [spice], items: c.items.map((i) => (i.item_id === 'I3' ? { ...i, modifier_group_ids: ['G9'] } : i)) });
    const m = h.render({ order_type: 'takeaway', id: 'D9' });
    await flush();
    m.click(m.button('Chicken Karahi · Full')); // the variants sheet
    expect(m.container.querySelector('.dlg')).not.toBeNull();
    h.setConfig({ ...c, items: c.items.filter((i) => i.variant_group_id === null) });
    await flush();
    expect(m.container.querySelector('.dlg')).toBeNull();
    expect(h.toasts).toEqual(['This item changed — pick again']);
    m.unmount();
  });
});
