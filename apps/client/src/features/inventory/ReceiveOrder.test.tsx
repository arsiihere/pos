import type { InventoryDayResponse, PurchaseOrderResponse, PurchaseOrderWire } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Resolution } from '../staff/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { order, orderPage, TODAY } from '../purchase/test-fixtures';
import type { InventoryApi } from './api';
import { InventoryScreen } from './InventoryScreen';
import { ALLOW, CONFIG_WITH_KINDS, DAY_ID, dayView, fakeHub, KEEPER, lost, NO_ORDERS, NOW, ok, receipt, receiptLine, refused, setValue, shellFor } from './test-fixtures';

// 15 v0.3 O-18 – O-29 (08e Phase 8B, pictures 56 – 58, 63, 64): Receive with an order.

let m: Mounted | null = null;
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  m?.unmount();
  m = null;
  document.querySelectorAll('.dlg, .scrim').forEach((x) => x.remove());
  setLanguage('en');
  window.localStorage.clear();
});

type A = InventoryDayResponse['a_items'][number];
const beef = dayView().a_items.find((x) => x.stock_item_id === 'BEEF')!;
const goods = (id: string, name: string): A => ({ ...beef, stock_item_id: id, name, code: null, count: null, last_delivery: null });
const DAY = ok(dayView({ a_items: [goods('CH', 'Chicken'), goods('ON', 'Onion'), goods('FLOUR', 'Flour')] }));
type OL = PurchaseOrderWire['lines'][number];
const line = (no: number, id: string, name: string, kg: number, rate: number | null, over: Partial<OL> = {}): OL => ({ order_line_id: `L${no}-${id}`, stock_item_id: id, name, stock_unit: 'g', qty: kg * 1000, proposed_qty: null, rate_minor: rate, closed_reason: null, pack_qty: null, arrived: 0, rest: kg * 1000, ...over });
const mine = (no: number, over: Partial<PurchaseOrderWire> = {}): PurchaseOrderWire => order(no, { supplier_id: 'KARIM', supplier_name: 'Al-Karim', due_date: TODAY, lines: [line(no, 'CH', 'Chicken', 12, 170_000)], ...over });
const O41 = mine(41);
const TWO = mine(41, { lines: [line(41, 'CH', 'Chicken', 12, 170_000), line(41, 'ON', 'Onion', 10, 15_000)] });

interface Set_ {
  open?: PurchaseOrderWire[];
  receive?: PurchaseOrderWire[];
  pages?: Record<string, PurchaseOrderResponse[]>;
  filled?: boolean;
  perms?: Record<string, Resolution>;
  screens?: string[];
}
/** who receives and may order too (O-36) */
const ORDERS: Record<string, Resolution> = { ...KEEPER, 'order-stock': ALLOW };
let live: ((x: { kind: string }) => void)[] = [];
async function render(api: InventoryApi, { open = [O41], receive = open, pages = {}, filled = false, perms = ORDERS, screens }: Set_ = {}) {
  m ??= mount();
  const snapshot = { ...CONFIG_WITH_KINDS, engine_settings: { receive_prefilled: filled } };
  const base = shellFor(perms, 'S-BILAL', snapshot);
  const query = async (path: string) => {
    if (path === '/queries/forms') return NO_ORDERS; // 17 C-25: no forms here
    if (path.startsWith('/queries/purchase-orders')) return ok({ today: TODAY, orders: path.includes('state=receive') ? receive.filter((o) => path.includes(`supplier_id=${o.supplier_id}`)) : open });
    const id = decodeURIComponent(path.split('order_id=')[1] ?? '');
    const q = pages[id];
    if (q !== undefined) return ok(q.length > 1 ? q.shift()! : q[0]!);
    return ok(orderPage([...open, ...receive].find((o) => o.order_id === id)!));
  };
  const s = { ...base, screens, api: { query }, live: { part: () => null, subscribe: (f: (x: { kind: string }) => void) => (live.push(f), () => void (live = live.filter((x) => x !== f))) } } as unknown as Shell;
  m.render(
    <ShellContext.Provider value={s}>
      <InventoryScreen api={api} />
    </ShellContext.Provider>,
  );
  await settle();
}
const settle = async () => {
  for (let i = 0; i < 8; i += 1) await flush();
};
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const field = (name: string) => $(`[name="${name}"]`) as HTMLInputElement;
const plain = (x: string | null | undefined) => (x ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const said = () => plain(document.body.textContent);
const tap = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  m!.click(el!);
  await settle();
};
const press = (label: string, within = 'body') => tap([...document.querySelectorAll(`${within} button`)].filter((x) => plain(x.textContent).trim() === label).at(-1));
const write = async (name: string, value: string) => {
  act(() => field(name).focus());
  setValue(field(name), value);
  act(() => field(name).blur());
  await settle();
};
const itCame = (no = 41) => tap($(`[data-came-order="${no}"] button`));
const sent = (hub: ReturnType<typeof fakeHub>) => hub.sent('receive') as Record<string, unknown>[];
const hubOf = (over: Parameters<typeof fakeHub>[0] = {}) => fakeHub({ day: [DAY], ...over });
const seen = (o: PurchaseOrderWire) => ({ order_id: o.order_id, seen_seq: o.last_seq });

describe('15 O-18a: the receiver writes the weight', () => {
  it('the ordered weight stands nowhere until a number is written and its box is left', async () => {
    const hub = hubOf();
    await render(hub.api);
    expect(plain($('[data-came-order="41"]')!.textContent)).toContain('Al-Karim');
    expect(plain($('[data-came-order="41"]')!.textContent)).not.toMatch(/12/);
    await itCame();
    expect(plain($('.og-recv h2')!.textContent)).toBe('Order 41 · Al-Karim');
    expect(said()).toContain('Weigh it and write what came.');
    expect(field('qty.0').value).toBe('');
    expect(plain($('.inv-pg--order')!.textContent)).not.toMatch(/12|less|more/);
    act(() => field('qty.0').focus());
    setValue(field('qty.0'), '11');
    await settle();
    expect($('[data-diff]')).toBeNull();
    expect(plain($('.inv-pg--order')!.textContent)).not.toMatch(/ordered 12/);
    act(() => field('qty.0').blur());
    await settle();
    expect(plain($('[data-item="CH"]')!.textContent)).toContain('ordered 12 kg');
    expect(plain($('[data-diff]')!.textContent)).toBe('1 kg less');
    expect(said()).not.toContain('Weigh it and write what came.');
    await press('Save, bill later');
    expect(sent(hub)[0]).toMatchObject({ supplier_id: 'KARIM', settle: 'later', lines: [{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 11, qty_den: 1 }], purchase: { orders: [seen(O41)] } });
    expect((sent(hub)[0]!['lines'] as object[])[0]).not.toHaveProperty('price_total_minor');
  });
  it('an empty box is not saved, and names its item; "Did not come" is an answer', async () => {
    const hub = hubOf();
    await render(hub.api, { open: [TWO] });
    await itCame();
    await write('qty.0', '12');
    await press('Save, bill later');
    expect(sent(hub)).toHaveLength(0);
    expect(said()).toMatch(/Onion/);
    expect($('.og-box.is-bad input')!.getAttribute('name')).toBe('qty.1');
    await tap($('[data-item="ON"] [data-absent]'));
    await press('Save, bill later');
    expect(sent(hub)[0]!['lines']).toEqual([{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 12, qty_den: 1 }]);
  });
  it('[QA P8B-17] the red line goes when its item is answered with "Did not come"', async () => {
    await render(hubOf().api, { open: [TWO] });
    await itCame();
    await write('qty.0', '12');
    await press('Save, bill later');
    expect(said()).toContain('Onion: write what came');
    await tap($('[data-item="ON"] [data-absent]'));
    expect(said()).not.toContain('write what came');
  });
  it('[QA P8B-04] "Did not come" does not tell what was ordered: not in the rest, not when it is changed, not after "It came"', async () => {
    const hub = hubOf();
    await render(hub.api, { open: [TWO] });
    await itCame();
    await tap($('[data-item="ON"] [data-absent]'));
    const all = () => plain($('.og-recv')!.textContent) + [...document.querySelectorAll('.dlg')].map((x) => plain(x.textContent)).join(' ');
    expect(plain($('[data-rest] b')!.textContent)).toBe('Onion: did not come, comes tomorrow.');
    expect(all()).not.toMatch(/10/);
    await tap($('[data-rest] button'));
    expect(all()).toContain('Onion');
    expect(all()).not.toMatch(/10 ?kg/);
    await tap(document.querySelector('[name="rest"][value="close"]'));
    await tap($('[data-rest-done]'));
    expect(plain($('[data-rest] b')!.textContent)).toBe('Onion will not come.');
    await write('qty.0', '11');
    expect(plain($('[data-rest] b')!.textContent)).toBe('Chicken 1 kg, Onion left, will not come.');
    await tap($('[data-item="ON"] [data-came-after]'));
    expect(plain($('[data-item="ON"]')!.textContent)).not.toMatch(/10/);
  });
  it('the branch fills the weights in: then the rest of what did not come has its weight', async () => {
    await render(hubOf().api, { open: [TWO], filled: true });
    await itCame();
    await tap($('[data-item="ON"] [data-absent]'));
    expect(plain($('[data-rest] b')!.textContent)).toBe('Onion: 10 kg left, comes tomorrow.');
  });
  it('[QA P8B-12] an item that is switched off: it says so, without its weight and without a day', async () => {
    const O = mine(41, { lines: [line(41, 'CH', 'Chicken', 12, 170_000), line(41, 'OFF', 'Gloves', 37, null)] });
    const hub = hubOf();
    await render(hub.api, { open: [O] });
    await itCame();
    expect(plain($('[data-off="OFF"]')!.textContent)).toContain('Gloves is switched off');
    expect($('[data-rest]')).toBeNull();
    expect(plain($('.og-recv')!.textContent)).not.toContain('37');
    await write('qty.0', '11');
    expect(plain($('[data-rest] b')!.textContent)).toBe('Chicken: 1 kg left, comes tomorrow.');
  });
  it('[O-25; QA P8B-46] an item is switched off while the form is kept: it is not asked for any more, the others are saved', async () => {
    for (const wrote of [false, true]) {
      await render(hubOf().api, { open: [TWO] });
      await itCame();
      await write('qty.0', '12');
      if (wrote) await write('qty.1', '9');
      m!.unmount();
      m = null;
      const hub = fakeHub({ day: [ok(dayView({ a_items: [goods('CH', 'Chicken'), goods('FLOUR', 'Flour')] }))] });
      await render(hub.api, { open: [TWO] });
      if ($('.og-recv') === null) await itCame();
      expect(plain($('[data-off="ON"]')!.textContent)).toContain('Onion is switched off');
      expect(field('qty.0').value).toBe('12');
      expect(said().includes('Onion, 9 kg: this will not be saved')).toBe(wrote);
      await press('Save, bill later');
      expect(said()).not.toContain('write what came');
      expect(sent(hub)).toHaveLength(1);
      expect(sent(hub)[0]).toMatchObject({ lines: [{ stock_item_id: 'CH', qty_num: 12 }] });
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });
  it('[QA P8B-13] "Write the bill now" brings the bill into view, once', async () => {
    const seen: string[] = [];
    const had = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.hasAttribute('data-bill-card') ? 'bill' : 'other');
    };
    try {
      await render(hubOf().api);
      await itCame();
      await write('qty.0', '11');
      seen.length = 0;
      await tap($('[data-bill-now]'));
      expect(seen).toEqual(['bill']);
      await write('rate.0', '1750');
      expect(seen).toEqual(['bill']);
    } finally {
      if (had === undefined) delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      else Object.defineProperty(Element.prototype, 'scrollIntoView', had);
    }
  });
  it('an order of 22 items: the two without a row are named without a weight; saved, the order stays with today', async () => {
    const all = Array.from({ length: 22 }, (_, i) => ({ id: `X${i}`, name: `Item ${i + 1}.` }));
    const big = mine(41, { lines: all.map((x) => line(41, x.id, x.name, 37, null)) });
    const hub = fakeHub({ day: [ok(dayView({ a_items: all.map((x) => goods(x.id, x.name)) }))] });
    await render(hub.api, { open: [big], filled: true });
    await itCame();
    expect(plain($('[data-more]')!.textContent)).toBe('Also ordered: Item 21., Item 22.. There is no room for them here. Save this, then tap “It came” again.');
    await write('qty.0', '30');
    expect($('[data-rest]')).toBeNull();
    await press('Save, bill later');
    expect(sent(hub)[0]).toMatchObject({ purchase: { orders: [seen(big)], rest: { due_date: TODAY } } });
    expect(sent(hub)[0]!['lines']).toHaveLength(20);
  });
  it('the branch setting fills the weights in, on the Inventory page too', async () => {
    const hub = hubOf();
    await render(hub.api, { filled: true });
    expect(plain($('[data-came-order="41"]')!.textContent)).toContain('12 kg');
    await itCame();
    expect(field('qty.0').value).toBe('12');
    expect(said()).not.toContain('Weigh it and write what came.');
    await press('Save, bill later');
    expect(sent(hub)[0]!['lines']).toEqual([{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 12, qty_den: 1 }]);
  });
  it('up to 2 % short is all of it: no rest is asked for', async () => {
    await render(hubOf().api);
    await itCame();
    await write('qty.0', '11.8');
    expect($('[data-rest]')).toBeNull();
    await write('qty.0', '11.7');
    expect($('[data-rest]')).not.toBeNull();
  });
  it('without the right to receive there is no "It came"', async () => {
    await render(hubOf().api, { perms: { 'order-stock': ALLOW } });
    expect($('[data-came-order]')).toBeNull();
  });
});

it('[QA P8B-02] goods of an order written on another tablet: the row of the order and the day beside it move together', async () => {
  const open = [mine(41)];
  const hub = hubOf();
  await render(hub.api, { open });
  const days = () => hub.calls.filter((c) => c.m === 'day').length;
  const visible = async () => {
    await act(async () => live.forEach((f) => f({ kind: 'visible' }))); // the orders alone are read by it, as every minute
    await settle();
  };
  const was = days();
  await visible();
  expect(days(), 'nothing came').toBe(was);
  open.splice(0);
  await visible();
  expect($('[data-came-order]')).toBeNull();
  expect(days(), 'the day is read once').toBe(was + 1);
});

it('[QA P8B-02] goods of an order written elsewhere while an inner page was open: Back reads the day again', async () => {
  const open = [mine(41)];
  const hub = hubOf();
  await render(hub.api, { open });
  const days = () => hub.calls.filter((c) => c.m === 'day').length;
  const was = days();
  for (const [gone, reads] of [[false, 0], [true, 1]] as const) {
    await tap($('[data-row="orders"]'));
    expect($('[data-row="orders"]')).toBeNull();
    if (gone) open.splice(0);
    await tap($('.inv-bar__back'));
    await settle();
    expect($('[data-row="orders"]')).not.toBeNull();
    expect(days(), `gone: ${gone}`).toBe(was + reads);
  }
});

describe('15 O-19, O-24: the bill and the rest', () => {
  it('a rate over the order: the difference in words, and what is sent', async () => {
    const hub = hubOf();
    await render(hub.api);
    await itCame();
    await write('qty.0', '11');
    await tap($('[data-bill-now]'));
    expect(field('rate.0').placeholder).toContain('1,700');
    expect($('[data-difference]')).toBeNull();
    await write('rate.0', '1750');
    expect(plain($('[data-difference]')!.textContent)).toBe('1 kg less. Rs 50 per kg dearer: a difference of Rs 550');
    await press('Save', '[data-bill-card]');
    expect(sent(hub)[0]!['lines']).toEqual([{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 11, qty_den: 1, price_total_minor: '1925000' }]);
  });
  it('[QA P8B-07] typed and tapped at once: the box is not left before the tap, so no button moves away under it; the line counts as left', async () => {
    const hub = hubOf();
    await render(hub.api);
    await itCame();
    act(() => field('qty.0').focus());
    setValue(field('qty.0'), '11');
    await settle();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => void $('[data-bill-now]')!.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    expect(said()).toContain('Weigh it and write what came.');
    await tap($('[data-bill-now]'));
    expect($('[data-bill-card]')).not.toBeNull();
    expect(plain($('[data-item="CH"]')!.textContent)).toContain('ordered 12 kg');
    expect(plain($('[data-rest] b')!.textContent)).toContain('1 kg left');
  });
  it('[QA P8B-15] after the tap the weight box is left: what is typed next cannot go into the weight', async () => {
    await render(hubOf().api);
    await itCame();
    for (const sel of ['[data-add]', '[data-bill-now]']) {
      act(() => field('qty.0').focus());
      setValue(field('qty.0'), '11');
      await settle();
      expect(document.activeElement).toBe(field('qty.0'));
      await tap($(sel));
      await act(async () => new Promise((done) => setTimeout(done, 5)));
      expect(document.activeElement, sel).not.toBe(field('qty.0'));
      expect(field('qty.0').value).toBe('11');
    }
    expect($('[data-bill-card]')).not.toBeNull();
  });
  it('[QA P8B-01] the grey of the bill is called the order\'s rate, not last time\'s', async () => {
    await render(hubOf().api);
    await itCame();
    await write('qty.0', '11');
    await tap($('[data-bill-now]'));
    expect(said()).toContain("Grey is the amount at the order's rate. Type the one on the bill.");
    expect(said()).not.toContain('last time');
  });
  it('[QA P8B-03] in Urdu every unit of the page is Urdu, as in pictures 63 and 64', async () => {
    setLanguage('ur');
    await render(hubOf().api);
    await itCame();
    await write('qty.0', '11');
    const boxes = () => [...document.querySelectorAll('.og-box, .kh-amt')].map((x) => plain(x.textContent));
    expect(boxes().length).toBeGreaterThan(0);
    for (const x of boxes()) expect(x).not.toMatch(/[a-z]/i);
    expect(boxes()[0]).toContain('کلو');
    await tap($('[data-bill-now]'));
    expect(plain($('[data-bill-item="CH"]')!.textContent)).toContain('کلو');
    expect(plain($('[data-bill-item="CH"]')!.textContent)).not.toMatch(/kg/);
    await tap($('[data-bad]'));
    expect(document.querySelector('[name="bad-came"]')!.parentElement!.textContent).toBe('کلو');
  });
  it('[QA P8B-01] so too under a bill of two items that does not agree', async () => {
    await render(hubOf().api, { open: [TWO] });
    await itCame();
    await write('qty.0', '12');
    await write('qty.1', '10');
    await tap($('[data-bill-now]'));
    await write('total', '25000');
    expect(said()).toContain("Grey = the order's rate. Type the new rate for the item that changed.");
    expect(said()).not.toContain('last time');
  });
  it('[QA P8B-09] the bill is written later: the difference to the order\'s rate comes with the amount', async () => {
    const r = receipt({ event_id: 'R9', supplier: 'Al-Karim', purchase: { orders: [{ order_id: O41.order_id, order_no: 41, last_seq: 1 }], after: null }, lines: [receiptLine({ stock_item_id: 'CH', name: 'Chicken', qty_num: 11, qty_stock_units: 11_000 })] });
    await render(hubOf({ receipts: [ok({ total: 1, receipts: [r], next_cursor: null })] }).api, { open: [], receive: [O41] });
    await press('1 delivery has no bill amount');
    await press('Add amount');
    expect($('[data-order-rates]')).toBeNull();
    await write('rate.0', '1700');
    expect(plain($('[data-order-rates]')!.textContent)).toBe('order: 1,700');
    await write('rate.0', '1750');
    expect(plain($('[data-order-rates]')!.textContent)).toBe('order: 1,700Rs 50 per kg dearer: a difference of Rs 550');
  });
  it('[QA P8B-30] the goods stand in another unit than the order\'s rate: the rate says its own unit', async () => {
    await render(hubOf().api);
    await itCame();
    act(() => setValue(field('unit.0'), 'g'));
    await settle();
    await write('qty.0', '11000');
    await tap($('[data-bill-now]'));
    await write('rate.0', '1.75');
    expect(plain($('[data-bill-item="CH"]')!.textContent)).toContain('order: 1,700 per kg');
  });
  it('Cancel on the bill keeps the goods and drops the amounts', async () => {
    const hub = hubOf();
    await render(hub.api);
    await itCame();
    await write('qty.0', '11');
    await tap($('[data-bill-now]'));
    await write('rate.0', '1750');
    await tap($('[data-no-bill]'));
    expect($('[data-bill-card]')).toBeNull();
    await press('Save, bill later');
    expect(sent(hub)[0]!['lines']).toEqual([{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 11, qty_den: 1 }]);
  });
  it('the rest comes tomorrow unless something else is picked', async () => {
    const hub = hubOf();
    await render(hub.api);
    await itCame();
    await write('qty.0', '11');
    expect(plain($('[data-rest]')!.textContent)).toMatch(/1 kg.*tomorrow/);
    await tap($('[data-rest] button'));
    expect(said()).toContain('1 kg of 12 kg is left. When does it come?');
    await tap($('.dlg input[name="rest"][value="close"]'));
    await tap($('.dlg input[name="rest_why"][value="elsewhere"]'));
    await tap($('[data-rest-done]'));
    await press('Save, bill later');
    expect(sent(hub)[0]!['purchase']).toEqual({ orders: [seen(O41)], rest: { close: 'elsewhere' } });
  });
});

describe('15 O-26, O-27: bad goods', () => {
  const bad = async (came: string, back: string) => {
    await tap($('[data-item="CH"] [data-bad]'));
    setValue(field('bad-came'), came);
    setValue(field('bad-back'), back);
    await settle();
  };
  it('[QA P8B-22] the weight goes under what was bad: refused at its line, not "all of it was bad"', async () => {
    const hub = hubOf();
    await render(hub.api, { open: [mine(41, { lines: [line(41, 'CH', 'Chicken', 4, 170_000)] })] });
    await itCame();
    await bad('0.5', '0.5');
    await tap($('[data-bad-done]'));
    expect($('[data-nothing]')).not.toBeNull();
    await write('qty.0', '0.3');
    expect($('[data-nothing]')).toBeNull();
    for (const name of ['Save, bill later', 'Write the bill now']) {
      await press(name);
      expect(said()).toContain('Chicken: more bad than came.');
      expect($('.og-box.is-bad input')!.getAttribute('name')).toBe('qty.0');
      expect($('[data-bill-card]')).toBeNull();
    }
    expect(sent(hub)).toHaveLength(0);
    await write('qty.0', '2');
    expect(said()).not.toContain('more bad than came');
    await press('Save, bill later');
    expect(sent(hub)[0]).toMatchObject({ lines: [{ qty_num: 15, qty_den: 10 }], refused: [{ qty_num: 5, qty_den: 10 }] });
  });
  it('only the good goes into the stock, and the bad is sent beside it', async () => {
    const hub = hubOf();
    await render(hub.api, { open: [mine(41, { lines: [line(41, 'CH', 'Chicken', 4, 170_000)] })] });
    await itCame();
    await bad('4', '1');
    expect(said()).toContain('3 kg goes into the stock.');
    expect(said()).toContain('Rs 5,100');
    expect(said()).toMatch(/Rs 6,800.*Rs 2,267 per kg/);
    await tap($('.dlg input[name="charged"][value="yes"]'));
    await tap($('[data-bad-done]'));
    await press('Save, bill later');
    expect(sent(hub)[0]).toMatchObject({ lines: [{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 3, qty_den: 1 }], refused: [{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 1, qty_den: 1, charged: true }] });
  });
  it('[O-26; QA P8B-44] the entry\'s line names what goes into the stock, and the bad beside it', async () => {
    await render(hubOf({ receive: [lost] }).api, { open: [mine(41, { lines: [line(41, 'CH', 'Chicken', 4, 170_000)] })] });
    await itCame();
    await bad('4', '1.5');
    await tap($('[data-bad-done]'));
    await press('Save, bill later');
    expect(plain($('[data-entry] .inv-un__w')!.textContent)).toContain('Receive · Chicken 2.5 kg (1.5 kg bad, sent back) · ');
    // QA P8B-48: the bad beside it is not in the item's own left-to-right piece, or Urdu puts it before the name
    expect(plain($('[data-entry] .inv-un__w bdi[dir="ltr"]')!.textContent)).toBe('Chicken 2.5 kg');
  });
  it('more bad than came is not taken', async () => {
    await render(hubOf().api);
    await itCame();
    await bad('4', '5');
    await tap($('[data-bad-done]'));
    expect($('[data-bad-done]')).not.toBeNull();
    expect($('[data-item="CH"] .kh-wrn')).toBeNull();
  });
  it('[O-36; QA P8B-24] nothing came, and the person may not order: no buttons that the hub refuses, but whom to tell', async () => {
    for (const [perms, may] of [[ORDERS, true], [KEEPER, false]] as const) {
      await render(hubOf().api, { perms });
      await itCame();
      await tap($('[data-item="CH"] [data-absent]'));
      const text = plain($('[data-nothing]')!.textContent);
      expect(text.includes('Pick a new day on the order, or close it.')).toBe(may);
      expect(text.includes('Tell someone who may order goods')).toBe(!may);
      expect($('[data-nothing] button') !== null).toBe(may);
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });
  it('[O-26; QA P8B-18] all of it bad: the supplier\'s page is named only to who has it on this device', async () => {
    for (const [perms, own] of [[{ ...KEEPER, 'manage-suppliers': ALLOW }, true], [KEEPER, false]] as const) {
      await render(hubOf().api, { perms, screens: ['inventory', 'suppliers'] });
      await itCame();
      await bad('12', '12');
      const text = own ? "Write it as a bill on the supplier's page." : 'Tell someone who has the page “Suppliers”';
      expect(plain($('[data-all-bad]')!.textContent)).toContain(text);
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });
  it('all of it bad: nothing to save here, the order gets a day or is closed', async () => {
    const hub = hubOf();
    await render(hub.api);
    await itCame();
    await bad('12', '12');
    expect($('[data-all-bad]')).not.toBeNull();
    await tap($('[data-bad-done]'));
    // no Suppliers on this device: whom to ask (QA P8B-18)
    expect(plain($('[data-nothing]')!.textContent)).toContain('Pick a new day or close the order. Did they take the money? Tell someone who has the page “Suppliers”');
    expect([...document.querySelectorAll('.og-recv__ft button')].map((x) => plain(x.textContent).trim())).toEqual(['Cancel']);
    await press('Close the order');
    expect(($('.dlg input[value="was_bad"]') as HTMLInputElement).checked).toBe(true);
    expect(sent(hub)).toHaveLength(0);
  });
});

describe('15 O-18, O-22, O-23, O-29: which order', () => {
  async function plainGoods(supplier: string, kg: string) {
    await press('Receive');
    act(() => field('supplier').focus());
    await tap($(`[data-pick="${supplier}"]`));
    act(() => field('search.0').focus());
    await tap($('[data-picker="0"] [data-pick="CH"]'));
    setValue(field('qty.0'), kg);
    await settle();
  }
  const OPEN = refused(409, 'PURCHASE_ORDER_OPEN', { orders: [{ order_id: O41.order_id, order_no: 41, due_date: TODAY, last_seq: O41.last_seq }] });

  it('a picked order takes what was typed; "Without an order" is said to the hub', async () => {
    const hub = hubOf();
    await render(hub.api);
    await plainGoods('KARIM', '11');
    await tap($('[data-pick-order="41"]'));
    expect(plain($('.og-recv h2')!.textContent)).toBe('Order 41 · Al-Karim');
    expect(field('qty.0').value).toBe('11');
    await press('Cancel', '.og-recv__ft');
    await plainGoods('KARIM', '3');
    await tap($('[data-pick-order="none"]'));
    await press('Save');
    expect(sent(hub)[0]!['purchase']).toEqual({ separate: true });
  });
  it('[QA P8B-11] the only order, picked in the form, can be taken away again; what was typed stays', async () => {
    const hub = hubOf();
    await render(hub.api);
    await plainGoods('KARIM', '11');
    await tap($('[data-pick-order="41"]'));
    expect($('[data-pick-order="41"]')!.getAttribute('aria-pressed')).toBe('true');
    await tap($('[data-pick-order="41"]'));
    expect($('.og-recv h2')).toBeNull();
    expect(field('qty.0').value).toBe('11');
    await tap($('[data-pick-order="41"]'));
    await tap($('[data-pick-order="none"]'));
    expect(field('qty.0').value).toBe('11');
    await press('Save');
    expect(sent(hub)[0]!['purchase']).toEqual({ separate: true });
  });
  it('"It came" on the only order: no list, the order is the head', async () => {
    await render(hubOf().api);
    await itCame();
    expect($('[data-order-picks]')).toBeNull();
  });
  it('nobody said: the hub asks, "No" sends the goods on their own', async () => {
    const hub = hubOf({ receive: [OPEN, ok({ grn_id: 'G1', lines: [] })] });
    await render(hub.api);
    await plainGoods('KARIM', '12');
    await press('Save');
    expect(said()).toContain('Is this order 41?');
    expect(said()).toContain('Al-Karim: Chicken 12 kg, today');
    await press('No, it is separate');
    expect(document.body.style.pointerEvents).toBe('none'); // QA P8B-38: the second of a double tap falls on nothing
    await act(() => new Promise((done) => setTimeout(done, 750)));
    expect(document.body.style.pointerEvents).toBe('');
    expect(sent(hub)).toHaveLength(2);
    expect(sent(hub)[1]!['purchase']).toEqual({ separate: true });
  });
  it('"Yes" with all of it here saves; with something left it shows the rest first', async () => {
    const hub = hubOf({ receive: [OPEN, ok({ grn_id: 'G1', lines: [] })] });
    await render(hub.api);
    await plainGoods('KARIM', '12');
    await press('Save');
    await press('Yes, order 41');
    expect(sent(hub)[1]!['purchase']).toEqual({ orders: [seen(O41)] });

    m!.unmount();
    m = null;
    window.localStorage.clear();
    const less = hubOf({ receive: [OPEN, ok({ grn_id: 'G1', lines: [] })] });
    await render(less.api);
    await plainGoods('KARIM', '11');
    await press('Save');
    await press('Yes, order 41');
    expect(sent(less)).toHaveLength(1);
    expect($('[data-rest]')).not.toBeNull();
    expect(field('qty.0').value).toBe('11');
  });
  it('somebody was first: it says who and what, the typed stays, the next Save goes with the new state', async () => {
    const now = { ...mine(41, { lines: [line(41, 'CH', 'Chicken', 12, 170_000, { arrived: 5_000, rest: 7_000 })] }), last_seq: O41.last_seq + 9 };
    const first = orderPage(O41);
    const then = orderPage(now, { deliveries: [{ event_id: 'E9', at: NOW, by_name: 'Sana', lines: [{ order_line_id: 'L41-CH', stock_item_id: 'CH', stock_unit: 'g', qty: 5_000 }] }] as never });
    const hub = hubOf({ receive: [refused(409, 'PURCHASE_ORDER_CHANGED', { order_id: O41.order_id, last_seq: now.last_seq }), ok({ grn_id: 'G1', lines: [] })] });
    await render(hub.api, { pages: { [O41.order_id]: [first, then] } });
    await itCame();
    await write('qty.0', '7');
    await press('Save, bill later');
    expect(said()).toMatch(/Sana wrote 5 kg of order 41 at/);
    expect(said()).toContain('Yours is not saved yet.');
    expect(field('qty.0').value).toBe('7');
    await press('Save, bill later');
    expect(sent(hub)[1]!['purchase']).toEqual({ orders: [{ order_id: O41.order_id, seen_seq: now.last_seq }] });
  });
  it('goods typed for another delivery are not dropped for "It came"', async () => {
    await render(hubOf().api);
    await press('Receive');
    act(() => field('search.0').focus());
    await tap($('[data-picker="0"] [data-pick="FLOUR"]'));
    setValue(field('qty.0'), '3');
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await settle();
    expect($('.inv-form')).toBeNull();
    await itCame();
    expect(said()).toContain('This delivery is not saved yet.');
    expect(field('qty.0').value).toBe('3');
  });
  it('an order made afterwards is named once the goods are saved', async () => {
    const hub = hubOf({ receive: [ok({ grn_id: 'G1', lines: [], after_order_no: 7 })] });
    await render(hub.api, { open: [] });
    await plainGoods('KARIM', '3');
    await press('Save');
    expect(said()).toContain('Saved. Order 7 was made afterwards');
  });
  it('Deliveries name the order, one made afterwards, and what was sent back', async () => {
    const a = receipt({ event_id: 'E1', lines: [receiptLine({ stock_item_id: 'CH', name: 'Chicken', qty_num: 3, qty_stock_units: 3_000 })], purchase: { orders: [{ order_id: 'O41', order_no: 41, last_seq: 3 }], after: null }, refused: [{ stock_item_id: 'CH', name: 'Chicken', stock_unit: 'g', unit_name: 'kg', qty_num: 1, qty_den: 1, qty_stock_units: 1_000, charged: true }] });
    const b = receipt({ event_id: 'E2', purchase: { orders: [], after: { order_id: 'X', order_no: 43 } } });
    const hub = hubOf({ receipts: [ok({ total: 2, receipts: [a, b], next_cursor: null })] });
    await render(hub.api, { open: [] });
    await tap($('.inv-dlrow'));
    expect(plain($('[data-receipt="E1"]')!.textContent)).toContain('Order 41');
    expect(plain($('[data-receipt="E1"] [data-refused]')!.textContent)).toBe('Chicken 1 kg bad, sent back, but paid for');
    expect(plain($('[data-receipt="E2"]')!.textContent)).toContain('Order 43, made afterwards');
  });
  it('a correction shows what was sent back, keeps it, and can change it', async () => {
    const r = receipt({
      event_id: 'EV-GRN', supplier: 'Al-Karim', reversible: true, business_day_id: DAY_ID, bill: { bill_id: 'R1', supplier_id: 'KARIM', settle: 'later', sent_back_minor: 0, paid_minor: 0 },
      lines: [receiptLine({ stock_item_id: 'CH', name: 'Chicken', qty_num: 3, qty_stock_units: 3_000 })],
      refused: [{ stock_item_id: 'CH', name: 'Chicken', stock_unit: 'g', unit_name: 'kg', qty_num: 1, qty_den: 1, qty_stock_units: 1_000, charged: false }],
    });
    const hub = hubOf({ receipt: [ok({ total: 1, receipts: [r], next_cursor: null })] });
    await render(hub.api, { open: [] });
    await press('Undo');
    setValue(field('undo-note'), 'wrong');
    await press('Enter the correct amount');
    expect(field('qty.0').value).toBe('4');
    expect(plain($('[data-bad-line]')!.textContent)).toContain('1 kg bad, sent back');
    await tap($('[data-bad-line] [data-bad]'));
    setValue(field('bad-back'), '2');
    await settle();
    await tap($('[data-bad-done]'));
    await press('Save');
    expect((hub.sent('reverse')[0] as { replacement: object }).replacement).toMatchObject({ lines: [{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 2, qty_den: 1 }], refused: [{ stock_item_id: 'CH', unit_name: 'kg', qty_num: 2, qty_den: 1, charged: false }] });
  });
  it('a correction keeps its order unless another one is picked', async () => {
    const r = receipt({
      event_id: 'EV-GRN', supplier: 'Al-Karim', reversible: true, business_day_id: DAY_ID, bill: { bill_id: 'R1', supplier_id: 'KARIM', settle: 'later', sent_back_minor: 0, paid_minor: 0 },
      purchase: { orders: [{ order_id: 'OLD', order_no: 40, last_seq: 3 }], after: null }, lines: [receiptLine({ stock_item_id: 'CH', name: 'Chicken', qty_num: 11, qty_stock_units: 11_000 })],
    });
    const hub = hubOf({ receipt: [ok({ total: 1, receipts: [r], next_cursor: null })] });
    await render(hub.api);
    await press('Undo');
    setValue(field('undo-note'), 'wrong');
    await press('Enter the correct amount');
    expect(plain(field('of-order').textContent)).toContain('Order 40');
    setValue(field('of-order'), O41.order_id);
    setValue(field('qty.0'), '10');
    await settle();
    await press('Save');
    expect((hub.sent('reverse')[0] as { replacement: Record<string, unknown> }).replacement).toMatchObject({ purchase: { orders: [seen(O41)] } });
  });
});
