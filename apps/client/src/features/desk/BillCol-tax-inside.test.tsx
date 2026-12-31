import { afterEach, beforeEach, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Totals } from '../billing/contracts';
import { BillCol } from './BillCol';
import type { DeskBill } from './data/types';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.113 TI-1 (QA P3-14, M-1): "Sales tax Rs 462 · Rounding −Rs 412" on a bill whose prices hold the tax already.

let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const totals: Totals = { subtotal_minor: 326_000, discount_minor: 26_000, service_charge_minor: 30_000, taxes: [{ tax_profile_id: 'gst', tax_code: 'GST', label: 'GST', payment_class: 'cash', rate_bp: 1_600, rate_ref: null, base_minor: 288_621, tax_minor: 46_179, mode_ids: ['cash'] }], rounding_minor: 200, total_minor: 335_000 };

async function rows(prices_include_tax: boolean): Promise<Array<[string | undefined, string]>> {
  const r = await createFixtureDesk({ now: Date.UTC(2026, 11, 31, 9, 0) }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  const b = r.data;
  const bill = { ...b, prices_include_tax, summary: undefined, summary_by_mode: undefined, returns: [], service_charge: { ...b.service_charge, rate_bp: 1_000 }, splits: [{ ...b.splits[0]!, state: 'open', payments: [], totals: { cash: totals, digital: totals, as_paid: totals }, dues_by_mode: [{ mode_id: 'cash', due_minor: 335_000 }] }] } as unknown as DeskBill;
  m.render(<BillCol bill={bill} method="cash" methodRate={null} methodDue={335_000} rates={[1_600]} acts={false} actsDisabled={false} fiscalWaiting={null} clock={() => ''} onAct={() => undefined} kinds={{ cash: 'cash' }} />);
  await flush(2);
  return [...m.container.querySelectorAll<HTMLElement>('[data-sum-row]')].map((x) => [x.dataset['sumRow'], (x.textContent ?? '').replace(/\u00a0/g, ' ')]);
}

it('[05 v1.0.113 TI-1] tax inside: dishes, discount, service with its tax and the true rounding; the tax is a remark', async () => {
  const got = await rows(true);
  expect(got.map(([k]) => k)).toEqual(['items', 'discount', 'service', 'rounding', 'tax']);
  expect(got[2]![1]).toMatch(/with its tax.*Rs 348$/);
  expect(got[3]![1]).toMatch(/\+Rs 2$/);
  expect(got[4]![1]).toMatch(/16%.*already in the prices.*Rs 462$/);
});

it('[05 v1.0.113 TI-1] tax added to the prices: the rows as they were', async () => {
  const got = await rows(false);
  expect(got.map(([k]) => k)).toEqual(['items', 'discount', 'service', 'tax', 'rounding']);
  expect(got.map(([, t]) => t).join()).not.toMatch(/already in the prices|with its tax/);
});
