import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Totals } from '../billing/contracts';
import { BillCol } from './BillCol';
import type { DeskBill } from './data/types';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 12 v1.6 note D-15 (owner D-15 2026-12-21, CH-1; QA R3-07 (5)): paid bill S000001 showed "Items Rs 1,520" with the
// Rs 150 delivery charge inside. The desk splits the hub summary's `items` row on screen: "Items" (the food) and
// "Delivery charge" (the charge line's base, "Free" at 0) — the rows still add up to the hub's total.

const NOW = Date.UTC(2026, 11, 21, 9, 4);
const CHARGE = 'Delivery charge';
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const KINDS = { cash: 'cash', card_hbl: 'card' };
const tot = (o: Partial<Totals>): Totals => ({ subtotal_minor: 0, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0, ...o });
const tax = (cls: 'cash' | 'digital', rate_bp: number, base: number, mode_ids: string[]) => ({ tax_profile_id: 'gst', tax_code: 'GST', label: 'GST', payment_class: cls, rate_bp, base_minor: base, tax_minor: Math.round((base * rate_bp) / 10_000), rate_ref: null, mode_ids });
const pay = (mode_id: string, amount_minor: number) => ({ payment_id: `p-${mode_id}-${amount_minor}`, mode_id, mode_name: mode_id === 'cash' ? 'Cash' : 'HBL', direction: 'in' as const, amount_minor, tendered_minor: null, change_minor: 0, has_reference: false, taken_by_name: 'Sana', taken_by_staff_id: 'S1', reference: null });
const line = (order_item_id: string, name: string, base_minor: number, o: { comp?: boolean; returned?: number } = {}) => ({ order_item_id, order_id: 'O1', name, units: 1, base_minor, tax_profile_id: 'gst', tags: o.comp === true ? ['comp'] : [], added_after_close: false, returned_units: o.returned ?? 0, parent_order_item_id: null });
const lines = (charge: number, o: { comp?: boolean } = {}) => [line('L1', 'Chicken Karahi Half', 92_000), line('L2', 'Naan', 45_000), line('DC', CHARGE, charge, o)] as unknown as DeskBill['lines'];

async function base(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  return { ...r.data, order_type: 'delivery' };
}
const amountOf = (t: string) => {
  const x = /(−|-|\+)?Rs ([\d,]+)$/.exec(t);
  return x === null ? 0 : (x[1] === '−' || x[1] === '-' ? -1 : 1) * Number(x[2]!.replace(/,/g, '')) * 100;
};
const addsUp = (rows: string[], totalRow: string) => {
  const i = rows.indexOf(totalRow);
  expect(i).toBeGreaterThan(0);
  expect(rows.slice(0, i).reduce((a, r) => a + amountOf(r), 0)).toBe(amountOf(totalRow));
};
const render = async (bill: DeskBill, method: 'cash' | 'card' | null, chargeName: string | null = CHARGE) => {
  m.render(<BillCol bill={bill} method={method} methodRate={null} methodDue={null} rates={[1600, 500]} acts={false} actsDisabled={false} fiscalWaiting={null} clock={() => ''} onAct={() => undefined} kinds={KINDS} chargeName={chargeName} />);
  await flush(2);
  return [...m.container.querySelectorAll<HTMLElement>('.dk-tot__r')].map((r) => r.textContent ?? '');
};
const open = (b0: DeskBill, charge: number, o: { comp?: boolean; discount?: number } = {}): DeskBill => {
  const sub = 137_000 + charge;
  const disc = o.discount ?? 0;
  const cash = tot({ subtotal_minor: sub, discount_minor: disc, total_minor: sub - disc });
  return { ...b0, state: 'open', lines: lines(charge, o), splits: [{ ...b0.splits[0]!, state: 'open', payments: [], totals: { cash, digital: cash, as_paid: cash }, dues_by_mode: [{ mode_id: 'cash', due_minor: sub - disc, refund_due_minor: 0 }] }] };
};

describe('[12 v1.6 D-15, owner D-15] the desk bill column: "Delivery charge" under "Items"', () => {
  it('S000001: Items Rs 1,370, then Delivery charge Rs 150; the rows add up to the total Rs 1,520', async () => {
    const rows = await render(open(await base(), 15_000), null);
    expect(rows[0]).toBe('ItemsRs 1,370');
    expect(rows[1]).toBe('Delivery chargeRs 150');
    expect(m.container.querySelector('[data-sum-row="delivery_charge"]')).not.toBeNull();
    addsUp(rows, 'Total in cashRs 1,520');
  });

  it('a comped charge reads "Free"; Items the food alone', async () => {
    const rows = await render(open(await base(), 0, { comp: true }), null);
    expect(rows[0]).toBe('ItemsRs 1,370');
    expect(rows[1]).toBe('Delivery chargeFree');
    addsUp(rows, 'Total in cashRs 1,370');
  });

  it('CH-3: a whole-bill discount (the food only) keeps its own row; Items + Delivery charge − Discount = total', async () => {
    const rows = await render(open(await base(), 15_000, { discount: 13_700 }), null);
    expect(rows.slice(0, 2)).toEqual(['ItemsRs 1,370', 'Delivery chargeRs 150']);
    expect(rows[2]).toMatch(/^Discount.*−Rs 137$/);
    addsUp(rows, 'Total in cashRs 1,383');
  });

  it('a paid bill (card, tax) after returning the charge: rows as invoiced add up to the total; the credit note below', async () => {
    const b0 = await base();
    const asPaid = tot({ subtotal_minor: 152_000, taxes: [tax('digital', 500, 152_000, ['card_hbl'])], total_minor: 159_600 });
    const bill: DeskBill = {
      ...b0,
      state: 'closed',
      lines: [line('L1', 'Chicken Karahi Half', 92_000), line('L2', 'Naan', 45_000), line('DC', CHARGE, 15_000, { returned: 1 })] as unknown as DeskBill['lines'],
      returns: [{ credit_invoice_ref: 'C000001', credit_minor: 15_750 } as DeskBill['returns'][number]],
      splits: [{ ...b0.splits[0]!, state: 'closed', payments: [pay('card_hbl', 159_600)], totals: { cash: tot({}), digital: tot({}), as_paid: asPaid } }],
    };
    const rows = await render(bill, 'card');
    expect(rows.slice(0, 2)).toEqual(['ItemsRs 1,370', 'Delivery chargeRs 150']);
    addsUp(rows, 'Total by cardRs 1,596');
    expect(rows).toContain('Credit note C000001−Rs 158');
  });

  it('a split bill (one part paid): the whole bill\'s rows, Items + Delivery charge = the hub\'s items row', async () => {
    const b0 = await base();
    const s0 = b0.splits[0]!;
    const paidPart = tot({ subtotal_minor: 92_000, total_minor: 92_000 });
    const rest = tot({ subtotal_minor: 60_000, total_minor: 60_000 });
    const bill: DeskBill = {
      ...b0,
      state: 'open',
      lines: lines(15_000),
      splits: [
        { ...s0, split_no: 1, state: 'closed', plan: { lines: [{ order_item_id: 'L1', units: 1 }] }, payments: [pay('cash', 92_000)], totals: { cash: paidPart, digital: paidPart, as_paid: paidPart } },
        { ...s0, split_no: 2, state: 'open', plan: null, payments: [], totals: { cash: rest, digital: rest, as_paid: rest }, dues_by_mode: [{ mode_id: 'cash', due_minor: 60_000, refund_due_minor: 0 }] },
      ],
    };
    const rows = await render(bill, null);
    expect(rows.slice(0, 2)).toEqual(['ItemsRs 1,370', 'Delivery chargeRs 150']);
    addsUp(rows, 'TotalRs 1,520');
  });

  it('no row: not a delivery bill (a dish of the same name), no charge item in the snapshot, or no charge line', async () => {
    const b0 = await base();
    expect((await render({ ...open(b0, 15_000), order_type: 'takeaway' }, null))[0]).toBe('ItemsRs 1,520');
    expect((await render(open(b0, 15_000), null, null))[0]).toBe('ItemsRs 1,520');
    const noCharge = await render(open(b0, 15_000), null, 'Delivery fee');
    expect(noCharge[0]).toBe('ItemsRs 1,520');
    expect(noCharge.join('|')).not.toContain('Delivery charge');
  });
});
