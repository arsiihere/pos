import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { Totals } from '../../billing/contracts';
import type { DeskBill } from '../data/types';
import { createFixtureDesk } from '../testing/desk-fake';
import { DiscountSheet } from './Discount';

// ⚠️ 12 v1.6 (QA 2026-12-21, CH-3; found with D-15): a whole-bill discount's base excludes the delivery charge line.
// The desk's percent preview took 10% of the subtotal WITH the charge (Rs 152 on Rs 1,370 food + Rs 150 charge);
// the hub gives 10% of the food (Rs 137).

const NOW = Date.UTC(2026, 11, 21, 9, 4);
const CHARGE = 'Delivery charge';
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const tot = (o: Partial<Totals>): Totals => ({ subtotal_minor: 0, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0, ...o });
const line = (order_item_id: string, name: string, base_minor: number) => ({ order_item_id, order_id: 'O1', name, units: 1, base_minor, tax_profile_id: 'gst', tags: [], added_after_close: false, returned_units: 0, parent_order_item_id: null });

async function deliveryBill(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  const b0 = r.data;
  const cash = tot({ subtotal_minor: 152_000, total_minor: 152_000 });
  return {
    ...b0,
    order_type: 'delivery',
    state: 'open',
    lines: [line('L1', 'Chicken Karahi Half', 92_000), line('L2', 'Naan', 45_000), line('DC', CHARGE, 15_000)] as unknown as DeskBill['lines'],
    splits: [{ ...b0.splits[0]!, state: 'open', payments: [], totals: { cash, digital: cash, as_paid: cash }, dues_by_mode: [{ mode_id: 'cash', due_minor: 152_000, refund_due_minor: 0 }] }],
    totals_by_mode: [{ mode_id: 'cash', class: 'cash', total_minor: 152_000 }] as unknown as DeskBill['totals_by_mode'],
  };
}

const typeIn = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

const offShown = async (bill: DeskBill, chargeName: string | null) => {
  m.render(<DiscountSheet bill={bill} reasons={[{ code: 'regular_customer', label: 'Regular customer' }]} busy={false} err={null} onCancel={() => undefined} onAsk={() => undefined} chargeName={chargeName} />);
  await flush(2);
  m.click([...m.container.querySelectorAll('button')].find((b) => /^Percent/.test(b.textContent ?? '')));
  await flush(1);
  typeIn(m.container.querySelector<HTMLInputElement>('.dk-in input')!, '10');
  await flush(1);
  return m.container.querySelector('.dk-in .dk-u2-w700')?.textContent ?? '';
};

describe('[12 v1.6 CH-3] the desk discount preview leaves the delivery charge out', () => {
  it('10% of Rs 1,370 food is Rs 137, not 10% of Rs 1,520', async () => {
    expect(await offShown(await deliveryBill(), CHARGE)).toBe('− Rs 137');
  });
  it('no charge item known → the whole subtotal, as before', async () => {
    expect(await offShown(await deliveryBill(), null)).toBe('− Rs 152');
  });
});
