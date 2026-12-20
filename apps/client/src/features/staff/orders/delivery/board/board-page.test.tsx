import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';

// 12 v1.5 §8 Board (§11 task 11b): the Delivery screen joins the board, the one-delivery drawer and New delivery.

const seen: { props: Record<string, unknown> | null } = { props: null };
const offered = { value: true };
const started: unknown[] = [];
const navigated: string[] = [];

vi.mock('./DeliveryBoard', () => ({
  DeliveryBoard: (p: Record<string, unknown>) => {
    seen.props = p;
    return null;
  },
}));
vi.mock('../detail', () => ({ DeliveryDrawer: (p: { order_id: string }) => <div data-drawer={p.order_id} /> }));
vi.mock('../shared/intake-model', () => ({ DELIVERY_START: { pay_plan: 'cod' }, deliveryOffered: () => offered.value }));
vi.mock('../../new-order/NewOrderSheet', () => ({
  startOrder: async (o: unknown) => {
    started.push(o);
    return '#/order/delivery/DR1';
  },
}));
vi.mock('../../order-screen/OrderScreen', () => ({ useDrafts: () => ({}) }));
vi.mock('../../../../../app/router', () => ({ navigate: (h: string) => navigated.push(h) }));
vi.mock('../../../shell/hooks', () => ({
  useShell: () => ({
    me: { staff_id: 'S1' },
    device: { id: 'DV1' },
    screens: ['delivery'],
    permissions: { allowed: () => true },
    config: { snapshot: () => ({ delivery: { enabled: true } }) },
    clock: { nowMs: () => 1_000 },
  }),
}));

const { DeliveryBoardPage } = await import('./BoardPage');

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  seen.props = null;
  started.length = 0;
  navigated.length = 0;
  offered.value = true;
});

describe('[12 v1.5 §8, task 11b] DeliveryBoardPage', () => {
  it('passes the drawer for a bag and New delivery that opens a delivery draft', async () => {
    m = mount();
    m.render(<DeliveryBoardPage />);
    const p = seen.props as { renderDrawer(id: string, close: () => void): unknown; onNewOrder?: () => void };
    expect(typeof p.renderDrawer).toBe('function');
    const drawer = mount();
    drawer.render(<>{p.renderDrawer('D12', () => {}) as never}</>);
    expect(drawer.container.querySelector('[data-drawer="D12"]')).not.toBeNull();
    drawer.unmount();
    p.onNewOrder?.();
    await flush();
    expect(started).toEqual([expect.objectContaining({ order_type: 'delivery', details: { delivery: { pay_plan: 'cod' } }, staff_id: 'S1', device_id: 'DV1' })]);
    expect(navigated).toEqual(['#/order/delivery/DR1']);
  });

  it('no New delivery when delivery is not offered here', () => {
    offered.value = false;
    m = mount();
    m.render(<DeliveryBoardPage />);
    expect((seen.props as { onNewOrder?: unknown }).onNewOrder).toBeUndefined();
  });
});
