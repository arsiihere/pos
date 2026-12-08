import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { BillCol } from './BillCol';
import type { DeskBill } from './data/types';
import { createFixtureDesk } from './testing/desk-fake';

// ⚠️ 05 v1.0.69 DQ2-1 (lead 2026-12-06, dine-in QA2 D2-18 / D1-7: "4× Naan Rs 240" with no "Add butter"): the desk bill
// column shows every plain option under its line, by NAME only (domain `optionLines`, the papers' text), no amount.

const NOW = Date.UTC(2026, 11, 6, 12, 38);
let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

async function base(): Promise<DeskBill> {
  const r = await createFixtureDesk({ now: NOW }).bill({ seating_id: 'seat-T7' });
  if (!r.ok) throw new Error('bill');
  return r.data;
}
const line = (order_item_id: string, name: string, units: number, base_minor: number, options?: Array<{ name: string; quantity: number }>) => ({
  order_item_id,
  order_id: 'o1',
  name,
  units,
  base_minor,
  tax_profile_id: null,
  tags: [],
  added_after_close: false,
  ...(options === undefined ? {} : { options }),
});
const render = async (bill: DeskBill) => {
  m.render(<BillCol bill={bill} method={null} methodRate={null} methodDue={null} rates={[1600, 500]} acts={false} actsDisabled={false} fiscalWaiting={null} clock={() => ''} onAct={() => undefined} kinds={{ cash: 'cash' }} />);
  await flush(2);
  return [...m.container.querySelectorAll<HTMLElement>('.dk-ln')];
};

describe('[05 v1.0.69 DQ2-1] the desk bill column: options under their line, name only', () => {
  it('QA T7: "+ Hot" under the karahi, "+ Add butter" under 4× Naan (Rs 240 as before); a line without options has none', async () => {
    const bill: DeskBill = {
      ...(await base()),
      lines: [
        line('K', 'Chicken Karahi Full', 1, 270_000, [{ name: 'Hot', quantity: 1 }]),
        line('N', 'Naan', 4, 24_000, [{ name: 'Add butter', quantity: 1 }]),
        line('S', 'Soft drink', 1, 15_000),
        line('C', 'BBQ', 1, 50_000, [{ name: 'Extra chutney', quantity: 2 }, { name: 'Less spicy', quantity: 1 }]),
      ] as DeskBill['lines'],
    };
    const rows = await render(bill);
    const opts = (r: HTMLElement) => [...r.querySelectorAll('[data-ln-option]')].map((x) => x.textContent);
    expect(opts(rows[0]!)).toEqual(['+ Hot']);
    expect(opts(rows[1]!)).toEqual(['+ Add butter']);
    expect(rows[1]!.querySelector('.money')?.textContent).toMatch(/240$/);
    expect(opts(rows[2]!)).toEqual([]);
    expect(opts(rows[3]!)).toEqual(['+ 2 x Extra chutney', '+ Less spicy']);
    // name only: no figure on an option row
    expect(rows.flatMap(opts).some((t) => /Rs|\d{2,}/.test(t ?? ''))).toBe(false);
  });

  it('an older hub (no options field) renders the line as before', async () => {
    const rows = await render({ ...(await base()), lines: [line('N', 'Naan', 4, 24_000)] as DeskBill['lines'] });
    expect(rows[0]!.querySelectorAll('[data-ln-option]')).toHaveLength(0);
  });
});
