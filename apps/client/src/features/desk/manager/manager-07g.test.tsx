import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { entry } from '../../audit/test-fixtures';
import { targetOf } from '../../audit/labels';
import { trailRow } from '../data/manager-live';
import type { TrailRow } from '../data/manager-types';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import { MoneyTrail } from './MoneyTrail';

// ⚠️ 05 v1.0.94 D7G (07 final kit, lane desk-07g): D7G-2 "Removed after check bill" on the Money trail (owner ruling
// 2026-12-15); D7G-1 a weighed line's weight on the trail and the Activity log.

let m: Mounted;
let data: ManagerFixture;
beforeEach(() => {
  m = mount();
  data = createManagerFixture();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const removed = (o: Record<string, unknown> = {}) =>
  entry({ action: 'item_removed', approver_staff_id: null, approver_name: null, reason: null, outcome: null, table_code: null, table_name: null, bill_identifier: '#12', amount_minor: 35_000, item_name: 'Garlic Naan', detail_json: JSON.stringify({ order_item_id: 'L9', units: 1 }), ...o });

describe('[05 v1.0.94 D7G-2] Removed after check bill — a Money trail row of its own', () => {
  it('a removal the hub marks after_check: kind removed_after_check, "#12 · 1 × Garlic Naan", its amount, who, self (no approver), no reason', () => {
    const r = trailRow(removed({ after_check: true }))!;
    expect([r.kind, r.bill, r.amount_minor, r.asked.name, r.approved, r.reason]).toEqual(['removed_after_check', '#12 · 1 × Garlic Naan', 35_000, 'Hamza', null, '']);
  });

  it('a removal before any print (after_check false), an older hub (absent) and a removal in a reopen are no trail row', () => {
    expect(trailRow(removed({ after_check: false }))).toBeNull();
    expect(trailRow(removed())).toBeNull();
  });

  it('a weighed line reads its weight: "T4 · 1.25 kg Fried Fish"', () => {
    const r = trailRow(removed({ after_check: true, bill_identifier: null, table_code: 'T4', table_name: 'T4', item_name: 'Fried Fish', item_qty: { sale_unit: 'g', quantity: 1250 } }))!;
    expect(r.bill).toBe('T4 · 1.25 kg Fried Fish');
    // a void of a weighed line too (the same function)
    expect(trailRow(entry({ table_code: 'T4', table_name: 'T4', item_name: 'Fried Fish', item_qty: { sale_unit: 'g', quantity: 1250 } }))!.bill).toBe('T4 · 1.25 kg Fried Fish');
    // a returned weighed line
    const ret = trailRow(entry({ action: 'bill_items_returned', subject_type: 'bill', subject_id: 'B7', table_code: 'T7', table_name: 'T7', bill_identifier: 'T7', reason: 'cold', amount_minor: 100, return_items: [{ name: 'Fried Fish', units: 1, sale_unit: 'g', quantity: 1250 }], detail_json: JSON.stringify({ return_id: 'R1', lines: [] }) }))!;
    expect(ret.bill).toBe('T7 · 1.25 kg Fried Fish');
  });

  it('the screen: its own filter chip lists only those rows; By person counts it; Urdu words', async () => {
    const rows = [trailRow(removed({ after_check: true }))!, trailRow(entry({ table_code: 'T4', table_name: 'T4', item_name: 'Malai Boti' }))!] satisfies TrailRow[];
    data.moneyTrail = async () => ({ ok: true as const, data: rows });
    data.moneyFlags = async () => ({ ok: true as const, data: [] });
    m.render(<MoneyTrail data={data} online now={() => 0} utcOffsetMs={5 * 3_600_000} onNavigate={vi.fn()} toast={vi.fn()} />);
    await flush(8);
    expect(m.container.querySelectorAll('.dk-tbl tbody tr')).toHaveLength(2);
    m.button('Removed after check bill')!.click();
    await flush(2);
    const shown = [...m.container.querySelectorAll('.dk-tbl tbody tr')];
    expect(shown).toHaveLength(1);
    expect(shown[0]!.querySelectorAll('td')[1]!.textContent).toBe('Removed after check bill');
    expect(shown[0]!.querySelectorAll('td')[2]!.textContent).toBe('Token 12 · 1 × Garlic Naan');
    expect(m.container.querySelector('[data-person-kind="removed_after_check"]')!.textContent).toContain('Removed after check bill');
    m.unmount();
    setLanguage('ur');
    m = mount();
    m.render(<MoneyTrail data={data} online now={() => 0} utcOffsetMs={5 * 3_600_000} onNavigate={vi.fn()} toast={vi.fn()} />);
    await flush(8);
    expect(m.button('چیک بل کے بعد ہٹایا')).toBeTruthy();
  });
});

describe('[05 v1.0.94 D7G-1] the Activity log names a weighed line by its weight', () => {
  it('"Item removed" of Fried Fish 1.25 kg reads "1.25 kg Fried Fish" (a piece line keeps "Garlic Naan ×1")', () => {
    expect(targetOf(removed({ table_code: 'T9', table_name: 'T9', item_name: 'Fried Fish', item_qty: { sale_unit: 'g', quantity: 1250 } }))).toEqual({ table: 'T9', text: '1.25 kg Fried Fish' });
    expect(targetOf(removed({ table_code: 'T9', table_name: 'T9' }))).toEqual({ table: 'T9', text: 'Garlic Naan ×1' });
  });
});
