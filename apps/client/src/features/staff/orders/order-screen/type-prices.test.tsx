import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount } from '../../../../../test/dom';
import { setLanguage } from '../../../../i18n';
import type { EnqueueMeta, EnqueueResult, QueueableCommand, TableMapBody } from '../../tables/contracts';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import type { Draft, OrderType, SubmitOrderPayload, SubmitResult } from '../contracts';
import { createMemoryDraftStore } from '../drafts/memory-drafts';
import { pricesChangedText } from '../send/prices-changed';
import { DraftStoreContext, OrderScreen } from './OrderScreen';

// 20 §5, P-11, P-12: the order screen sells at the prices of its order type and says so; a price that changed is said.

vi.mock('../../tables/lock/useTableLock', () => ({ useTableLock: () => ({ banner: null, canSend: true, release: async () => {} }) }));
vi.mock('../../tables/lock/LockBanner', () => ({ LockBanner: () => null }));
vi.mock('../../tables/offline/OfflineBar', () => ({ OfflineBar: () => null }));

const T = Date.UTC(2025, 9, 20, 15);
const TYPES = ['dine_in', 'takeaway', 'delivery', 'parking'] as const;
const NAAN: Record<OrderType, number> = { dine_in: 4_100, takeaway: 4_200, delivery: 4_300, parking: 4_500 };

/** a menu of one more dish, a naan at Rs 40; `naan` = its price in each type */
function menu(naan: Partial<Record<OrderType, number>> = {}, base_minor = 4_000): BranchConfig {
  const base = aBranchConfig();
  const own = Object.fromEntries(Object.entries(naan).map(([type, price]) => [type, { items: { I5: price } }]));
  return {
    ...base,
    categories: [...base.categories, { category_id: 'C2', name: 'Sides', sort_order: 2, availability_windows: [] }],
    items: [...base.items, { ...base.items.find((i) => i.item_id === 'I2')!, item_id: 'I5', name: 'Naan', category_id: 'C2', price_minor: base_minor }],
    ...(Object.keys(own).length === 0 ? {} : { type_prices: own }),
  };
}

const MAP = {
  as_of_seq: 1,
  floors: [{ floor_id: 'F1', name: 'Ground', archived: false, zones: [{ zone_id: 'Z1', name: 'Hall', tables: [{ table_id: 'TB4', name: 'F4', seats: 4, archived: false, state: 'ORDERED', seating_id: 'SE1', party_size: 4, primary_table_id: null, joined_table_names: [], holder: null, assigned: null, live_order_count: 0 }] }] }],
} as unknown as TableMapBody;

interface Toasted {
  text: string;
  stay?: boolean;
}

function harness(first: BranchConfig, o: { food?: number; answer?: 'queued'; drafts?: Draft[]; phone?: boolean } = {}) {
  let config = first;
  const listeners = new Set<() => void>();
  const metas: EnqueueMeta[] = [];
  const toasts: Toasted[] = [];
  const store = createMemoryDraftStore();
  for (const d of o.drafts ?? []) void store.put(d);
  const result = (p: SubmitOrderPayload): SubmitResult => ({
    order_id: p.order_id,
    token: null,
    groups: [],
    lines: p.lines.map((l) => ({ order_item_id: l.order_item_id, eta_ms: T, from_stock: false, zone_served: false })),
    ...(o.food === undefined ? {} : { food_total_minor: o.food }),
  });
  const enqueue = Object.assign(
    async (_type: QueueableCommand, payload: unknown, meta: EnqueueMeta): Promise<EnqueueResult<unknown>> => {
      metas.push(meta);
      return o.answer === 'queued' ? { status: 'queued', entry_id: 'E1' } : { status: 'sent', result: result(payload as SubmitOrderPayload) };
    },
    { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} },
  );
  const shell = {
    device: { token: 'tok', id: 'DV1', type: o.phone === true ? 'phone' : 'tablet' },
    live: createLiveBus(),
    config: { config: () => null, snapshot: () => config, refresh: async () => {}, subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)), dispose: () => {} },
    api: { command: async () => ({ ok: false, error: { kind: 'network' } }), query: async () => ({ ok: false, error: { kind: 'network' } }) },
    orders: {
      etaPreview: async () => ({ ok: false, error: { kind: 'network' } }),
      seatingOrders: async () => ({ ok: true, data: { orders: [], total_minor: 0 } }),
    },
    tables: { tableMap: async () => ({ ok: true, data: MAP }) },
    toasts: { show: (x: Toasted) => toasts.push(x) },
    permissions: { allowed: () => false, requiresApproval: () => false, resolution: () => ({ grant: 'not_granted' }), scope: () => null },
    enqueue,
    clock: { nowMs: () => T, utcOffsetMs: 0 },
    me: { staff_id: 'ST1', name: 'Ali' },
    online: true,
    phone: o.phone === true,
    portrait: false,
  } as unknown as Shell;
  return {
    metas,
    toasts,
    store,
    setConfig(c: BranchConfig) {
      config = c;
      act(() => {
        for (const l of [...listeners]) l();
      });
    },
    async open(type: OrderType) {
      const m = mount();
      m.render(
        <ShellContext.Provider value={shell}>
          <DraftStoreContext.Provider value={store}>
            <OrderScreen order_type={type} id={type === 'dine_in' ? 'SE1' : 'D1'} />
          </DraftStoreContext.Provider>
        </ShellContext.Provider>,
      );
      await flush();
      return m;
    },
  };
}

type Mounted = ReturnType<typeof mount>;
const tile = (m: Mounted) => m.container.querySelector<HTMLElement>('.mi[aria-label="Naan"]')!;
const sides = (m: Mounted) => m.click(m.button('Sides', m.container.querySelector('.cats, .pills')!));
const tick = async () => {
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  await flush();
};
const head = (m: Mounted) => m.container.querySelector('[data-type-prices]')?.textContent ?? null;

describe('[20 §5] the order screen at the prices of its type', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    setLanguage('en');
    document.body.innerHTML = '';
  });

  it.each(TYPES)("%s: the tile, the line and the sum are this type's; the cart's head says so", async (type) => {
    const h = harness(menu(NAAN));
    const m = await h.open(type);
    sides(m);
    const one = `Rs ${NAAN[type] / 100}`;
    expect(tile(m).textContent).toContain(one);
    m.click(tile(m));
    m.click(tile(m));
    await tick();
    expect(m.container.querySelector('.cart__foot')!.textContent).toContain(`Rs ${(2 * NAAN[type]) / 100}`);
    expect(head(m)).toBe({ dine_in: 'Dine-in prices', takeaway: 'Takeaway prices', delivery: 'Delivery prices', parking: 'Parking prices' }[type]);
    m.unmount();
  });

  it('a type with no prices of its own: the menu prices and no such words', async () => {
    const h = harness(menu({ delivery: 4_300 }));
    const m = await h.open('takeaway');
    sides(m);
    expect(tile(m).textContent).toContain('Rs 40');
    expect(head(m)).toBeNull();
    m.unmount();
  });

  it('on a phone the words stand over the cart, in Urdu too', async () => {
    setLanguage('ur');
    const h = harness(menu(NAAN), { phone: true });
    const m = await h.open('takeaway');
    m.click(m.container.querySelectorAll('.ptabs button')[1] as HTMLElement);
    expect(head(m)).toBe('ٹیک اوے کی قیمتیں');
    m.unmount();
  });
});

describe('[20 P-11] the prices change under a cart', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });
  const said = (h: ReturnType<typeof harness>) => h.toasts.filter((x) => x.text === 'Prices changed').length;

  it('an open cart takes the new price at once and says it once; a menu change that touches no price of it says nothing', async () => {
    const h = harness(menu({ takeaway: 4_200 }));
    const m = await h.open('takeaway');
    sides(m);
    m.click(tile(m));
    await tick();
    h.setConfig(menu({ takeaway: 4_200, delivery: 9_900 }));
    await tick();
    expect(said(h)).toBe(0);
    h.setConfig(menu({ takeaway: 5_000 }));
    await tick();
    expect(m.container.querySelector('.cart__foot')!.textContent).toContain('Rs 50');
    m.click(tile(m));
    await tick();
    expect(said(h)).toBe(1);
    m.unmount();
  });

  it('a cart kept on the device and opened at other prices says it once', async () => {
    const h = harness(menu({ takeaway: 4_200 }));
    const m = await h.open('takeaway');
    sides(m);
    m.click(tile(m));
    await tick();
    const [kept] = await h.store.list('DV1', 'ST1');
    expect(kept!.food_minor).toBe(4_200);
    m.unmount();

    const again = harness(menu({ takeaway: 5_000 }), { drafts: [{ ...kept!, held: false }] });
    const n = await again.open('takeaway');
    await tick();
    expect(said(again)).toBe(1);
    expect((await again.store.list('DV1', 'ST1'))[0]!.food_minor).toBe(5_000);
    n.unmount();

    const same = harness(menu({ takeaway: 4_200 }), { drafts: [{ ...kept!, held: false }] });
    const o = await same.open('takeaway');
    await tick();
    expect(said(same)).toBe(0);
    o.unmount();
  });

  it.each([[5_000, 1], [4_200, 0]])('an order kept for this table, taken back with Resume at Rs %i: said %i times', async (now, times) => {
    const first = harness(menu({ dine_in: 4_200 }));
    const m = await first.open('dine_in');
    sides(m);
    m.click(tile(m));
    await tick();
    const [kept] = await first.store.list('DV1', 'ST1');
    m.unmount();

    const h = harness(menu({ dine_in: now }), { drafts: [{ ...kept!, held: true }] });
    const n = await h.open('dine_in');
    await tick();
    sides(n);
    n.click(tile(n)); // a naan is in the cart already
    await tick();
    n.click(n.button('Resume', n.container.querySelector('[data-held-here]')!));
    await tick();
    await tick();
    expect(n.container.querySelector('.cart__foot')!.textContent).toContain(`Rs ${(2 * now) / 100}`);
    expect(said(h)).toBe(times);
    n.unmount();
  });
});

describe('[20 P-12] what the cart said goes with the round, on the device', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('a round for a table: its dishes at the dine-in prices, and the table', async () => {
    const h = harness(menu(NAAN));
    const m = await h.open('dine_in');
    sides(m);
    m.click(tile(m));
    m.click(tile(m));
    await tick();
    m.click(m.button('Send to F4'));
    await flush();
    expect(h.metas.map((x) => x.cart_sum)).toEqual([{ food_minor: 8_200, place: 'F4' }]);
    m.unmount();
  });

  it('the sentence: only when the two sums of the dishes differ, never for an older hub or an unknown price', () => {
    const sum = { food_minor: 120_000, place: 'G3' };
    expect(pricesChangedText(sum, { food_total_minor: 132_000 })).toBe('Prices were changed. This round on G3 is Rs 1,320, not Rs 1,200.');
    expect(pricesChangedText(sum, { food_total_minor: 120_000, delivery: { token_label: 'D8', charge_minor: 15_000 } })).toBeNull();
    expect(pricesChangedText(sum, {})).toBeNull();
    expect(pricesChangedText(sum, undefined)).toBeNull();
    expect(pricesChangedText(undefined, { food_total_minor: 132_000 })).toBeNull();
    expect(pricesChangedText({ food_minor: 120_000, place: 'Takeaway' }, { food_total_minor: 132_000, token: 53 })).toContain('on Takeaway 53 is');
  });
});
