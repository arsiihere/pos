import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Totals } from '../billing/contracts';
import { BillCol } from './BillCol';
import type { DeskBill } from './data/types';
import { billFooter } from './model';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.52 QA4-5 (R4-5; docs/reviews/05-desk-qa4.md): ONE footer helper (model.ts billFooter) for the open, paid,
// return and receipt views — its rows add up to its total, each paid part taxed at its own method's rate and labelled by
// the method that really paid it, no "Total in cash" on a mixed bill, returned units subtracted once. QA's bills:
// Family 2 (Rs 6,135 of lines; cash Rs 5,000 at 16 % + the rest by Card · HBL at 5 % — the footer said Rs 6,609 and
// "Sales tax · QR / wallet 5%", "Total in cash Rs 11,609"), T11 (part-paid split: "Total in cash 1,535" under lines of
// Rs 2,168), T2 after its Rs 165 return (lines still Rs 4,002 while the footer said Rs 3,837).

const NOW = Date.UTC(2026, 10, 28, 9, 4);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const KINDS = { cash: 'cash', card_hbl: 'card', card_meezan: 'card', jazzcash: 'static_qr' };
const tot = (o: Partial<Totals>): Totals => ({ subtotal_minor: 0, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0, ...o });
const tax = (cls: 'cash' | 'digital', rate_bp: number, base: number, mode_ids: string[]) => ({ tax_profile_id: 'gst', tax_code: 'GST', label: 'GST', payment_class: cls, rate_bp, base_minor: base, tax_minor: Math.round((base * rate_bp) / 10_000), rate_ref: null, mode_ids });
const pay = (mode_id: string, amount_minor: number) => ({ payment_id: `p-${mode_id}-${amount_minor}`, mode_id, mode_name: mode_id === 'cash' ? 'Cash' : 'HBL', direction: 'in' as const, amount_minor, tendered_minor: null, change_minor: 0, has_reference: false, taken_by_name: 'Sana', taken_by_staff_id: 'S1', reference: null });

async function base(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  return r.data;
}
const lines = (amounts: number[], returned: number[] = []) =>
  amounts.map((base_minor, i) => ({ order_item_id: `L${i}`, name: `Item ${i}`, units: 1, unit_minor: base_minor, base_minor, tags: [], added_after_close: false, returned_units: returned[i] ?? 0, parts: [] })) as unknown as DeskBill['lines'];

const rowsSum = (f: ReturnType<typeof billFooter>) => f.lines_minor - f.returned_minor - f.discount_minor + f.service_minor + f.taxes.reduce((a, x) => a + x.minor, 0) + f.rounding_minor;
const render = async (bill: DeskBill, method: 'cash' | 'card' | null, methodDue: number | null) => {
  m.render(<BillCol bill={bill} method={method} methodRate={null} methodDue={methodDue} rates={[1600, 500]} acts={false} actsDisabled={false} fiscalWaiting={null} clock={() => ''} onAct={() => undefined} kinds={KINDS} />);
  await flush(2);
  return [...m.container.querySelectorAll<HTMLElement>('.dk-tot__r')].map((r) => r.textContent ?? '');
};

describe('[05 v1.0.52 QA4-5 R4-5] one footer helper: the rows add up', () => {
  it('Family 2 paid: cash Rs 5,000 at 16 % + Card · HBL at 5 % — one tax line per method ("card", never "QR / wallet"), "Total" (never "Total in cash"), lines − … = total', async () => {
    const b0 = await base();
    const asPaid = tot({ subtotal_minor: 613_500, taxes: [tax('cash', 1600, 431_000, ['cash']), tax('digital', 500, 182_500, ['card_hbl'])], rounding_minor: -85, total_minor: 691_500 });
    const bill: DeskBill = { ...b0, state: 'closed', lines: lines([300_000, 200_000, 113_500]), splits: [{ ...b0.splits[0]!, state: 'closed', payments: [pay('cash', 500_000), pay('card_hbl', 191_500)], totals: { cash: tot({ subtotal_minor: 613_500 }), digital: tot({ subtotal_minor: 613_500, taxes: [tax('digital', 500, 613_500, ['card_hbl'])] }), as_paid: asPaid } }] };
    const f = billFooter(bill, 'cash', KINDS);
    expect(f.lines_minor).toBe(613_500);
    expect(f.taxes.map((x) => x.key)).toEqual(['cash', 'card']);
    expect(rowsSum(f)).toBe(f.total_minor);
    expect(f.total_minor).toBe(691_500);
    const rows = await render(bill, 'cash', 691_500);
    expect(rows.join('|')).not.toContain('QR / wallet');
    expect(rows.join('|')).not.toContain('Total in cash');
    expect(rows).toContain('Sales tax · card 5%Rs 91.25');
    expect(rows.at(-1)).toBe('TotalRs 6,915');
  });

  it('T11 part-paid (a split closed): the due row reads "Left: cash Rs 1,535", never "Total in cash 1,535" under lines of Rs 2,168', async () => {
    const b0 = await base();
    const s0 = b0.splits[0]!;
    const bill: DeskBill = {
      ...b0,
      state: 'open',
      lines: lines([120_000, 96_800]),
      splits: [
        { ...s0, split_no: 1, state: 'closed', payments: [pay('cash', 70_000)] },
        { ...s0, split_no: 2, state: 'open', payments: [] },
      ],
    };
    const rows = await render(bill, 'cash', 153_500);
    expect(rows.join('|')).not.toContain('Total in cash');
    expect(rows.at(-1)).toBe('Left: cashRs 1,535');
  });

  it('T2 after the Rs 165 return: lines still Rs 4,002 (the returned line keeps its price) → a "Returned −Rs 165" row, subtracted once; the rows add up to Rs 3,837 + tax', async () => {
    const b0 = await base();
    const asPaid = tot({ subtotal_minor: 383_700, taxes: [tax('digital', 500, 383_700, ['card_hbl'])], total_minor: 402_885, rounding_minor: 0 });
    const bill: DeskBill = { ...b0, state: 'closed', lines: lines([355_200, 45_000], [0, 1]), splits: [{ ...b0.splits[0]!, state: 'closed', payments: [pay('card_hbl', 402_885)], totals: { cash: tot({}), digital: tot({}), as_paid: asPaid } }] };
    const f = billFooter(bill, 'card', KINDS);
    expect(f.lines_minor).toBe(400_200);
    expect(f.returned_minor).toBe(16_500);
    expect(rowsSum(f)).toBe(f.total_minor);
    const rows = await render(bill, 'card', null);
    expect(rows).toContain('ItemsRs 4,002');
    expect(rows).toContain('Returned−Rs 165');
  });
});
