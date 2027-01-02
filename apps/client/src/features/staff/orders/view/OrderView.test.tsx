import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import { setLanguage } from '../../../../i18n';
import type { Resolution } from '../../api';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { Enqueue } from '../../tables/contracts';
import type { CatchUpOrder, LineView, OrdersApi, SeatingLine, SeatingOrder } from '../contracts';
import { OrderView } from './OrderView';

// 02b v1.0.11 §8 Open orders / Table view, §6.18a (02b-S11 OrderView): the takeaway / parking order view.

const OFFSET = 5 * 3_600_000;
const PLACED = Date.UTC(2026, 10, 13, 15, 11); // 8:11 PM
const PROMISE = Date.UTC(2026, 10, 13, 15, 31); // 8:31 PM

function line(over: Partial<LineView> = {}): LineView {
  return {
    order_item_id: 'L1',
    order_id: 'O57',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: 'I1',
    deal_id: null,
    name: 'Chicken Biryani',
    sale_unit: 'piece',
    quantity: 2,
    units: 2,
    live_units: 2,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 76_000,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 76_000,
    billed_minor: 76_000,
    return_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: PLACED,
    served_at: null,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    ...over,
  };
}

const LINES: LineView[] = [
  line({ order_item_id: 'L1', served_at: PLACED + 60_000, served_source: 'tap' }),
  line({ order_item_id: 'L2', name: 'Family Deal', quantity: 1, units: 1, live_units: 1, refundable_minor: 0, line_total_minor: 332_000, billed_minor: 332_000, line_kind: 'deal' }),
  line({ order_item_id: 'L3', name: 'Mint Margarita', quantity: 4, units: 4, live_units: 4, line_total_minor: 128_000, billed_minor: 128_000 }),
];

const CAUGHT: CatchUpOrder = {
  order_id: 'O57',
  order_type: 'takeaway',
  table_key: 'takeaway:O57',
  business_date: '2026-11-13',
  token: 57,
  car_number: null,
  car_type: null,
  order_note: null,
  placed_by: 'ST-SANA',
  placed_at: PLACED,
  follow_up: false,
  cancelled: false,
  cancelled_at: null,
  billed: false,
  billed_at: null,
  day_closed_at: null,
  sent_after_reconnect: false,
  has_phone: true,
  lines: LINES,
  customer_name: 'Usman',
};

const sl = (l: LineView, stage: SeatingLine['stage'], fired: boolean): SeatingLine => ({ ...l, stage, fired });

const VIEW: SeatingOrder = {
  order_id: 'O57',
  placed_by: { staff_id: 'ST-SANA', name: 'Sana' },
  placed_at: PLACED,
  follow_up: false,
  cancelled: false,
  billed: false,
  has_phone: true,
  promise_ms: PROMISE,
  lines: [sl(LINES[0]!, 'served', true), sl(LINES[1]!, null, false), sl(LINES[2]!, 'done', true)],
};

const ALL: Record<string, Resolution> = {
  'mark-served': { grant: 'allowed', scope: 'branch' },
  'boost-order': { grant: 'allowed', scope: 'branch' },
  'view-customer-contact': { grant: 'allowed', scope: 'branch' },
  'take-order': { grant: 'allowed', scope: 'branch' },
};

function setup(o: { answer?: 'order' | 'missing'; perms?: Record<string, Resolution>; device?: 'tablet' | 'cashier_kiosk'; order?: CatchUpOrder; orderView?: () => Promise<unknown>; rows?: unknown[] } = {}) {
  const live = createLiveBus();
  live.frame({ type: 'catch_up', as_of_seq: 3, state: { orders: { orders: [o.order ?? CAUGHT], zone_stock: [] } } } as never);
  const orders = {
    orderView: vi.fn(o.orderView ?? (async () => ({ ok: true as const, data: o.answer === 'order' ? { kind: 'order' as const, order: VIEW } : { kind: 'missing' as const } }))),
    openOrders: vi.fn(async () => ({ ok: true as const, data: { orders: [...((o.rows ?? []) as never[])] } })),
    orderContact: vi.fn(async () => ({ ok: true as const, data: { customer_name: 'Usman', phone: '03000000001' } })),
    boostOrder: vi.fn(async () => ({ ok: true as const, data: {} })),
  };
  const enqueue = Object.assign(vi.fn(async () => ({ status: 'sent' as const, result: { served: 1, skipped: [] } })), {
    pendingFor: () => 0,
    pendingCount: () => 0,
    subscribe: () => () => {},
  });
  const shell = {
    device: { token: 'D', id: 'DEV', type: o.device ?? 'tablet' },
    live,
    orders: orders as unknown as OrdersApi,
    tables: { tableMap: vi.fn() },
    api: { command: vi.fn(async () => ({ ok: true as const, data: { removed: [] } })), query: vi.fn(async () => ({ ok: true as const, data: { orders: [] } })) /* 04 pending-voids */ },
    permissions: createPermissions(o.perms ?? ALL),
    toasts: createToastBus(),
    enqueue: enqueue as unknown as Enqueue,
    clock: { nowMs: () => PROMISE, utcOffsetMs: OFFSET },
    config: { snapshot: () => null, config: () => null },
    me: { staff_id: 'ST-SANA', name: 'Sana' },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
  const m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <OrderView order_id="O57" />
    </ShellContext.Provider>,
  );
  return { m, shell, orders, enqueue, live };
}

let current: Mounted | null = null;
afterEach(() => {
  current?.unmount();
  current = null;
  setLanguage('en');
});

describe('[02b §8 Open orders] order view', () => {
  it('[02b §8] the OrderView block carries data-order="<order_id>" (01d v1.3 §3.13.5), from the first render, once', async () => {
    const v = setup({ answer: 'order' });
    current = v.m;
    // before the read answers: the place exists already
    const first = v.m.container.querySelectorAll('[data-order="O57"]');
    expect(first.length).toBe(1);
    expect((first[0] as HTMLElement).matches('section.tv[role="dialog"]')).toBe(true);
    await flush();
    expect(v.m.container.querySelectorAll('[data-order="O57"]').length).toBe(1);
  });

  it('[02b Q-8] order view reads order-view; a 404 route → Served / Not served from the catch-up lines', async () => {
    const fallback = setup({ answer: 'missing' });
    current = fallback.m;
    await flush();
    expect(fallback.orders.orderView).toHaveBeenCalledWith('O57');
    const text = fallback.m.text();
    expect(text).toContain('57');
    expect(text).toContain('Takeaway · Usman');
    expect(text).toContain("Kitchen stages aren't sent for takeaway yet");
    const badges = [...fallback.m.container.querySelectorAll('.ol .bdg')].map((b) => b.textContent);
    expect(badges).toEqual(['Served', 'Not served', 'Not served']);
    // no stage pills, no line actions in the fallback
    expect(fallback.m.container.querySelector('.ol .stg')).toBeNull();
    expect(fallback.m.container.querySelector('.ol[tabindex]')).toBeNull();
    expect(text).toContain('Rs 5,360');
    fallback.m.unmount();

    const real = setup({ answer: 'order' });
    current = real.m;
    await flush();
    const stages = [...real.m.container.querySelectorAll('.ol .stg')].map((b) => b.textContent);
    expect(stages).toEqual(['Served · 8:12 PM', 'Ready']);
    expect(real.m.text()).not.toContain("Kitchen stages aren't sent");
    expect(real.m.text()).toContain('Ready 2/2');
    expect(real.m.text()).toContain('8:31 PM');
    expect(real.m.text()).toContain('Placed 8:11 PM · Sana');
  });

  it('[02b Q-23] kiosk Mark served / Boost from permissions', async () => {
    // the cashier default: mark-served (Q-23), no boost-order
    const kiosk = setup({ answer: 'order', device: 'cashier_kiosk', perms: { 'mark-served': { grant: 'allowed', scope: 'branch' } } });
    current = kiosk.m;
    await flush();
    const acts = [...kiosk.m.container.querySelectorAll('.tv__acts .btn')].map((b) => b.textContent);
    expect(acts).toEqual(['Mark served']);
    kiosk.m.unmount();

    const none = setup({ answer: 'order', device: 'cashier_kiosk', perms: {} });
    current = none.m;
    await flush();
    expect(none.m.container.querySelector('.tv__acts')).toBeNull();
    none.m.unmount();

    const all = setup({ answer: 'order' });
    current = all.m;
    await flush();
    expect([...all.m.container.querySelectorAll('.tv__acts .btn')].map((b) => b.textContent)).toEqual(['Call', 'Boost', 'Mark served']);
  });

  it('[02b §8 Table view] Boost confirms in place', async () => {
    const s = setup({ answer: 'order' });
    current = s.m;
    await flush();
    s.m.click(s.m.button('Boost'));
    const confirm = s.m.container.querySelector('.confirm');
    expect(confirm?.textContent).toContain('Ask the kitchen to hurry order 57?');
    expect(s.orders.boostOrder).not.toHaveBeenCalled();
    s.m.click(s.m.button('Cancel', confirm!));
    expect(s.m.container.querySelector('.confirm')).toBeNull();
    s.m.click(s.m.button('Boost'));
    s.m.click(s.m.button('Boost', s.m.container.querySelector('.confirm')!));
    await flush();
    expect(s.orders.boostOrder).toHaveBeenCalledWith({ order_id: 'O57' });
    expect(s.shell.toasts.current()?.text).toBe('Kitchen told to hurry');
    expect(s.m.container.querySelector('.confirm')).toBeNull();
  });
});

describe('[02b Q-6] order view live refresh', () => {
  const ev = (seq: number, event_type: string, payload: Record<string, unknown>) => ({ type: 'event' as const, seq, event: { event_id: `E${seq}`, event_type, schema_version: 1, payload } });
  const answer = (order: SeatingOrder) => ({ ok: true as const, data: { kind: 'order' as const, order } });

  it('[02b Q-6] stage frames (ItemStarted / ItemDone / ItemDoneUndone / FireDispatched) and order frames → one debounced order-view read; stages, Ready and Mark served pre-ticks follow', async () => {
    vi.useFakeTimers();
    try {
      const cooking: SeatingOrder = { ...VIEW, lines: [VIEW.lines[0]!, VIEW.lines[1]!, sl(LINES[2]!, 'cooking', true)] };
      let reply = answer(cooking);
      const s = setup({ orderView: async () => reply });
      current = s.m;
      await flush();
      expect(s.m.text()).toContain('Cooking');
      expect(s.m.text()).toContain('Ready 1/2');
      expect(s.orders.orderView).toHaveBeenCalledTimes(1);

      reply = answer(VIEW); // L3 is done now
      act(() => {
        s.live.frame(ev(10, 'ItemStarted', { order_item_ids: ['L3'] }));
        s.live.frame(ev(11, 'ItemDone', { order_item_ids: ['L3'] }));
        s.live.frame(ev(12, 'FireDispatched', { order_ids: ['O57'] }));
        // another order's frame: ignored
        s.live.frame(ev(13, 'ItemServed', { order_item_ids: ['OTHER'] }));
      });
      expect(s.orders.orderView).toHaveBeenCalledTimes(1);
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      await flush();
      expect(s.orders.orderView).toHaveBeenCalledTimes(2);
      expect(s.m.text()).toContain('Ready 2/2');
      expect([...s.m.container.querySelectorAll('.ol .stg')].map((b) => b.textContent)).toEqual(['Served · 8:12 PM', 'Ready']);
      // Mark served pre-ticks the ready line
      s.m.click(s.m.button('Mark served'));
      expect(s.m.container.querySelector('.dlg .ckr[data-line="L3"]')?.getAttribute('aria-checked')).toBe('true');
      // no Refresh line, no "Updated" while online
      expect(s.m.text()).not.toContain('Refresh');

      // a reconnect / the page turning visible → one read too
      act(() => s.live.visibility('visible'));
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      expect(s.orders.orderView).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('[02b Q-6] a reply is dropped when a triggering frame came after its request (IR-6); the follow-up read answers', async () => {
    vi.useFakeTimers();
    try {
      const cooking: SeatingOrder = { ...VIEW, lines: [VIEW.lines[0]!, VIEW.lines[1]!, sl(LINES[2]!, 'cooking', true)] };
      const pending: Array<(v: unknown) => void> = [];
      const s = setup({ orderView: () => new Promise((resolve) => pending.push(resolve)) });
      current = s.m;
      // the first read is in flight when ItemDone arrives
      act(() => s.live.frame(ev(20, 'ItemDone', { order_item_ids: ['L3'] })));
      await act(async () => pending.shift()!(answer(cooking)));
      await flush();
      expect(s.m.text()).not.toContain('Cooking');
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      await act(async () => pending.shift()!(answer(VIEW)));
      await flush();
      expect(s.m.text()).toContain('Ready 2/2');
    } finally {
      vi.useRealTimers();
    }
  });

  it('[02b Q-8] a failed first read is retried on reconnect; the fallback lines follow ItemServed frames', async () => {
    vi.useFakeTimers();
    try {
      let first = true;
      const s = setup({
        orderView: async () => {
          if (first) {
            first = false;
            return { ok: false as const, error: { kind: 'network' as const } };
          }
          return { ok: true as const, data: { kind: 'missing' as const } };
        },
      });
      current = s.m;
      await flush();
      expect(s.m.container.querySelector('.ol')).toBeNull();
      act(() => {
        s.live.connection(true);
        s.live.connection(false);
        s.live.connection(true);
      });
      await act(async () => {
        vi.advanceTimersByTime(250);
      });
      await flush();
      expect([...s.m.container.querySelectorAll('.ol .bdg')].map((b) => b.textContent)).toEqual(['Served', 'Not served', 'Not served']);
      act(() => s.live.frame(ev(30, 'ItemServed', { order_item_ids: ['L3'] })));
      expect([...s.m.container.querySelectorAll('.ol .bdg')].map((b) => b.textContent)).toEqual(['Served', 'Not served', 'Served']);
      // 24 §3: taken back
      act(() => s.live.frame(ev(31, 'ItemsTakenBack', { order_id: 'O57', lines: [{ order_item_id: 'L3', to: 'done' }] })));
      expect([...s.m.container.querySelectorAll('.ol .bdg')].map((b) => b.textContent)).toEqual(['Served', 'Not served', 'Not served']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('[02b §6.2] one order-view read per action; a dine-in order sends Remove with its seating_id', async () => {
    const dine: CatchUpOrder = { ...CAUGHT, order_type: 'dine_in', table_key: 'dine_in:S4', token: null };
    const later: SeatingOrder = { ...VIEW, lines: [sl(LINES[2]!, 'added', true)] };
    const s = setup({ order: dine, orderView: async () => ({ ok: true as const, data: { kind: 'order' as const, order: later } }) });
    current = s.m;
    await flush();
    s.m.click(s.m.container.querySelector('.ol[data-line="L3"]'));
    s.m.click(s.m.button('Remove', s.m.container.querySelector('.ol__ctrl')!));
    s.m.click(s.m.button('Remove 1'));
    await flush();
    expect(s.shell.api.command).toHaveBeenCalledWith('RemoveItems', { order_id: 'O57', seating_id: 'S4', lines: [{ order_item_id: 'L3', units: 1 }] }, { commandId: expect.any(String) });
    expect(s.orders.orderView).toHaveBeenCalledTimes(2);

    // Mark served sent: one read too
    s.m.click(s.m.button('Mark served'));
    s.m.click(s.m.container.querySelector('.dlg .ckr[data-line="L3"]'));
    s.m.click(s.m.button('Mark 1 served'));
    await flush();
    expect(s.enqueue).toHaveBeenCalledTimes(1);
    expect(s.orders.orderView).toHaveBeenCalledTimes(3);
  });
});

describe('[04 §8] order view: Cancel order and the pending total', () => {
  const VOIDER: Record<string, Resolution> = { ...ALL, 'void-item': { grant: 'requires_approval', approver_role_ids: ['R'], scope: 'branch' } };

  it('[04 §8 R5] Cancel order shows for a void-item holder (any grant) and opens the Void all sheet; not without the grant', async () => {
    const s = setup({ answer: 'order', perms: VOIDER });
    current = s.m;
    await flush();
    expect([...s.m.container.querySelectorAll('.tv__acts .btn')].map((b) => b.textContent)).toContain('Cancel order');
    s.m.click(s.m.button('Cancel order'));
    expect(s.m.container.querySelector('.dlg--all h2')?.textContent).toBe('Cancel the order?');
    s.m.unmount();
    const n = setup({ answer: 'order' });
    current = n.m;
    await flush();
    expect(n.m.text()).not.toContain('Cancel order');
  });

  it('[04 #58; 05 v1.0.47 QA-24, F21] the order total keeps the pending void (DB-41: not applied until approved) and says so', async () => {
    const s = setup({ answer: 'order', perms: VOIDER });
    current = s.m;
    (s.shell.api.query as ReturnType<typeof vi.fn>).mockImplementation(async (path: string) =>
      path.startsWith('/queries/pending-voids')
        ? { ok: true as const, data: { orders: [{ order_id: 'O57', voids: [{ alert_id: 'AV', order_item_id: VIEW.lines[0]!.order_item_id, units: 1, touched_ids: [VIEW.lines[0]!.order_item_id], refund_minor: 10_000, comp_voided_minor: 0, requester_staff_id: 'ST-SANA', raised_at: PROMISE, blocked: null }] }] } }
        : { ok: true as const, data: { previews: [] } },
    );
    await flush();
    const before = VIEW.lines.reduce((s2, l) => s2 + l.billed_minor, 0);
    const sec = [...s.m.container.querySelectorAll('.tv__sec')].at(-1)!;
    expect(sec.querySelector('b.num')?.textContent).toBe(`Rs ${(before / 100).toLocaleString('en-US')}`);
    expect(sec.querySelector('.xp')?.textContent).toBe('Rs 100 void waiting · still on the bill until a manager approves');
  });
});

// 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §3.7a, §6.4, §8 OR-7 "parking / per-line sheet"; D2; test 90 client part)
describe('[02b-TK L-CLIENT-2 item 4; 02b §3.7a, §8 OR-7] the parking / per-line Mark served sheet', () => {
  const PARKING: CatchUpOrder = { ...CAUGHT, order_type: 'parking', table_key: 'parking:O57', token: null, car_number: 'LEA 123', car_type: 'sedan' };
  const row = (bill: unknown, extra: Record<string, unknown> = {}) => ({ order_id: 'O57', order_type: 'parking', bill, ...extra });
  const openSheet = async (s: ReturnType<typeof setup>) => {
    await flush();
    s.m.click([...s.m.container.querySelectorAll('.tv__acts .btn')].find((b) => b.textContent === 'Mark served')!);
    await flush();
    return s.m.container.querySelector('.dlg')!;
  };
  const sendButton = (dlg: Element) => [...dlg.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Mark ') && b.textContent.endsWith('served'))! as HTMLButtonElement;

  it('a Due, unapproved parking order: the last line cannot be given — Mark served greyed, Ask a manager sends RequestUnpaidHandover', async () => {
    const s = setup({ answer: 'order', order: PARKING, rows: [row({ state: 'due', due_minor: 40_000 })] });
    current = s.m;
    (s.shell.api.command as ReturnType<typeof vi.fn>).mockImplementation(async () => ({ ok: true, data: { alert_id: 'AL7', is_requester: true } }));
    const dlg = await openSheet(s);
    expect(sendButton(dlg).disabled).toBe(true);
    expect(dlg.textContent).toContain('Take payment first');
    s.m.click(dlg.querySelector('[data-ask="O57"]'));
    await flush();
    expect(s.shell.api.command).toHaveBeenCalledWith('RequestUnpaidHandover', { order_id: 'O57' });
    expect(s.m.container.querySelector('.dlg')?.textContent).toContain('Waiting for a manager…');
    expect(s.enqueue).not.toHaveBeenCalled();
  });

  it('[08e QA P9-72] what is still to pay stands under the total when a discount or a part payment makes it less; not when they are the same', async () => {
    const s = setup({ answer: 'order', order: PARKING, rows: [row({ state: 'due', due_minor: 100 })] });
    current = s.m;
    await flush();
    expect(s.m.container.querySelector('[data-due]')?.textContent).toBe('DueRs 1');
    const total = CAUGHT.lines.reduce((n, l) => n + ((l as { billed_minor?: number }).billed_minor ?? 0), 0);
    s.m.unmount();
    const same = setup({ answer: 'order', order: PARKING, rows: [row({ state: 'due', due_minor: total })] });
    current = same.m;
    await flush();
    expect(same.m.container.querySelector('.tv__sec')).not.toBeNull();
    expect(same.m.container.querySelector('[data-due]')).toBeNull();
  });

  it('approved (UnpaidHandoverApproved at this due) → Mark served sends with customer_handover: true', async () => {
    const s = setup({ answer: 'order', order: PARKING, rows: [row({ state: 'due', due_minor: 40_000 })] });
    current = s.m;
    await flush();
    act(() => s.live.frame({ type: 'event', seq: 9, event: { event_id: 'E9', event_type: 'UnpaidHandoverApproved', schema_version: 1, payload: { order_id: 'O57', alert_id: 'AL7', approved_by_staff_id: 'S_MGR', due_minor: 40_000 } } } as never));
    const dlg = await openSheet(s);
    expect(sendButton(dlg).disabled).toBe(false);
    s.m.click(sendButton(dlg));
    await flush();
    expect(s.enqueue).toHaveBeenCalledWith('MarkServed', { lines: [{ order_id: 'O57', order_item_ids: ['L3'] }], customer_handover: true }, expect.anything());
  });

  it('a billed parking order is absent from open-orders: read after its placement → free; the takeaway send also carries the flag', async () => {
    const s = setup({ answer: 'order', order: PARKING, rows: [] });
    current = s.m;
    const dlg = await openSheet(s);
    expect(sendButton(dlg).disabled).toBe(false);
    s.m.click(sendButton(dlg));
    await flush();
    expect(s.enqueue).toHaveBeenCalledWith('MarkServed', { lines: [{ order_id: 'O57', order_item_ids: ['L3'] }], customer_handover: true }, expect.anything());
  });

  it('[03b v1.0.16 §3.4 Bill freshness; owner 2026-11-27] an absent row frees parking only: an absent takeaway row stays unknown, nothing is sent', async () => {
    const s = setup({ answer: 'order', order: CAUGHT, rows: [] });
    current = s.m;
    const dlg = await openSheet(s);
    expect(sendButton(dlg).disabled).toBe(true);
    s.m.click(sendButton(dlg));
    await flush();
    expect(s.enqueue).not.toHaveBeenCalled();
  });

  it('a dine-in order sends no customer_handover flag and no unpaid check', async () => {
    const s = setup({ answer: 'order', order: { ...CAUGHT, order_type: 'dine_in', table_key: 'dine_in:SE1', token: null } });
    current = s.m;
    const dlg = await openSheet(s);
    s.m.click(sendButton(dlg));
    await flush();
    expect(s.enqueue).toHaveBeenCalledWith('MarkServed', { lines: [{ order_id: 'O57', order_item_ids: ['L3'] }] }, expect.anything());
  });
});
