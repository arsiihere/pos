import type { BranchConfig } from '@pos/events';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import { PastOrders } from './PastOrders';
import type { CartLine } from './cart';
import type { CustomerOrders } from './repeat';

// 12 v1.5 DR-12 + 02b v1.0.25 §6.18b (Repeat an old order; frames OrderRegular "Ordered before · Repeat", TK-D01
// PhoneRepeat): "Past orders" one tap away (the read is logged, so it is never made unasked), the list, Repeat.

const config = {
  items: [
    { item_id: 'I_KARAHI', name: 'Chicken karahi' },
    { item_id: 'I_NAAN', name: 'Naan' },
  ],
  deals: [],
  modifier_groups: [],
} as unknown as BranchConfig;

const body: CustomerOrders = {
  name: 'Ahmed',
  orders_count: 6,
  last: [
    {
      order_id: 'O1',
      placed_at: 1_000,
      order_type: 'delivery',
      lines: [
        { item_id: 'I_KARAHI', quantity: 1, options: [], on_menu: true },
        { item_id: 'I_NAAN', quantity: 4, options: [], on_menu: true },
        { item_id: 'I_OLD', quantity: 2, options: [], on_menu: false },
      ],
    },
  ],
};

afterEach(() => {
  document.body.innerHTML = '';
});

function setup(o: { allowed?: boolean; reply?: HubResult<CustomerOrders>; phone?: string } = {}) {
  const asked: string[] = [];
  const repeated: CartLine[][] = [];
  let n = 0;
  const api = {
    query: async <T,>(path: string): Promise<HubResult<T>> => {
      asked.push(path);
      return (o.reply ?? { ok: true, data: body }) as unknown as HubResult<T>;
    },
  };
  const m = mount();
  act(() =>
    m.render(
      <PastOrders
        phone={o.phone ?? '0300 1234567'}
        api={api}
        allowed={o.allowed ?? true}
        config={config}
        disabled={false}
        dateText={(ms) => `D${ms}`}
        newKey={() => `K${(n += 1)}`}
        onRepeat={(lines) => repeated.push(lines)}
      />,
    ),
  );
  return { m, asked, repeated };
}

describe('[12 v1.5 DR-12, 02b §6.18b] Past orders and Repeat', () => {
  it('nothing is read until tapped; then the list: date, items, a greyed off-menu line; Repeat adds the on-menu lines', async () => {
    const { m, asked, repeated } = setup();
    expect(asked).toEqual([]);
    const open = m.container.querySelector<HTMLButtonElement>('[data-past-orders-open]');
    expect(open).not.toBeNull();
    await act(async () => {
      open!.click();
      await flush();
    });
    expect(asked).toEqual(['/queries/customer-orders?phone=03001234567']);
    const row = m.container.querySelector('[data-past-order="O1"]')!;
    expect(row.textContent).toContain('D1000');
    expect(row.textContent).toContain('Chicken karahi');
    expect(row.textContent).toContain('4');
    expect(row.querySelector('[data-off-menu]')?.textContent).toContain('no longer on the menu');
    act(() => row.querySelector<HTMLButtonElement>('[data-repeat]')!.click());
    expect(repeated).toHaveLength(1);
    expect(repeated[0]!.map((l) => l.item_id)).toEqual(['I_KARAHI', 'I_NAAN']);
    m.unmount();
  });

  it('hidden without view-customer-contact, and for a phone that is not whole yet', () => {
    expect(setup({ allowed: false }).m.container.querySelector('[data-past-orders-open]')).toBeNull();
    expect(setup({ phone: '0300' }).m.container.querySelector('[data-past-orders-open]')).toBeNull();
  });

  it('no visits → "No past orders"; a 403 → "not allowed"', async () => {
    const empty = setup({ reply: { ok: true, data: { name: null, orders_count: 0, last: [] } } });
    await act(async () => {
      empty.m.container.querySelector<HTMLButtonElement>('[data-past-orders-open]')!.click();
      await flush();
    });
    expect(empty.m.container.querySelector('[data-past-orders-empty]')).not.toBeNull();
    empty.m.unmount();
    const denied = setup({ reply: { ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: {} } } });
    await act(async () => {
      denied.m.container.querySelector<HTMLButtonElement>('[data-past-orders-open]')!.click();
      await flush();
    });
    expect(denied.m.container.querySelector('[data-past-orders-denied]')).not.toBeNull();
  });
});
