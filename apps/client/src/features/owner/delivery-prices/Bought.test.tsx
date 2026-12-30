import type { BoughtFromWire, BoughtItemWire, DeliveryPricesData } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../../i18n';
import { en } from '../../../i18n/en';
import { ur } from '../../../i18n/ur';
import { GuardProvider } from '../guard';
import { button, click, fakeApi, mount, ok, type Mounted } from '../test-api';
import { DeliveryPrices } from './DeliveryPrices';

// 15 v0.4 O-39 to O-43, S-13 (T-21, T-22: the owner app's half; pictures 72, 73), over a fake cloud.
let m: Mounted;
beforeEach(() => {
  sessionStorage.setItem('owner_access_token', 'A1');
  m = mount();
});
afterEach(() => {
  m.unmount();
  sessionStorage.clear();
  setLanguage('en');
});

const from = (supplier_id: string, name: string | null, more: Partial<BoughtFromWire> = {}): BoughtFromWire => ({
  supplier_id, name, deliveries: 1, unpriced: 0, came_qty: 0, rate_minor: null, real_rate_minor: null, bad_charged_qty: 0, bad_not_charged_qty: 0, last: null, orders: 0, short: 0, late: 0, no_answer: 0, ...more,
});
const NONE = from('S9', 'Dar Store', { deliveries: 0 });
const item = (name: string, suppliers: BoughtFromWire[], more: Partial<BoughtItemWire> = {}): BoughtItemWire => ({ stock_item_id: name, name, stock_unit: 'g', no_supplier: 0, suppliers, ...more });
/** picture 72 */
const CHICKEN = item('Chicken', [
  from('S1', 'Azam Store', { deliveries: 2, came_qty: 10_000, rate_minor: 180_000, real_rate_minor: 180_000, last: { business_date: '2026-12-26', rate_minor: 187_500 }, orders: 2 }),
  from('S2', 'Bilal Store', { came_qty: 6_000, rate_minor: 200_000, real_rate_minor: 200_000, last: { business_date: '2026-12-22', rate_minor: 200_000 } }),
  from('S3', 'Cheema Store', { came_qty: 4_000, rate_minor: 170_000, real_rate_minor: 226_667, bad_charged_qty: 1_000, last: { business_date: '2026-12-24', rate_minor: 170_000 }, orders: 3, short: 1, late: 1 }),
]);
/** picture 73 */
const ONION = item('Onion', [
  from('S1', 'Azam Store', { deliveries: 4, came_qty: 80_000, rate_minor: 12_000, real_rate_minor: 12_000, unpriced: 1, bad_not_charged_qty: 2_000, no_answer: 1 }),
  from('S2', 'Bilal Store', { deliveries: 0, orders: 3, short: 3 }),
], { no_supplier: 2 });

const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[\u2060\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const part = () => m.container.querySelector('[data-part="buying"]');
const rows = () => [...m.container.querySelectorAll('[data-from]')].map(words);
async function show(buying: BoughtItemWire[] | null, as_of: number | null = 1) {
  const data: DeliveryPricesData = { can_edit_tenant: true, branch_id: 'B1', as_of, earlier_hub: false, alert_bp: 500, unpriced_receipts: 0, purchases: null, items: [], buying, branch_rates: [] };
  const { api, calls } = fakeApi(() => ok(data));
  await m.render(
    <GuardProvider>
      <DeliveryPrices api={api} branchId="B1" branchIds={['B1']} onBranch={() => {}} />
    </GuardProvider>,
  );
  return calls;
}

describe('[15 v0.4 O-43] S-13 what each supplier really cost', () => {
  it('picture 72: the item with the most money is open, in the order the cloud gives; the others stand below', async () => {
    const calls = await show([CHICKEN, ONION, item('Rice', [from('S1', 'Azam Store'), NONE, from('S2', 'Bilal Store')])]);
    expect(words(part()!.querySelector('h2'))).toBe('What each supplier really cost');
    expect(words(part()!.querySelector('h3'))).toBe('Chicken: 3 suppliers');
    expect(rows()).toEqual([
      'Azam Store2 deliveriesReal rateRs 1,800Came10 kgRateRs 1,800Bad, charged0last rate Rs 1,875 per kg, 26 DecOrders: 2. All came in full and on time.',
      'Bilal StoreOnly 1 deliveryReal rateRs 2,000Came6 kgRateRs 2,000Bad, charged0last rate Rs 2,000 per kg, 22 DecNo order to go by.',
      'Cheema StoreOnly 1 deliveryReal rateRs 2,267Came4 kgRateRs 1,700Bad, charged1 kglast rate Rs 1,700 per kg, 24 DecOrders: 3. Came short: 1. Came late: 1.',
    ]);
    expect([...m.container.querySelectorAll('[data-bought]')].map(words)).toEqual(['Onion2 suppliersLook', 'Rice3 suppliersLook']);
    expect(words(part())).toContain('Late goes by the day the goods were written in. Money let off on a bill with several items is not in the real rate. Money back for goods sent back is first taken for the bad goods charged on that bill.');

    await click(button(m.container, 'Look'));
    expect(words(document.activeElement)).toBe('Onion: 2 suppliers');
    expect([...m.container.querySelectorAll('[data-bought]')].map((x) => x.getAttribute('data-bought'))).toEqual(['Chicken', 'Rice']);
    expect(calls).toHaveLength(1);
  });

  it('picture 73: what is not known is said, and never 0', async () => {
    await show([ONION]);
    expect(rows()).toEqual([
      'Azam Store4 deliveriesReal rateRs 120Came80 kgRateRs 120Bad, charged01 delivery has no amount and is not in the rate.2 kg more was bad and went back, not paid for.1 order has no answer yet: did it come?',
      'Bilal StoreNo rate yetOrders: 3. Came short: 3. Came late: 0.',
    ]);
    expect(words(part())).toContain('2 deliveries without a supplier are not here.');
  });

  it('all of it bad: a rate, but no real one; pieces and litres; a small rate keeps its paisa; a name the cloud does not know', async () => {
    await show([item('Cans', [from('S1', null, { came_qty: 4, bad_charged_qty: 4, rate_minor: 1_250, last: { business_date: '2026-12-01', rate_minor: 1_250 } }), NONE], { stock_unit: 'piece' }), item('Oil', [from('S2', 'Bilal Store', { came_qty: 1_000, rate_minor: 50_000, real_rate_minor: 50_000, last: { business_date: '2026-12-01', rate_minor: 50_000 } }), NONE], { stock_unit: 'ml' })]);
    expect(rows()[0]).toBe('No supplier nameOnly 1 deliveryNo rate yetCame4 piecesRateRs 12.50Bad, charged4 pieceslast rate Rs 12.50 per piece, 1 DecNo order to go by.');
    await click(button(m.container, 'Look'));
    expect(rows()[0]).toContain('Came1 litreRateRs 500Bad, charged0last rate Rs 500 per litre, 1 Dec');
  });

  it('[O-41, O-50] nobody is called the best or the dearest: no such word, badge, colour or percent', async () => {
    await show([CHICKEN, ONION]);
    expect(words(part())).not.toMatch(/dearer|cheaper|best|%|▲|▼/i);
    expect(part()!.querySelectorAll('.pos-chip, [class*="ok"], [class*="danger"], [class*="warn"], .dp-up, .dp-down')).toHaveLength(0);
  });

  it('nothing to compare; not sent; a branch that sent nothing at all says so once; the comparison without delivery prices', async () => {
    await show([]);
    expect(words(part())).toBe('What each supplier really costNo item had two suppliers in the last 30 days.');
    m.unmount(); m = mount();
    await show(null);
    expect(words(part())).toBe('What each supplier really costThe branch has not sent this yet.');
    m.unmount(); m = mount();
    await show(null, null);
    expect(part()).toBeNull();
    m.unmount(); m = mount();
    await show([CHICKEN], null);
    expect(rows()).toHaveLength(3);
  });

  it('Urdu', async () => {
    setLanguage('ur');
    await show([CHICKEN, ONION]);
    expect(words(part()!.querySelector('h3'))).toBe('Chicken: 3 سپلائر');
    expect(rows()[2]).toBe('Cheema Storeصرف 1 ڈیلیوریاصل ریٹRs 2,267آیا4 کلوریٹRs 1,700خراب، پیسے لگے1 کلوپچھلا ریٹ Rs 1,700 فی کلو، 24 دسمبرآرڈر: 3۔ کم آیا: 1 بار۔ لیٹ آیا: 1 بار۔');
  });

  it('every text of S-13 and S-14 has Urdu with the same places to fill', () => {
    const keys = Object.keys(en).filter((k) => /^(bs|sm)\./.test(k)) as (keyof typeof en)[];
    expect(keys.length).toBeGreaterThan(50);
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const k of keys) expect(slots(ur[k] ?? 'missing {missing}'), k).toEqual(slots(en[k]));
  });
});
