import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import type { BoardDelivery, DeliveryBoardData } from './board-model';
import { buildBoard } from './board-model';
import { DeliveryStrip, stripSummary } from './Strip';

// ⚠️ 12 v1.5 §8 Takeaway strip (G-C28; §11 task 11b; frames TakeawayStrip, StripSend; test 77): on the Takeaway screen,
// Delivery · n ready · n late · In: the free riders · Send bags — the send part of the board in a sheet, without leaving
// the takeaway cart. Only where this device offers delivery (05a `delivery` screen, `take-order`).

const MIN = 60_000;
const NOW = 1_797_000_000_000;
const d = (order_id: string, o: Partial<BoardDelivery> = {}): BoardDelivery => ({
  order_id,
  bill_key: `delivery:${order_id}`,
  token_label: order_id,
  state: 'waiting',
  area_name: 'Garden Block',
  pay_plan: 'cod',
  paid: false,
  cash_due_minor: 100_000,
  promised_at: NOW + 15 * MIN,
  late: false,
  ready: { points_ready: 1, points: 1 },
  ...o,
});
const BOARD: DeliveryBoardData = {
  deliveries: [d('D16'), d('D18'), d('D17', { late: true, promised_at: NOW - 2 * MIN }), d('D22', { ready: { points_ready: 0, points: 1 } }), d('D12', { state: 'out', rider: { staff_id: 'S_O', name: 'Owais' }, trip_id: 'T1', late: true })],
  riders: [
    { staff_id: 'S_O', name: 'Owais', state: 'out', out_deliveries: 1, to_hand_in_minor: 0 },
    { staff_id: 'S_A', name: 'Asad', state: 'free', in_since: NOW - 10 * MIN, out_deliveries: 0, to_hand_in_minor: 0 },
  ],
};

describe('stripSummary', () => {
  it('ready = came back + ready to go; late = every late open key; in = the free riders', () => {
    expect(stripSummary(buildBoard(BOARD, { nowMs: NOW, travelMs: new Map() }))).toEqual({ ready: 3, late: 2, free: ['Asad'] });
  });
});

const SNAPSHOT = { delivery: { enabled: true, charge_item: { item_id: 'IT' }, areas: [] } };

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

function shellOf(o: { screens?: string[] } = {}) {
  const queries: string[] = [];
  const shell = {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    live: createLiveBus(),
    api: {
      query: async (path: string) => {
        queries.push(path);
        return { ok: true, data: BOARD };
      },
      command: async () => ({ ok: true, data: {} }),
    },
    config: { subscribe: () => () => {}, snapshot: () => SNAPSHOT },
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    toasts: { show() {}, current: () => null, clear() {}, subscribe: () => () => {}, waitsFor: () => [], left() {} },
    screens: o.screens ?? ['takeaway', 'delivery'],
    permissions: { allowed: () => true },
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, queries };
}

describe('[12 v1.5 §8 Takeaway strip, test 77] DeliveryStrip', () => {
  it('counts and the free rider; Send bags opens the send part of the board (ready bags, riders), no kitchen', async () => {
    const h = shellOf();
    m = mount();
    m.render(
      <ShellContext.Provider value={h.shell}>
        <DeliveryStrip />
      </ShellContext.Provider>,
    );
    await flush();
    const strip = m.container.querySelector<HTMLElement>('[data-dl-strip]')!;
    expect(strip.textContent).toContain('Delivery');
    expect(strip.textContent).toContain('3 ready');
    expect(strip.textContent).toContain('2 late');
    expect(strip.textContent).toContain('Asad');
    m.click(m.button('Send bags'));
    await flush();
    const sheet = document.querySelector<HTMLElement>('.dl-strip-sheet')!;
    expect(sheet.querySelector('.dl-rdy')).not.toBeNull();
    expect(sheet.querySelector('.dl-road')).not.toBeNull();
    expect(sheet.querySelector('.dl-kit')).toBeNull();
  });

  it('nothing where this device does not offer delivery', async () => {
    const h = shellOf({ screens: ['takeaway'] });
    m = mount();
    m.render(
      <ShellContext.Provider value={h.shell}>
        <DeliveryStrip />
      </ShellContext.Provider>,
    );
    await flush();
    expect(m.container.querySelector('[data-dl-strip]')).toBeNull();
    expect(h.queries).toEqual([]);
  });
});
