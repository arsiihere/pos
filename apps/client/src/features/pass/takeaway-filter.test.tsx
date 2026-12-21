import type { LineDetail } from '@pos/domain';
import type { WsServerMessage } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HubResult } from '../../api/hub-admin';
import { flush, mount, type Mounted } from '../../../test/dom';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import type { PointLine, PointOrder, PointViewBody } from './contracts';
import { passLiveOf } from './live';
import { ordersFor, PASS_FILTERS, typeCounts } from './order-filter';
import { createTakeawayPromises } from './takeaway-promises';
import { PassScreen } from './PassScreen';

// 02b-tk C3-4 (03b v1.0.15 §3.4, §6.6, §6.15; frame PackerPass): the Pass filter chip by order type (All / Dine-in /
// Takeaway / Parking) from the lines' `order_type`; Takeaway sorted by promise (open-orders `promise_ms`), the first
// card "Pack next"; a takeaway card's ready button is "Bag ready" = MarkReadyToServe. No bill fields.

function detail(id: string, order_id: string, over: Partial<LineDetail> = {}): LineDetail {
  return {
    order_item_id: id,
    order_id,
    station_id: 'KARAHI',
    point_id: 'PT',
    identifier: { kind: 'table', label: 'T3' },
    order_type: 'dine_in',
    item_name: 'Karahi',
    units: 1,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 1,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
    ...over,
  };
}
const token = (n: number) => ({ kind: 'token' as const, token: n, date: null });
function card(order_id: string, placed_at: number, kind: 'dine_in' | 'takeaway' | 'parking', stage: PointLine['stage'] = 'done'): PointOrder {
  const identifier = kind === 'takeaway' ? token(Number(order_id.slice(1))) : kind === 'parking' ? { kind: 'parking' as const, car_number: 'LEA 123', car_type: 'sedan' as const } : { kind: 'table' as const, label: 'T3' };
  return { order_id, identifier, placed_at, ready: null, lines: [{ ...detail(`${order_id}-L1`, order_id, { identifier, order_type: kind }), stage, handed_over: false }] };
}
const view = (orders: PointOrder[]): PointViewBody => ({ point_id: 'PT', stations: [{ station_id: 'KARAHI', name: 'Karahi', lanes: { lanes_on: 1, lane_count: 1 }, dark: false }], takeovers: [], orders });

const HOUR = 3_600_000;
const BASE = Date.UTC(2025, 9, 20, 8); // 13:00 at +5 h

function shellWith(openOrders: Array<HubResult<unknown>>) {
  const live = createLiveBus();
  const sent: Array<{ type: string; payload: unknown }> = [];
  const queries: string[] = [];
  const shell = {
    live,
    clock: { nowMs: () => BASE, utcOffsetMs: 5 * HOUR },
    api: {
      roster: () => new Promise(() => undefined),
      command: (type: string, payload: unknown) => {
        sent.push({ type, payload });
        return Promise.resolve({ ok: true, data: { alert_id: 'A1' } });
      },
      query: (path: string) => {
        queries.push(path);
        if (path.startsWith('/queries/open-orders')) return Promise.resolve(openOrders.length > 1 ? openOrders.shift()! : (openOrders[0] ?? { ok: false, error: { kind: 'network' } }));
        return Promise.resolve({ ok: true, data: { receivers: [] } });
      },
    },
    permissions: { allowed: (p: string) => p === 'run-pass' },
    toasts: { show: () => undefined },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Asif' },
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
  } as unknown as Shell;
  const pass = passLiveOf(shell);
  const raw = (f: WsServerMessage) => {
    live.frame(f);
    pass.frame(f);
  };
  return { shell, sent, queries, raw };
}

let m: Mounted;
afterEach(() => m?.unmount());
function show(shell: Shell) {
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <PassScreen />
    </ShellContext.Provider>,
  );
}
const cards = () => [...m.container.querySelectorAll('.pc')].map((c) => c.getAttribute('data-order'));
const chip = (label: string) => m.container.querySelector<HTMLButtonElement>(`.pfilter button[data-filter="${label}"]`)!;
const promises = (rows: Array<[string, number | null]>): HubResult<unknown> => ({ ok: true, data: { orders: rows.map(([order_id, promise_ms]) => ({ order_id, order_type: 'takeaway', promise_ms })) } });

describe('[12 v1.6 (QA, owner 2026-12-21, D-5) R3-01] the Pass Delivery chip', () => {
  it('a delivery bag counts under Delivery, not Takeaway; the Delivery chip shows only deliveries', () => {
    const delivery = (order_id: string, placed_at: number): PointOrder => {
      const identifier = { kind: 'delivery' as const, token: Number(order_id.slice(1)) } as unknown as PointOrder['identifier'];
      return { order_id, identifier, placed_at, ready: null, lines: [{ ...detail(`${order_id}-L1`, order_id, { identifier, order_type: 'delivery' } as never), stage: 'done', handed_over: false }] };
    };
    const orders = [card('O53', 10, 'takeaway'), delivery('D3', 5), delivery('D1', 20)];
    expect(typeCounts(orders)).toEqual({ dine_in: 0, takeaway: 1, delivery: 2, parking: 0 });
    expect(ordersFor(orders, 'delivery', new Map()).map((o) => o.order_id)).toEqual(['D3', 'D1']);
    expect(ordersFor(orders, 'takeaway', new Map()).map((o) => o.order_id)).toEqual(['O53']);
    expect(PASS_FILTERS).toEqual(['all', 'dine_in', 'takeaway', 'delivery', 'parking']);
  });
});

describe('[02b-tk C3-4] Pass takeaway filter', () => {
  it('[03b §6.15] the order type comes from the lines; counts per type; All keeps the oldest-first order', () => {
    const orders = [card('O1', 30, 'parking'), card('O53', 10, 'takeaway'), card('O2', 0, 'dine_in'), card('O54', 20, 'takeaway')];
    expect(typeCounts(orders)).toEqual({ dine_in: 1, takeaway: 2, delivery: 0, parking: 1 }); // ⚠️ D-5 (owner 2026-12-21): + delivery
    expect(ordersFor(orders, 'all', new Map()).map((o) => o.order_id)).toEqual(['O2', 'O53', 'O54', 'O1']);
    expect(ordersFor(orders, 'dine_in', new Map()).map((o) => o.order_id)).toEqual(['O2']);
    expect(ordersFor(orders, 'parking', new Map()).map((o) => o.order_id)).toEqual(['O1']);
    // takeaway by promise; an unknown promise after the known ones, oldest first
    const p = new Map([['O53', 5_000], ['O54', 4_000]]);
    expect(ordersFor(orders, 'takeaway', p).map((o) => o.order_id)).toEqual(['O54', 'O53']);
    expect(ordersFor([...orders, card('O55', 5, 'takeaway')], 'takeaway', p).map((o) => o.order_id)).toEqual(['O54', 'O53', 'O55']);
  });

  it('[02b §6.16] takeaway promises from open-orders: read at start, after a station-load event (100 ms) and every 30 s; a failed read keeps the last; stop ends it', async () => {
    vi.useFakeTimers();
    try {
      const live = createLiveBus();
      const answers = [promises([['O53', 1_000]]), { ok: false, error: { kind: 'network' } } as const, promises([['O53', 2_000]])];
      const read = vi.fn(() => Promise.resolve(answers.shift()!));
      const reader = createTakeawayPromises({ live, read });
      const seen: number[] = [];
      reader.subscribe(() => seen.push(reader.promises().get('O53') ?? -1));
      reader.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(1);
      expect(reader.promises().get('O53')).toBe(1_000);
      live.frame({ type: 'event', seq: 2, event: { event_id: 'E2', event_type: 'OrderPlaced', schema_version: 1, payload: {} } } as never);
      await vi.advanceTimersByTimeAsync(100);
      expect(read).toHaveBeenCalledTimes(2);
      expect(reader.promises().get('O53')).toBe(1_000);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(read).toHaveBeenCalledTimes(3);
      expect(reader.promises().get('O53')).toBe(2_000);
      expect(seen).toEqual([1_000, 2_000]);
      reader.stop();
      live.frame({ type: 'event', seq: 3, event: { event_id: 'E3', event_type: 'OrderPlaced', schema_version: 1, payload: {} } } as never);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(read).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  // ⚠️ 03b v1.0.20 / 02b v1.0.29 §8 (owner 2026-11-28 QA-R2, BUG-12), test 137: one counter clock — a boosted card reads
  // "Ready ~{planned}" like the counter, also once ready; a not-boosted one keeps "Ready by {promise}"
  it('[03b #137] a boosted takeaway card reads "Ready ~1:02 PM", not the promise; a plain one "Ready by"', async () => {
    const row = (order_id: string, o: Record<string, unknown>) => ({ order_id, order_type: 'takeaway', promise_ms: BASE + 11 * 60_000, ready: { n: 1, m: 1 }, ...o });
    const s = shellWith([{ ok: true, data: { orders: [row('O53', { pickup_at_ms: BASE + 60 * 60_000, effective_pickup_at_ms: null, planned_ready_at_ms: BASE + 2 * 60_000 }), row('O54', { promise_ms: BASE + 4 * 60_000 })] } }]);
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([card('O53', 10, 'takeaway'), card('O54', 20, 'takeaway')]) } });
    show(s.shell);
    await flush();
    m.click(chip('takeaway'));
    await flush();
    const boosted = m.container.querySelector('.pc[data-order="O53"]')!.textContent ?? '';
    expect(boosted).toContain('Ready ~1:02 PM');
    expect(boosted).not.toContain('Ready by 1:11 PM');
    expect(m.container.querySelector('.pc[data-order="O54"]')!.textContent).toContain('Ready by 1:04 PM');
  });

  // ⚠️ 03b v1.0.21 §3.4 (owner 2026-11-28 QA-R3, BUG-5; BR-1), test 141: a boosted bag shows the counter's time on any
  // filter — "Ready ~{planned}" with the promise struck through, not the bare "Pickup {time}"
  it('[03b #141] All filter: a boosted pickup bag reads "Ready ~1:02 PM" with 1:11 PM struck through, no "Pickup" chip', async () => {
    const row = { order_id: 'O53', order_type: 'takeaway', promise_ms: BASE + 11 * 60_000, ready: { n: 0, m: 1 }, pickup_at_ms: BASE + 11 * 60_000, effective_pickup_at_ms: null, planned_ready_at_ms: BASE + 2 * 60_000 };
    const s = shellWith([{ ok: true, data: { orders: [row] } }]);
    const boostedCard = { ...card('O53', 10, 'takeaway', 'cooking'), pickup_at_ms: BASE + 11 * 60_000, boosted: true };
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([boostedCard, card('O54', 20, 'takeaway')]) } });
    show(s.shell);
    await flush();
    expect(chip('all').getAttribute('aria-pressed')).toBe('true');
    const el = m.container.querySelector('.pc[data-order="O53"]')!;
    expect(el.querySelector('[data-planned]')?.textContent).toBe('Ready ~1:02 PM');
    expect(el.querySelector('s[data-promise]')?.textContent).toBe('1:11 PM');
    expect(el.querySelector('.pc__pickup')).toBeNull();
    // the plain card keeps its look on All (no time read for it)
    expect(m.container.querySelector('.pc[data-order="O54"] [data-planned]')).toBeNull();
  });

  // ⚠️ 03b v1.0.21 §3.4 (owner 2026-11-28 QA-R3, UX), test 142: on a takeaway bag the staff Hand over is a small quiet
  // icon (never the tinted primary look), disabled until the whole bag is ready (every line done)
  // ⚠️ 03b v1.0.45 KR3-4: shown only while it can act (was shown disabled while a line cooks)
  it('[03b #142, ⚠️ v1.0.45 KR3-4] a takeaway bag: Hand over is a small secondary icon, absent while a line cooks, shown when all are done', async () => {
    const two = (stage: PointLine['stage']): PointOrder => {
      const base = card('O53', 10, 'takeaway');
      return { ...base, lines: [base.lines[0]!, { ...base.lines[0]!, order_item_id: 'O53-L2', stage }] };
    };
    const s = shellWith([promises([['O53', BASE + 11 * 60_000]])]);
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([two('cooking')]) } });
    show(s.shell);
    await flush();
    const hand = () => m.container.querySelector<HTMLButtonElement>('.pc[data-order="O53"] button[title="Hand over"]')!;
    expect(hand()).toBeNull();
    m.unmount();
    const t = shellWith([promises([['O53', BASE + 11 * 60_000]])]);
    t.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([two('done')]) } });
    show(t.shell);
    await flush();
    expect(hand()).not.toBeNull();
    expect(hand().classList.contains('pc__ib2')).toBe(true);
    expect(hand().classList.contains('btn--quiet')).toBe(true);
    expect(hand().classList.contains('pc__ib2--sm')).toBe(true);
    expect(hand().disabled).toBe(false);
  });

  it('[frame PackerPass] chips All / Dine-in / Takeaway / Parking; Takeaway: by promise, "Pack next", "Ready by", Bag ready = MarkReadyToServe', async () => {
    const s = shellWith([promises([['O53', BASE + 11 * 60_000], ['O54', BASE + 4 * 60_000]])]);
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([card('O2', 0, 'dine_in'), card('O53', 10, 'takeaway'), card('O54', 20, 'takeaway', 'cooking'), card('O1', 30, 'parking')]) } });
    show(s.shell);
    await flush();
    expect([...m.container.querySelectorAll('.pfilter button')].map((b) => b.getAttribute('data-filter'))).toEqual(['all', 'dine_in', 'takeaway', 'delivery', 'parking']); // ⚠️ D-5 (owner 2026-12-21): + Delivery
    expect(chip('all').getAttribute('aria-pressed')).toBe('true');
    expect(chip('takeaway').textContent).toBe('Takeaway2');
    expect(cards()).toEqual(['O2', 'O53', 'O54', 'O1']);
    // All reads no promises
    expect(s.queries.filter((q) => q.startsWith('/queries/open-orders'))).toEqual([]);

    m.click(chip('takeaway'));
    await flush();
    expect(s.queries.filter((q) => q.startsWith('/queries/open-orders'))).toEqual(['/queries/open-orders?order_type=takeaway']);
    expect(chip('takeaway').getAttribute('aria-pressed')).toBe('true');
    expect(cards()).toEqual(['O54', 'O53']);
    const first = m.container.querySelector('.pc[data-order="O54"]')!;
    expect(first.classList.contains('pc--next')).toBe(true);
    expect(first.textContent).toContain('Pack next');
    expect(first.textContent).toContain('Ready by 1:04 PM');
    expect(m.container.querySelector('.pc[data-order="O53"]')!.textContent).not.toContain('Pack next');
    expect(m.container.querySelector('.pc[data-order="O53"]')!.textContent).toContain('Ready by 1:11 PM');
    // no bill fields on the Pass (05 bill read not wired here)
    expect(m.text()).not.toContain('Due');

    // Bag ready on a card whose lines are done → one MarkReadyToServe for the order at this point
    m.click(m.button('Bag ready', m.container.querySelector('.pc[data-order="O53"]')!));
    await flush();
    expect(s.sent).toEqual([{ type: 'MarkReadyToServe', payload: { order_id: 'O53', point_id: 'PT' } }]);

    m.click(chip('dine_in'));
    await flush();
    expect(cards()).toEqual(['O2']);
    expect(m.button('Ready to serve', m.container.querySelector('.pc[data-order="O2"]')!)).toBeTruthy();
    m.click(chip('parking'));
    await flush();
    expect(cards()).toEqual(['O1']);
  });

  it('[02b-tk C3-4] a filter with no orders says so; the Pass stays on the chosen filter', async () => {
    const s = shellWith([promises([])]);
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([card('O2', 0, 'dine_in')]) } });
    show(s.shell);
    await flush();
    m.click(chip('takeaway'));
    await flush();
    expect(cards()).toEqual([]);
    expect(m.text()).toContain('No takeaway orders at the Pass');
  });
});
