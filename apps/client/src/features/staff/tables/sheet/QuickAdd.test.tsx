import type { BranchConfig } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import type { OrdersApi, SeatingLine, SeatingOrder, SubmitOrderPayload, TopItemsBody } from '../../orders/contracts';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { Enqueue, EnqueueResult } from '../contracts';
import { createLocalFlags } from '../local-flags';
import { ordinalText, QuickAdd, quickAddRows } from './QuickAdd';

// 02a v1.1.15 DN-22 §8 "Quick add" (frame QuickAdd; test #116); 02b v1.0.42 DN-B14 / DN-G8 (§6.18c top-items): this
// table's items first (most units first), then the branch's top dine-in items; never a deal; chips ×1 · ×2 · ×4 (tap
// again to clear); Send = ONE SubmitOrder round for the seating, queueable; two taps for "aur 4 naan".

const NOW = 1_700_000_000_000;

function cfg(): BranchConfig {
  const base = aBranchConfig();
  const tpl = base.items[0]!;
  const item = (item_id: string, name: string, price_minor: number, o: Record<string, unknown> = {}) => ({
    ...tpl,
    item_id,
    name,
    price_minor,
    sale_unit: 'piece' as const,
    requires_weighing: false,
    variant_group_id: null,
    variant_name: null,
    modifier_group_ids: [] as string[],
    ...o,
  });
  return {
    ...base,
    items: [
      item('NAAN', 'Roghni naan', 8_000),
      item('DRINK', 'Soft drink', 15_000),
      item('RAITA', 'Raita', 12_000),
      item('CHAI', 'Chai', 11_000),
      item('KHEER', 'Kheer', 25_000),
      // a required choice (spice) → the full menu's sheet, never Quick add
      item('KARAHI', 'Chicken karahi', 120_000, { modifier_group_ids: ['MG1'] }),
      // weighed → the full menu
      item('MUTTON', 'Mutton by weight', 380_000, { sale_unit: 'g' as const, requires_weighing: true }),
    ],
    modifier_groups: [{ modifier_group_id: 'MG1', name: 'Spice', min_choices: 1, max_choices: 1, sort_order: 1, has_plain_options: true, options: [] }],
    deals: [
      {
        deal_id: 'D1',
        category_id: tpl.category_id,
        name: 'Family deal',
        description: null,
        sort_order: 1,
        price_minor: 250_000,
        tax_class_id: null,
        availability_windows: [],
        parts: [{ deal_part_id: 'P1', quantity: 2, sort_order: 1, choices: [{ item_id: 'NAAN', extra_price_minor: 0, sort_order: 1 }] }],
      },
    ],
  };
}

let seq = 0;
function line(o: Partial<SeatingLine> & { item_id: string | null; live_units: number }): SeatingLine {
  seq += 1;
  return {
    order_item_id: `L${seq}`,
    order_id: 'O1',
    parent_order_item_id: null,
    line_kind: 'item',
    deal_id: null,
    name: o.item_id ?? 'deal',
    sale_unit: 'piece',
    quantity: o.live_units,
    units: o.live_units,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 0,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 0,
    billed_minor: 0,
    return_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: NOW,
    served_at: null,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    stage: 'cooking',
    fired: true,
    ...o,
  };
}

function order(order_id: string, lines: SeatingLine[], o: Partial<SeatingOrder> = {}): SeatingOrder {
  return {
    order_id,
    placed_by: { staff_id: 'ST-BIL', name: 'Bilal' },
    placed_at: NOW - 600_000,
    follow_up: false,
    cancelled: false,
    billed: false,
    has_phone: false,
    promise_ms: null,
    lines: lines.map((l) => ({ ...l, order_id })),
    ...o,
  };
}

// G1's first round: 4 naan + 4 naan (two lines), 6 drinks, 2 raita, a deal (its naan part is not a naan tap), a karahi
// (required choice), kheer all removed (0 live); a cancelled order with 10 chai (not on the table)
const ORDERS: SeatingOrder[] = [
  order('O1', [
    line({ item_id: 'DRINK', live_units: 6 }),
    line({ item_id: 'NAAN', live_units: 4 }),
    line({ item_id: 'RAITA', live_units: 2 }),
    line({ item_id: null, line_kind: 'deal', deal_id: 'D1', live_units: 1 }),
    line({ item_id: 'NAAN', line_kind: 'deal_part', live_units: 2 }),
    line({ item_id: 'NAAN', live_units: 4 }),
    line({ item_id: 'KARAHI', live_units: 1 }),
    line({ item_id: 'KHEER', live_units: 0, removed_units: 1 }),
  ]),
  order('O0', [line({ item_id: 'CHAI', live_units: 10 })], { cancelled: true }),
];

// top dine-in items: a drink already listed, chai, an id no longer on the menu, the karahi (needs a choice), kheer
const TOP: TopItemsBody = {
  items: [
    { item_id: 'DRINK', units: 30 },
    { item_id: 'CHAI', units: 12 },
    { item_id: 'GONE', units: 9 },
    { item_id: 'KARAHI', units: 8 },
    { item_id: 'KHEER', units: 3 },
  ],
};

type Call = { type: string; payload: SubmitOrderPayload; meta: unknown };
function fakeShell(o: { queue?: EnqueueResult[]; top?: HubResult<TopItemsBody> | 'none' } = {}) {
  const calls: Call[] = [];
  const queue = [...(o.queue ?? [])];
  const send = async (type: string, payload: SubmitOrderPayload, meta: unknown) => {
    calls.push({ type, payload, meta });
    return queue.shift() ?? { status: 'sent', result: undefined };
  };
  const enqueue = Object.assign(send, { pendingFor: () => 0, pendingCount: () => 0, subscribe: () => () => {} }) as unknown as Enqueue;
  const topItems = vi.fn(async () => (o.top === 'none' || o.top === undefined ? ({ ok: true, data: TOP } as HubResult<TopItemsBody>) : o.top));
  const orders = (o.top === 'none' ? {} : { topItems }) as unknown as OrdersApi;
  const config = cfg();
  const shell: Shell = {
    device: { token: 'T', id: 'DEV1', type: 'tablet' },
    meta: { tenantId: 'TEN', branchId: 'BR', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 },
    api: {} as never,
    tables: {} as never,
    orders,
    live: createLiveBus(),
    config: { snapshot: () => config, config: () => null, subscribe: () => () => {}, refresh: async () => {}, dispose: () => {} },
    permissions: createPermissions({}),
    toasts: createToastBus(),
    enqueue,
    localFlags: createLocalFlags(),
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    me: { staff_id: 'ST-BIL', name: 'Bilal' },
    online: true,
    phone: false,
    portrait: true,
  };
  return { shell, calls, topItems };
}

let m: Mounted;
afterEach(() => m?.unmount());

async function render(shell: Shell, over: Partial<Parameters<typeof QuickAdd>[0]> = {}) {
  const cb = { onClose: vi.fn(), onFullMenu: vi.fn(), onSent: vi.fn() };
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <QuickAdd code="G1" floorName="Ground" guests={4} billAsked={false} seating={{ table_id: 'TB1', seating_id: 'S1' }} orders={ORDERS} nextRound={2} {...cb} {...over} />
    </ShellContext.Provider>,
  );
  await flush();
  return cb;
}

const rows = () => [...m.container.querySelectorAll<HTMLElement>('.dn-qar')];
const rowOf = (name: string) => rows().find((r) => r.querySelector('b')?.textContent === name)!;
const chip = (name: string, n: 1 | 2 | 4) => m.button(`×${n}`, rowOf(name));
const sendBtn = () => m.button('Send to');

describe('[02a v1.1.15 #116] Quick add ("aur 4 naan")', () => {
  it('[02a #116; 02b DN-B14] the seating\'s items first (most units first), then top dine-in items not listed; never a deal, a choice item or a weighed one', async () => {
    const { shell, topItems } = fakeShell();
    await render(shell);
    expect(topItems).toHaveBeenCalledWith({ order_type: 'dine_in', minutes: 60 });
    expect(rows().map((r) => r.querySelector('b')!.textContent)).toEqual(['Roghni naan', 'Soft drink', 'Raita', 'Chai', 'Kheer']);
    expect(rows().map((r) => r.querySelector('small')!.textContent)).toEqual(['Rs 80 · 8 on this table', 'Rs 150 · 6 on this table', 'Rs 120 · 2 on this table', 'Rs 110', 'Rs 250']);
    expect(m.text()).not.toContain('Family deal');
    expect(m.text()).not.toContain('Chicken karahi');
    // the head and lead line of the frame
    expect(m.container.querySelector('.dn-sh__t b')!.textContent).toBe('Add to G1 — aur?');
    expect(m.container.querySelector('.dn-sh__t small')!.textContent).toBe('Ground · 4 guests · bill not asked');
    expect(m.text()).toContain('What this table orders, and what goes with it now');
    expect(sendBtn().textContent).toBe('Send to G1 · 2nd order');
  });

  it('[02a #116] the pure row model: the seating alone when top-items is not there (an older hub)', async () => {
    const config = cfg();
    expect(quickAddRows(config, ORDERS, []).map((r) => [r.item_id, r.on_table])).toEqual([
      ['NAAN', 8],
      ['DRINK', 6],
      ['RAITA', 2],
    ]);
    const { shell } = fakeShell({ top: 'none' });
    await render(shell);
    expect(rows().map((r) => r.querySelector('b')!.textContent)).toEqual(['Roghni naan', 'Soft drink', 'Raita']);
    m.unmount();
    const failed = fakeShell({ top: { ok: false, error: { kind: 'network' } } });
    await render(failed.shell);
    expect(rows().map((r) => r.querySelector('b')!.textContent)).toEqual(['Roghni naan', 'Soft drink', 'Raita']);
  });

  it('[02a #116] a tapped chip is the row\'s quantity; the same chip again clears it; nothing chosen → Send off', async () => {
    const { shell } = fakeShell();
    await render(shell);
    expect(sendBtn().hasAttribute('disabled')).toBe(true);
    m.click(chip('Soft drink', 1));
    m.click(chip('Soft drink', 2));
    expect(chip('Soft drink', 2).getAttribute('aria-pressed')).toBe('true');
    expect(chip('Soft drink', 1).getAttribute('aria-pressed')).toBe('false');
    expect(rowOf('Soft drink').classList.contains('is-sel')).toBe(true);
    expect(sendBtn().hasAttribute('disabled')).toBe(false);
    m.click(chip('Soft drink', 2));
    expect(rowOf('Soft drink').classList.contains('is-sel')).toBe(false);
    expect(chip('Soft drink', 2).getAttribute('aria-pressed')).toBe('false');
    expect(sendBtn().hasAttribute('disabled')).toBe(true);
  });

  it('[02a #116] the sum line and the total: ×4 naan + ×2 drinks = 6 items · Rs 620', async () => {
    const { shell } = fakeShell();
    await render(shell);
    m.click(chip('Roghni naan', 4));
    m.click(chip('Soft drink', 2));
    const total = m.container.querySelector('.tk-total')!;
    expect(total.querySelector('span')!.textContent).toBe('6 items');
    expect(total.querySelector('.money')!.textContent).toBe('Rs 620');
  });

  it('[20 §4, P-12] the rows and the total are at the dine-in prices, and the sum goes with the round', async () => {
    const { shell, calls } = fakeShell();
    const menu = { ...cfg(), type_prices: { dine_in: { items: { NAAN: 9_000 } }, delivery: { items: { DRINK: 1_000 } } } };
    await render({ ...shell, config: { ...shell.config, snapshot: () => menu } });
    expect(rowOf('Roghni naan').textContent).toContain('Rs 90');
    expect(rowOf('Soft drink').textContent).toContain('Rs 150');
    m.click(chip('Roghni naan', 4));
    m.click(sendBtn());
    await flush();
    expect(calls[0]!.meta).toMatchObject({ cart_sum: { food_minor: 36_000, place: 'G1' } });
  });

  it('[02a #116] two taps for "aur 4 naan": ×4 then Send → exactly one SubmitOrder for the seating, through the queue', async () => {
    const { shell, calls } = fakeShell();
    const cb = await render(shell);
    m.click(chip('Roghni naan', 4));
    m.click(sendBtn());
    await flush();
    expect(calls).toHaveLength(1);
    const { type, payload, meta } = calls[0]!;
    expect(type).toBe('SubmitOrder');
    expect(payload.order_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(payload.lines[0]!.order_item_id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    // the order screen's own builder: the same ids, the round on the open bill this table has
    expect({ ...payload, order_id: 'X', lines: payload.lines.map((l) => ({ ...l, order_item_id: 'Y' })) }).toEqual({
      order_id: 'X',
      order_type: 'dine_in',
      table_id: 'TB1',
      seating_id: 'S1',
      bill_order_id: 'O1',
      lines: [{ order_item_id: 'Y', item_id: 'NAAN', quantity: 4 }],
    });
    expect(Object.isFrozen(payload)).toBe(true);
    expect(meta).toEqual({ label: 'Order · G1', table_id: 'TB1', seating_id: 'S1', cart_sum: { food_minor: 32_000, place: 'G1' } });
    expect(cb.onSent).toHaveBeenCalledTimes(1);
    expect(shell.toasts.current()?.text).toBe('Sent to G1');
  });

  it('[02a #116; §8 Offline] a queued round is a round: "Will be sent when the hub is back", and the sheet closes', async () => {
    const { shell, calls } = fakeShell({ queue: [{ status: 'queued', entry_id: 'E1' }] });
    const cb = await render(shell);
    m.click(chip('Roghni naan', 2));
    m.click(chip('Raita', 1));
    m.click(sendBtn());
    m.click(sendBtn()); // a second tap while it sends does nothing
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.payload.lines.map((l) => [l.item_id, l.quantity])).toEqual([
      ['NAAN', 2],
      ['RAITA', 1],
    ]);
    expect(shell.toasts.current()?.text).toBe('Will be sent when the hub is back');
    expect(cb.onSent).toHaveBeenCalledTimes(1);
  });

  it('[02a #116] a refusal keeps the sheet and the choices, and says why', async () => {
    const { shell } = fakeShell({ queue: [{ status: 'refused', error: { kind: 'api', status: 409, code: 'ITEM_SOLD_OUT', details: { item_id: 'NAAN' } } }] });
    const cb = await render(shell);
    m.click(chip('Roghni naan', 4));
    m.click(sendBtn());
    await flush();
    expect(cb.onSent).not.toHaveBeenCalled();
    expect(shell.toasts.current()?.text).toContain('Roghni naan');
    expect(chip('Roghni naan', 4).getAttribute('aria-pressed')).toBe('true');
    expect(sendBtn().hasAttribute('disabled')).toBe(false);
  });

  it('[02a #116] Full menu opens the order screen; close closes; bill asked shows in the sub', async () => {
    const { shell, calls } = fakeShell();
    const cb = await render(shell, { billAsked: true, nextRound: 3 });
    expect(m.container.querySelector('.dn-sh__t small')!.textContent).toBe('Ground · 4 guests · bill asked');
    expect(sendBtn().textContent).toBe('Send to G1 · 3rd order');
    m.click(m.button('Full menu'));
    expect(cb.onFullMenu).toHaveBeenCalledTimes(1);
    m.click(m.button('Close'));
    expect(cb.onClose).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });

  it('[02a #116] the round ordinal', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinalText)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st']);
  });
});

// ⚠️ 02b v1.0.45 DN-B43 (QA2 D2-11; hostile H-23): own items first (units, ties by first ordered), then top items (units,
// ties by name); stable; an item ordered with options comes back as ordered; a required choice never ordered is not offered
describe('[02b v1.0.45 DN-B43] Quick add order and "as ordered"', () => {
  const withButter = (): BranchConfig => {
    const c = cfg();
    return {
      ...c,
      items: c.items.map((i) => (i.item_id === 'NAAN' ? { ...i, modifier_group_ids: ['MG2'] } : i.item_id === 'RAITA' ? { ...i, modifier_group_ids: ['MG2'] } : i)),
      modifier_groups: [
        ...c.modifier_groups,
        { modifier_group_id: 'MG2', name: 'Extras', min_choices: 0, max_choices: 2, sort_order: 2, has_plain_options: true, options: [{ option_id: 'BUT', name: 'Add butter', price_minor: 2_000, max_quantity: 1, is_default: false, linked_item_id: null, sort_order: 1 }] },
      ],
    };
  };

  it('[02b v1.0.45 DN-B43] ties: own items by first ordered (placed_at, then line order); top items by units then name; the same input gives the same rows', () => {
    const later = order('O2', [line({ item_id: 'DRINK', live_units: 2 })], { placed_at: NOW - 60_000 });
    const first = order('O1', [line({ item_id: 'RAITA', live_units: 2 }), line({ item_id: 'NAAN', live_units: 2 })], { placed_at: NOW - 600_000 });
    const top = [
      { item_id: 'KHEER', units: 5 },
      { item_id: 'CHAI', units: 5 },
    ];
    const rows = quickAddRows(cfg(), [later, first], top).map((r) => r.item_id);
    expect(rows).toEqual(['RAITA', 'NAAN', 'DRINK', 'CHAI', 'KHEER']);
    expect(quickAddRows(cfg(), [later, first], [...top].reverse()).map((r) => r.item_id)).toEqual(rows);
  });

  it('[02b v1.0.45 DN-B43 H-23] an item ordered with options is re-added as its most recent line here ("Roghni naan + Add butter")', () => {
    const o1 = order('O1', [line({ item_id: 'NAAN', live_units: 2 })], { placed_at: NOW - 600_000 });
    const o2 = order('O2', [line({ item_id: 'NAAN', live_units: 4, options: [{ name: 'Add butter', quantity: 1 }] })], { placed_at: NOW - 60_000 });
    const [naan] = quickAddRows(withButter(), [o1, o2], []);
    expect(naan).toMatchObject({ item_id: 'NAAN', name: 'Roghni naan + Add butter', price_minor: 10_000, on_table: 6, options: [{ option_id: 'BUT', quantity: 1, linked: false }] });
  });

  it('[02b v1.0.45 DN-B43 H-23] optional-only options → offered plain; a required choice never ordered here → not offered', () => {
    const rows = quickAddRows(withButter(), [], [
      { item_id: 'RAITA', units: 3 },
      { item_id: 'KARAHI', units: 9 },
    ]);
    expect(rows.map((r) => [r.item_id, r.name, r.options])).toEqual([['RAITA', 'Raita', []]]);
  });

  it('[02b v1.0.45 DN-B43 H-23] Send carries the options: "aur 4 naan" = 4 Naan + Add butter', async () => {
    const { shell, calls } = fakeShell({ top: 'none' });
    const config = withButter();
    const s = { ...shell, config: { ...shell.config, snapshot: () => config } } as Shell;
    await render(s, { orders: [order('O2', [line({ item_id: 'NAAN', live_units: 4, options: [{ name: 'Add butter', quantity: 1 }] })])] });
    m.click(chip('Roghni naan + Add butter', 4));
    m.click(sendBtn());
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.payload.lines).toMatchObject([{ item_id: 'NAAN', quantity: 4, options: [{ option_id: 'BUT', quantity: 1 }] }]);
  });
});
