import type { InventoryDayResponse, ReceiptWire } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Resolution } from '../staff/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { InventoryApi } from './api';
import { InventoryScreen } from './InventoryScreen';
import { ALLOW, DAY_ID, dayView, fakeHub, KEEPER, lost, NOW, ok, receipt, receiptLine, refused, setValue, shellFor } from './test-fixtures';

// 14 v0.3 P-9, P-10, P-15, P-16, P-19, KR-24, I-2, I-3 (08e Phase 7): a delivery's supplier, on the Inventory screen.

let m: Mounted | null = null;
const clean = () => {
  window.localStorage.clear();
  window.location.hash = '';
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 14, 5) }); // a day of long ago has its year (P7-22)
  clean();
});
afterEach(() => {
  vi.useRealTimers();
  m?.unmount();
  m = null;
  setLanguage('en');
  clean();
});
const live = { part: () => null as unknown, subscribe: () => () => {} };
const CASH: Record<string, Resolution> = { ...KEEPER, 'record-petty-cash': ALLOW };
async function render(api: InventoryApi, perms = KEEPER) {
  m ??= mount();
  const s = { ...shellFor(perms), live } as unknown as Shell;
  m.render(
    <ShellContext.Provider value={s}>
      <InventoryScreen api={api} />
    </ShellContext.Provider>,
  );
  for (let i = 0; i < 4; i += 1) await flush();
}
const $ = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];
const field = (name: string) => $(`[name="${name}"]`) as HTMLInputElement;
const tap = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy();
  m!.click(el!);
  for (let i = 0; i < 4; i += 1) await flush();
};
const press = (label: string, within = '') => tap($$(`${within} button`).find((x) => (x.textContent ?? '').trim() === label));
const choices = () => $$('input[name="settle"]').map((x) => (x as HTMLInputElement).value);
const chosen = () => $$('input[name="settle"]').find((x) => (x as HTMLInputElement).checked)?.getAttribute('value') ?? null;
const said = () => m!.text().replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');

type A = InventoryDayResponse['a_items'][number];
const flour: A = { ...dayView().a_items.find((x) => x.stock_item_id === 'BEEF')!, stock_item_id: 'FLOUR', name: 'Flour', code: null, count: null, last_delivery: null };
const day = ok(dayView({ a_items: [flour] }));
const bill = (over: Partial<NonNullable<ReceiptWire['bill']>> = {}): ReceiptWire['bill'] => ({ bill_id: 'R1', supplier_id: 'HAJI', settle: 'later', sent_back_minor: 0, paid_minor: 0, ...over });
const old = (over: Partial<ReceiptWire> = {}) =>
  receipt({ reversible: true, bill: bill(), amount_minor: '2200000', lines: [receiptLine({ stock_item_id: 'FLOUR', name: 'Flour', qty_num: 100, qty_stock_units: 100_000, price_total_minor: '2200000' })], ...over });

async function flourFrom(supplier: string | null, price: string) {
  await press('Receive');
  if (supplier !== null) {
    act(() => field('supplier').focus());
    await tap($(`[data-pick="${supplier}"]`));
  }
  act(() => field('search.0').focus());
  await tap($('[data-picker="0"] [data-pick="FLOUR"]'));
  setValue(field('qty.0'), '100');
  if (price !== '') setValue(field('price.0'), price);
}
const LINE = { stock_item_id: 'FLOUR', unit_name: 'kg', qty_num: 100, qty_den: 1, price_total_minor: '2200000' };
const sentReceive = (hub: ReturnType<typeof fakeHub>) => hub.sent('receive') as Record<string, unknown>[];

describe('[14 P-19] Receive: whose delivery, and how it is paid', () => {
  it('no supplier: nothing is asked and nothing is sent of it', async () => {
    const hub = fakeHub({ day: [day] });
    await render(hub.api);
    await flourFrom(null, '22,000');
    expect(choices()).toEqual([]);
    await press('Save');
    expect(sentReceive(hub)).toEqual([{ expected_open_day_id: DAY_ID, lines: [LINE] }]);
  });

  it('a weekly supplier: later is preset; an amount to follow has only the two that need none (KR-24)', async () => {
    const hub = fakeHub({ day: [day] });
    await render(hub.api);
    await flourFrom('HAJI', '');
    expect(choices()).toEqual(['later', 'petty_cash']);
    setValue(field('price.0'), '22,000');
    expect(choices()).toEqual(['later', 'counter', 'owner', 'petty_cash']);
    expect(chosen()).toBe('later');
    await tap($('input[value="counter"]'));
    setValue(field('price.0'), '');
    expect(chosen()).toBe('later');
    await press('Save');
    expect(sentReceive(hub)[0]).toMatchObject({ supplier_id: 'HAJI', settle: 'later' });
  });

  it('"Owner paid" asks why; the note goes with it', async () => {
    const hub = fakeHub({ day: [day] });
    await render(hub.api);
    await flourFrom('KARIM', '22,000');
    await tap($('input[value="owner"]'));
    await press('Save');
    expect(sentReceive(hub)).toEqual([]);
    expect(said()).toContain('Write the reason.');
    setValue(field('paid-note'), 'at the shop');
    await press('Save');
    expect(sentReceive(hub)).toEqual([{ expected_open_day_id: DAY_ID, lines: [LINE], supplier_id: 'KARIM', settle: 'owner', note: 'at the shop' }]);
  });

  it('a name that is typed and not picked is not dropped unseen', async () => {
    const hub = fakeHub({ day: [day] });
    await render(hub.api);
    await flourFrom(null, '22,000');
    setValue(field('supplier'), 'Hajj Sons');
    expect(said()).toContain('New supplier: Hajj Sons');
    await press('Save');
    expect(sentReceive(hub)).toEqual([]);
    expect(said()).toContain('Pick the supplier.');
  });

  it('the same bill again asks first (P-15)', async () => {
    const hub = fakeHub({ day: [day], receive: [refused(409, 'SUPPLIER_BILL_SAME', { bill_id: 'B9', date: '2026-12-08', amount_minor: 2_200_000 }), ok({ grn_id: 'G', lines: [] })] });
    await render(hub.api);
    await flourFrom('HAJI', '22,000');
    await press('Save');
    expect(said()).toContain('Already there: Rs 22,000 on 8 Dec.');
    await press('Yes, it is another bill');
    expect(sentReceive(hub)).toHaveLength(2);
    expect(sentReceive(hub)[1]).toMatchObject({ settle: 'later', confirm_same: true });
  });
});

describe('[14 P-19, P-22] "Pay from the counter": the same tap pays when it can', () => {
  const saved = ok({ grn_id: 'G', lines: [], bill_id: 'B1', seen_seq: 7 });
  const toPay = (waiting: unknown = null) =>
    ok({ today: '2026-12-09', limit_minor: 1_000_000, suppliers: [{ supplier_id: 'DAIRY', name: 'City Dairy', balance_minor: 1_700_000, seen_seq: 7, bills: [{ bill_id: 'B1', kind: 'delivery', date: '2026-12-09', amount_minor: 2_200_000, open_minor: 1_700_000, advance_minor: 500_000 }], waiting, used_minor: 0 }] });
  const run = async (hub: ReturnType<typeof fakeHub>, perms: Record<string, Resolution>) => {
    await render(hub.api, perms);
    await flourFrom('DAIRY', '22,000');
    expect(chosen(), 'paid daily: preset').toBe('counter');
    await press('Save');
    for (let i = 0; i < 4; i += 1) await flush();
  };

  it('pays what is open of this bill, an advance off, and says so', async () => {
    const hub = fakeHub({ day: [day], receive: [saved], toPay: [toPay()] });
    await run(hub, CASH);
    expect(sentReceive(hub)[0]).toMatchObject({ supplier_id: 'DAIRY', settle: 'counter' });
    expect(hub.sent('pay')).toEqual([{ supplier_id: 'DAIRY', amount_minor: 1_700_000, bill_ids: ['B1'], seen_seq: 7 }]);
    expect(said()).toContain('Saved. Paid Rs 17,000 to City Dairy.');
  });

  it('[P-11, P7-17] an advance they hold has paid it: nobody is sent to the Cash desk', async () => {
    const hub = fakeHub({ day: [day], receive: [ok({ grn_id: 'G', lines: [], bill_id: 'B1', seen_seq: 7, open_minor: 0 })], toPay: [toPay()] });
    await run(hub, KEEPER);
    expect(said()).toContain('Saved. The money they have of ours pays it. Nothing to pay.');
    expect(hub.sent('pay')).toEqual([]);
  });

  it('without the right for petty cash, or with no shift: the mark stays, and it says who sees it', async () => {
    const hub = fakeHub({ day: [day], receive: [saved], toPay: [toPay()] });
    await run(hub, KEEPER);
    expect([hub.sent('toPay'), hub.sent('pay')]).toEqual([[], []]);
    expect(said()).toContain('Saved. The Cash desk sees it, to pay.');
    m!.unmount();
    m = null;
    const other = fakeHub({ day: [day], receive: [saved], toPay: [toPay()], pay: [refused(409, 'SHIFT_NOT_OPEN')] });
    await run(other, CASH);
    expect(said()).toContain('Saved. The Cash desk sees it, to pay.');
  });

  it('above the limit it waits; a lost answer sends the person to the Cash desk, never to pay twice', async () => {
    const hub = fakeHub({ day: [day], receive: [saved], toPay: [toPay()], pay: [ok({ entry_id: 'E', pending: { alert_id: 'AL' } })] });
    await run(hub, CASH);
    expect(said()).toContain('Asked for approval: Rs 17,000. Nothing is paid before it.');
    m!.unmount();
    m = null;
    const other = fakeHub({ day: [day], receive: [saved], toPay: [toPay()], pay: [lost] });
    await run(other, CASH);
    expect(said()).toContain('The payment got no answer. Look at the Cash desk before you pay again.');
    expect(other.sent('pay')).toHaveLength(1);
  });

  it('a payment that waits already is not joined by a second one', async () => {
    const hub = fakeHub({ day: [day], receive: [saved], toPay: [toPay({ alert_id: 'AL', amount_minor: 5, direction: 'out', requester_name: null })] });
    await run(hub, CASH);
    expect(hub.sent('pay')).toEqual([]);
  });
});

describe('[14 P-10, P-16] a correction', () => {
  const correct = async (r: ReceiptWire) => {
    const hub = fakeHub({ day: [ok(dayView({ a_items: [flour], my_entries: [{ event_id: 'R1', type: 'GoodsReceived', summary: 'Flour 100000 g', reversible: true }] }))], receipt: [ok({ total: 1, receipts: [r], next_cursor: null })] });
    await render(hub.api);
    await press('Undo');
    return hub;
  };
  const open = async () => {
    setValue(field('undo-note'), 'wrong');
    await press('Enter the correct amount');
  };
  const sent = (hub: ReturnType<typeof fakeHub>) => (hub.sent('reverse') as { replacement: Record<string, unknown> }[]).map((x) => x.replacement);

  it('the same supplier is not named again; how it is paid is not asked again', async () => {
    const hub = await correct(old());
    await open();
    expect($('[data-supplier-pick] b')!.textContent).toBe('Haji');
    expect(choices()).toEqual([]);
    setValue(field('qty.0'), '90');
    await press('Save');
    expect(sent(hub)[0]).not.toHaveProperty('supplier_id');
    expect(sent(hub)[0]).not.toHaveProperty('supplier_name_freetext');
  });

  it('another supplier: what is paid stays with the first one, said before Save', async () => {
    const hub = await correct(old({ bill: bill({ paid_minor: 1_000_000 }), supplier: 'Haji' }));
    await open();
    expect($('[data-paid]')).toBeNull();
    await press('Change', '[data-supplier-pick]');
    await tap($('[data-pick="KARIM"]'));
    expect(said()).toContain('Rs 10,000 is already paid. It stays with Haji.');
    await press('Save');
    expect(sent(hub)[0]).toMatchObject({ supplier_id: 'KARIM' });
    expect(sent(hub)[0]).not.toHaveProperty('settle');
  });

  it('its supplier taken out and none picked is refused', async () => {
    const hub = await correct(old());
    await open();
    await press('Change', '[data-supplier-pick]');
    await press('Save');
    expect(hub.sent('reverse')).toEqual([]);
    expect(said()).toContain('Pick the supplier.');
  });

  it('a first supplier: later or already paid', async () => {
    const hub = await correct(old({ bill: null, supplier: null }));
    await open();
    act(() => field('supplier').focus());
    await tap($('[data-pick="DAIRY"]'));
    expect([choices(), chosen()]).toEqual([['later', 'petty_cash'], 'later']);
    await tap($('input[value="petty_cash"]'));
    await press('Save');
    expect(sent(hub)[0]).toMatchObject({ supplier_id: 'DAIRY', settle: 'petty_cash' });
  });

  it('the name written before the list stays as it was', async () => {
    const hub = await correct(old({ bill: null, supplier: 'Some trader' }));
    await open();
    await press('Save');
    expect(sent(hub)[0]).toMatchObject({ supplier_name_freetext: 'Some trader' });
  });

  it('lowered after goods were sent back: asked once more, never twice for the same goods', async () => {
    const hub = await correct(old({ bill: bill({ sent_back_minor: 220_000 }) }));
    await open();
    setValue(field('price.0'), '19,800');
    await press('Save');
    expect(hub.sent('reverse')).toEqual([]);
    expect(said()).toContain('Rs 2,200 was already taken off for goods sent back.');
    await press('Yes, other goods went back');
    expect(sent(hub)).toHaveLength(1);
  });

  it('[P7-09] "Change amount" of one with goods sent back asks the same', async () => {
    window.location.hash = '#/inventory?page=deliveries&receipt=R1&look=1';
    const one = ok({ total: 1, receipts: [old({ received_at: NOW, bill: bill({ sent_back_minor: 220_000 }) })], next_cursor: null });
    const hub = fakeHub({ day: [day] });
    await render({ ...hub.api, receipts: (async () => one) as unknown as InventoryApi['receipts'] });
    await press('Change amount', '[data-receipt="R1"]');
    setValue(field('price.0'), '19,800');
    setValue(field('price-note'), 'sour milk');
    await press('Save');
    expect(hub.sent('price')).toEqual([]);
    expect(said()).toContain('Rs 2,200 was already taken off for goods sent back.');
    await press('Yes, other goods went back');
    expect(hub.sent('price')).toHaveLength(1);
  });

  it('the Undo itself says what is already paid', async () => {
    await correct(old({ bill: bill({ paid_minor: 2_200_000 }) }));
    expect(said()).toContain('Rs 22,000 is already paid. It stays as money the supplier has of ours.');
  });
});

describe("[14 P-9, P-16, I-3] from a supplier's page", () => {
  it('"Take the goods out of the stock": Waste, with its reason; a prepared item does not go back', async () => {
    window.location.hash = '#/inventory?page=waste&reason=sent_back';
    await render(fakeHub({ day: [day] }).api);
    const on = () => $$('.inv-chips [aria-pressed="true"]').map((x) => x.textContent);
    expect(on()).toEqual(['Sent back to the supplier']);
    expect(window.location.hash).toBe('#/inventory');
    await press('Prepared', '.inv-seg');
    expect($$('.inv-chips button').map((x) => x.textContent)).not.toContain('Sent back to the supplier');
    expect(on()).toEqual([]);
  });

  it('who may not record waste gets the page itself', async () => {
    window.location.hash = '#/inventory?page=waste&reason=sent_back';
    await render(fakeHub({ day: [day] }).api, { 'count-inventory': ALLOW });
    expect($('.inv-chips')).toBeNull();
  });

  it('a delivery to follow opens its amount, one that can be corrected its Undo, over the deliveries', async () => {
    window.location.hash = '#/inventory?page=deliveries&receipt=R1';
    const follow = receipt({ lines: [receiptLine({ stock_item_id: 'FLOUR', name: 'Flour' })] });
    const hub = fakeHub({ day: [day], receipt: [ok({ total: 1, receipts: [follow], next_cursor: null })] });
    await render(hub.api);
    expect(field('price.0')).not.toBeNull();
    m!.unmount();
    m = null;
    window.localStorage.clear();
    window.location.hash = '#/inventory?page=deliveries&receipt=R1';
    await render(fakeHub({ day: [day], receipt: [ok({ total: 1, receipts: [old({ received_at: NOW })], next_cursor: null })] }).api);
    expect(field('undo-note')).not.toBeNull();
    expect(said()).toContain('Deliveries');
  });

  it('[14 P-41, P7-02] "Open the delivery" shows the delivery, no form over it, also when it is older than the first page', async () => {
    const seen: string[] = [];
    const was = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      seen.push(this.getAttribute('data-receipt') ?? '');
    };
    try {
      window.location.hash = '#/inventory?page=deliveries&receipt=R1&look=1';
      const newer = old({ event_id: 'R2', received_at: NOW });
      const list = (q: { cursor?: string; show?: string }) => (q.show !== 'all' ? { total: 0, receipts: [], next_cursor: null } : q.cursor === undefined ? { total: 2, receipts: [newer], next_cursor: 'c1' } : { total: 2, receipts: [old({ received_at: NOW - 1 })], next_cursor: null });
      const api = fakeHub({ day: [day] }).api;
      await render({ ...api, receipts: (async (q: object) => ok(list(q))) as unknown as InventoryApi['receipts'] });
      expect(field('undo-note')).toBeNull();
      expect($$('[data-receipt]').map((x) => x.getAttribute('data-receipt'))).toEqual(['R2', 'R1']);
      expect(seen).toContain('R1');
    } finally {
      HTMLElement.prototype.scrollIntoView = was;
    }
  });
});
