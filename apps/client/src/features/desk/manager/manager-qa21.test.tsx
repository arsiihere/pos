import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { ToVerifyRow } from '../data/types';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import { ToVerify } from './ToVerify';
import { entry } from '../../audit/test-fixtures';
import { targetOf } from '../../audit/labels';
import { trailRow } from '../data/manager-live';

// ⚠️ 05 v1.0.81 QA21 (lane M manager): the phone's Manager tools on a business day that runs past midnight.

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 11, 10, 19, 5); // 11 Dec 00:05 PKT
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
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

const row = (o: Partial<ToVerifyRow>): ToVerifyRow => ({
  payment_id: 'P-RA',
  bill_id: 'B-1',
  identifier: 'Family 1',
  mode_id: 'raast',
  mode_name: 'Raast',
  wallet: 'bank_raast',
  amount_minor: 226_100,
  reference: 'RA210100',
  taken_by_name: 'Ali',
  recorded_at: NOW - 3_600_000,
  state: 'unverified',
  by_name: null,
  at: null,
  shift_closed: true,
  ...o,
});

describe('[05 v1.0.81 QA21-2] To verify lists an earlier business day’s unticked payment', () => {
  it('a Day 1 Raast on Day 2: listed with "from 10 Dec", Matched / Not received offered, counted in the total', async () => {
    data.toVerify = vi.fn(async () => ({ ok: true as const, data: [row({ from_business_date: '2026-12-10' })] }));
    m.render(<ToVerify data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    const rows = $$('.dk-tbl tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.querySelectorAll('td')[1]!.textContent).toBe('Family 1 · from 10 Dec');
    expect(m.button('Matched', rows[0]!)).toBeTruthy();
    expect($('.dk-side .dk-kv--b')!.textContent).toBe('1 to verify · Rs 2,261');
  });
});

// ⚠️ 05 v1.0.81 QA21-9 (QA19-7 leftover): void and removal rows name the item, units and amount.

describe('[05 v1.0.81 QA21-9] void and removal rows name the item', () => {
  it('Money trail: the approved void on T4 reads "T4 · 1 × Malai Boti" with Rs 950', () => {
    const r = trailRow(entry({ table_code: 'T4', table_name: 'T4', amount_minor: 95_000, item_name: 'Malai Boti' }))!;
    expect([r.kind, r.bill, r.amount_minor]).toEqual(['void', 'T4 · 1 × Malai Boti', 95_000]);
  });

  it('Money trail: an older hub (no item_name) keeps the table only', () => {
    expect(trailRow(entry({ table_code: 'T4', table_name: 'T4' }))!.bill).toBe('T4');
  });

  it('Activity log: "Item removed" on T9 names the item and units (the amount is the hub’s amount_minor)', () => {
    const e = entry({ action: 'item_removed', table_code: 'T9', table_name: 'T9', reason: null, outcome: null, amount_minor: 35_000, item_name: 'Garlic Naan', detail_json: JSON.stringify({ order_item_id: 'L9', units: 1 }) });
    expect(targetOf(e)).toEqual({ table: 'T9', text: 'Garlic Naan ×1' });
  });
});

// ⚠️ 05 v1.0.81 QA21-31: the petty cash reason was blank in the Money trail.
describe('[05 v1.0.81 QA21-31] petty cash rows read their category', () => {
  it('cash out "Supplies" and cash in "Other" carry it as the reason; an older hub (no category_name) stays blank', () => {
    const petty = (kind: string, o: Record<string, unknown> = {}) =>
      trailRow(entry({ action: 'petty_cash', subject_type: 'shift', subject_id: 'SH1', table_code: null, table_name: null, reason: null, outcome: null, amount_minor: 35_000, detail_json: JSON.stringify({ kind, category_id: 'supplies' }), ...o }))!;
    expect([petty('out', { category_name: 'Supplies' }).kind, petty('out', { category_name: 'Supplies' }).reason]).toEqual(['petty_out', 'Supplies']);
    expect(petty('in', { category_name: 'Other' }).reason).toBe('Other');
    expect(petty('out').reason).toBe('');
  });
});
