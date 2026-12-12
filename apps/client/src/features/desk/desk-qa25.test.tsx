import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { BillCol } from './BillCol';
import { groupRows, payLaterMaking, returnedText, toPayCount } from './model';
import { Rail } from './Rail';
import type { DeskBill, DeskRow } from './data/types';
import { createFixtureDesk } from './testing/desk-fake';

// QA25 manager lane (docs/reviews/00-qa25.md):
// - QA25-9 (05 v1.0.90): a line whose shares were all returned reads "returned", never "2 returned".
// - QA25-10 (05 v1.0.90, lead ruling): To pay lists every unpaid takeaway — a pay-later token still being made is in
//   Waiting to pay, marked "Pay later · being made", after the handed-over unpaid and the ready ones; one count.

const NOW = Date.UTC(2026, 11, 12, 19, 0);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

type Inv = NonNullable<DeskBill['splits'][number]['invoice']>;
const totals = (total_minor: number) => ({ subtotal_minor: total_minor, discount_minor: 0, service_charge_minor: 0, taxes: [], rounding_minor: 0, total_minor });

async function base(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  return r.data;
}

/** T7 equal split in two: 1 × Halwa Puri billed on both receipts; `back` = the receipts whose share came back */
async function equalSplit(back: Array<'I1' | 'I2'>): Promise<DeskBill> {
  const b = await base();
  const line = { ...b.lines[0]!, order_item_id: 'L-HALWA', name: 'Halwa Puri', units: 1, base_minor: 45_000, returned_units: back.length, tags: [] as DeskBill['lines'][number]['tags'], part_of: null };
  const inv = (id: 'I1' | 'I2', ref: string): Inv => ({ invoice_id: id, invoice_ref: ref, fiscal_number: null, fiscal_state: 'not_required', lines: [{ order_item_id: 'L-HALWA', units: 1, returned_units: back.includes(id) ? 1 : 0 }] });
  const s = b.splits[0]!;
  return {
    ...b,
    state: 'closed',
    lines: [line],
    splits: [
      { ...s, split_no: 1, state: 'closed', totals: { cash: totals(22_500), digital: totals(22_500), as_paid: totals(22_500) }, invoice: inv('I1', 'QAS000018') },
      { ...s, split_no: 2, state: 'closed', totals: { cash: totals(22_500), digital: totals(22_500), as_paid: totals(22_500) }, invoice: inv('I2', 'QAS000019') },
    ],
  };
}

const renderLine = async (bill: DeskBill, name: string) => {
  m.render(<BillCol bill={bill} method={null} methodRate={null} methodDue={null} rates={[1600, 500]} acts={false} actsDisabled={false} fiscalWaiting={null} clock={() => ''} onAct={() => undefined} kinds={{ cash: 'cash' }} />);
  await flush(2);
  return [...m.container.querySelectorAll<HTMLElement>('.dk-ln')].find((x) => (x.textContent ?? '').includes(name))!;
};

describe('[05 v1.0.90 QA25-9] a line whose shares all came back reads "returned"', () => {
  it('1 × Halwa Puri, equal split, both shares returned: struck, "returned" — never "2 returned"', async () => {
    const line = await renderLine(await equalSplit(['I1', 'I2']), 'Halwa Puri');
    expect(line.className).toContain('dk-ln--off');
    expect(line.textContent).toContain('returned');
    expect(line.textContent).not.toMatch(/\d returned/);
  });

  it('one share of two back: "1 of 2 shares returned", the line stands', async () => {
    const line = await renderLine(await equalSplit(['I1']), 'Halwa Puri');
    expect(line.className).not.toContain('dk-ln--off');
    expect(line.textContent).toContain('1 of 2 shares returned');
  });

  it('the text is the struck rule: every unit back on one receipt → "returned"; part back → "{n} returned", never above the units', async () => {
    const rcs: DeskBill['splits'] = [];
    expect(returnedText(rcs, [{ order_item_id: 'X', units: 4, returned_units: 1 }])).toBe('1 returned');
    expect(returnedText(rcs, [{ order_item_id: 'X', units: 4, returned_units: 4 }])).toBe('returned');
    expect(returnedText(rcs, [{ order_item_id: 'X', units: 1, returned_units: 2 }])).toBe('returned');
    expect(returnedText(rcs, [{ order_item_id: 'X', units: 4, returned_units: 0 }])).toBeNull();
  });

  it('Urdu: "واپس" alone when all came back', async () => {
    setLanguage('ur');
    const line = await renderLine(await equalSplit(['I1', 'I2']), 'Halwa Puri');
    expect(line.textContent).toContain('واپس');
    expect(line.textContent).not.toMatch(/[0-9٠-٩۰-۹]\s*واپس/);
  });
});

const row = (o: Partial<DeskRow> & Pick<DeskRow, 'order_type'>): DeskRow =>
  ({
    bill_id: null,
    seating_id: null,
    order_id: `o-${Math.random()}`,
    state: 'projected',
    identifier: '#1',
    place_name: null,
    who_name: null,
    due_minor: 50_000,
    paid_minor: 0,
    partly_paid: false,
    has_open_request: false,
    asked_at: null,
    opened_at: NOW - 600_000,
    block_reasons: [],
    hold: null,
    from_earlier_day: false,
    new_items: false,
    ready: false,
    approved: false,
    check_printed_at: null,
    ...o,
  }) as unknown as DeskRow;

describe('[05 v1.0.90 QA25-10] To pay lists every unpaid takeaway', () => {
  const handed = row({ order_type: 'takeaway', order_id: 'tok-3', identifier: '#3', asked_at: NOW - 60_000, unpaid_handover: true } as Partial<DeskRow> & Pick<DeskRow, 'order_type'>);
  const ready = row({ order_type: 'takeaway', order_id: 'tok-2', identifier: '#2', asked_at: NOW - 300_000, ready: true });
  const making = row({ order_type: 'takeaway', order_id: 'tok-5', identifier: '#5', asked_at: null, opened_at: NOW - 120_000 });
  const making2 = row({ order_type: 'parking', order_id: 'car-1', identifier: 'PARKING LEA 4471 SEDAN', asked_at: null, opened_at: NOW - 900_000 });
  const table = row({ order_type: 'dine_in', seating_id: 'seat-T4', order_id: null, identifier: 'T4', asked_at: null });
  const rows = [making, table, ready, making2, handed];

  it('groups: handed over first, then ready, then the pay-later tokens being made (oldest placed first); a table not asked stays eating', () => {
    const g = groupRows(rows);
    expect(g.asked.map((r) => r.order_id)).toEqual(['tok-3', 'tok-2', 'car-1', 'tok-5']);
    expect(g.eating.map((r) => r.seating_id)).toEqual(['seat-T4']);
    expect(payLaterMaking(making)).toBe(true);
    expect(payLaterMaking(ready)).toBe(false);
    expect(payLaterMaking(handed)).toBe(false);
    expect(payLaterMaking(table)).toBe(false);
  });

  it('the To pay chip counts them (one count) and each being made reads "Pay later · being made"; no "Takeaway · being made" heading', async () => {
    m.render(
      <Rail rows={rows} search={null} mode="normal" rush={false} now={NOW} asOf={null} selKey={null} seg="pay" paidCount={0} takings={{ card_minor: null, bills: null, due_minor: null }} onPick={() => undefined} onSeg={() => undefined} onRetry={() => undefined} onSearchFocus={() => undefined} onTool={() => undefined} />,
    );
    await flush(2);
    const chip = m.container.querySelector('.dk-seg button .tk-chip')!;
    expect(chip.textContent).toBe(String(toPayCount(groupRows(rows))));
    expect(chip.textContent).toBe('4');
    const marked = [...m.container.querySelectorAll<HTMLElement>('.dk-row')].filter((r) => (r.textContent ?? '').includes('Pay later · being made')).map((r) => r.getAttribute('data-row'));
    expect(marked).toEqual(['car-1', 'tok-5']);
    expect(m.container.textContent).not.toContain('Takeaway · being made');
    // the rows in order under Waiting to pay: the handed over one first
    expect([...m.container.querySelectorAll<HTMLElement>('.dk-row')].map((r) => r.getAttribute('data-row'))).toEqual(['tok-3', 'tok-2', 'car-1', 'tok-5', 'seat-T4']);
  });
});
