import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Totals } from '../billing/contracts';
import { BillCol } from './BillCol';
import type { DeskBill } from './data/types';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.54 QA5-3 (R5-3) supersedes the client helper: the footer is the HUB's bill summary (domain `summarizeView`,
// bill view `summary` / `summary_by_mode`), rendered. ⚠️ 05 v1.0.52 QA4-5 (R4-5; docs/reviews/05-desk-qa4.md): ONE footer for the open, paid,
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

/** the footer's rows as signed minor (whole rupees, R5-17): every row above the total, the total row last */
const amountOf = (t: string) => {
  const m = /(−|-|\+)?Rs ([\d,]+)$/.exec(t);
  return m === null ? 0 : (m[1] === '−' || m[1] === '-' ? -1 : 1) * Number(m[2]!.replace(/,/g, '')) * 100;
};
const addsUp = (rows: string[], totalRow: string) => {
  const i = rows.indexOf(totalRow);
  expect(i).toBeGreaterThan(0);
  expect(rows.slice(0, i).reduce((a, r) => a + amountOf(r), 0)).toBe(amountOf(totalRow));
};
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
    const all = await render(bill, 'cash', 691_500);
    // ⚠️ 05 v1.0.57 P3 (R6-4): a paid bill ends with "Paid in full" under its total
    expect(all.at(-1)).toBe('Paid in full');
    const rows = all.slice(0, -1);
    expect(rows.join('|')).not.toContain('QR / wallet');
    expect(rows.join('|')).not.toContain('Total in cash');
    expect(rows[0]).toBe('ItemsRs 6,135');
    // ⚠️ 05 v1.0.54 R5-17: whole rupees on the screen (Rs 91.25 → Rs 91)
    expect(rows).toContain('Sales tax · card 5%Rs 91');
    expect(rows.at(-1)).toBe('TotalRs 6,915');
    addsUp(rows, 'TotalRs 6,915');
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
    // ⚠️ 05 v1.0.54 R5-3: Total (the rows add up to it) − Already paid = Left, by its method
    const total = rows.find((r) => r.startsWith('Total'))!;
    addsUp(rows, total);
    const paid = rows.find((r) => r.startsWith('Already paid'))!;
    expect(rows.at(-1)).toMatch(/^Left: cashRs /);
    expect(amountOf(total) + amountOf(paid)).toBe(amountOf(rows.at(-1)!));
  });

  it('T2 after the Rs 165 return: lines still Rs 4,002 (the returned line keeps its price); the invoice as paid adds up to its total; the credit note its own row; "After the return" = total − credit', async () => {
    const b0 = await base();
    // ⚠️ 05 v1.0.54 QA5-3 (R5-3): a closed split's totals are its invoice as paid (the hub's `invoiceTotals`); the return is
    // its credit note (`returns[]`), never a client "lines − subtotal" guess (QA5: T14 "Rs 4,360" under lines of 4,909)
    const asPaid = tot({ subtotal_minor: 400_200, taxes: [tax('digital', 500, 400_200, ['card_hbl'])], rounding_minor: -10, total_minor: 420_200 });
    const bill: DeskBill = { ...b0, state: 'closed', lines: lines([355_200, 45_000], [0, 1]), returns: [{ credit_invoice_ref: 'C000001', credit_minor: 17_300 } as DeskBill['returns'][number]], splits: [{ ...b0.splits[0]!, state: 'closed', payments: [pay('card_hbl', 420_200)], totals: { cash: tot({}), digital: tot({}), as_paid: asPaid } }] };
    const rows = await render(bill, 'card', null);
    expect(rows).toContain('ItemsRs 4,002');
    addsUp(rows, 'Total by cardRs 4,202');
    expect(rows).toContain('Credit note C000001−Rs 173');
    expect(rows.at(-1)).toBe('After the returnRs 4,029');
  });
});

// ⚠️ 05 v1.0.54 QA5-14 (R5-14): QA's T9 at 7:35 — a check bill printed after Enter on a refused card payment (the
// focused Check bill button took the desk's Enter). It prints only on a tap.
describe('[05 v1.0.54 QA5-14 R5-14] Check bill prints only on a tap', () => {
  it('a tap prints and lets go of the focus; Enter / Space on it do nothing', async () => {
    const b0 = await base();
    const acts: string[] = [];
    m.render(<BillCol bill={b0} method={null} methodRate={null} methodDue={null} rates={[1600, 500]} acts actsDisabled={false} fiscalWaiting={null} clock={() => ''} onAct={(a) => acts.push(a)} kinds={KINDS} />);
    await flush(2);
    const btn = m.container.querySelector<HTMLButtonElement>('[data-check-bill]')!;
    btn.focus();
    m.click(btn);
    expect(acts).toEqual(['check']);
    expect(document.activeElement).not.toBe(btn);
    btn.focus();
    for (const key of ['Enter', ' ']) {
      const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      btn.dispatchEvent(e);
      expect(e.defaultPrevented, key).toBe(true);
    }
    expect(acts).toEqual(['check']);
  });
});
