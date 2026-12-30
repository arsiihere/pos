import { OrderNeedsResponse, SendPurchaseOrderPayload, type PurchaseOrderResponse } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { ALLOW, lost, ok, refused, setValue, shellFor } from '../inventory/test-fixtures';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { OneThing } from './OneThing';
import { OrderRow } from './OrderRow';
import { CHICKEN, needs, openLine, order, orderPage, TODAY } from './test-fixtures';

// 15 v0.4 O-48, O-49 (T-28 on the tablet), to the pictures 76, 77.

let m: Mounted;
let hub: { needs: OrderNeedsResponse; reads: number; page: PurchaseOrderResponse; answers: unknown[]; sent: { payload: SendPurchaseOrderPayload; id: string }[] };
let back: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
  m = mount();
  localStorage.clear();
  delete document.body.dataset['held'];
  back = vi.fn<() => void>();
  hub = { needs: needs(), reads: 0, page: orderPage(order(41)), answers: [], sent: [] };
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
  vi.restoreAllMocks();
});
const plain = (s: string | null | undefined): string => (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const $ = <T extends HTMLElement = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel);
const say = (sel = 'body'): string => plain($(sel)?.textContent);
const find = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((x) => plain(x.textContent).trim() === text);
const tap = async (text: string) => {
  const b = find(text);
  if (b === undefined) throw new Error(`no button "${text}" in: ${say().slice(0, 700)}`);
  await act(async () => b.click());
  await flush(8);
};
const pick = async (id: string) => {
  await act(async () => $(`[data-one="${id}"]`)!.click());
  await flush(8);
};
const type = (name: string, value: string) => setValue($(`[name="${name}"]`), value);
const qty = () => $<HTMLInputElement>('[name="one.qty"]')!.value;
const ways = () => ['Copy for WhatsApp', 'Print', 'Told by phone'].map((w) => find(w)!.disabled);
const line = () => hub.sent.at(-1)!.payload.lines[0]!;

function shell(): Shell {
  const api = {
    query: async (path: string) => (path.startsWith('/queries/order-needs') ? ((hub.reads += 1), ok(OrderNeedsResponse.parse(hub.needs))) : ok(hub.page)),
    command: async (name: string, payload: unknown, o?: { commandId?: string }) => {
      if (name !== 'SendPurchaseOrder') return ok({});
      hub.sent.push({ payload: SendPurchaseOrderPayload.parse(payload), id: o?.commandId ?? '' });
      return hub.answers.shift() ?? ok({ order_id: 'X', order_no: 41, version: 1, waits: false });
    },
  };
  return { ...shellFor({ 'order-stock': ALLOW }), api, live: { subscribe: () => () => {} }, toasts: { show: () => {} } } as unknown as Shell;
}
async function open() {
  m.render(
    <ShellContext.Provider value={shell()}>
      <OneThing onBack={back} />
    </ShellContext.Provider>,
  );
  await flush(8);
}
async function reopen() {
  m.unmount();
  m = mount();
  await open();
}

describe('Order one thing now (pictures 76, 77)', () => {
  it('the items the sum asks for come first, with how much; the search finds by name', async () => {
    await open();
    const names = [...document.querySelectorAll('.og-ones b')].map((x) => x.textContent);
    expect(names.slice(0, 2)).toEqual(['Chicken', 'Garam masala']);
    expect(names).toHaveLength(6);
    expect(say('[data-one="CH"]')).toBe('Chicken24 kg to order');
    expect(say('[data-one="FO"]')).toBe('Foil');
    await type('one.search', 'foi');
    expect([...document.querySelectorAll('.og-ones b')].map((x) => x.textContent)).toEqual(['Foil']);
    await type('one.search', 'zzz');
    expect(say()).toContain('No item found');
  });

  it('an amount and a supplier are there: the item, then one of the ways, and it is an order for today', async () => {
    await open();
    await pick('CH');
    expect(qty()).toBe('24');
    expect(say('.og-one-from')).toContain('Karim Traders');
    expect(say('.og-one-from')).toContain('Rs 1,700');
    expect($<HTMLSelectElement>('[name="due"]')!.selectedOptions[0]!.textContent).toBe('Today');
    await tap('Told by phone');
    expect(hub.sent).toHaveLength(1);
    expect(hub.sent[0]!.payload).toMatchObject({ supplier_id: 'KT', due_date: TODAY, as_of_seq: 100, by: 'phone' });
    expect(hub.sent[0]!.payload.lines).toHaveLength(1);
    expect(line()).toMatchObject({ stock_item_id: 'CH', qty: 24_000, proposed_qty: 24_000, rate_minor: 170_000, rate_per: 'kg' });
    expect(say()).toContain('Order 41 is on the way.');
    expect(document.body.dataset['held']).toBe(''); // QA P9-21: the second of a double tap falls on nothing
    await tap('Finished');
    expect(back).toHaveBeenCalledOnce();
  });

  it('[P9-07] after sending the link back opens the list it names, read again; "Finished" leaves', async () => {
    await open();
    setValue($('[name="one.search"]'), 'chi');
    await pick('CH');
    await tap('Told by phone');
    const before = hub.reads;
    await tap('Order one thing now');
    expect(back).not.toHaveBeenCalled();
    expect(say()).toContain('Which item?');
    expect(document.querySelectorAll('.og-ones li')).toHaveLength(6);
    expect(hub.reads).toBeGreaterThan(before);
    await pick('FO');
    expect(qty()).toBe('');
  });

  it('no amount and no supplier: the ways wait for both', async () => {
    await open();
    await pick('FO');
    expect(qty()).toBe('');
    expect(say()).toContain('Write how much.');
    expect(say()).toContain('Choose a supplier');
    expect(ways()).toEqual([true, true, true]);
    await type('one.qty', '3');
    expect(ways()).toEqual([true, true, true]);
    await tap('Choose');
    await type('one.supplier', 'NS');
    expect(ways()).toEqual([false, false, false]);
    await type('one.qty', '2.5');
    expect(say()).toContain('Check the number.');
    expect(ways()).toEqual([true, true, true]);
    await type('one.qty', '3');
    await tap('Print');
    expect(line()).toMatchObject({ stock_item_id: 'FO', qty: 3, proposed_qty: null });
    expect(line().rate_minor).toBeUndefined();
  });

  it('whole packs: the sum is one already, a typed amount is asked for', async () => {
    await open();
    await pick('CH');
    await tap('Change');
    await type('one.supplier', 'BF');
    expect(qty()).toBe('25');
    expect(find('Make it 25 kg')).toBeUndefined();
    await type('one.qty', '12');
    expect(say()).toContain('5 kg packs: 15 kg');
    await tap('Keep 12 kg');
    await tap('Told by phone');
    expect(line()).toMatchObject({ qty: 12_000, proposed_qty: 24_000 });
  });

  it('what is ordered already is told: minutes, the time, the day, late, waiting', async () => {
    const now = needs().now;
    const at = (min: number) => now - min * 60_000;
    hub.needs = needs({
      open_lines: [
        openLine(44, 'KT', TODAY, { qty: 6_000, at: at(20), by_name: 'Bilal' }),
        openLine(45, 'KT', TODAY, { qty: 1_000, at: at(59), by_name: null, waits: true }),
        openLine(46, 'KT', TODAY, { qty: 2_000, at: at(60), by_name: 'Bilal' }),
        openLine(40, 'KT', '2026-12-27', { qty: 3_000, at: at(24 * 60), by_name: 'Bilal' }),
        openLine(47, 'KT', TODAY, { stock_item_id: 'RI', name: 'Rice' }),
      ],
    });
    await open();
    await pick('CH');
    expect(say('[data-already="44"]')).toBe('6 kg is ordered already: Bilal, 20 minutes ago, order 44.');
    expect(say('[data-already="45"]')).toBe('1 kg is ordered already: somebody, 59 minutes ago, order 45. Waiting for approval');
    expect(say('[data-already="46"]')).toMatch(/Bilal, \d+:\d\d [AP]M, order 46\.$/);
    expect(say('[data-already="40"]')).toBe('3 kg is ordered already: Bilal, 27 Dec, order 40. Late');
    expect($('[data-already="47"]')).toBeNull();
  });

  it('ordered on another tablet meanwhile: asked; "again" reads the numbers anew', async () => {
    await open();
    await pick('CH');
    const other = { order_id: 'O44', order_no: 44, stock_item_id: 'CH', name: 'Chicken', qty: 6_000, stock_unit: 'g', waits: false, at: needs().now, by_name: 'Bilal' };
    hub.answers = [refused(409, 'PURCHASE_ORDER_CHANGED', { orders: [other], receipts: [] })];
    await tap('Copy for WhatsApp');
    expect(say()).toContain('is ordered already (Bilal');
    hub.needs = needs({ as_of_seq: 120, open_lines: [openLine(44, 'KT', TODAY, { qty: 6_000, at: needs().now, by_name: 'Bilal' })] });
    await tap('See the sum again');
    expect(say()).not.toContain('Send this too?');
    expect(say('[data-already="44"]')).toContain('just now');
    expect(qty()).toBe('18');
    await tap('Told by phone');
    expect(hub.sent.at(-1)!.payload).toMatchObject({ as_of_seq: 120 });
    expect(line().qty).toBe(18_000);
  });

  it('no answer: the same order goes again, also when the page is opened again', async () => {
    await open();
    await pick('CH');
    await type('one.qty', '10');
    hub.answers = [lost];
    await tap('Told by phone');
    const before = hub.sent[0]!.payload;
    hub.needs = needs({ as_of_seq: 130, items: [{ ...CHICKEN, there: null, why_not: 'never', last_count: null }] });
    await reopen();
    expect($('[data-one="item"]')).not.toBeNull();
    expect($<HTMLInputElement>('[name="one.qty"]')!.disabled).toBe(true);
    await tap('No answer yet. Try again');
    expect(hub.sent.at(-1)!.payload).toEqual(before);
    expect(say()).toContain('Order 41 is on the way.');
    await reopen();
    expect($('.og-ones')).not.toBeNull();
  });

  it('above the limit it waits for approval, and nothing is copied or printed', async () => {
    await open();
    await pick('CH');
    hub.answers = [ok({ order_id: 'X', order_no: 41, version: 1, waits: true })];
    await tap('Copy for WhatsApp');
    expect(say()).toContain('Order 41 waits for approval.');
    expect($('[name="order_text"]')).toBeNull();
  });

  it('the draft of the big order stays as it is; what was typed here is there again today', async () => {
    const big = JSON.stringify({ today: TODAY, lines: { CH: [{ supplier_id: 'BF', text: '7', keep: true }] } });
    const { meta, me } = shell();
    const key = `pos.order.${meta.branchId}.${me?.staff_id ?? ''}`;
    localStorage.setItem(key, big);
    await open();
    await pick('CH');
    expect(qty()).toBe('24');
    await type('one.qty', '10');
    await reopen();
    expect($('.og-ones')).not.toBeNull();
    await pick('CH');
    expect(qty()).toBe('10');
    await tap('Told by phone');
    expect(localStorage.getItem(key)).toBe(big);
  });

  it('the page of the item stands as it was read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    await pick('CH');
    const n = hub.reads;
    await act(async () => vi.advanceTimersByTimeAsync(180_000));
    expect(hub.reads).toBe(n);
    vi.useRealTimers();
  });

  it('the row is there for who may order', async () => {
    const row = async (canOrder: boolean) => {
      m.render(
        <ShellContext.Provider value={{ ...shell(), api: { query: async () => ok({ today: TODAY, orders: [] }) } } as unknown as Shell}>
          <OrderRow canOrder={canOrder} filled={false} onCame={null} onMoved={() => {}} seen={{ current: null }} onOpen={() => {}} />
        </ShellContext.Provider>,
      );
      await flush(8);
      return [...document.querySelectorAll('[data-row]')].map((x) => x.getAttribute('data-row'));
    };
    expect(await row(true)).toEqual(['order-goods', 'order-one', 'orders']);
    expect(await row(false)).toEqual(['orders']);
  });
});
