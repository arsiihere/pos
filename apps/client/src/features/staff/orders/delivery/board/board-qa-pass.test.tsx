import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { createRushSlot } from '../../../shell/rush-slot';
import { pickable, type BoardDelivery, type DeliveryBoardData } from './board-model';
import { DeliveryBoard } from './DeliveryBoard';

// ⚠️ 12 v1.6 (QA round 2): bug 27 — the load check's change money stops at the branch's float cap (R-4, the snapshot's
// `delivery.float_max_minor`; the hub's 400 stays the guard) and says so; bug 33 — a came-back COD bag of a blacklisted
// customer (Q1 `cod_blacklisted`, R-2) is marked and cannot be picked (it opens the delivery instead).

const MIN = 60_000;
const NOW = 1_797_000_000_000;
const d = (order_id: string, o: Partial<BoardDelivery> = {}): BoardDelivery => ({
  order_id, bill_key: `delivery:${order_id}`, token_label: order_id, state: 'waiting', area_name: 'Garden Block', pay_plan: 'cod', paid: false,
  cash_due_minor: 100_000, promised_at: NOW + 15 * MIN, late: false, ready: { points_ready: 1, points: 1 }, ...o,
});
const BOARD: DeliveryBoardData = {
  deliveries: [d('D16'), d('D8', { state: 'came_back', came_back_reason: 'refused', cod_blacklisted: true })],
  riders: [{ staff_id: 'S_A', name: 'Asad', state: 'free', in_since: NOW - 18 * MIN, out_deliveries: 0, to_hand_in_minor: 0 }],
  paused_areas: [],
};
const SNAPSHOT = { delivery: { float_max_minor: 500_000, areas: [{ area_id: 'A1', name: 'Garden Block', travel_ms: 15 * MIN, is_active: true }] } };

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});
async function render() {
  const shell = {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    live: createLiveBus(),
    api: { query: async () => ({ ok: true, data: BOARD }), command: async () => ({ ok: true, data: {} }) },
    config: { subscribe: () => () => {}, snapshot: () => SNAPSHOT },
    clock: { nowMs: () => NOW, utcOffsetMs: 5 * 60 * MIN },
    toasts: { show: () => {}, current: () => null, clear() {}, subscribe: () => () => {}, waitsFor: () => [], left() {} },
    rush: createRushSlot(),
    contextSlot: { set: () => {}, get: () => null, subscribe: () => () => {} },
    phone: false,
    portrait: false,
    permissions: { allowed: () => true },
  } as unknown as Shell;
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <DeliveryBoard />
    </ShellContext.Provider>,
  );
  await flush();
}
const q = (sel: string) => m!.container.querySelector<HTMLElement>(sel);

describe('[12 v1.6 QA bug 33 · R-2] a blacklisted came-back COD bag', () => {
  it('is not pickable, greyed, and reads "Blacklisted · pay first"', async () => {
    expect(pickable(BOARD.deliveries[1]!)).toBe(false);
    await render();
    const bag = q('.dl-rdy [data-order="D8"]')!;
    expect(bag.className).toContain('dl-bag--off');
    expect(bag.getAttribute('aria-pressed')).toBeNull();
    expect(bag.textContent).toContain('Blacklisted · pay first');
    m!.click(bag);
    expect(q('.dl-sum')).toBeNull(); // nothing picked
  });
});

describe('[12 v1.6 QA bug 27 · R-4] the change money stops at the float cap', () => {
  it('More change money is off at Rs 5,000 and the sheet says the most', async () => {
    await render();
    m!.click(q('.dl-rdy [data-order="D16"]')!);
    m!.click(m!.button('Send 1 bag with Asad'));
    const sheet = document.querySelector<HTMLElement>('.dl-load')!;
    const more = m!.button('More change money', sheet) as HTMLButtonElement;
    for (let i = 0; i < 12; i += 1) if (!more.disabled) m!.click(more);
    expect(sheet.querySelector('[data-float]')!.textContent).toContain('Rs 5,000');
    expect(more.disabled).toBe(true);
    expect(sheet.textContent).toContain('Most Rs 5,000');
  });
});
