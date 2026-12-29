import type { InventoryDayResponse, ReceiptWire } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage, t } from '../../i18n';
import type { Resolution } from '../staff/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { InventoryApi } from './api';
import { afterChange, goodsOfReceipt } from './bill';
import { InventoryScreen } from './InventoryScreen';
import { ALLOW, DAY_ID, dayView, fakeHub, KEEPER, lastTime, lost, MANAGER, NOW, ok, receipt, receiptLine, refused, setValue, shellFor } from './test-fixtures';

// 08 v1.4.8 §8.7 E5-13 – E5-20, test #80 (08e S-5, S-7): the bill on the screens (docs/design/08e/phase-5/).

let m: Mounted | null = null;
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
  window.localStorage.clear();
});
const live = { part: () => null as unknown, subscribe: () => () => {} };
const me = (perms: Record<string, Resolution> = KEEPER, staff?: string) => ({ ...shellFor(perms, staff), live }) as unknown as Shell;
async function render(api: InventoryApi, s: Shell = me()) {
  m ??= mount();
  m.render(
    <ShellContext.Provider value={s}>
      <InventoryScreen api={api} />
    </ShellContext.Provider>,
  );
  await flush();
  await flush();
}
const $ = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];
const field = (name: string) => m!.container.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const btn = (label: string, within = '') => $$(`${within} button`).find((x) => (x.textContent ?? '').trim() === label) as HTMLButtonElement | undefined;
const press = async (label: string, within = '') => {
  expect(btn(label, within), `button "${label}"`).toBeDefined();
  m!.click(btn(label, within)!);
  await flush();
  await flush();
};
const type = (box: string, text: string) => setValue(field(box), text);
const pick = (i: number, id: string, qty: string) => {
  act(() => field(`search.${i}`).focus());
  m!.click($(`[data-picker="${i}"] [data-pick="${id}"]`));
  type(`qty.${i}`, qty);
};
const state = () => $('[data-bill]')?.textContent ?? null;
const dialog = () => $('[role="dialog"]')?.textContent ?? null;

type A = InventoryDayResponse['a_items'][number];
const item = (id: string, name: string, last: A['last_delivery'] = null): A => ({ ...dayView().a_items.find((x) => x.stock_item_id === 'BEEF')!, stock_item_id: id, name, code: null, count: null, last_delivery: last });
const day = (over: Partial<InventoryDayResponse> = {}) => dayView({ a_items: [item('CHICKEN', 'Chicken', lastTime(700, 1_000)), item('ONION', 'Onions', lastTime(100, 1_000)), item('GINGER', 'Ginger')], cooked_items: [], my_entries: [], ...over });
const noReceive = Object.fromEntries(Object.entries(KEEPER).filter(([key]) => key !== 'receive-stock'));
const missing = (...receipts: ReceiptWire[]) => ok({ total: receipts.length, receipts, next_cursor: null });
const noDay = refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null });

describe('[08 #80; E5-13, E5-14] Receive: a rate or an amount, and the bill', () => {
  it('one item: no total; the box typed last leads; only the amount is sent', async () => {
    const hub = fakeHub({ day: [ok(day())] });
    await render(hub.api);
    await press('Receive');
    pick(0, 'CHICKEN', '20');
    expect([field('rate.0').placeholder, field('price.0').placeholder, field('rate.0').value]).toEqual(['700', '14,000', '']);
    expect($('.inv-rr__last')!.textContent).toBe('Last time: Rs 700/kg, 1 Dec');
    expect(field('total')).toBeNull();
    expect(state()).toContain("Grey is last time's amount");
    type('rate.0', '720');
    expect(field('price.0').value).toBe('14,400');
    type('qty.0', '10');
    expect(field('price.0').value).toBe('7,200');
    type('price.0', '7,000');
    expect(field('rate.0').value).toBe('700');
    type('qty.0', '20');
    expect(field('rate.0').value).toBe('350');
    await press('Save');
    expect(hub.sent('receive')).toEqual([{ expected_open_day_id: DAY_ID, lines: [{ stock_item_id: 'CHICKEN', unit_name: 'kg', qty_num: 20, qty_den: 1, price_total_minor: '700000' }] }]);
  });

  it('a bill that matches confirms the grey rates; one that does not sends what was typed and says what is missing', async () => {
    const hub = fakeHub({ day: [ok(day())] });
    await render(hub.api);
    await press('Receive');
    pick(0, 'CHICKEN', '20');
    pick(1, 'ONION', '10');
    expect(state()).toBe('Grey rates are not saved. Type them, or type the bill total.');
    type('total', '15,600');
    expect(state()).toContain('The bill is Rs 600 more than the items. Whose rate changed?');
    await press('Save');
    expect(hub.sent('receive')).toEqual([
      {
        expected_open_day_id: DAY_ID,
        lines: [
          { stock_item_id: 'CHICKEN', unit_name: 'kg', qty_num: 20, qty_den: 1 },
          { stock_item_id: 'ONION', unit_name: 'kg', qty_num: 10, qty_den: 1 },
        ],
        bill_total_minor: '1560000',
      },
    ]);
    expect(m!.text()).toContain('Saved. Rate not confirmed: Chicken, Onions. Add it under Deliveries.');
    await press('Receive');
    pick(0, 'CHICKEN', '20');
    pick(1, 'ONION', '10');
    type('total', '15,600');
    type('rate.1', '160');
    expect(state()).toContain('Adds up to the bill.');
    await press('Save');
    expect(hub.sent('receive')[1]).toMatchObject({ lines: [{ price_total_minor: '1400000' }, { price_total_minor: '160000' }], bill_total_minor: '1560000' });
    expect(m!.text()).not.toContain('Rate not confirmed');
  });

  it('QA P5-09: opening Receive shows the last delivery as it is now, saved on another device meanwhile', async () => {
    const since = day({ a_items: [item('CHICKEN', 'Chicken', { ...lastTime(750, 1_000), business_date: '2026-12-09' })] });
    const hub = fakeHub({ day: [ok(day()), ok(since)] });
    await render(hub.api);
    await press('Receive');
    pick(0, 'CHICKEN', '3');
    expect($('.inv-rr__last')!.textContent).toBe('Last time: Rs 750/kg, 9 Dec');
    expect([field('rate.0').placeholder, field('price.0').placeholder]).toEqual(['750', '2,250']);
    expect(hub.sent('day'), 'one read for the page, one for the form').toHaveLength(2);
  });

  it('QA P5-03: with no other item the line does not speak of "the others"', async () => {
    await render(fakeHub({ day: [ok(day({ a_items: [item('CHICKEN', 'Chicken', lastTime(700, 1_000)), item('GINGER', 'Ginger'), item('BAY', 'Bay leaves')] }))] }).api);
    await press('Receive');
    pick(0, 'GINGER', '2');
    pick(1, 'BAY', '1');
    type('total', '500');
    expect(state(), 'several, and none has a rate').toBe('No rate: Ginger, Bay leaves.');
    m!.click($$('.inv-rr__x')[0]!);
    expect(state(), 'one is left').toBe('No rate: Bay leaves.');
  });

  it('QA P5-04: a total that was shown stays shown while another one is typed, also with one item left', async () => {
    const hub = fakeHub({ day: [ok(day())] });
    await render(hub.api);
    await press('Receive');
    pick(0, 'CHICKEN', '20');
    expect(field('total'), 'one item: no total is asked').toBeNull();
    pick(1, 'ONION', '10');
    type('total', '2,000');
    m!.click($$('.inv-rr__x')[1]!);
    const box = field('total');
    act(() => box.focus());
    type('total', '');
    expect(field('total'), 'the same box').toBe(box);
    expect(document.activeElement).toBe(box);
    type('total', '14,000');
    expect(state()).toContain('Adds up to the bill.');
    await press('Save');
    expect(hub.sent('receive')[0]).toMatchObject({ bill_total_minor: '1400000', lines: [{ price_total_minor: '1400000' }] });
  });

  it('rounded by the seller: a match that can be taken back; an item with no rate is named', async () => {
    const hub = fakeHub({ day: [ok(day())] });
    await render(hub.api);
    await press('Receive');
    pick(0, 'CHICKEN', '20');
    pick(1, 'GINGER', '2');
    type('total', '15,000');
    expect(state()).toBe('No rate: Ginger. The others make Rs 14,000 of Rs 15,000.');
    type('price.1', '1,020');
    await press('Rounded by the seller: Rs 20');
    expect(state()).toContain('Adds up to the bill.');
    await press('Take back');
    expect(state()).toContain('Whose rate changed?');
    await press('Rounded by the seller: Rs 20');
    await press('Save');
    expect(hub.sent('receive')[0]).toMatchObject({ bill_total_minor: '1500000', rounded: true, lines: [{ price_total_minor: '1400000' }, { price_total_minor: '102000' }] });
  });

  it('[E5-15] a rate that looks wrong is asked, line after line; "Change it" goes to its rate; the bill is asked last', async () => {
    const price = (id: string) => refused(422, 'INVENTORY_LARGE_PRICE', { line_no: 1, stock_item_id: id, display_per: { unit: 'kg', minor: '700000' }, reference: id === 'CHICKEN' ? { kind: 'last_delivery', display_per: { unit: 'kg', minor: '70000' }, business_date: '2026-12-20' } : { kind: 'set_price', display_per: { unit: 'kg', minor: '10000' } } });
    const hub = fakeHub({ day: [ok(day())], receive: [price('CHICKEN'), price('CHICKEN'), price('ONION'), refused(422, 'INVENTORY_BILL_MISMATCH', { bill_total_minor: '700000', items_total_minor: '720000', unpriced: 0 }), ok({ grn_id: 'G', lines: [] })] });
    await render(hub.api);
    await press('Receive');
    pick(0, 'CHICKEN', '20');
    type('rate.0', '7,000');
    pick(1, 'ONION', '1');
    type('rate.1', '7,000');
    await press('Save');
    expect(dialog()).toContain('Rs 7,000 per kg. Sure?');
    expect(dialog()).toContain('Chicken was Rs 700 per kg last time (20 Dec).');
    await press('Change it');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(field('rate.0'));
    await press('Save');
    await press('Yes, Rs 7,000');
    expect(dialog()).toContain('Onions: your set price is Rs 100 per kg.');
    await press('Yes, Rs 7,000');
    expect(dialog()).toContain('The items make Rs 7,200, the bill says Rs 7,000. Save anyway?');
    await press('Save anyway');
    const last = hub.sent('receive').at(-1);
    expect(last).toMatchObject({ confirm_bill_difference: true, lines: [{ confirm_large_price: true }, { confirm_large_price: true }] });
    expect(m!.text()).toContain('Saved');
  });
});

const chicken90 = receipt({ event_id: 'R90', supplier: 'Al-Karim', lines: [receiptLine({ stock_item_id: 'CHICKEN', name: 'Chicken' })] });
const veg = receipt({ event_id: 'RVEG', supplier: null, reversible: true, bill_total_minor: '500000', lines: [receiptLine({ stock_item_id: 'TOMATO', name: 'Tomatoes', qty_num: 12, qty_stock_units: 12_000, price_total_minor: '192000' }), receiptLine({ line_no: 2, stock_item_id: 'ONION', name: 'Onions', qty_num: 10, qty_stock_units: 10_000 })] });

const priced2 = { ...veg, lines: [veg.lines[0]!, { ...veg.lines[1]!, price_total_minor: '308000' }] };

describe('[08 #80; E5-16, E5-17] Deliveries, and an amount added later', () => {
  it('the row says how many; the page shows them; adding an amount says what the cost is now', async () => {
    const cost = (minor: string) => ({ unit_cost_micro: '1', source: 'mwa', display_per: { unit: 'kg', minor } });
    const hub = fakeHub({ day: [ok(day())], receipts: [missing(chicken90, veg)], price: [ok({ event_id: 'R90', price_event_id: 'P', items: [{ stock_item_id: 'CHICKEN', before: cost('70000'), after: cost('71200') }] })] });
    await render(hub.api);
    await press('2 deliveries have no bill amount');
    expect(btn('Amount missing (2)')!.getAttribute('aria-pressed')).toBe('true');
    const [a, b] = $$('[data-receipt]');
    expect(a!.textContent).toContain('Al-Karim');
    expect(a!.textContent).toContain('9 Dec · Received by Bilal');
    expect(a!.textContent).toContain('No amount');
    expect(b!.textContent).toContain('No supplier name');
    expect(b!.textContent).toContain('Rate not confirmed');
    expect(b!.textContent).toContain('Rs 5,000');
    expect(btn('Undo', '[data-receipt="R90"]')).toBeUndefined();
    expect(btn('Undo', '[data-receipt="RVEG"]')).toBeDefined();
    await press('Add amount', '[data-receipt="R90"]');
    expect(m!.text()).toContain('Delivery of 9 Dec · Al-Karim');
    expect(field('qty.0'), 'the quantity is not a box').toBeNull();
    await press('Save');
    expect(m!.text()).toContain('Type the amount or the bill total.');
    expect(hub.sent('price')).toEqual([]);
    type('rate.0', '720');
    expect(field('price-note')).toBeNull();
    await press('Save');
    expect(hub.sent('price')).toEqual([{ event_id: 'R90', seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: '6480000' }] }]);
    expect($('.inv__settled')!.textContent).toBe("Saved. Today's cost of Chicken is now Rs 712 / kg.");
    expect($$('[data-receipt]'), 'back in the list').toHaveLength(2);
  });

  it('QA P5-01: "Type the amount or the bill total." goes when the total, or the amount of any item, is typed', async () => {
    const two = receipt({ event_id: 'R2', lines: [receiptLine({ line_no: 1 }), receiptLine({ line_no: 2, stock_item_id: 'ONION', name: 'Onions' })] });
    for (const [box, text] of [['total', '4,650'], ['price.1', '900'], ['rate.0', '720']] as const) {
      const hub = fakeHub({ day: [ok(day())], receipts: [missing(two)] });
      await render(hub.api);
      await press('1 delivery has no bill amount');
      await press('Add amount');
      await press('Save');
      expect(m!.text()).toContain('Type the amount or the bill total.');
      expect(field('price.0').getAttribute('aria-invalid')).toBe('true');
      type(box, text);
      expect(m!.text(), box).not.toContain('Type the amount or the bill total.');
      expect(field('price.0').getAttribute('aria-invalid'), box).toBeNull();
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  it('QA P5-05: an amount never breaks from its "Rs" or its unit: the saved line, the question', async () => {
    const cost = (minor: string) => ({ unit_cost_micro: '1', source: 'mwa', display_per: { unit: 'piece', minor } });
    const hub = fakeHub({ day: [ok(day())], receipts: [missing(veg)], price: [ok({ event_id: 'RVEG', price_event_id: 'P', items: [{ stock_item_id: 'TOMATO', before: cost('1250'), after: cost('1350') }] })] });
    await render(hub.api);
    await press('1 delivery has no bill amount');
    await press('Add amount');
    setLanguage('ur');
    type('price.0', '');
    type('price-note', 'x');
    m!.click($$('.inv-ft .btn--primary')[0]!);
    await flush();
    await flush();
    expect($('[role="dialog"] h2 .inv-price')!.textContent).toBe('Rs 1,920');
    m!.click($$('[role="dialog"] button').find((x) => x.textContent === t('inventory.gone.yes'))!);
    await flush();
    await flush();
    expect($('.inv__settled .inv-price')!.textContent).toBe('Rs 13.50 / عدد');
  });

  it('a stored amount changed asks why, and one taken away is asked first', async () => {
    const hub = fakeHub({ day: [ok(day())], receipts: [missing(veg)] });
    await render(hub.api);
    await press('1 delivery has no bill amount');
    await press('Add amount');
    expect([field('price.0').value, field('total').value]).toEqual(['1,920', '5,000']);
    type('price.0', '');
    await press('Save');
    expect(m!.text()).toContain('Write why');
    type('price-note', 'wrong delivery');
    await press('Save');
    expect(dialog()).toContain('Rs 1,920 for Tomatoes will be gone. Take it out?');
    await press('Go back');
    expect(hub.sent('price')).toEqual([]);
    await press('Save');
    await press('Take it out');
    expect(hub.sent('price')).toEqual([{ event_id: 'RVEG', seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: null }], note: 'wrong delivery' }]);
    expect($('.inv__settled')!.textContent).toBe("Saved. Today's cost does not change.");
  });

  it('a typed bill total stays when only the rounding changed under it', () => {
    const typed = { ...goodsOfReceipt(veg), total: '5,100' };
    expect(afterChange(typed, veg, { ...veg, rounded: true }).total).toBe('5,100');
    expect(afterChange(goodsOfReceipt(priced2), priced2, { ...priced2, rounded: true })).toMatchObject({ total: '5,000', rounded: '0' });
  });

  it('someone else added an amount: read again; what was typed on the other lines stays', async () => {
    const now = { ...veg, price_event_id: 'P7', lines: [{ ...veg.lines[0]!, price_total_minor: '200000' }, veg.lines[1]!] };
    const hub = fakeHub({ day: [ok(day())], receipts: [missing(veg)], receipt: [ok({ total: 1, receipts: [now], next_cursor: null })], price: [refused(409, 'INVENTORY_PRICE_CHANGED', { event_id: 'RVEG' }), ok({ event_id: 'RVEG', price_event_id: 'P8', items: [] })] });
    await render(hub.api);
    await press('1 delivery has no bill amount');
    await press('Add amount');
    type('price.1', '3,000');
    await press('Save');
    expect(m!.text()).toContain('Someone just added an amount to this delivery. Look at it again.');
    expect([field('price.0').value, field('price.1').value, field('total').value]).toEqual(['2,000', '3,000', '5,000']);
    await press('Save');
    expect(hub.sent('price')[1]).toEqual({ event_id: 'RVEG', seen_price_event_id: 'P7', lines: [{ line_no: 2, price_total_minor: '300000' }] });
  });

  it('no day open: the row, the page and an amount work; no answer → the card, and "Try again" is the same command', async () => {
    const hub = fakeHub({ day: [noDay], receipts: [missing(chicken90)], price: [lost, ok({ event_id: 'R90', price_event_id: 'P', items: [] })] });
    // the hub knows the receipt's own day
    await render({ ...hub.api, day: (id) => (id === null ? hub.api.day(null) : Promise.resolve(ok(day({ day_state: 'closed' })))) });
    expect(m!.text()).toContain('Start the day first');
    await press('1 delivery has no bill amount');
    await press('Add amount');
    expect(m!.text()).toContain('Sheets already closed do not change.');
    type('price.0', '64,800');
    await press('Save');
    expect($('[data-entry]')!.textContent).toContain('Bill amount · Chicken 90 kg');
    await press('Try again');
    const ids = hub.ids('price');
    expect(ids[1]).toBe(ids[0]);
    expect($('[data-entry]')).toBeNull();
    expect($('.inv__settled')!.textContent).toBe("Saved. Today's cost does not change.");
  });

  it('all have their amount; a failed read is a row without a number; no receiving right → no button', async () => {
    await render(fakeHub({ day: [ok(day())] }).api);
    await press('Deliveries');
    expect(m!.text()).toContain('Every delivery has its amount.');
    m!.unmount();
    m = null;
    await render(fakeHub({ day: [ok(day())], receipts: [lost, missing(chicken90)] }).api, me({ 'count-inventory': ALLOW }));
    await press('Deliveries');
    expect($$('[data-receipt]')).toHaveLength(1);
    expect(btn('Add amount')).toBeUndefined();
  });

  it('QA P5-02: Back and Save return to the tab, as far as it was open, Back at the card one came from; a new opening starts at "Amount missing"', async () => {
    const priced = (n: number) => receipt({ event_id: `P${n}`, supplier: `Trader ${n}`, lines: [receiptLine({ price_total_minor: '100000' })] });
    const all = Array.from({ length: 23 }, (_, i) => priced(i));
    const hub = fakeHub({ day: [ok(day())], price: [ok({ event_id: 'P21', price_event_id: 'E', items: [] })] });
    const asked: Array<{ show?: string; limit?: number }> = [];
    hub.api.receipts = async (q) => {
      asked.push(q as { show?: string; limit?: number });
      const { show, limit = 20, cursor } = q as { show?: string; limit?: number; cursor?: string };
      if (show === 'missing') return missing(chicken90);
      const from = cursor === undefined ? 0 : Number(cursor);
      return ok({ total: 23, receipts: all.slice(from, from + limit), next_cursor: from + limit < 23 ? String(from + limit) : null });
    };
    const seen: Array<string | null> = [];
    const was = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.getAttribute('data-receipt'));
    };
    try {
      await render(hub.api);
      await press('1 delivery has no bill amount');
      await press('All');
      await press('Show more');
      expect($$('[data-receipt]')).toHaveLength(23);
      const there = () => [btn('All')!.getAttribute('aria-pressed'), $$('[data-receipt]').length, seen.at(-1)];
      await press('Change amount', '[data-receipt="P21"]');
      m!.click($('.inv-bar__back')!);
      await flush();
      await flush();
      expect(there(), 'Back').toEqual(['true', 23, 'P21']);
      await press('Change amount', '[data-receipt="P21"]');
      type('price.0', '1,100');
      type('price-note', 'typed wrong');
      await press('Save');
      expect($('.inv__settled')).not.toBeNull();
      expect(there(), 'Save: the green line on top is in view, not the card').toEqual(['true', 23, null]);
      // a read later on does not move the page
      const n = seen.length;
      await act(async () => void window.dispatchEvent(new Event('focus')));
      await flush();
      expect(seen).toHaveLength(n);
      m!.click($('.inv-bar__back')!);
      await flush();
      await press('1 delivery has no bill amount');
      expect(btn('All')!.getAttribute('aria-pressed')).toBe('false');
    } finally {
      if (was === undefined) delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      else Object.defineProperty(Element.prototype, 'scrollIntoView', was);
    }
  });

  it('QA P5-12: a correction opened from Deliveries says "Deliveries" on its way back', async () => {
    await render(fakeHub({ day: [ok(day())], receipts: [missing(veg)] }).api);
    await press('1 delivery has no bill amount');
    await press('Undo', '[data-receipt]');
    type('undo-note', 'x');
    await press('Enter the correct amount');
    expect($('.inv-bar h1')!.textContent).toBe('Enter the correct amount');
    expect($('.inv-bar__back')!.textContent).toBe('Deliveries');
    m!.click($('.inv-bar__back'));
    await flush();
    await flush();
    expect($$('[data-receipt]')).toHaveLength(1);
  });

  it('Undo under Deliveries: the same dialog', async () => {
    const hub = fakeHub({ day: [ok(day())], receipts: [missing(veg)] });
    await render(hub.api);
    await press('1 delivery has no bill amount');
    await press('Undo', '[data-receipt]');
    expect(dialog()).toContain('Tomatoes 12 kg, Onions 10 kg');
    type('undo-note', 'twice');
    await press('Undo', '[role="dialog"]');
    expect(hub.sent('reverse')).toEqual([{ event_id: 'RVEG', note: 'twice' }]);
    expect($('.inv__settled')!.textContent).toBe('Saved');
  });
});

describe('[08 #80; E5-18] a corrected receipt keeps its amounts', () => {
  const own = day({ my_entries: [{ event_id: 'RVEG', type: 'GoodsReceived', summary: 'Tomatoes 12000 g', reversible: true }] });
  const priced = { ...veg, lines: [veg.lines[0]!, { ...veg.lines[1]!, price_total_minor: '308000' }] };
  const open = async (hub: ReturnType<typeof fakeHub>) => {
    await render(hub.api);
    expect($('.inv__entry .inv-price')!.textContent, 'QA P5-13: a weight and its unit are one piece').toBe('12000 g');
    await press('Undo');
    expect($('[role="dialog"] .inv-price')!.textContent).toBe('12000 g');
    await press('Enter the correct amount');
    expect(dialog(), 'why comes first').toContain('Write why');
    type('undo-note', 'typed wrong');
    await press('Enter the correct amount');
  };
  it('QA P5-07: the page and the button to it have the words of picture 26 in Urdu', async () => {
    await open(fakeHub({ day: [ok(own)], receipt: [ok({ total: 1, receipts: [priced], next_cursor: null })] }));
    setLanguage('ur');
    type('qty.0', '10');
    expect($('.inv-bar h1')!.textContent).toBe('صحیح مقدار لکھیں');
  });

  it('filled; the weight changed: the amount leads; a row taken out is asked', async () => {
    const hub = fakeHub({ day: [ok(own)], receipt: [ok({ total: 1, receipts: [priced], next_cursor: null })] });
    await open(hub);
    expect($('.inv-bar__back')!.textContent).toBe('Inventory');
    expect([field('qty.0').value, field('price.0').value, field('price.1').value, field('total').value]).toEqual(['12', '1,920', '3,080', '5,000']);
    type('qty.0', '10');
    expect([field('rate.0').value, field('price.0').value]).toEqual(['192', '1,920']);
    m!.click($('[data-line="1"] .inv-rr__x'));
    type('total', '1,920');
    await press('Save');
    expect(dialog()).toContain('Rs 3,080 for Onions will be gone. Take it out?');
    await press('Take it out');
    expect(hub.sent('reverse')).toEqual([
      { event_id: 'RVEG', note: 'typed wrong', replacement: { lines: [{ stock_item_id: 'TOMATO', unit_name: 'kg', qty_num: 10, qty_den: 1, price_total_minor: '192000', from_line_no: 1 }], bill_total_minor: '192000', seen_price_event_id: null, confirm_price_removed: true } },
    ]);
  });
  it('a correction stored before the update does not know its receipt: a question of the hub opens the Undo again', async () => {
    const wrong = refused(422, 'INVENTORY_LARGE_PRICE', { line_no: 1, stock_item_id: 'CHICKEN', display_per: { unit: 'kg', minor: '1' }, reference: { kind: 'set_price', display_per: { unit: 'kg', minor: '2' } } });
    const hub = fakeHub({ day: [ok(own)], receipt: [ok({ total: 1, receipts: [priced], next_cursor: null })], reverse: [lost, wrong] });
    await open(hub);
    await press('Save');
    const key = 'pos.inventory.entry.B1';
    const e = JSON.parse(window.localStorage.getItem(key)!) as { draft: { form: { receipt?: unknown } } };
    delete e.draft.form.receipt;
    window.localStorage.setItem(key, JSON.stringify(e));
    m!.unmount();
    m = null;
    await render(hub.api);
    await press('Try again');
    expect(dialog()).toContain('Tomatoes 12000 g');
    expect(field('undo-note').value).toBe('typed wrong');
    expect(btn('Enter the correct amount')).toBeDefined();
  });
  it('[08 #82a; E5-21] who may not receive: Undo of a delivery or a transfer has no "Enter the correct amount", a waste has it; who may receive has it everywhere', async () => {
    const entry = (event_id: string, type: string) => ({ event_id, type, summary: 'Chicken 2 kg', reversible: true }) as InventoryDayResponse['my_entries'][number];
    const mine = day({ my_entries: [entry('E1', 'GoodsReceived'), entry('E2', 'StockTransferReceived'), entry('E3', 'WasteRecorded')] });
    for (const [perms, want] of [[noReceive, [false, false, true]], [KEEPER, [true, true, true]]] as const) {
      const hub = fakeHub({ day: [ok(mine)] });
      await render(hub.api, me(perms));
      const got: boolean[] = [];
      // the newest stands first
      for (const i of [2, 1, 0]) {
        m!.click($$('.inv__entry .inv__undo')[i]!);
        await flush();
        expect(field('undo-note')).not.toBeNull();
        got.push(btn('Enter the correct amount', '[role="dialog"]') !== undefined);
        await press('Cancel', '[role="dialog"]');
      }
      expect(got).toEqual(want);
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });
  it('[08 #82a; E5-21] the right taken away while a correction is open: the hub says so, the form stays; opened again it is Undo alone', async () => {
    const hub = fakeHub({ day: [ok(own)], receipt: [ok({ total: 1, receipts: [priced], next_cursor: null })], reverse: [refused(403, 'PERMISSION_DENIED', { reason: 'may_not_receive' })] });
    await open(hub);
    type('qty.0', '10');
    await press('Save');
    expect(m!.text()).toContain('Not allowed for you');
    expect(field('qty.0').value).toBe('10');
    await render(hub.api, me(noReceive));
    expect(field('qty.0').value, 'the form stays').toBe('10');
    m!.click($('.inv-bar__back'));
    await flush();
    await press('Undo');
    expect(field('qty.0')).toBeNull();
    expect(field('undo-note').value).not.toBe('');
    expect(btn('Enter the correct amount', '[role="dialog"]')).toBeUndefined();
    await press('Undo', '[role="dialog"]');
    expect(hub.sent('reverse').at(-1)).toEqual({ event_id: 'RVEG', note: expect.any(String) });
  });
  it('the receipt cannot be read: said, and Undo alone still works', async () => {
    const hub = fakeHub({ day: [ok(own)], receipt: [lost] });
    await open(hub);
    expect(dialog()).toContain('This delivery could not be read. Try again.');
    await press('Undo', '[role="dialog"]');
    expect(hub.sent('reverse')).toEqual([{ event_id: 'RVEG', note: 'typed wrong' }]);
  });
});

describe('[08 #80; E5-19] Close sheet', () => {
  it('names tonight\'s ingredients with no amount; "Add amount" and Back return to Close', async () => {
    const other = receipt({ event_id: 'RX', lines: [receiptLine({ stock_item_id: 'FLOUR', name: 'Flour' })] });
    const hub = fakeHub({ day: [ok(day({ day_state: 'closed' }))], receipts: [missing(other, chicken90)] });
    await render(hub.api, me(MANAGER));
    m!.click($('.inv__closeopen'));
    await flush();
    expect($('.inv__nobill')!.textContent).toContain('No bill amount: Chicken 90 kg (9 Dec).');
    expect($('.inv__nobill .inv-price')!.textContent, 'QA P5-13').toBe('90 kg');
    await press('Add amount', '.inv__nobill');
    expect(m!.text()).toContain('Delivery of 9 Dec');
    expect($('.inv-bar__back')!.textContent, 'QA P5-12: the way back says where it goes').toBe('Close sheet');
    m!.click($('.inv-bar__back'));
    await flush();
    expect($('.inv__nobill')).not.toBeNull();
  });
  it('more than one page of deliveries without an amount: tonight\'s is named too', async () => {
    const old = receipt({ event_id: 'ROLD', lines: [receiptLine({ stock_item_id: 'FLOUR', name: 'Flour' })] });
    const hub = fakeHub({ day: [ok(day({ day_state: 'closed' }))] });
    const api: InventoryApi = { ...hub.api, receipts: (q) => ('cursor' in q ? hub.api.receipts(q).then(() => ok({ total: 51, receipts: [chicken90], next_cursor: null })) : Promise.resolve(ok({ total: 51, receipts: [old], next_cursor: 'C2' }))) };
    await render(api, me(MANAGER));
    expect(hub.sent('receipts'), 'the home needs only the number').toEqual([]);
    m!.click($('.inv__closeopen'));
    await flush();
    await flush();
    expect(hub.sent('receipts')).toEqual([{ show: 'missing', limit: 50, cursor: 'C2' }]);
    expect($('.inv__nobill')!.textContent).toContain('No bill amount: Chicken 90 kg (9 Dec).');
  });
});

describe('[08 #80; E5-20] the refused delivery: only its bill', () => {
  const NIGHT = { id: DAY_ID, date: '2026-12-09' };
  const form = { kind: 'receive', supplier: 'Al-Karim', supplier_id: 'KARIM', lines: [{ stock_item_id: 'CHICKEN', unit: 'kg', qty: '20', pieces: '', price: '14,000' }] };
  const notice = { command_id: 'C1', cmd: 'receive', day: NIGHT, closed: true, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'CHICKEN', name: 'Chicken', qty: '20 kg' }], form };
  const count = { qty_stock_units: 9_000, is_estimated: false, counted_by_name: 'Bilal', counted_at: NOW };
  const night = (counted: boolean) => day({ day_state: 'closed', a_items: day().a_items.map((x) => (x.stock_item_id === 'CHICKEN' ? { ...x, count: counted ? count : null } : x)) });
  const button = "It was in last night's count: save only the bill";
  it('counted that night: the button opens the bill, filled; saved → the card ends', async () => {
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify(notice));
    const hub = fakeHub({ day: [ok(night(true))], receive: [refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { reason: 'item_not_counted', stock_item_ids: ['CHICKEN'] }), ok({ grn_id: 'G', lines: [] })] });
    await render(hub.api, me(KEEPER, 'S-IMRAN'));
    expect($('[data-refused] .inv-price')!.textContent, 'QA P5-13').toBe('20 kg');
    await press(button);
    expect(m!.text()).toContain("For 9 Dec. These items are already in the count, so today's stock does not grow.");
    expect([field('qty.0').value, field('price.0').value, $('[data-supplier-pick] b')!.textContent]).toEqual(['20', '14,000', 'Al-Karim']);
    await press('Save');
    expect(m!.text()).toContain('Chicken was not counted on 9 Dec. Enter it under Receive.');
    await press('Save');
    expect(hub.sent('receive')[1]).toEqual({ supplier_id: 'KARIM', settle: 'later', lines: [{ stock_item_id: 'CHICKEN', unit_name: 'kg', qty_num: 20, qty_den: 1, price_total_minor: '1400000' }], counted_day_id: DAY_ID });
    expect($('.inv__settled')!.textContent).toBe('Bill saved for 9 Dec.');
    expect($('[data-refused]')).toBeNull();
    expect(window.localStorage.getItem('pos.inventory.refused.B1')).toBeNull();
  });
  it('QA 26b (as P5-01): the line that names an item goes when that item is taken out, not when another one is', async () => {
    const two = { ...notice, form: { ...notice.form, lines: [...notice.form.lines, { stock_item_id: 'ONION', unit: 'kg', qty: '5', pieces: '', price: '500' }] } };
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify(two));
    const hub = fakeHub({ day: [ok(night(true))], receive: [refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { reason: 'item_not_counted', stock_item_ids: ['CHICKEN'] })] });
    await render(hub.api, me(KEEPER, 'S-IMRAN'));
    await press(button);
    await press('Save');
    const line = 'Chicken was not counted on 9 Dec.';
    expect(m!.text()).toContain(line);
    type('price.1', '600');
    expect(m!.text(), 'the item is still there').toContain(line);
    m!.click($('[data-line="0"] .inv-rr__x'));
    expect(m!.text()).not.toContain(line);
  });
  it('the bill opened over a half-typed amount: the amount is there again afterwards', async () => {
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify(notice));
    await render(fakeHub({ day: [ok(night(true))], receipts: [missing(chicken90)] }).api);
    await press('1 delivery has no bill amount');
    await press('Add amount');
    type('price.0', '64,800');
    await press(button);
    expect(field('price.0').value).toBe('14,000');
    await press('Cancel');
    await press('Add amount');
    expect(field('price.0').value).toBe('64,800');
  });
  it('the bill opened over a correction: it is in front, and the correction is kept', async () => {
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify(notice));
    await render(fakeHub({ day: [ok(night(true))], receipts: [missing(veg)], receipt: [ok({ total: 1, receipts: [priced2], next_cursor: null })] }).api);
    await press('1 delivery has no bill amount');
    await press('Undo', '[data-receipt]');
    type('undo-note', 'typed wrong');
    await press('Enter the correct amount');
    type('qty.0', '10');
    await press(button);
    expect(m!.text()).toContain('These items are already in the count');
    expect(field('qty.0').value).toBe('20');
  });
  it('not counted that night, or no right to receive: no button', async () => {
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify(notice));
    await render(fakeHub({ day: [ok(night(false))] }).api);
    expect(btn(button)).toBeUndefined();
    m!.unmount();
    m = null;
    await render(fakeHub({ day: [ok(night(true))] }).api, me({ 'count-inventory': ALLOW }));
    expect($('[data-refused]')).not.toBeNull();
    expect(btn(button)).toBeUndefined();
  });
});
