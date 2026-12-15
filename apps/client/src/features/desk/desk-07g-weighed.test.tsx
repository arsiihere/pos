import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { itemText, qtyText } from '../../i18n/line-qty';
import { lineQty, passQty } from '../kds/station/qty';
import { aLine } from '../staff/orders/takeaway/test-fixtures';
import { LineRow } from '../staff/orders/view/LineRow';
import { BillCol } from './BillCol';
import type { DeskBill } from './data/types';
import { itemRows } from './flows/Split';
import { ReturnSheet } from './flows/Paid';
import { heldText } from './manager/DayClose';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.94 D7G-1 (07 final kit: Fried Fish 1.25 kg read "1×" on the desk bill and the order panel): a weighed
// line shows its weight on every screen that shows a line's quantity — one function (`lineQtyText` / `lineItemText`
// through i18n/line-qty and kds/station/qty). The papers, slips and the return card: hub tests.

const NOW = Date.UTC(2026, 11, 15, 12, 0);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const FISH = { sale_unit: 'g' as const, quantity: 1_250 };
const line = (order_item_id: string, name: string, units: number, base_minor: number, o: Record<string, unknown> = {}) => ({
  order_item_id,
  order_id: 'o1',
  name,
  units,
  base_minor,
  tax_profile_id: null,
  tags: [],
  added_after_close: false,
  ...o,
});
async function bill(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  return { ...r.data, lines: [line('F', 'Fried Fish', 1, 250_000, FISH), line('N', 'Naan', 2, 6_000, { sale_unit: 'piece', quantity: 2 })] as DeskBill['lines'] };
}

describe('[05 v1.0.94 D7G-1] a weighed line shows its weight on every screen', () => {
  it('the one function: "1.25 kg" / "1.25 kg Fried Fish"; a piece line "2×" / "2 × Naan"; Urdu words for kg', () => {
    expect(qtyText({ units: 1, ...FISH })).toBe('1.25 kg');
    expect(itemText('Fried Fish', { units: 1, ...FISH })).toBe('1.25 kg Fried Fish');
    expect(qtyText({ units: 2, sale_unit: 'piece', quantity: 2 })).toBe('2×');
    expect(itemText('Naan', { units: 2 })).toBe('2 × Naan');
    setLanguage('ur');
    expect(qtyText({ units: 1, ...FISH })).not.toBe('1×');
    expect(qtyText({ units: 1, ...FISH })).toMatch(/^1\.25 /);
  });

  it('desk bill column: "1.25 kg" for Fried Fish (was "1×"), "2×" for Naan', async () => {
    m.render(<BillCol bill={await bill()} method={null} methodRate={null} methodDue={null} rates={[1600, 500]} acts={false} actsDisabled={false} fiscalWaiting={null} clock={() => ''} onAct={() => undefined} kinds={{ cash: 'cash' }} />);
    await flush(2);
    const q = [...m.container.querySelectorAll('.dk-ln .q')].map((x) => x.textContent);
    expect(q).toEqual(['1.25 kg', '2×']);
  });

  it('split by items: the fish row names its weight ("· 1.25 kg"); the naan row no weight', async () => {
    const rows = itemRows(await bill(), 2);
    expect(rows.find((r) => r.order_item_id === 'F')!.weight).toBe('1.25 kg');
    expect(rows.filter((r) => r.order_item_id === 'N').every((r) => r.weight === undefined)).toBe(true);
  });

  it('return sheet: the fish row\'s quantity "1.25 kg" (was "1×")', async () => {
    const b = await bill();
    m.render(<ReturnSheet bill={{ ...b, state: 'closed' }} invoiceRef="R1" paidMethod="cash" waitingMin={null} busy={false} err={null} onClose={() => undefined} onAsk={() => undefined} onWithdraw={() => undefined} />);
    await flush(2);
    const q = [...m.container.querySelectorAll('.dk-u2-ret .q')].map((x) => x.textContent);
    expect(q).toContain('1.25 kg');
    expect(q).toContain('2×');
  });

  it('Close the day: the held list names "1.25 kg Fried Fish · 2 × Naan"', () => {
    expect(heldText([{ identifier: 'T7', lines: [{ name: 'Fried Fish', units: 1, sale_unit: 'g', quantity: 1_250 }, { name: 'Naan', units: 2 }] }])).toContain('T7 · 1.25 kg Fried Fish · 2 × Naan');
  });

  it('waiter tablet / order screen line row: the quantity cell "1.25 kg" (was "1×" with the weight under it)', async () => {
    m.render(<LineRow line={{ ...aLine('o1', 'F', 'Fried Fish', { ...FISH, units: 1, live_units: 1 }), stage: 'cooking', fired: true } as never} mode="stages" utcOffsetMs={0} />);
    await flush(1);
    expect(m.container.querySelector('.ol__q')!.textContent).toBe('1.25 kg');
    expect(m.container.textContent!.match(/1\.25 kg/g)).toHaveLength(1);
  });

  it('KDS / Pass: "1.25 kg" (was "1 ×"); a piece line "2 ×" / "×2"', () => {
    expect(lineQty({ units: 1, ...FISH })).toBe('1.25 kg');
    expect(lineQty({ units: 2 })).toBe('2 ×');
    expect(passQty({ units: 1, ...FISH })).toBe('1.25 kg');
    expect(passQty({ units: 2, sale_unit: 'piece', quantity: 2 })).toBe('×2');
    expect(lineQty({ units: 1, sale_unit: 'g', quantity: null }), 'no weight yet: the count (its Weigh first mark says the rest)').toBe('1 ×');
  });
});
