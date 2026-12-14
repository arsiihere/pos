import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PointLine, PointViewBody } from './contracts';
import { MIN, NOW } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import { navigate } from '../../app/router';
import { tapAlert, type TapDeps, type TapRow } from '../alerts/deeplink-tap';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import { passLiveOf } from './live';
import { PassScreen } from './PassScreen';

// ⚠️ 03b v1.0.34 KQ19-6 (QA19-6 MAJOR): "Answer" on a kitchen notice (03a EF-2 `line_not_started`, an `order_line`
// target) on the Pass opens that line's card — scrolled to and glowing, Start / Done there. Never "This item is no
// longer open" (the order-view check) for a waiting line, never "Open this on a device with Dine in" on the Pass.

function line(id: string, order_id: string, label: string, order_type: PointLine['order_type']): PointLine {
  return {
    order_item_id: id, order_id, station_id: 'ST-T', point_id: 'PT', identifier: { kind: 'table', label }, order_type,
    item_name: id, units: 3, line_kind: 'item', for_parent: null, deal_name: null, options: [], kitchen_note: null,
    order_note: null, return_of: null, cook_ms: 60_000, prep_ms: 0, from_stock: false, placed_by_name: null, stage: 'added', handed_over: false,
  };
}
const VIEW: PointViewBody = {
  point_id: 'PT',
  stations: [{ station_id: 'ST-T', name: 'Tandoor', lanes: { lanes_on: 2, lane_count: 2 }, dark: false }],
  takeovers: [],
  orders: [
    { order_id: 'O-T4', identifier: { kind: 'table', label: 'T4' }, placed_at: 0, ready: null, lines: [line('L-ROTI', 'O-T4', 'T4', 'dine_in')] },
    { order_id: 'O-K1', identifier: { kind: 'table', label: 'T9' }, placed_at: 0, ready: null, lines: [line('L-NAAN', 'O-K1', 'T9', 'dine_in')] },
  ],
};

function passShell(): Shell {
  const live = createLiveBus();
  const shell = {
    live,
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
    clock: { nowMs: () => 0, utcOffsetMs: 0 },
    api: { roster: () => new Promise(() => undefined), command: () => Promise.resolve({ ok: false, error: { kind: 'network' } }), query: () => Promise.resolve({ ok: false, error: { kind: 'network' } }) },
    permissions: { allowed: (p: string) => p === 'run-pass' },
    toasts: { show: () => undefined },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Kashif' },
  } as unknown as Shell;
  passLiveOf(shell);
  live.frame({ type: 'catch_up', as_of_seq: 1, state: { point_view: VIEW } });
  return shell;
}

const notice = (order_id: string, order_item_id: string): TapRow => ({
  alert_id: `NS-${order_item_id}`,
  kind: 'line_not_started',
  raised_at: NOW - 2 * MIN,
  state: 'open',
  lock: { kind_label_key: 'alert.line_not_started.lock', table_code: 'T4', point_code: null, requester_name: null } as never,
  target: { type: 'order_line', order_id, order_item_id },
});

function deps() {
  // the order-view the Pass tablet would read: a dine-in table (screen dine_in) or a line it cannot match
  const orderView = vi.fn(async () => ({ ok: false as const, error: { kind: 'api' as const, status: 404, code: 'ORDER_NOT_FOUND', details: {} } }));
  return {
    orderView,
    d: {
      orders: { orderView, zoneStock: vi.fn() } as never,
      tables: { tableMap: vi.fn() } as never,
      screens: () => ['pass'],
      seen: vi.fn<() => void>(),
      openSheet: vi.fn<() => void>(),
      navigate: vi.fn((href: string) => navigate(href)),
      toast: vi.fn<(text: string) => void>(),
    } satisfies TapDeps,
  };
}

let scrolls: Element[] = [];
let views: Mounted[] = [];
const settle = async (ms = 30) => {
  await new Promise((r) => setTimeout(r, ms));
  await flush();
};
beforeEach(() => {
  scrolls = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolls.push(this);
  };
});
afterEach(async () => {
  for (const v of views) v.unmount();
  views = [];
  window.location.hash = '';
  await settle(0);
});

function showPass() {
  const m = mount();
  views.push(m);
  m.render(
    <ShellContext.Provider value={passShell()}>
      <PassScreen />
    </ShellContext.Provider>,
  );
  return m;
}

describe('[03b v1.0.34 KQ19-6] a kitchen notice opens its line on the Pass', () => {
  it('from the Inbox: goes to #/pass and glows the line\'s card, its line scrolled into view; no order-view, no toast', async () => {
    window.location.hash = '/inbox';
    await settle(0);
    const { d, orderView } = deps();
    expect(await tapAlert(notice('O-K1', 'L-NAAN'), d)).toBe('navigated');
    expect(window.location.hash).toBe('#/pass');
    const m = showPass();
    await settle();
    const card = m.container.querySelector('article.pc[data-order="O-K1"]')!;
    expect(orderView).not.toHaveBeenCalled();
    expect(d.toast).not.toHaveBeenCalled();
    expect(d.openSheet).not.toHaveBeenCalled();
    expect([...document.querySelectorAll('.pos-glow')]).toEqual([card]);
    expect(scrolls).toContain(card);
    // ⚠️ 03b v1.0.42 KQ24-1: the line is shown inside its card's lines area and flashes (not scrolled into view itself)
    expect(card.querySelector('.pl[data-id="L-NAAN"]')?.classList.contains('pl--hit')).toBe(true);
  });

  it('on #/pass: the dine-in line\'s card glows in place, never "Open this on a device with Dine in"', async () => {
    window.location.hash = '/pass';
    await settle(0);
    const m = showPass();
    await flush();
    const { d, orderView } = deps();
    expect(await tapAlert(notice('O-T4', 'L-ROTI'), d)).toBe('navigated');
    await settle();
    expect(orderView).not.toHaveBeenCalled();
    expect(d.toast).not.toHaveBeenCalled();
    expect(d.navigate).not.toHaveBeenCalled();
    expect([...document.querySelectorAll('.pos-glow')]).toEqual([m.container.querySelector('article.pc[data-order="O-T4"]')]);
  });
});

// ⚠️ 03b v1.0.42 KQ24-1 (QA24-1): "ACTION · T3 · 2 × Naan · not started" — Open only dismissed the alert (the line was
// folded away). Now: the card glows, ITS lines area (never the grid) scrolls the line into view, and the line flashes.
describe('[03b v1.0.42 KQ24-1] Open scrolls the card to its line and highlights it', () => {
  it('a 15-line card: Open on the 15th line scrolls the card\'s lines area to it and marks it pl--hit', async () => {
    window.location.hash = '/pass';
    await settle(0);
    const many: PointLine[] = Array.from({ length: 15 }, (_, i) => line(`L${i + 1}`, 'O-BIG', 'T3', 'dine_in'));
    const shell = passShell();
    shell.live.frame({ type: 'catch_up', as_of_seq: 2, state: { point_view: { ...VIEW, orders: [{ order_id: 'O-BIG', identifier: { kind: 'table', label: 'T3' }, placed_at: 0, ready: null, lines: many }] } } });
    const m = mount();
    views.push(m);
    m.render(
      <ShellContext.Provider value={shell}>
        <PassScreen />
      </ShellContext.Provider>,
    );
    await flush();
    const card = m.container.querySelector<HTMLElement>('article.pc[data-order="O-BIG"]')!;
    const list = card.querySelector<HTMLElement>('.pc__ls')!;
    const target = card.querySelector<HTMLElement>('.pl[data-id="L15"]')!;
    expect(target).not.toBeNull();
    // the list shows 146 px from y = 200; the 15th line sits 46 × 14 px below the list's top
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 146 });
    list.getBoundingClientRect = () => ({ top: 200, bottom: 346, height: 146, left: 0, right: 400, width: 400, x: 0, y: 200, toJSON: () => ({}) });
    target.getBoundingClientRect = () => ({ top: 200 + 46 * 14 - list.scrollTop, bottom: 246 + 46 * 14 - list.scrollTop, height: 46, left: 0, right: 400, width: 400, x: 0, y: 0, toJSON: () => ({}) });
    const { d } = deps();
    expect(await tapAlert(notice('O-BIG', 'L15'), d)).toBe('navigated');
    await settle();
    // centred in the lines area: 644 − (146 − 46) / 2
    expect(list.scrollTop).toBe(644 - 50);
    expect(target.classList.contains('pl--hit')).toBe(true);
    expect(scrolls).not.toContain(target); // the line itself is not scrolled into view (that would move the grid)
    expect([...document.querySelectorAll('.pos-glow')]).toEqual([card]);
  });
});
