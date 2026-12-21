import type { LineDetail } from '@pos/domain';
import type { WsServerMessage } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { HubResult } from '../../api/hub-admin';
import { flush, mount, type Mounted } from '../../../test/dom';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import type { PointLine, PointOrder, PointOrderMeta, PointViewBody } from './contracts';
import { passLiveOf } from './live';
import { PassScreen } from './PassScreen';

// ⚠️ 12 v1.6 (QA round 2, bugs 29, 32, 40; 12 P-2 + DR-8, 03b v1.0.49 P-2 / v1.0.50 DR-8; owner 17 Dec "delivery bags on
// the Pass like takeaway"): a delivery bag on the Pass shows PAID / NOT PAID / CASH AT DOOR and that mark never blocks —
// no takeaway Due panel ("Pays at counter"), no Ask a manager, no "Handed to customer" (the rider's dispatch serves a
// delivery, K-1); the Pass→staff Hand over stays as for takeaway. A pay-plan change reaches an open Pass live.

const HOUR = 3_600_000;
const BASE = Date.UTC(2025, 9, 20, 8);

function detail(id: string, order_id: string, identifier: LineDetail['identifier']): LineDetail {
  return {
    order_item_id: id, order_id, station_id: 'KARAHI', point_id: 'PT', identifier, order_type: 'delivery', item_name: 'Karahi', units: 1, line_kind: 'item',
    for_parent: null, deal_name: null, options: [], kitchen_note: null, order_note: null, return_of: null, cook_ms: 1, prep_ms: 0, from_stock: false, placed_by_name: null,
  } as LineDetail;
}
function bag(order_id: string, token: number, over: Partial<PointOrder> = {}): PointOrder {
  const identifier = { kind: 'delivery' as const, token, date: null };
  const l: PointLine = { ...detail(`${order_id}-L1`, order_id, identifier), stage: 'done', handed_over: false };
  return { order_id, identifier, placed_at: BASE - 60_000, ready: { at: BASE - 30_000, by: null, lines: [l.order_item_id] }, lines: [l], ...over } as PointOrder;
}
const meta = (order_id: string, over: Partial<PointOrderMeta> = {}): PointOrderMeta => ({
  order_id, pickup_at_ms: null, boosted: false, pickup_readiness: null, no_station_lines: [], bag_ready_since: null, bag_ready_window_ms: null, ...over,
});
const view = (orders: PointOrder[]): PointViewBody => ({ point_id: 'PT', stations: [{ station_id: 'KARAHI', name: 'Karahi', lanes: { lanes_on: 1, lane_count: 1 }, dark: false }], takeovers: [], orders });
const openOrders = (rows: Array<Record<string, unknown>>): HubResult<unknown> => ({ ok: true, data: { orders: rows } });

function shellWith(bills: () => HubResult<unknown>) {
  const live = createLiveBus();
  const shell = {
    live,
    clock: { nowMs: () => BASE, utcOffsetMs: 5 * HOUR },
    api: {
      roster: () => new Promise(() => undefined),
      command: () => Promise.resolve({ ok: true, data: { alert_id: 'A1' } }),
      query: (path: string) => (path === '/queries/open-orders?order_type=all' ? Promise.resolve(bills()) : path.startsWith('/queries/open-orders') ? Promise.resolve(openOrders([])) : Promise.resolve({ ok: true, data: { receivers: [] } })),
    },
    orders: { orderView: () => Promise.resolve({ ok: false, error: { kind: 'network' } }) },
    enqueue: () => Promise.resolve({ status: 'sent', result: { served: 1, skipped: [] } }),
    permissions: { allowed: (p: string) => ['run-pass', 'mark-served', 'request-unpaid-handover'].includes(p) },
    toasts: { show: () => undefined },
    online: true,
    portrait: false,
    me: { staff_id: 'S1', name: 'Pervez' },
    device: { token: 'DEV', id: 'D-P1', type: 'tablet' },
  } as unknown as Shell;
  const pass = passLiveOf(shell);
  const raw = (f: WsServerMessage) => {
    live.frame(f);
    pass.frame(f);
  };
  return { shell, raw };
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
const pc = (id: string) => m.container.querySelector<HTMLElement>(`.pc[data-order="${id}"]`)!;
const mark = (id: string) => pc(id).querySelector('[data-delivery-paid]')?.getAttribute('data-delivery-paid') ?? null;

describe('[12 v1.6 QA bugs 29, 32 · 12 P-2, DR-8] a delivery bag on the Pass is not a takeaway at the counter', () => {
  it('unpaid prepaid bag, marked ready: NOT PAID, no Due panel / "Pays at counter", no Ask a manager, no Handed to customer; the staff Hand over stays', async () => {
    const s = shellWith(() => openOrders([{ order_id: 'O12', order_type: 'delivery', bill: { state: 'due', due_minor: 97_000 } }]));
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([bag('O12', 12)]) } });
    show(s.shell);
    await flush();
    expect(pc('O12').textContent).toContain('D12');
    expect(mark('O12')).toBe('not_paid');
    expect(pc('O12').querySelector('[data-due]')).toBeNull();
    expect(pc('O12').textContent).not.toContain('Pays at counter');
    expect(pc('O12').textContent).not.toContain('Ask a manager');
    expect(pc('O12').querySelector('.btn--customer')).toBeNull();
    expect(pc('O12').querySelector('.btn--hand')).not.toBeNull();
  });

  it('a COD bag reads CASH AT DOOR and a paid one PAID; neither shows the takeaway Due panel', async () => {
    const s = shellWith(() => openOrders([{ order_id: 'O13', order_type: 'delivery', bill: { state: 'due', due_minor: 50_000 } }, { order_id: 'O14', order_type: 'delivery', bill: { state: 'paid', due_minor: 0 } }]));
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([bag('O13', 13, { cod: true }), bag('O14', 14, { paid: true })]) } });
    show(s.shell);
    await flush();
    expect(mark('O13')).toBe('cash_at_door');
    expect(mark('O14')).toBe('paid');
    expect(m.container.querySelector('[data-due]')).toBeNull();
    expect(pc('O14').querySelector('.btn--customer')).toBeNull();
  });
});

describe('[12 v1.6 (QA) R3-01 · 12 K-1 identifier DELIVERY D12] a delivery bag says Delivery on the Pass', () => {
  it('the card header reads "Delivery", never "Takeaway"', async () => {
    const s = shellWith(() => openOrders([{ order_id: 'O13', order_type: 'delivery', bill: { state: 'due', due_minor: 50_000 } }]));
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([bag('O13', 13, { cod: true })]) } });
    show(s.shell);
    await flush();
    const ty = pc('O13').querySelector('.pc__ty')!;
    expect(ty.textContent).toContain('Delivery');
    expect(ty.textContent).not.toContain('Takeaway');
  });
});

describe('[12 v1.6 QA bug 40 · DR-8] the kitchen mark follows a pay-plan change on an open Pass', () => {
  it('a live point_lines.orders entry with cod: true turns NOT PAID into CASH AT DOOR without a reload', async () => {
    const s = shellWith(() => openOrders([{ order_id: 'O15', order_type: 'delivery', bill: { state: 'due', due_minor: 72_000 } }]));
    s.raw({ type: 'catch_up', as_of_seq: 1, state: { point_view: view([bag('O15', 15)]) } });
    show(s.shell);
    await flush();
    expect(mark('O15')).toBe('not_paid');
    s.raw({ type: 'point_lines', point_id: 'PT', lines: [], orders: [{ ...meta('O15'), cod: true }] } as WsServerMessage);
    await flush();
    expect(mark('O15')).toBe('cash_at_door');
  });
});
