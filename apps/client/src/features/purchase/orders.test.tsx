import { ClosePurchaseOrderLinesPayload, MovePurchaseOrderPayload, OrderNeedsResponse, PrintPurchaseOrderPayload, PurchaseOrderResponse, PurchaseOrdersResponse, SendPurchaseOrderPayload, type PurchaseOrderWire } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { HubResult } from '../../api/hub-admin';
import { setLanguage } from '../../i18n';
import { ALLOW, lost, ok, refused, setValue, shellFor } from '../inventory/test-fixtures';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { LiveMessage } from '../staff/shell/live';
import { OrderGoods } from './OrderGoods';
import { needs, openLine, order, orderPage, TODAY } from './test-fixtures';

// 15 v0.3 §8 S-1 – S-5 (tests T-5 – T-8 on the tablet), to the pictures 48 – 53.

let m: Mounted;
let hub: { /** when no last day is asked for; absent = `needs` */ preset?: OrderNeedsResponse; short?: PurchaseOrderWire[]; asked?: string; refuse?: string; /** the paper of an order never answers */ slow?: boolean; /** the answer of a print, when it comes late */ held?: Promise<HubResult<unknown>> | undefined; toasts: string[]; live: Set<(m: LiveMessage) => void>; needs: OrderNeedsResponse; open: PurchaseOrderWire[]; done: PurchaseOrderWire[]; page: Record<string, PurchaseOrderResponse>; answers: Record<string, HubResult<unknown>[]>; sent: { name: string; payload: { order_id: string; lines: Record<string, unknown>[] }; id: string }[] };
const SCHEMA: Record<string, { parse: (x: unknown) => unknown }> = { SendPurchaseOrder: SendPurchaseOrderPayload, MovePurchaseOrder: MovePurchaseOrderPayload, ClosePurchaseOrderLines: ClosePurchaseOrderLinesPayload, PrintPurchaseOrder: PrintPurchaseOrderPayload };
const ORDER_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
beforeEach(() => {
  m = mount();
  localStorage.clear();
  hub = { needs: needs(), open: [], done: [], page: {}, answers: {}, sent: [], toasts: [], live: new Set() };
});
let small = false;
afterEach(() => {
  small = false;
  m.unmount();
  setLanguage('en');
  vi.restoreAllMocks();
  document.querySelectorAll('.dlg, .scrim').forEach((x) => x.remove());
});
const plain = (s: string | null | undefined): string => (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const $ = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);
const say = (sel = 'body'): string => plain($(sel)?.textContent);
const find = (text: string, within = 'body') => [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].filter((x) => plain(x.textContent).trim() === text).at(-1);
const tap = async (text: string, within?: string) => {
  const b = find(text, within);
  if (b === undefined) throw new Error(`no button "${text}" in: ${say(within).slice(0, 700)}`);
  await act(async () => b.click());
  await flush(8);
};
const click = async (sel: string) => {
  const e = $(sel);
  if (e === null) throw new Error(`no ${sel} in: ${say().slice(0, 700)}`);
  await act(async () => e.click());
  await flush(8);
};
/** the buttons of lines that have just moved are off for a second (P8A-27) */
const rested = () => act(() => new Promise<void>((done) => void setTimeout(done, 1_050)));
const type = (name: string, value: string) => setValue($(`[name="${name}"]`), value);
const last = () => hub.sent.at(-1)!;

function shell(perms: string[]): Shell {
  const api = {
    query: async (path: string) => {
      if (path.startsWith('/queries/order-needs')) return hub.refuse !== undefined && path.includes(hub.refuse) ? refused(400, 'VALIDATION_FAILED') : ok(OrderNeedsResponse.parse(path.includes('until=') ? hub.needs : (hub.preset ?? hub.needs)));
      if (path.startsWith('/queries/purchase-orders')) return ok(PurchaseOrdersResponse.parse({ today: TODAY, orders: path.includes('state=did_not_come') ? ((hub.asked = path), hub.short ?? []) : path.includes('state=done') ? hub.done : hub.open }));
      if (hub.slow === true) return new Promise<never>(() => {});
      const p = hub.page[new URLSearchParams(path.split('?')[1]).get('order_id')!] ?? Object.values(hub.page)[0];
      return p === undefined ? refused(404, 'PURCHASE_ORDER_NOT_FOUND') : ok(PurchaseOrderResponse.parse(p));
    },
    command: async (name: string, payload: unknown, o?: { commandId?: string }) => {
      if (name !== 'ClosePurchaseOrderLines' && name !== 'MovePurchaseOrder' && name !== 'PrintPurchaseOrder') SCHEMA[name]!.parse(payload);
      hub.sent.push({ name, payload: payload as (typeof hub.sent)[number]['payload'], id: o?.commandId ?? '' });
      if (name === 'PrintPurchaseOrder' && hub.held !== undefined) return hub.held;
      return hub.answers[name]?.shift() ?? ok(name === 'SendPurchaseOrder' ? { order_id: 'X', order_no: 41, version: 1, waits: false } : name === 'PrintPurchaseOrder' ? { printed: true, job_id: 'J0', printer_name: 'Office' } : {});
    },
  };
  return { ...shellFor(Object.fromEntries(perms.map((p) => [p, ALLOW]))), api, phone: small, live: { subscribe: (l: (m: LiveMessage) => void) => (hub.live.add(l), () => hub.live.delete(l)) }, toasts: { show: (x: { text: string }) => hub.toasts.push(x.text) } } as unknown as Shell;
}
async function open(start: 'order' | 'orders' = 'order', perms = ['order-stock', 'receive-stock']) {
  m.render(
    <ShellContext.Provider value={shell(perms)}>
      <OrderGoods start={start} onBack={() => {}} />
    </ShellContext.Provider>,
  );
  await flush(8);
}

describe('Order goods (pictures 48, 49)', () => {
  it('the plates, what is left out, what to order, what to look at, what is enough', async () => {
    await open();
    expect(say('.og-plates')).toContain('100 plates, like last Tuesday (22 Dec)');
    expect(say('.og-plates')).toContain('Not included, no recipe: Seekh platter (12), Lassi (30)');
    expect(say('[data-item="CH"]')).toBe('Chickencounted last nightNeeded44 kgThere now20 kgOn the way0 kgOrder24 kg');
    expect(say('[data-item="GM"]')).toContain('5 kg to 20 kg');
    expect(say('[data-item="GM"]')).toContain('Order16 kg');
    expect(say('[data-look="TI"]')).toContain('Never counted.');
    expect(say('[data-look="OIL"]')).toContain('18 L on 27 Dec. How much was used is not known.');
    expect(($('[name="there.OIL"]') as HTMLInputElement).placeholder).toBe('18');
    expect(say()).toContain('Enough, nothing to order (1)');
    expect($('[data-item="RI"]')).toBeNull();
    await tap('Look');
    expect(say('[data-item="RI"]')).toContain('Order0 kg');
  });
  it('plates changed → the sum follows, and is still there when the page is opened again', async () => {
    await open();
    await tap('Change');
    await type('plates.D1', '85');
    expect(say()).not.toContain('To order');
    await tap('Done');
    expect(say('.og-plates')).toContain('125 plates');
    expect(say('[data-item="CH"]')).toContain('Order35 kg');
    m.unmount();
    m = mount();
    await open();
    expect(say('[data-item="CH"]')).toContain('Order35 kg');
  });
  it('[QA P8A-31] a new day: the page opens with the day it proposes, not with the one picked yesterday until the first tap', async () => {
    const until = () => ($('[name="until"]') as HTMLSelectElement).value;
    const day = (date: string, copied_from: string) => ({ date, rest: false, copied_from });
    const [wed, thu] = [day('2026-12-30', '2026-12-23'), day('2026-12-31', '2026-12-24')];
    await open();
    hub.needs = needs({ until: '2026-12-31', days: [day('2026-12-29', '2026-12-22'), wed, thu] });
    await setValue($('[name="until"]'), '2026-12-31');
    await flush(8);
    expect(until()).toBe('2026-12-31');
    m.unmount();
    m = mount();
    const choices = ['2026-12-30', '2026-12-31'];
    hub.needs = needs({ today: '2026-12-29', until: '2026-12-31', choices, days: [wed, thu] });
    hub.preset = needs({ today: '2026-12-29', until: '2026-12-30', choices, days: [wed] });
    await open();
    expect(until()).toBe('2026-12-30');
    await tap('Change');
    await type('plates.D1', '85');
    expect(until()).toBe('2026-12-30');
    expect(($('[name="plates.D1"]') as HTMLInputElement).value).toBe('85');
    await setValue($('[name="until"]'), '2026-12-31'); // picked today: it stays
    await flush(8);
    m.unmount();
    m = mount();
    await open();
    expect(until()).toBe('2026-12-31');
  });
  it('[QA P8A-30] plates that were changed are not "like last Tuesday": the line and the dish say what was sold then', async () => {
    await open();
    await tap('Change');
    await type('plates.D1', '85');
    expect(say('.og-plates')).toContain('125 plates, changed (last Tuesday, 22 Dec: 100 plates)');
    expect(say('.og-plates')).not.toContain('like last');
    expect(say('[data-dish="D1"]')).toContain('60 sold then');
    expect(say('[data-dish="D2"]')).not.toContain('sold then');
    await type('plates.D1', '60'); // the same again
    expect(say('.og-plates')).toContain('100 plates, like last Tuesday (22 Dec)');
    expect(say('[data-dish="D1"]')).not.toContain('sold then');
  });
  it('[QA P8A-02] a number of plates that cannot be read: "Done" stays and names the dish; so does "See the orders"', async () => {
    await open();
    await tap('Change');
    await type('plates.D1', '2.5');
    await tap('Done');
    expect(say('.og-plates')).toContain('Chicken karahi: check the number.');
    expect($('[name="plates.D1"]')?.closest('.og-box')?.className).toContain('is-bad');
    m.unmount();
    m = mount();
    await open(); // left without "Done"
    expect(say('.og-plates')).toContain('Chicken karahi: check the number.');
    expect(say('.og-plates')).not.toContain('No sale to copy');
    expect(say('[data-item="CH"]')).toContain('Needed?');
    expect(say('[data-item="CH"]')).toContain('Order?');
    await tap('See the orders');
    expect(say('[role="alert"], .og-pg')).toContain('Chicken karahi: check the number.');
    expect($('[data-card]')).toBeNull();
    await tap('Change');
    await type('plates.D1', '60');
    await tap('Done');
    expect(say('[data-item="CH"]')).toContain('Order24 kg');
  });
  it('what is there now is typed: the order beside it; not a number is refused at the end', async () => {
    await open();
    await type('there.TI', '8');
    expect(say('[data-look="TI"]')).toContain('Order 30 pieces');
    await type('there.OIL', '18');
    expect(say('[data-look="OIL"]')).toContain('Enough. Nothing to order.');
    await type('there.TI', '2.5');
    await tap('See the orders');
    expect(say()).toContain('Tissue: check the number.');
  });
  it('no sale to copy; a day open too long; a delivery and an order that waits', async () => {
    const n = needs({ stale_day: '2026-12-21', open_lines: [openLine(42, 'NS', '2026-12-29', { waits: true })] });
    hub.needs = { ...n, dishes: n.dishes.map((d) => ({ ...d, plates: null })), days: n.days.map((d) => ({ ...d, copied_from: null })), left_out: [] };
    await open();
    expect(say()).toContain("Monday's day is still open. Close it first, or check these numbers.");
    expect(say('.og-plates')).toContain('No sale to copy. Write the numbers yourself.');
    await tap('Look');
    expect(say('[data-item="CH"]')).toContain('24 kg waits for approval (order 42, Hamza, 4:02 PM)');
  });
});

describe('what was to come (O-12)', () => {
  it('today and late, each with its three answers', async () => {
    hub.needs = needs({ open_lines: [openLine(39, 'NS', TODAY), openLine(37, 'BF', '2026-12-27')] });
    await open();
    expect(say('[data-due="39"]')).toContain('Order 39, Naveed Store: comes today.');
    expect(say('[data-due="37"]')).toContain('Order 37, Bilal Foods: was due on 27 Dec. Did it come?');
    await tap('It came', '[data-due="37"]');
    expect(last()).toMatchObject({ name: 'ClosePurchaseOrderLines', payload: { order_id: 'O37', line_ids: ['O37-1'], reason: 'came', seen_seq: 70 } });
    expect(say()).toContain('Order 37 is finished. Not written in Receive yet? Write it there.');
    await rested();
    await tap('Another day', '[data-due="39"]');
    await tap('Save', '.dlg');
    expect(last()).toMatchObject({ name: 'MovePurchaseOrder', payload: { order_id: 'O39', due_date: '2026-12-29', seen_seq: 70 } });
    await rested();
    await tap('Will not come', '[data-due="39"]');
    expect(say('.dlg')).toContain('Chicken 24 kg will not come. Why?');
    await click('.dlg [value="elsewhere"]');
    await tap('Save', '.dlg');
    expect(last()).toMatchObject({ name: 'ClosePurchaseOrderLines', payload: { reason: 'elsewhere' } });
  });
  it('[QA P8A-28] refused for an open question: the red line goes with the answer', async () => {
    const line = openLine(41, 'KT', '2026-12-29', { came: { event_id: 'G1', qty: 12_000, at: Date.UTC(2026, 11, 28, 4, 5), supplier_id: null } });
    hub.needs = needs({ open_lines: [line] });
    await open();
    await tap('See the orders');
    expect(say()).toContain('First answer the questions at the top.');
    hub.needs = needs();
    await tap('Yes', '[data-came="41"]');
    expect(say()).not.toContain('First answer the questions at the top.');
    expect($('[data-card]')).toBeNull();
  });
  it('[QA P8A-27] the next line moves under the finger: its buttons are off for a second, so a second tap finishes nothing', async () => {
    const at = Date.UTC(2026, 11, 28, 4, 5);
    const three = [openLine(41, 'KT', '2026-12-29', { came: { event_id: 'G1', qty: 12_000, at, supplier_id: null } }), openLine(37, 'BF', TODAY), openLine(39, 'NS', TODAY)];
    const sent = () => hub.sent.map((x) => x.payload.order_id);
    hub.needs = needs({ open_lines: three });
    await open();
    hub.needs = needs({ open_lines: three.slice(1) });
    await tap('Yes', '[data-came="41"]');
    await tap('It came', '[data-due="37"]');
    expect(sent()).toEqual(['O41']);
    await rested();
    hub.needs = needs({ open_lines: three.slice(2) });
    await tap('It came', '[data-due="37"]');
    expect($('[data-due="37"]')).toBeNull();
    await tap('It came', '[data-due="39"]');
    expect(sent()).toEqual(['O41', 'O37']);
    // from a dialog: what lies under it has not moved yet, and is off too
    await rested();
    await tap('Another day', '[data-due="39"]');
    await tap('Save', '.dlg');
    await tap('It came', '[data-due="39"]');
    expect(sent()).toEqual(['O41', 'O37', 'O39']);
    expect(last().name).toBe('MovePurchaseOrder');
    await rested();
    await tap('It came', '[data-due="39"]');
    expect(last().name).toBe('ClosePurchaseOrderLines');
  });
  it('[QA P8A-27] declined: the next order takes its place, and its buttons are off for a second too', async () => {
    const [a, b] = [order(41, { state: 'waiting' }), order(42, { state: 'waiting' })];
    hub.open = [a, b];
    hub.page = { O41: orderPage(a, { may_approve: true }), O42: orderPage(b, { may_approve: true }) };
    await open('orders');
    await tap('Decline');
    hub.open = [b];
    await tap('Decline', '.dlg');
    expect($('[data-order-page="42"]')).not.toBeNull();
    await tap('Told by phone');
    expect(hub.sent.map((x) => x.name)).toEqual(['ClosePurchaseOrderLines']);
    await rested();
    await tap('Told by phone');
    expect(hub.sent.map((x) => x.name)).toEqual(['ClosePurchaseOrderLines', 'SendPurchaseOrder']);
  });
  it('came without its order: asked first, and before the orders are made; "No" counts the line again', async () => {
    hub.needs = needs({ open_lines: [openLine(41, 'KT', '2026-12-29', { qty: 12_000, came: { event_id: 'G1', qty: 12_000, at: Date.UTC(2026, 11, 28, 4, 5), supplier_id: null } })] });
    await open();
    expect(say('[data-came="41"]')).toContain('Chicken 12 kg came on 28 Dec at 9:05 AM. Is it order 41?');
    await tap('See the orders');
    expect(say()).toContain('First answer the questions at the top.');
    await tap('No', '[data-came="41"]');
    expect($('[data-came="41"]')).toBeNull();
    expect(say('[data-item="CH"]')).toContain('Order12 kg');
    expect(hub.sent).toEqual([]);
  });
});

describe('one item (picture 50)', () => {
  const split = async () => {
    await open();
    await click('[data-item="CH"] .og-it');
    await type('qty.0', '12');
    await tap('+ Another supplier');
    await type('supplier', 'BF');
    await type('qty.1', '12');
  };
  it('[QA P8A-01] a dish with a gap uses it too: the row and the need say "about"', async () => {
    hub.needs = needs({ items: needs().items.map((i) => (i.stock_item_id === 'CH' ? { ...i, need_about: true } : i)) });
    await open();
    expect(say('[data-item="CH"]')).toContain('counted last night · about');
    await click('[data-item="CH"] .og-it');
    expect(say('.og-sum')).toContain('Needed for the dishesabout 40 kg');
  });
  it('[QA P8A-01 again] 0 is there and nobody knows how much is needed: "Order ?", not "Enough"; the amount is typed on its page', async () => {
    const d = needs({ items: needs().items.map((i) => (i.stock_item_id === 'RI' ? { ...i, there: null, why_not: 'never' as const, need_about: true } : i)) });
    hub.needs = { ...d, dishes: [d.dishes[0]!, { ...d.dishes[1]!, usage: [d.dishes[1]!.usage[0]!] }] };
    await open();
    await type('there.RI', '0');
    expect(say('[data-look="RI"]')).toContain('Order ?');
    expect(say('[data-look="RI"]')).not.toContain('Enough');
    await click('[data-look="RI"] .inv-link');
    expect(say('.kh-big')).toBe('?');
    await type('qty.0', '3');
    expect(say('.kh-big')).toBe('3 kg');
    // needed by a dish whose number cannot be read: the same
    hub.needs = { ...needs(), items: d.items.map((i) => ({ ...i, need_about: false })) };
    m.unmount();
    m = mount();
    localStorage.clear();
    await open();
    await type('there.RI', '0');
    await tap('Change');
    await type('plates.D2', '2.5');
    m.unmount();
    m = mount();
    await open(); // left without "Done"
    expect(say('[data-look="RI"]')).toContain('Order ?');
  });
  it('the parts of the sum, the split, whole packs, and "Keep 12 kg"', async () => {
    await split();
    expect(say('.og-sum')).toBe('Needed for the dishes40 kgExtra for safety, 10 %+ 4 kgThere nowCounted on 27 Dec 50 kg, came 0, used 30 kg− 20 kgOn the way− 0 kg');
    expect(say()).toContain('10 kg Marinated chicken is not included. It was counted on another day.');
    expect(say('[data-from="KT"]')).toContain('Rs 1,700 per kg on 24 Dec');
    expect(say('[data-from="BF"]')).toContain('5 kg packs: 15 kg');
    expect(say('.kh-big')).toBe('27 kg');
    await tap('Keep 12 kg');
    expect(say('.kh-big')).toBe('24 kg');
    await tap('Make it 15 kg');
    expect(($('[name="qty.1"]') as HTMLInputElement).value).toBe('15');
  });
  it('two orders, Rs 42,000; each sent once, the second knows the first; then nothing is left to send', async () => {
    await split();
    await tap('Keep 12 kg');
    await tap('Done');
    await tap('See the orders');
    expect(say('.inv-bar')).toContain('2 orders, Rs 42,000');
    expect(say()).toContain('Not sent yet. Only on this device. Chicken: by the sum 24 kg, you order 24 kg.');
    expect(say('[data-card="KT"]')).toContain('+ 1 item without a rate');
    await tap('Told by phone', '[data-card="KT"]');
    const first = last().payload;
    expect(first).toMatchObject({ supplier_id: 'KT', due_date: '2026-12-29', as_of_seq: 100, by: 'phone', lines: [{ stock_item_id: 'CH', qty: 12_000, proposed_qty: 24_000, rate_minor: 170_000, rate_per: 'kg' }, { stock_item_id: 'GM', qty: 16_000 }] });
    expect(first.lines[1]).not.toHaveProperty('rate_minor');
    expect(first.order_id).toMatch(ORDER_ID);
    expect(say('[data-card="KT"]')).toContain('Order 41 is on the way.');
    await tap('Told by phone', '[data-card="BF"]');
    expect(last().payload).toMatchObject({ supplier_id: 'BF', sent_here: [first.order_id] });
    await tap('Finished');
    expect(say('.inv-bar')).toContain('Orders');
    expect(JSON.parse(Object.values(localStorage).find((x) => String(x).includes('cards'))!)).toMatchObject({ cards: [], lines: {} });
  });
  it('a rate is typed; an item nobody brings asks for a supplier', async () => {
    hub.needs = needs({ items: [{ ...needs().items[0]!, suppliers: [] }] });
    await open();
    await tap('See the orders');
    expect(say()).toContain('Chicken: choose a supplier.');
    await click('[data-item="CH"] .og-it');
    await type('supplier', 'NS');
    await tap('Change');
    await type('rate.0', '1650');
    expect(say('[data-from="NS"]')).toContain('Rs 1,650 per kg');
    await tap('Done');
    await tap('See the orders');
    expect(say('.inv-bar')).toContain('1 order, Rs 39,600');
  });
});

const list41 = () => {
  hub.open = [order(41)];
  hub.page = { O41: orderPage(order(41)) };
};
describe('Urdu [QA P8A-17]', () => {
  it('units, the unit once between two limits, and the stop are Urdu', async () => {
    setLanguage('ur');
    list41();
    await open();
    expect(say('[data-item="CH"]')).toContain('24 کلو');
    expect(say('[data-item="GM"]')).toContain('5 سے 20 کلو');
    expect(say('[data-look="OIL"]')).toContain('18 لیٹر');
    await click('[data-item="CH"] .og-it');
    expect(say('[data-from="KT"]')).toContain('فی کلو');
    expect(say('.og-pg')).not.toMatch(/\bk?g\b|\bL\b/);
    m.unmount();
    m = mount();
    await open('orders');
    expect(say('[data-order="41"]')).toContain('منگل۔ Chicken 12 کلو');
    expect(say('.og-pg')).not.toMatch(/\bk?g\b|\bL\b/);
  });
});

describe('an item that is enough', () => {
  it('[QA P8A-11] "On the way" adds up: an order that comes after the days bought for stands apart, with why', async () => {
    hub.needs = needs({ open_lines: [openLine(39, 'NS', '2026-12-29', { qty: 5_000 }), openLine(40, 'KT', '2026-12-31', { qty: 25_000 })] });
    await open();
    await click('[data-item="CH"] .og-it');
    const way = [...document.querySelectorAll('.og-sum li')].map((x) => plain(x.textContent)).find((x) => x.startsWith('On the way'))!;
    expect(way).toBe('On the way5 kg, order 39, Naveed Store, 29 Dec, Hamza− 5 kg');
    expect(say('.kh-wrn')).toBe('25 kg, order 40, Karim Traders, 31 Dec, Hamza. 25 kg comes Thursday 31 Dec, not counted for tomorrow.');
  });
  it('[O-4, QA P8A-23] a last day picked before the day moved on: the page opens with the day it proposes', async () => {
    await open();
    await setValue($('[name="until"]'), '2026-12-30');
    await type('there.TI', '4');
    m.unmount();
    m = mount();
    hub.refuse = '2026-12-30';
    await open();
    expect(say()).not.toContain('Check the values');
    expect(($('[name="until"]') as HTMLSelectElement).value).toBe('2026-12-29');
    expect(($('[name="there.TI"]') as HTMLInputElement).value).toBe('4');
  });
  it('[QA P8B-43; O-6] goods that came after the amount was written: the box is empty again, nothing is ordered twice', async () => {
    await open();
    await type('there.TI', '8');
    expect(say('[data-look="TI"]')).toContain('Order 30 pieces');
    m.unmount();
    hub.needs = needs({ as_of_seq: 140, items: needs().items.map((i) => (i.stock_item_id === 'TI' ? { ...i, changed_seq: 131 } : i)) });
    m = mount();
    await open();
    expect(($('[name="there.TI"]') as HTMLInputElement).value).toBe('');
    expect(say('[data-look="TI"]')).not.toContain('Order 30');
    await type('there.TI', '28');
    expect(say('[data-look="TI"]')).toContain('Enough');
    expect(($('[name="there.TI"]') as HTMLInputElement).value).toBe('28');
  });
  it('[O-12, QA P8A-21] the line of an order opens that order, also a late one', async () => {
    hub.needs = needs({ open_lines: [openLine(41, 'KT', '2026-12-28'), openLine(43, 'NS', '2026-12-28'), openLine(37, 'KT', '2026-12-27')] });
    hub.open = [order(41), order(43), order(37, { late: true, due_date: '2026-12-27' })];
    hub.page = Object.fromEntries(hub.open.map((o) => [o.order_id, orderPage(o)]));
    await open();
    await click('[data-due="43"] .og-come__t');
    expect($('[data-order-page="43"]')).not.toBeNull();
    expect($('[data-order-page="41"]')).toBeNull();
    m.unmount();
    m = mount();
    await open();
    await click('[data-due="37"] .og-come__t');
    expect($('[data-order-page="37"]')).not.toBeNull();
    expect(say('[role="tab"][aria-selected="true"]')).toContain('Late');
  });
  it('[O-7, D-12] what comes too late is said under the item and never taken off; one line per order line; not beside "Enough"', async () => {
    const rice = { stock_item_id: 'RI', name: 'Rice' };
    hub.needs = needs({ open_lines: [openLine(40, 'KT', '2026-12-30', { qty: 20_000 }), openLine(43, 'BF', '2026-12-31', { qty: 5_000 }), openLine(44, 'KT', '2026-12-30', { ...rice, qty: 9_000 }), openLine(45, 'BF', '2026-12-30', { qty: 7_000, waits: true })] });
    await open();
    expect(say('[data-item="CH"]')).toContain('Order24 kg'); // as with no order at all
    expect([...document.querySelectorAll('[data-item="CH"] .kh-wrn')].map((x) => plain(x.textContent))).toEqual([
      '20 kg comes the day after tomorrow, not counted for tomorrow',
      '5 kg comes Thursday 31 Dec, not counted for tomorrow',
      expect.stringContaining('7 kg waits for approval'),
    ]);
    await tap('Look');
    expect(say('[data-item="RI"]')).not.toContain('not counted');

    // asked for: said before it is written, and beside an order; not beside "Enough"
    m.unmount();
    m = mount();
    hub.needs = needs({ items: needs().items.map((i) => (i.stock_item_id === 'CH' ? { ...i, there: null, why_not: 'never' as const } : i)), open_lines: [openLine(40, 'KT', '2026-12-30', { qty: 20_000 })] });
    await open();
    expect(say('[data-look="CH"]')).toContain('20 kg comes the day after tomorrow, not counted for tomorrow');
    await type('there.CH', '900');
    expect(say('[data-look="CH"]')).toContain('Enough');
    expect(say('[data-look="CH"]')).not.toContain('not counted');

    // Urdu; more than one day
    m.unmount();
    m = mount();
    localStorage.clear();
    setLanguage('ur');
    hub.needs = needs({ open_lines: [openLine(40, 'KT', '2026-12-30', { qty: 20_000 })] });
    await open();
    expect(say('[data-item="CH"] .kh-wrn')).toBe('20 کلو پرسوں آ رہا ہے، کل کے لیے نہیں گنا');
    m.unmount();
    m = mount();
    setLanguage('en');
    hub.needs = needs({ until: '2026-12-30', days: [{ date: '2026-12-29', rest: false, copied_from: '2026-12-22' }, { date: '2026-12-30', rest: false, copied_from: '2026-12-23' }], open_lines: [openLine(40, 'KT', '2026-12-31', { qty: 20_000 })] });
    await open();
    expect(say('[data-item="CH"] .kh-wrn')).toBe('20 kg comes Thursday 31 Dec, not counted for the days up to Wednesday 30 Dec');
  });
  it('[QA P8A-09] its page has the last rate from the start; [P8A-10] back: the list is still open, at that item', async () => {
    hub.needs = needs({ items: needs().items.map((i) => (i.stock_item_id === 'RI' ? { ...i, suppliers: [{ supplier_id: 'KT', listed: true, pack_qty: null, lead_days: 1, last_rate: { rate_minor: 35_000, business_date: '2026-12-24' } }] } : i)) });
    const was = HTMLElement.prototype.scrollIntoView;
    const went: Array<string | undefined> = [];
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      went.push(this.dataset['item']);
    };
    await open();
    await tap('Look');
    await click('[data-item="RI"] .og-it');
    expect(say('[data-from="KT"]')).toContain('Rs 350 per kg on 24 Dec');
    await tap('Done');
    expect($('[data-item="RI"]')).not.toBeNull();
    HTMLElement.prototype.scrollIntoView = was;
    expect(went.at(-1)).toBe('RI'); // after the page's own
  });
});

describe('sending (picture 51)', () => {
  const card = async () => {
    hub.needs = needs({ items: [needs().items[0]!] });
    await open();
    await tap('See the orders');
  };
  it('no answer: the page is held, also when opened again, and the same order goes once more', async () => {
    hub.answers['SendPurchaseOrder'] = [lost];
    await card();
    await tap('Told by phone');
    const a = last();
    expect(find('Print')).toBeUndefined();
    expect(($('[name="due"]') as HTMLSelectElement).disabled).toBe(true);
    m.unmount();
    m = mount();
    await open();
    await tap('No answer yet. Try again');
    expect(last().payload).toEqual(a.payload);
    expect(say()).toContain('Order 41 is on the way.');
  });
  it('[QA P8A-32] no answer over the night: the order goes once more, and nothing else of yesterday counts today', async () => {
    await open();
    await type('there.TI', '8');
    await tap('See the orders');
    hub.answers['SendPurchaseOrder'] = [lost];
    await tap('Told by phone', '[data-card="KT"]');
    const a = last();
    m.unmount();
    m = mount();
    hub.needs = needs({ today: '2026-12-29', until: '2026-12-30', choices: ['2026-12-30', '2026-12-31'], days: [{ date: '2026-12-30', rest: false, copied_from: '2026-12-23' }] });
    await open();
    expect(document.querySelectorAll('[data-card]')).toHaveLength(1);
    await tap('No answer yet. Try again');
    expect(last().payload).toEqual(a.payload);
    expect(say()).toContain('Order 41 is on the way.');
    await tap('Finished');
    m.unmount();
    m = mount();
    await open();
    expect(($('[name="there.TI"]') as HTMLInputElement).value).toBe('');
    expect(($('[name="until"]') as HTMLSelectElement).value).toBe('2026-12-30');
  });
  it('ordered already by somebody: asked, then sent with the confirmation', async () => {
    hub.answers['SendPurchaseOrder'] = [refused(409, 'PURCHASE_ORDER_CHANGED', { orders: [{ order_id: 'O40', order_no: 40, stock_item_id: 'CH', name: 'Chicken', stock_unit: 'g', qty: 24_000, waits: false, at: Date.UTC(2026, 11, 28, 11, 2), by_name: 'Hamza' }], receipts: [] })];
    await card();
    await tap('Told by phone');
    expect(say('.kh-note')).toContain('Chicken 24 kg is ordered already (Hamza, 4:02 PM, order 40). Send this too?');
    await tap('Send anyway');
    expect(last().payload).toMatchObject({ confirm_changed: true, by: 'phone' });
  });
  it('waits for approval: nothing is copied or printed', async () => {
    hub.answers['SendPurchaseOrder'] = [ok({ order_id: 'X', order_no: 42, version: 1, waits: true })];
    await card();
    await tap('Print');
    expect(say()).toContain('Order 42 waits for approval. The supplier is not told yet.');
    expect(hub.sent.map((x) => x.name)).toEqual(['SendPurchaseOrder']);
    expect($('[name="order_text"]')).toBeNull();
  });
  it('[QA P9-24] Print goes to the printer with the answer of the hub: not after the text was read, and also when the page is left at once; the second tap falls on nothing', async () => {
    delete document.body.dataset['held'];
    hub.page = { X: orderPage(order(41)) };
    await card();
    hub.slow = true;
    await tap('Print');
    expect(document.body.dataset['held']).toBe('');
    await tap('Finished');
    expect($('[data-card]')).toBeNull();
    expect(hub.sent.map((x) => [x.name, x.payload])).toEqual([['SendPurchaseOrder', expect.anything()], ['PrintPurchaseOrder', { order_id: expect.any(String), lang: 'en' }]]);
  });
  it('[QA P9-24] a double tap on Print is one order and one paper; an order whose answer was lost goes once more and has one paper too', async () => {
    hub.page = { X: orderPage(order(41)) };
    hub.answers['SendPurchaseOrder'] = [lost];
    await card();
    const twice = async (text: string) => {
      await act(async () => {
        const b = find(text)!;
        b.click();
        b.click();
      });
      await flush(8);
    };
    await twice('Print');
    expect(hub.sent.map((x) => x.name)).toEqual(['SendPurchaseOrder']);
    await twice('No answer yet. Try again');
    expect(hub.sent.map((x) => x.name)).toEqual(['SendPurchaseOrder', 'SendPurchaseOrder', 'PrintPurchaseOrder']);
    expect(hub.sent[1]).toEqual(hub.sent[0]);
  });
  it.each([
    ['no printer is set up', ok({ printed: false, job_id: null, printer_name: null }), null, 'No printer is set up for reports — nothing printed'],
    ['no answer', lost, null, 'may not have gone through'],
    ['the printer is off', ok({ printed: true, job_id: 'J1', printer_name: 'Office' }), 'not_printed', 'Not printed · Office'],
  ] as const)('[QA P9-24] a paper that did not print is said, on this page and on the next: %s', async (_name, answer, state, text) => {
    const frame = () => act(async () => state !== null && hub.live.forEach((l) => l({ kind: 'print_job', job_id: 'J1', state, printer_name: 'Office' })));
    for (const leave of [false, true]) {
      hub.answers['PrintPurchaseOrder'] = [answer];
      hub.page = { X: orderPage(order(41)) };
      hub.toasts = [];
      hub.slow = false;
      localStorage.clear();
      await card();
      hub.slow = true;
      if (leave) {
        let print = (() => {}) as (r: HubResult<unknown>) => void;
        hub.held = new Promise((done) => (print = done));
        await tap('Print');
        await tap('Finished');
        await act(async () => print(answer));
        await flush(8);
      } else await tap('Print');
      await frame();
      if (leave) expect(hub.toasts.join()).toContain(text);
      else {
        expect(say('[data-card] [role="alert"]')).toContain(text);
        expect(say('[data-card]')).not.toContain('Sent to the printer.');
      }
      hub.held = undefined;
      m.unmount();
      m = mount();
    }
  });
  it('Print sends it, then prints; the text is there in the language chosen; later than needed is said', async () => {
    hub.page = { X: orderPage(order(41)) };
    await card();
    await type('due', '2026-12-31');
    expect(say()).toContain('Comes after you need it.');
    await tap('Print');
    expect(hub.sent.map((x) => x.name)).toEqual(['SendPurchaseOrder', 'PrintPurchaseOrder']);
    expect(($('[name="order_text"]') as HTMLTextAreaElement).value).toContain('Total Rs 20,400 + 1 item without a rate');
    await click('[name^="paper_lang"][value="ur"]');
    expect(($('[name="order_text"]') as HTMLTextAreaElement).value).toContain('آرڈر 41');
    // QA P8A-05: each card's choice is its own, so another card cannot take its mark
    expect($('[value="ur"]')?.getAttribute('name')).toBe('paper_lang.41');
  });
});

describe('the orders (picture 52)', () => {
  const list = () => {
    const o = order(41);
    hub.open = [o, order(42, { state: 'waiting', supplier_name: 'Bilal Foods' }), order(37, { late: true, due_date: '2026-12-27' })];
    hub.done = [order(30, { state: 'done', lines: order(30).lines.map((l) => ({ ...l, closed_reason: 'had_none' as const })) })];
    hub.page = Object.fromEntries([...hub.open, ...hub.done].map((x) => [x.order_id, orderPage(x)]));
  };
  it('on the way, late and finished; the first one is open; its day, one item and all of it', async () => {
    list();
    await open('orders');
    expect([...document.querySelectorAll('[role="tab"]')].map((x) => plain(x.textContent))).toEqual(['On the way (2)', 'Late (1)', 'Did not come', 'Finished']);
    expect(say('[data-order="42"]')).toContain('Waiting for approval');
    expect(say('[data-order-page="41"]')).toContain('Sent by Hamza, 4:02 PM, on WhatsApp');
    await tap('It will not come');
    expect(say('.dlg')).toContain('It will not come. Why?');
    await tap('Save', '.dlg');
    expect(last().payload).toMatchObject({ order_id: 'O41', line_ids: ['O41-1', 'O41-2'], reason: 'had_none' });
    await tap('Finished');
    expect(say('[data-order-page="30"]')).toContain('The supplier had none');
    expect(find('Change the day')).toBeUndefined();
  });
  it('one that waits: whoever may approve sends or declines it, anybody else may not', async () => {
    list();
    await open('orders');
    await click('[data-order="42"]');
    expect(find('Decline')).toBeUndefined();
    expect(find('Told by phone')).toBeUndefined();
    expect(find('Print and WhatsApp')).toBeUndefined();
    hub.page['O42'] = { ...hub.page['O42']!, may_approve: true };
    m.unmount();
    m = mount();
    await open('orders');
    await click('[data-order="42"]');
    await tap('Decline');
    await tap('Decline', '.dlg');
    expect(last().payload).toMatchObject({ order_id: 'O42', reason: 'declined', line_ids: ['O42-1', 'O42-2'] });
    await rested();
    await tap('Told by phone');
    expect(last().payload).toMatchObject({ order_id: 'O42', replaces_seen_seq: 70, by: 'phone' });
  });
  it('changed: its own numbers, the same order again; above the limit it says whom to ask', async () => {
    list();
    hub.answers['SendPurchaseOrder'] = [refused(403, 'PERMISSION_DENIED')];
    await open('orders');
    await tap('Change the order');
    await type('qty.CH', '15');
    expect(say('.kh-narrow')).toContain('Rs 25,500+ 1 item without a rate'); // QA P8A-08
    await type('qty.TI', '');
    expect(say('.kh-narrow')).not.toContain('without a rate');
    await tap('Told by phone');
    expect(last().payload).toMatchObject({ order_id: 'O41', replaces_seen_seq: 70, lines: [{ order_line_id: 'O41-1', qty: 15_000 }] });
    expect(last().payload.lines).toHaveLength(1);
    expect(say()).toContain('This order is above the limit. Ask somebody who may approve it.');
    await type('qty.CH', '11'); // QA P8A-25: said of what was sent, not of what stands there now
    expect(say()).not.toContain('above the limit');
  });
  it('[QA P8A-19] nothing changed: there is nothing to tell the supplier; one that still waits may be sent as it is', async () => {
    const off = () => ['Copy for WhatsApp', 'Print', 'Told by phone'].map((b) => find(b)!.disabled);
    list();
    await open('orders');
    await tap('Change the order');
    expect(off()).toEqual([true, true, true]);
    await type('qty.CH', '15');
    expect(off()).toEqual([false, false, false]);
    await type('qty.CH', '12');
    expect(off()).toEqual([true, true, true]);
    await type('rate.CH', '1800');
    expect(off()).toEqual([false, false, false]);
    await type('rate.CH', '1700');
    await type('qty.TI', '');
    expect(off()).toEqual([false, false, false]);

    m.unmount();
    m = mount();
    hub.open = [order(41, { state: 'waiting' })];
    hub.page = { O41: orderPage(order(41, { state: 'waiting' })) };
    await open('orders');
    await tap('Change the order');
    expect(off()).toEqual([false, false, false]);
  });
  /** what somebody else sent while the page was open */
  const newer = (over: { qty: number; due_date?: string; state?: 'waiting' | 'sent' }) => {
    const was = hub.page['O41']!;
    const lines = was.order.lines.map((l) => (l.stock_item_id === 'CH' ? { ...l, qty: over.qty } : l));
    const o = { ...was.order, version: 2, last_seq: 90, lines, due_date: over.due_date ?? was.order.due_date, state: over.state ?? was.order.state };
    hub.page['O41'] = { ...was, order: o, versions: [...was.versions, { ...was.versions[0]!, version: 2, at: Date.UTC(2026, 11, 28, 11, 32), by_name: 'Arif', waits: o.state === 'waiting', due_date: o.due_date, lines: was.versions[0]!.lines.map((l) => (l.stock_item_id === 'CH' ? { ...l, qty: over.qty } : l)) }] };
    hub.open[0] = o;
  };
  it('[QA P8A-22] changed by somebody else meanwhile: refused, then the form says who, when and what; what was typed stays; the next tap sends', async () => {
    list();
    await open('orders');
    await tap('Change the order');
    await type('qty.CH', '10');
    newer({ qty: 15_000, due_date: '2026-12-31' });
    hub.answers['SendPurchaseOrder'] = [refused(409, 'PURCHASE_ORDER_CHANGED', { order_id: 'O41', last_seq: 90 })];
    await tap('Told by phone');
    expect(say('[data-news]')).toContain('Arif changed it, 4:32 PM: Chicken 15 kg, Tissue 20 pieces');
    expect(say('[data-news]')).toContain('Needed on Thursday 31 Dec');
    expect(($('[name="qty.CH"]') as HTMLInputElement).value).toBe('10');
    await tap('Told by phone');
    expect(last().payload).toMatchObject({ replaces_seen_seq: 90, due_date: '2026-12-31', lines: [{ qty: 10_000 }, { qty: 20 }] });
  });
  it('[QA P8A-22] an item will not come any more: the order cannot be changed, and the form says so', async () => {
    list();
    await open('orders');
    await tap('Change the order');
    await type('qty.CH', '10');
    const was = hub.page['O41']!;
    hub.page['O41'] = { ...was, order: { ...was.order, last_seq: 91, lines: was.order.lines.map((l) => (l.stock_item_id === 'TI' ? { ...l, closed_reason: 'had_none' as const } : l)) } };
    hub.answers['SendPurchaseOrder'] = [refused(409, 'PURCHASE_ORDER_CHANGED', { order_id: 'O41', last_seq: 91 })];
    await tap('Told by phone');
    expect(say('[data-news]')).toContain('Tissue 20 pieces: The supplier had none');
    expect(say()).toContain('This order cannot be changed any more.');
    // QA P8A-34: nothing left to change either
    expect(find('+ Add an item')).toBeUndefined();
    expect($('[name="qty.CH"]')!.matches(':disabled')).toBe(true);
    expect(find('Told by phone')).toBeUndefined();
  });
  it('[QA P8B-47] the rest is closed by somebody else: the box names what did not come, not the whole order', async () => {
    list();
    await open('orders');
    const was = hub.page['O41']!;
    hub.page['O41'] = { ...was, order: { ...was.order, last_seq: 91, lines: was.order.lines.map((l) => (l.stock_item_id === 'CH' ? { ...l, arrived: 11_700, rest: 0, closed_reason: 'elsewhere' as const } : l)) } };
    // the page reads again
    await tap('Change the day');
    await tap('Cancel', '.dlg');
    expect(say('[data-news]')).toContain('Chicken 300 g: Bought elsewhere');
  });
  it('[QA P8A-22] a waiting order open at the one who approves, changed meanwhile: the same is said there', async () => {
    const o = order(41, { state: 'waiting' });
    hub.open = [o];
    hub.page = { O41: orderPage(o, { may_approve: true }) };
    await open('orders');
    expect($('[data-news]')).toBeNull();
    newer({ qty: 15_000, state: 'waiting' });
    hub.answers['SendPurchaseOrder'] = [refused(409, 'PURCHASE_ORDER_CHANGED', { order_id: 'O41', last_seq: 90 })];
    await tap('Told by phone');
    expect(say('[data-news]')).toContain('Arif changed it, 4:32 PM: Chicken 15 kg, Tissue 20 pieces');
    await tap('Told by phone');
    expect(last().payload).toMatchObject({ replaces_seen_seq: 90, lines: [{ qty: 15_000 }, { qty: 20 }] });
  });
  it('[QA P8A-29] no answer to a change: its numbers are held, and "again" sends the same', async () => {
    list();
    await open('orders');
    await tap('Change the order');
    await type('qty.CH', '10');
    hub.answers['SendPurchaseOrder'] = [lost];
    await tap('Told by phone');
    for (const n of ['qty.CH', 'rate.CH', 'qty.TI', 'due']) expect($(`[name="${n}"]`)!.matches(':disabled'), n).toBe(true);
    expect(find('+ Add an item')?.matches(':disabled')).not.toBe(false);
    await tap('No answer yet. Try again');
    expect(hub.sent[1]).toEqual(hub.sent[0]);
  });
  it('[QA P8A-24] an item put away in the owner app: it is named, and the rest can be sent without it', async () => {
    list();
    await open('orders');
    await tap('Change the order');
    await type('qty.CH', '10');
    hub.answers['SendPurchaseOrder'] = [refused(404, 'STOCK_ITEM_NOT_FOUND', { stock_item_id: 'TI' })];
    await tap('Told by phone');
    expect(say('.kh-narrow')).toContain('Tissue is not used any more. Take it out of the order (write 0), or close it with "It will not come".');
    expect(say('.kh-narrow')).not.toContain('STOCK_ITEM');
    await type('qty.TI', '0');
    expect(say('.kh-narrow')).not.toContain('not used any more');
    await tap('Told by phone');
    expect(last().payload.lines).toHaveLength(1);

    // an order not sent yet
    m.unmount();
    m = mount();
    await open();
    await tap('See the orders');
    hub.answers['SendPurchaseOrder'] = [refused(404, 'STOCK_ITEM_NOT_FOUND', { stock_item_id: 'CH' })];
    await tap('Told by phone');
    expect(say()).toContain('Chicken is not used any more. Go back: the orders are made again without it.');
  });
  it('the earlier version, and the paper', async () => {
    list();
    const p = orderPage(order(41, { version: 2 }));
    hub.page['O41'] = { ...p, versions: [{ ...p.versions[0]!, lines: [{ ...p.versions[0]!.lines[0]!, qty: 9_000 }] }, { ...p.versions[0]!, version: 2 }], replaces_at: Date.UTC(2026, 11, 28, 11, 2) };
    hub.open[0] = hub.page['O41']!.order;
    await open('orders');
    expect(say('.og-old')).toBe('');
    await tap('See the earlier one');
    expect(say('.og-old')).toContain('9 kg');
    await tap('Print and WhatsApp');
    expect(say('.og-paper')).toContain('Replaces the order of 4:02 PM');
  });
  it('[QA P8A-03] what is not of today carries its day: sent, changed, the earlier one, the paper; a day past the week its date', async () => {
    list();
    const at = (d: number, h: number) => Date.UTC(2026, 11, d, h, 2);
    const p = orderPage(order(41, { version: 2, sent_at: at(27, 12), first_sent_at: at(26, 11) }));
    hub.page['O41'] = { ...p, versions: [{ ...p.versions[0]!, at: at(26, 11), by_name: 'Bilal' }, { ...p.versions[0]!, version: 2, at: at(27, 12) }], replaces_at: at(26, 11) };
    hub.open = [hub.page['O41']!.order, order(42, { due_date: '2027-01-04' }), order(37, { late: true, due_date: '2026-12-25' })];
    await open('orders');
    expect(say('[data-order-page="41"]')).toContain('Sent by Bilal, 26 Dec, 4:02 PM, on WhatsApp');
    expect(say('[data-order-page="41"]')).toContain('Changed at 27 Dec, 5:02 PM.');
    expect(say('[data-order="41"]')).toContain('Tuesday. Chicken');
    expect(say('[data-order="42"]')).toContain('Monday 4 Jan. Chicken');
    await tap('See the earlier one');
    expect(say('.og-old')).toContain('26 Dec, 4:02 PM');
    await tap('Print and WhatsApp');
    expect(say('.og-paper')).toContain('Replaces the order of 26 Dec, 4:02 PM');
  });
  it('[QA P8A-04 again] the paper on the screen in Urdu: a Latin name, the money and the time each keep to themselves', async () => {
    list();
    hub.page['O41'] = { ...orderPage(order(41, { version: 2 })), replaces_at: Date.UTC(2026, 11, 28, 11, 2) };
    hub.open[0] = hub.page['O41']!.order;
    await open('orders');
    await tap('Print and WhatsApp');
    await click('.og-cols input[type="radio"][value="ur"], .og-cols input[type="radio"]:not(:checked)');
    const paper = $('.og-paper')!.textContent!;
    expect(paper).toContain('\u2068Chicken\u2069: 12 کلو');
    expect(paper).toMatch(/\u2066Rs [\d,]+\u2069 فی کلو/);
    expect(paper).toContain('\u20664:02 PM\u2069');
  });
  it('[QA P8A-06] the row in the list says what is still to come; finished without any goods, why', async () => {
    const lines = (one: 'had_none' | null, two: 'came' | 'not_needed' | null) => [{ ...order(41).lines[0]!, closed_reason: one }, { ...order(41).lines[1]!, rate_minor: 5_000, closed_reason: two }];
    hub.open = [order(41, { total_minor: 2_140_000, lines: lines('had_none', null) }), order(42, { total_minor: 2_040_000, lines: [{ ...order(42).lines[0]!, closed_reason: 'had_none' }, order(42).lines[1]!] })];
    hub.done = [order(30, { state: 'done', total_minor: 2_140_000, lines: lines('had_none', 'not_needed') }), order(29, { state: 'done', total_minor: 2_140_000, lines: lines('had_none', 'came') })];
    hub.page = Object.fromEntries([...hub.open, ...hub.done].map((x) => [x.order_id, orderPage(x)]));
    await open('orders');
    expect(say('[data-order="41"]')).toBe('Order 41 · Karim TradersRs 1,000Tuesday. Tissue 20 pieces');
    // what is left has no rate: not "Rs 0"
    expect(say('[data-order="42"]')).toContain('No rate yet');
    await click('[data-order="42"]');
    expect(say('[data-order-page="42"]')).not.toContain('Rs 0');
    await tap('Finished');
    expect(say('[data-order="30"]')).toBe('Order 30 · Karim TradersTuesday. Chicken 12 kg, Tissue 20 piecesThe supplier had none, Not needed any more');
    expect(say('[data-order="29"]')).toBe('Order 29 · Karim TradersRs 1,000Tuesday. Tissue 20 pieces');
  });
  it('[QA P8B-06, P8B-10] finished by receiving: the row keeps its sum; a line closed short says what came of it', async () => {
    const [chicken, tissue] = [{ ...order(41).lines[0]!, rate_minor: 170_000 }, { ...order(41).lines[1]!, rate_minor: 5_000 }];
    hub.done = [
      order(30, { state: 'done', lines: [{ ...chicken, arrived: 12_000, rest: 0 }, { ...tissue, arrived: 25, rest: 0 }] }),
      order(29, { state: 'done', lines: [{ ...chicken, arrived: 10_000, rest: 0, closed_reason: 'had_none' }, { ...tissue, arrived: 0, rest: 0, closed_reason: 'not_needed' }] }),
    ];
    hub.page = Object.fromEntries(hub.done.map((x) => [x.order_id, orderPage(x)]));
    await open('orders');
    await tap('Finished');
    expect(say('[data-order="30"]')).toBe('Order 30 · Karim TradersRs 21,400Tuesday. Chicken 12 kg, Tissue 20 pieces');
    expect(say('[data-order="29"]')).toBe('Order 29 · Karim TradersRs 17,000Tuesday. Chicken 10 kg');
    await click('[data-order="29"]');
    expect(say('[data-order-page="29"]')).toContain('Chicken 10 kg of 12 kg came');
    expect(say('[data-order-page="29"]')).toContain('Chicken 2 kgThe supplier had none');
    expect(say('[data-order-page="29"]')).toContain('Tissue 20 piecesNot needed any more');
  });
  it('[QA P8B-19] an order that is still open counts what came of a line closed short, as "Finished" does', async () => {
    const [chicken, tissue] = [{ ...order(41).lines[0]!, rate_minor: 170_000 }, { ...order(41).lines[1]!, rate_minor: 5_000 }];
    hub.open = [order(28, { state: 'part', lines: [{ ...chicken, arrived: 10_000, rest: 0, closed_reason: 'was_bad' }, { ...tissue, arrived: 5, rest: 15 }] })];
    hub.page = Object.fromEntries(hub.open.map((x) => [x.order_id, orderPage(x)]));
    await open('orders');
    expect(say('[data-order="28"]')).toContain('Rs 18,000');
    expect(say('[data-order="28"]')).toContain('Chicken 10 kg, Tissue 20 pieces');
  });
  it('[QA P8A-07] "It will not come" and "Change the day" say of which order', async () => {
    list();
    await open('orders');
    for (const b of ['It will not come', 'Change the day']) {
      await tap(b);
      expect(say('.dlg'), b).toContain('Order 41 · Karim Traders');
      await tap('Cancel', '.dlg');
    }
  });
  it('[QA P8A-12, P8A-14] who wrote one that waited stays; approved as it was is no change; declined was never sent', async () => {
    const v = (version: number, more: object) => ({ ...orderPage(order(42)).versions[0]!, version, ...more });
    const wrote = v(1, { waits: true, by_name: 'Bilal', by: 'copy', at: Date.UTC(2026, 11, 28, 7, 6) });
    const told = v(2, { by_name: 'Arif', by: 'phone', at: Date.UTC(2026, 11, 28, 8, 25) });
    const show = async (o: Partial<Parameters<typeof order>[1]>, versions: unknown[]) => {
      const p = orderPage(order(42, o), { versions: versions as never });
      hub.open = [p.order];
      hub.page = { O42: p };
      m.unmount();
      m = mount();
      await open('orders');
      return say('[data-order-page="42"]');
    };
    const now = { version: 2, by_name: 'Arif', sent_by: 'phone' as const, sent_at: told.at, first_sent_at: told.at };
    const approved = await show(now, [wrote, told]);
    expect(approved).toContain('Written by Bilal, 12:06 PMTold by Arif, 1:25 PM, by phone');
    expect(approved).not.toMatch(/Changed|earlier/);
    // approved with another number: what was written can be seen
    const other = await show(now, [wrote, { ...told, lines: [{ ...told.lines[0]!, qty: 9_000 }] }]);
    expect(other).toContain('Changed at 1:25 PM. See the earlier one');
    const declined = await show({ state: 'done', by_name: 'Bilal', sent_at: wrote.at, first_sent_at: null, lines: order(42).lines.map((l) => ({ ...l, closed_reason: 'declined' as const })) }, [wrote]);
    expect(declined).toContain('Written by Bilal, 12:06 PM');
    expect(declined).toContain('Declined');
    expect(declined).not.toContain('Sent by');
  });
  it('[QA P8A-13] phone: the way back from an order says where it goes, and the list stands at that order', async () => {
    list();
    small = true;
    await open('orders');
    expect(say('.inv-bar__back')).toBe('Inventory');
    await click('[data-order="42"]');
    expect(say('.inv-bar__back')).toBe('Orders');
    const was = HTMLElement.prototype.scrollIntoView;
    const went: Array<string | undefined> = [];
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      went.push(this.dataset['order']);
    };
    await click('.inv-bar__back');
    HTMLElement.prototype.scrollIntoView = was;
    expect(say('.inv-bar__back')).toBe('Inventory');
    expect(went).toEqual(['42']);
  });
  it('[QA P8B-36] what came on another day: the day once; the second date only when it was written on another day', async () => {
    list();
    const came = (event_id: string, at: number) => ({ event_id, business_date: '2026-12-26', at, by_name: 'Hamza', lines: [], refused: [] });
    const o = order(41);
    hub.open[0] = { ...o, lines: o.lines.map((l, i) => (i === 0 ? { ...l, arrived: 1_000, rest: l.qty - 1_000 } : l)) };
    hub.page['O41'] = orderPage(hub.open[0], { deliveries: [came('R1', Date.UTC(2026, 11, 26, 7, 7)), came('R2', Date.UTC(2026, 11, 26, 20, 5))] as never });
    await open('orders');
    expect(say('[data-came="R1"]')).toBe('Came on Saturday 26 Dec, 12:07 PM, Hamza');
    expect(say('[data-came="R2"]')).toBe('Came on Saturday 26 Dec, 27 Dec, 1:05 AM, Hamza');
  });
  it('[O-21; QA P8B-37] what came and was not ordered has its name, also when it was bad', async () => {
    list();
    const o = order(41);
    hub.open[0] = { ...o, lines: o.lines.map((l, i) => (i === 0 ? { ...l, arrived: 1_000, rest: l.qty - 1_000 } : l)) };
    const extra = { order_line_id: null, stock_item_id: 'LE', name: 'Lemons', stock_unit: 'piece', qty: 20, came: 20, charged: 20, price_total_minor: null };
    hub.page['O41'] = orderPage(hub.open[0], { deliveries: [{ event_id: 'R1', business_date: TODAY, at: Date.UTC(2026, 11, 28, 6, 5), by_name: 'Hamza', lines: [extra, { ...extra, stock_item_id: 'X', name: null }], refused: [{ stock_item_id: 'LI', name: 'Limes', stock_unit: 'piece', qty: 3, charged: false }] }] as never });
    await open('orders');
    expect([...document.querySelectorAll('[data-came="R1"] p')].map((x) => plain(x.textContent))).toEqual(['Lemons 20 pieces, not in the order', 'Not in the order 20 pieces', 'Limes: 3 pieces bad, sent back']);
  });
  it('[QA P8B-35] reached from "Order goods", the way back says so', async () => {
    list();
    await open();
    await tap('See the orders');
    await tap('Told by phone');
    await tap('Finished');
    expect(document.querySelectorAll('[role="tab"]')).toHaveLength(4);
    expect(say('.inv-bar__back')).toBe('Order goods');
    await click('.inv-bar__back');
    expect(say('.inv-bar__back')).toBe('Inventory');
    expect(find('See the orders')).toBeDefined();
  });
  it('[QA P8B-32] phone: the open order is finished, here or on another device: its page stays, never an empty one', async () => {
    list();
    small = true;
    await open('orders');
    await click('[data-order="41"]');
    await tap('It will not come');
    const o = hub.open.find((x) => x.order_no === 41)!;
    const now = { ...o, state: 'done' as const, lines: o.lines.map((l) => ({ ...l, closed_reason: 'had_none' as const })) };
    hub.open = hub.open.filter((x) => x !== o);
    hub.page['O41'] = orderPage(now);
    await tap('Save', '.dlg');
    await flush(8);
    expect(say('[data-order-page="41"]')).toContain('The supplier had none'); // the list of finished ones may not have it yet
    expect(find('It will not come')).toBeUndefined();
    hub.done = [now, ...hub.done];
    await click('.inv-bar__back');
    expect($('[data-order="41"]')).toBeNull();
  });
  it('[QA P8A-03] sent today, changed today: the first line keeps who told the supplier first', async () => {
    list();
    const p = orderPage(order(41, { version: 2, sent_at: Date.UTC(2026, 11, 28, 12, 10) }));
    hub.page['O41'] = { ...p, versions: [p.versions[0]!, { ...p.versions[0]!, version: 2, at: Date.UTC(2026, 11, 28, 12, 10) }].map((v, i) => (i === 0 ? { ...v, at: Date.UTC(2026, 11, 28, 11, 2) } : v)) };
    hub.open[0] = hub.page['O41']!.order;
    await open('orders');
    expect(say('[data-order-page="41"]')).toContain('Sent by Hamza, 4:02 PM, on WhatsApp');
    expect(say('[data-order-page="41"]')).toContain('Changed at 5:10 PM.');
  });
  it('[O-36, QA P8A-18] somebody who only receives sees the orders and no button the hub refuses', async () => {
    list();
    await open('orders', ['receive-stock']);
    expect(say('[data-order-page="41"]')).toContain('Chicken 12 kg');
    for (const b of ['It will not come', 'Will not come', 'Change the day', '+ Order goods']) expect(find(b), b).toBeUndefined();
    expect(find('Change the order')).toBeUndefined();
    expect(find('Print and WhatsApp')).toBeUndefined();
  });
});

describe('ordered, did not come (picture 59) and what came for an order [15 v0.3 O-24, S-9]', () => {
  const [chicken, tissue] = order(41).lines as [PurchaseOrderWire['lines'][number], PurchaseOrderWire['lines'][number]];

  it('what is short by supplier and day: ordered, came, did not come, and why; not what came in full, was found, or was declined', async () => {
    hub.short = [
      order(41, { state: 'done', lines: [{ ...chicken, arrived: 10_000, rest: 0, closed_reason: 'had_none' }, { ...tissue, arrived: 20, rest: 0 }] }),
      order(37, { supplier_name: 'Bilal Foods', due_date: '2026-12-27', late: true, lines: [{ ...chicken, name: 'Oil', stock_unit: 'ml', qty: 6_000, rest: 6_000 }, { ...tissue, rest: 0, closed_reason: 'came' }] }),
    ];
    await open('orders');
    await tap('Did not come');
    const cards = [...document.querySelectorAll('[data-short]')].map((x) => plain(x.textContent));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain('Karim Traders');
    expect(cards[0]).toContain('Chicken: ordered 12 kg, came 10 kg, did not come 2 kg');
    expect(cards[0]).toContain('The supplier had none');
    expect(cards[0]).not.toContain('Tissue');
    expect(cards[1]).toContain('Oil: ordered 6 L, came 0 L, did not come 6 L');
    expect(cards[1]).toContain('Late, not closed yet');
    expect(document.querySelectorAll('[data-short] .og-not > li')).toHaveLength(2);
    expect(cards[1]).not.toContain('Tissue');
    expect(hub.asked).toContain('from=2026-12-01');
    act(() => setValue($('[name="month"]'), 'last'));
    await flush(8);
    expect(hub.asked).toContain('from=2026-11-01&to=2026-11-30');
  });

  it('an order that came in part: what came, what is left, by whom; the rest is closed, and there is no new version', async () => {
    const o = order(41, { state: 'part', lines: [{ ...chicken, arrived: 10_000, rest: 2_000 }, { ...tissue, arrived: 20, rest: 0 }] });
    hub.open = [o];
    hub.page = {
      O41: orderPage(o, {
        deliveries: [{ event_id: 'R1', business_date: TODAY, at: Date.UTC(2026, 11, 28, 6, 5), by_name: 'Hamza', lines: [{ order_line_id: 'O41-1', stock_item_id: 'CH', stock_unit: 'g', qty: 10_000, came: 10_000, charged: 0, price_total_minor: null }], refused: [{ stock_item_id: 'CH', stock_unit: 'g', qty: 1_000, charged: false }] }],
      }),
    };
    await open('orders');
    const page = say('[data-order-page]');
    expect(page).toContain('10 kg of 12 kg came');
    expect(page).toContain('2 kg still to come');
    expect(page).toContain('Hamza');
    expect(page).toContain('1 kg bad, sent back');
    expect(find('Change the order')).toBeUndefined();
    await tap(find('It will not come') ? 'It will not come' : 'Will not come');
    expect(say('.dlg')).toContain('2 kg');
    expect(say('.dlg')).not.toContain('12 kg');
  });
});
