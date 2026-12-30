import type { DeliveryLineWire, DeliveryPricesData, DeliveryPriceWire } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../i18n';
import { matchOwnerRoute } from '../../../app/router';
import { BranchNames } from '../branch';
import { GuardProvider } from '../guard';
import { button, click, fail, fakeApi, mount, ok, type Call, type Mounted } from '../test-api';
import { DeliveryPrices, DeliveryPricesLine } from './DeliveryPrices';
import { asOfText, dateText, percentText, perText, untilText } from './prices';

// 08 v1.4.9 §10 test 91 (E6-15 – E6-19): the owner app's Delivery prices over a fake cloud.
let m: Mounted;
const B1 = 'B-GULBERG';
const B2 = 'B-JOHAR';
const NAMES = new Map([[B1, 'Gulberg'], [B2, 'Johar Town']]);

beforeEach(() => {
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});
afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
});

const line = (amount: number, over: Partial<DeliveryLineWire> = {}): DeliveryLineWire => ({ receipt_event_id: 'E1', line_no: 1, business_date: '2026-12-28', amount_minor: String(amount), qty_stock_units: '1000', supplier: 'Karim Meat', ...over });
const setPrice = (minor: number, over: object = {}) => ({ price_id: 'P1', display_per: { unit: 'kg' as const, minor: String(minor), below_one_minor: false }, scope: 'every_branch' as const, valid_until_at: null, ...over });
const item = (over: Partial<DeliveryPriceWire> = {}): DeliveryPriceWire => ({
  stock_item_id: 'CHICKEN', name: 'Chicken', stock_unit: 'g', newest: line(80_000), before: null, before_same_supplier: false, change_bp: null, effect_minor: null,
  set_price: setPrice(70_000), gap_bp: 1429, ask: 'price_differs', kept: false, ...over,
});
const answer = (over: Partial<DeliveryPricesData> = {}): DeliveryPricesData => ({ can_edit_tenant: true, branch_id: B1, as_of: Date.UTC(2026, 11, 28, 11, 10), earlier_hub: false, alert_bp: 500, unpriced_receipts: 0, purchases: null, items: [item()], buying: null, branch_rates: [], ...over });
const ownRate = (branch_id: string, minor: number) => ({ stock_item_id: 'CHICKEN', branch_id, branch_name: NAMES.get(branch_id)!, display_per: { unit: 'kg' as const, minor: String(minor), below_one_minor: false }, valid_until_at: Date.UTC(2027, 0, 24) });

/** the words without the isolates and joiners and with plain spaces */
const words = (el: Element | null = m.container) => (el?.textContent ?? '').replace(/[\u2060\u2066-\u2069]/g, '').replace(/\s+/g, ' ');
const dialog = () => m.container.querySelector('[data-update-price]');
async function show(first: DeliveryPricesData, post: (call: Call) => Response = () => ok({})) {
  const state = { data: first };
  const { api, calls } = fakeApi((call) => (call.method === 'GET' ? ok(state.data) : post(call)));
  await m.render(
    <BranchNames.Provider value={NAMES}>
      <GuardProvider>
        <DeliveryPrices api={api} branchId={B1} branchIds={[B1, B2]} onBranch={() => {}} />
      </GuardProvider>
    </BranchNames.Provider>,
  );
  return { api, calls, state, sent: () => calls.filter((c) => c.method !== 'GET') };
}
const press = async (el: Element | null | undefined) => {
  if (!(el instanceof HTMLElement)) throw new Error('nothing to press');
  await click(el);
};
const created = () => ok({ price: { price_id: 'P9' } });

describe('08 v1.4.9 E6-15 – E6-19 Delivery prices', () => {
  it('[15 v0.3 O-37] the week\'s deliveries without an order before; unknown days are named; nothing when none is known', async () => {
    await show(answer({ purchases: { received: 50, without_order: 12, unknown_days: 3 } }));
    expect(words(m.container.querySelector('[data-part="purchases"]'))).toBe('Last 7 days: 50 deliveries12 without an order beforeAn order made after the goods came counts here.3 of these days are not known.');
  });

  it('[15 v0.3 O-27] the rate counts bad goods that the bill charged for', async () => {
    await show(answer({ items: [item({ newest: line(80_000, { qty_stock_units: '500', billed_qty: '1000' }) })] }));
    expect(words(m.container.querySelector('[data-ask]'))).toContain('Rs 800/kg');
    expect(m.container.querySelector('[data-part="purchases"]')).toBeNull();
  });

  it('is a menu page of one branch', () => {
    expect(matchOwnerRoute('/delivery-prices')).toEqual({ name: 'delivery_prices' });
  });

  it('[08 #91] a question names both rates, supplier, date, the gap and when a rate ends; the biggest gap first, no price last', async () => {
    await show(
      answer({
        unpriced_receipts: 2,
        items: [
          item({ stock_item_id: 'GARLIC', name: 'Garlic', set_price: null, gap_bp: null, ask: 'no_price', newest: line(50_000, { supplier: null }) }),
          item({ stock_item_id: 'BEEF', name: 'Beef', newest: line(110_000), set_price: setPrice(120_000, { scope: 'branch', valid_until_at: new Date(2027, 0, 4).getTime() }), gap_bp: -833 }),
          item(),
          item({ stock_item_id: 'KEPT', kept: true }),
        ],
      }),
    );
    const cards = [...m.container.querySelectorAll('[data-ask]')].map(words);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toBe('Chicken▲ 14% moreDeliveryRs 800/kgYour priceRs 700/kgKarim Meat · 28 DecUpdateKeep my price');
    expect(cards[1]).toContain('▼ 8.3% less');
    expect(cards[1]).toContain('Your price ends on 4 Jan');
    expect(cards[2]).toBe('GarlicNo price setDeliveryRs 500/kgNo supplier name · 28 DecUse this priceNot now');
    expect(words(m.container.querySelector('[data-as-of]'))).toContain('2 deliveries have no bill amount and are not in here.');
  });

  it('[08 #91] why nothing is asked: matches, kept, off, no list, an earlier hub', async () => {
    const text = async (over: Partial<DeliveryPricesData>) => {
      await show(answer(over));
      return words(m.container.querySelector('[data-state]'));
    };
    expect(await text({ items: [item({ ask: null })] })).toBe('Your prices match the deliveries.');
    m.unmount(); m = mount();
    expect(await text({ items: [item({ kept: true }), item({ stock_item_id: 'B', kept: true })] })).toBe('Nothing needs your answer. You kept your price on 2 items.');
    m.unmount(); m = mount();
    expect(await text({ alert_bp: 0, items: [item({ ask: null })] })).toBe('Questions are off for this branch. Open the setting');
    // QA P6-08: the branch's settings page itself (E6-20), not the branch; in the app's own link style
    const way = m.container.querySelector('[data-state] a')!;
    expect(way.getAttribute('href')).toBe(`#/branches/${B1}/settings`);
    expect(matchOwnerRoute(way.getAttribute('href')!.slice(1))).toEqual({ name: 'branch_settings', id: B1 });
    expect(way.className).toBe('pos-link');
    m.unmount(); m = mount();
    expect(await text({ as_of: null, items: [] })).toBe('No delivery prices from this branch yet.');
    expect(m.container.querySelector('[data-part]')).toBeNull();
    m.unmount(); m = mount();
    await show(answer({ earlier_hub: true }));
    expect(words(m.container.querySelector('[data-as-of]'))).toContain('From an earlier hub');
  });

  it('[08 #91] Keep sends what was on the card, then the page reads again', async () => {
    const page = await show(answer(), () => ok({ branch_id: B1, stock_item_id: 'CHICKEN' }));
    page.state.data = answer({ items: [item({ kept: true })] });
    await press(button(m.container, 'Keep my price'));
    expect(page.sent().map((c) => [c.method, c.body])).toEqual([['PUT', { branch_id: B1, stock_item_id: 'CHICKEN', receipt_event_id: 'E1', line_no: 1, amount_minor: '80000', price_id: 'P1' }]]);
    expect(words()).toContain('You kept your price on 1 item.');
  });

  it('[08 #91] Update for this branch: a 30-day rate at the delivery\'s price; the page says what it did', async () => {
    const page = await show(answer(), created);
    await press(button(m.container, 'Update'));
    expect(words(dialog())).toContain('Food cost will use Rs 800/kg. Your price now: Rs 700/kg.');
    await press(button(m.container, 'Save'));
    expect(page.sent().map((c) => c.body)).toEqual([{ kind: 'market_rate', branch_id: B1, valid_for_hours: 720, unit_name: 'kg', price_minor: 80_000 }]);
    expect(dialog()).toBeNull();
    expect(words()).toMatch(/Price of Chicken is now Rs 800\/kg in Gulberg, until \d+ \w+\./);
    // QA P6-03: in the box that stays in view, also far down the page
    expect(words(m.container.querySelector('.dp-said'))).toContain('Price of Chicken is now');
  });

  it('[08 #91] Every branch: this branch\'s own rate goes too, another one only when ticked', async () => {
    const page = await show(answer({ branch_rates: [ownRate(B1, 72_000), ownRate(B2, 75_000)] }), created);
    await press(button(m.container, 'Update'));
    await press(dialog()!.querySelector('input[value="every"]'));
    expect(words(dialog())).toMatch(/Gulberg gets it too, until/);
    expect(words(dialog()!.querySelector(`[data-own-rate="${B2}"]`))).toBe('Johar Town keeps its own rate, Rs 750/kg, until 24 Jan. Change it too?');
    expect(dialog()!.querySelector<HTMLInputElement>(`[data-own-rate="${B2}"] input`)!.checked).toBe(false);
    await press(button(m.container, 'Save'));
    expect(page.sent().map((c) => c.body)).toEqual([
      { kind: 'manual', unit_name: 'kg', price_minor: 80_000 },
      { kind: 'market_rate', branch_id: B1, valid_for_hours: 720, unit_name: 'kg', price_minor: 80_000 },
    ]);
    expect(words()).toContain('in every branch. These keep their own rate: Johar Town.');
  });

  it('[08 #91] one branch fails: it is named, what was saved stays, and Try again sends only that one with its key', async () => {
    let broken = true;
    const page = await show(answer({ branch_rates: [ownRate(B1, 72_000), ownRate(B2, 75_000)] }), (call) => ((call.body as { branch_id?: string }).branch_id === B2 && broken ? fail(500, 'INTERNAL') : created()));
    await press(button(m.container, 'Update'));
    await press(dialog()!.querySelector('input[value="every"]'));
    await press(dialog()!.querySelector(`[data-own-rate="${B2}"] input`));
    await press(button(m.container, 'Save'));
    expect(words(m.container.querySelector('[data-not-saved]'))).toContain('Not saved: Johar Town. The rest is saved.');
    expect(dialog()!.querySelector<HTMLInputElement>('input[value="branch"]')!.disabled).toBe(true);
    broken = false;
    await press(button(m.container, 'Try again'));
    const sent = page.sent();
    expect(sent.map((c) => (c.body as { branch_id?: string }).branch_id)).toEqual([undefined, B1, B2, B2]);
    expect(sent[3]!.key).toBe(sent[2]!.key);
    expect(new Set(sent.map((c) => c.key)).size).toBe(3);
    expect(words()).toContain('Price of Chicken is now Rs 800/kg in every branch.');
  });

  it('[08 #91] the every-branch price fails: nothing after it is sent, and the choice is still open', async () => {
    const page = await show(answer({ branch_rates: [ownRate(B1, 72_000)] }), () => fail(500, 'INTERNAL'));
    await press(button(m.container, 'Update'));
    await press(dialog()!.querySelector('input[value="every"]'));
    await press(button(m.container, 'Save'));
    expect(page.sent()).toHaveLength(1);
    expect(words(m.container.querySelector('[data-not-saved]'))).toContain('Not saved: Every branch, Gulberg.');
    expect(dialog()!.querySelector<HTMLInputElement>('input[value="branch"]')!.disabled).toBe(false);
  });

  it('[08 #91] while it saves, Cancel and Escape do nothing; closed after a lost answer, the page reads again', async () => {
    let answerIt: (r: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => { answerIt = resolve; });
    const page = await show(answer(), () => pending as unknown as Response);
    const reads = () => page.calls.filter((c) => c.method === 'GET').length;
    await press(button(m.container, 'Update'));
    await press(button(m.container, 'Save'));
    expect(button(dialog()!.closest('.pos-dialog')!, 'Cancel').disabled).toBe(true);
    await act(async () => { dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(dialog()).not.toBeNull();
    await act(async () => { answerIt(fail(500, 'INTERNAL')); await Promise.resolve(); });
    expect(words(m.container.querySelector('[data-not-saved]'))).toContain('Not saved: Gulberg.');
    const before = reads();
    await press(button(m.container, 'Cancel'));
    expect(dialog()).toBeNull();
    expect(reads()).toBe(before + 1);
  });

  it('[QA P6-06] a lost answer is not "Not saved": it may be saved, the choice is held, Try again has the same key, and closing says so', async () => {
    let lost = true;
    const page = await show(answer({ branch_rates: [ownRate(B1, 72_000)] }), () => {
      if (lost) throw new TypeError('Failed to fetch');
      return created();
    });
    const later = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    await press(button(m.container, 'Update'));
    await press(dialog()!.querySelector('input[value="every"]'));
    await press(button(m.container, 'Save'));
    await later();
    // the every-branch price has no answer; Gulberg's was never sent
    expect(words(m.container.querySelector('[data-no-answer]'))).toContain('No answer yet: Every branch. It may be saved. Try again.');
    expect(words(m.container.querySelector('[data-not-saved]'))).toContain('Not saved: Gulberg.');
    expect(words(m.container.querySelector('[data-not-saved]'))).not.toContain('Every branch');
    // another choice now could leave two prices
    expect(dialog()!.querySelector<HTMLInputElement>('input[value="branch"]')!.disabled).toBe(true);
    await press(button(dialog()!.closest('.pos-dialog')!, 'Close'));
    expect(dialog()).toBeNull();
    expect(words(m.container.querySelector('.dp-said'))).toContain('No answer came for the price of Chicken. It may be saved.');

    await press(button(m.container, 'Update'));
    await press(button(m.container, 'Save'));
    await later();
    expect(words(m.container.querySelector('[data-no-answer]'))).toContain('No answer yet: Gulberg.');
    expect(m.container.querySelector('[data-not-saved]')).toBeNull();
    lost = false;
    // off until the client has found the cloud again
    await act(() => vi.waitFor(() => { expect(button(m.container, 'Try again').disabled).toBe(false); }, { timeout: 5_000 }));
    await press(button(m.container, 'Try again'));
    const sent = page.sent();
    expect(sent).toHaveLength(3);
    expect(sent.at(-1)!.key).toBe(sent.at(-2)!.key);
    expect(words(m.container.querySelector('.dp-said'))).toMatch(/Price of Chicken is now Rs 800\/kg in Gulberg/);
    expect(words(m.container.querySelector('.dp-said'))).not.toContain('No answer came');
  });

  it('[08 #91] less than a paisa per kg: no Update, the way to the item\'s page', async () => {
    await show(answer({ items: [item({ newest: line(1, { qty_stock_units: '10000000' }) })] }));
    expect(m.container.querySelector('[data-update]')).toBeNull();
    expect(words(m.container.querySelector('[data-ask]'))).toContain('< Rs 0.01/kg');
    expect(m.container.querySelector('[data-ask] a')?.getAttribute('href')).toBe('#/stock-items/CHICKEN/inventory');
  });

  it('[08 #91] without the right to set prices: everything shows, no buttons', async () => {
    await show(answer({ can_edit_tenant: false }));
    expect(m.container.querySelectorAll('[data-ask]')).toHaveLength(1);
    expect(m.container.querySelectorAll('[data-ask] button, [data-ask] a')).toHaveLength(0);
  });

  it('[08 #91] dearer, cheaper and another supplier; the biggest effect first', async () => {
    const before = line(70_000, { business_date: '2026-12-21' });
    await show(
      answer({
        items: [
          item({ stock_item_id: 'ONION', name: 'Onion', newest: line(20_000, { supplier: 'Bashir' }), before: line(18_000, { supplier: 'Ali', business_date: '2026-12-20' }), ask: null }),
          item({ stock_item_id: 'OIL', name: 'Cooking oil', stock_unit: 'ml', newest: line(53_200), before: line(56_000), before_same_supplier: true, change_bp: -500, effect_minor: '-56000', ask: null }),
          item({ before, before_same_supplier: true, change_bp: 1429, effect_minor: '200000' }),
        ],
      }),
    );
    const rows = [...m.container.querySelectorAll('[data-change]')].map(words);
    expect(rows).toEqual([
      'ChickenKarim Meat21 Dec → 28 DecRs 700 → Rs 800/kg▲ 14% dearerRs 2,000 more on this delivery',
      'Cooking oilKarim Meat28 Dec → 28 DecRs 560 → Rs 532/L▼ 5% cheaperRs 560 less on this delivery',
      'OnionDifferent supplierAli: Rs 180/kg, 20 DecBashir: Rs 200/kg, 28 Dec',
    ]);
  });

  it('[QA P6-05; pictures 30 – 32] the rates and dates of a sentence are bold; a rate and a date never break; Cancel in Urdu as in the picture', async () => {
    const bold = (el: Element | null | undefined) => [...(el?.querySelectorAll('b.dp-fig') ?? [])].map((x) => words(x));
    await show(answer({ items: [item({ set_price: setPrice(70_000, { scope: 'branch', valid_until_at: Date.UTC(2027, 0, 4, 7) }) }), item({ stock_item_id: 'ONION', name: 'Onion', newest: line(20_000, { supplier: 'Bashir' }), before: line(18_000, { supplier: 'Ali', business_date: '2026-12-20' }), ask: null })], branch_rates: [ownRate(B2, 75_000)] }));
    expect(bold(m.container.querySelector('[data-as-of]'))[0]).toMatch(/^28 Dec, /);
    expect(bold(m.container.querySelector('[data-ask] .dp-sub'))).toEqual(['28 Dec', '4 Jan']);
    expect([...m.container.querySelectorAll('.dp-row__o .dp-nw')].map((x) => words(x))).toEqual(['Rs 180/kg', '20 Dec', 'Rs 200/kg', '28 Dec']);
    await press(m.container.querySelector('[data-update]'));
    expect(bold(dialog()?.querySelector('.dp-lead'))).toEqual(['Rs 800/kg', 'Rs 700']);
    await press(dialog()?.querySelector('input[value="every"]'));
    expect(bold(dialog()?.querySelector('.dp-pick'))).toHaveLength(1);
    expect(bold(dialog()?.querySelector('[data-own-rate]'))[0]).toBe('Rs 750');
    expect(bold(dialog()?.querySelector('[data-own-rate]'))).toHaveLength(2);
    m.unmount();
    m = mount();
    setLanguage('ur');
    await show(answer());
    await press(m.container.querySelector('[data-update]'));
    expect(bold(dialog()?.querySelector('.dp-lead'))[0]).toBe('Rs 800/کلو');
    expect([...m.container.querySelectorAll('[role="dialog"] button')].map((x) => words(x))).toContain('رہنے دیں');
  });

  it('[QA P6-11] a date and a rate never break, in any line of either language', () => {
    for (const lang of ['en', 'ur'] as const) {
      setLanguage(lang);
      const at = new Date(2026, 11, 28, 16, 10).getTime();
      for (const text of [dateText('2026-12-28'), untilText(at), asOfText(at)]) expect(text).not.toContain(' ');
      expect(dateText('2026-12-28')).toBe('\u206828\u00a0Dec\u2069');
      for (const unit of ['kg', 'l', 'piece'] as const) expect(perText({ unit, minor: '3500', below_one_minor: false })).toMatch(/^\u2068Rs\u00a035\u2069\/\u2060[^\s]+$/); // no break after the slash
    }
  });

  it('[08 #91] Urdu', async () => {
    setLanguage('ur');
    await show(answer());
    const card = words(m.container.querySelector('[data-ask]'));
    expect(card).toContain('14% زیادہ');
    expect(card).toContain('Rs 800/کلو');
    m.unmount();
    m = mount();
    await show(answer({ items: [item({ stock_unit: 'piece', newest: line(3_500, { qty_stock_units: '1' }) })] }));
    expect(words(m.container.querySelector('[data-ask]'))).toContain('Rs 35/عدد');
    m.unmount();
    m = mount();
    await show(answer());
    expect(card).toContain('قیمت بدلیں');
    expect(m.container.querySelector('[data-ask]')!.textContent).toContain('\u2068Rs\u00a0800\u2069');
  });

  it('[08 #91] the dashboard line: the count, the words without the right, no line when kept or when the read fails', async () => {
    const seen = async (data: DeliveryPricesData | null) => {
      m.unmount(); m = mount();
      const { api } = fakeApi(() => (data === null ? fail(500, 'INTERNAL') : ok(data)));
      await m.render(<DeliveryPricesLine api={api} branchId={B1} onOpen={() => {}} />);
      return words();
    };
    const three = [item(), item({ stock_item_id: 'B' }), item({ stock_item_id: 'C', ask: 'no_price', set_price: null }), item({ stock_item_id: 'D', kept: true })];
    expect(await seen(answer({ items: three }))).toBe('3 delivery prices need your answerLook →');
    expect(m.container.querySelector('a')?.getAttribute('href')).toBe('#/delivery-prices');
    expect(await seen(answer())).toBe('1 delivery price needs your answerLook →');
    expect(await seen(answer({ items: three, can_edit_tenant: false }))).toBe('3 delivery prices differLook →');
    expect(await seen(answer({ items: [item({ kept: true })] }))).toBe('');
    expect(await seen(null)).toBe('');
  });

  it('percent: whole from 10, one decimal under it, never 0', () => {
    expect([1429, 1000, 571, -833, 500, 3].map((bp) => percentText(bp).slice(1, -1))).toEqual(['14%', '10%', '5.7%', '8.3%', '5%', '<0.1%']);
  });
});
