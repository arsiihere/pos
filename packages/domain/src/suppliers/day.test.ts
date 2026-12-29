// 14 v0.3 P-46, T-16
import { describe, expect, it } from 'vitest';
import { supplierDay, type SupplierDayLine } from './day.js';

const line = (entry_id: string, kind: SupplierDayLine['kind'], debt_minor: number, over: Partial<SupplierDayLine> = {}): SupplierDayLine => ({
  line_id: entry_id, kind, debt_minor, date: '2026-01-05', entry_id, undoes_entry_id: null, bill_id: null, bill_date: null, settle: null, amount_minor: null, picks: [],
  supplier_id: 'A', business_day_id: 'D2', source: null, undoes_kind: null, shift_id: null, corrects_entry_id: null, ...over,
});
const bill = (id: string, amount: number | null, over: Partial<SupplierDayLine> = {}) => line(id, 'bill', amount ?? 0, { bill_id: id, bill_date: '2026-01-05', settle: 'later', amount_minor: amount, ...over });
const undo = (of: string, undoes_kind: string, debt_minor: number, over: Partial<SupplierDayLine> = {}) => line(`U${of}`, 'undone', debt_minor, { undoes_entry_id: of, undoes_kind, ...over });

describe('[14 P-46] the suppliers of a day', () => {
  it('nobody has a line: no block', () => expect(supplierDay([], 'D2')).toBeNull());

  it('the drawer, the owner, the bank and money back stand apart; what we owe takes no advance off', () => {
    const got = supplierDay([
      bill('b1', 50_000, { business_day_id: 'D1' }),
      bill('b2', null, { supplier_id: 'B' }),
      line('p1', 'paid', -9_500, { source: 'counter', shift_id: 'S1' }),
      line('p2', 'paid', -10_000, { source: 'owner' }),
      line('p3', 'paid', -5_000, { source: 'bank', supplier_id: 'C' }),
      line('m1', 'money_back', 1_000, { source: 'counter', shift_id: 'S1', supplier_id: 'C' }),
      line('m2', 'money_back', 500, { source: 'bank', supplier_id: 'C' }),
      line('old', 'paid', -7_000, { source: 'owner', business_day_id: 'D1' }),
    ], 'D2');
    expect(got).toEqual({ counter_minor: 9_500, counter_back_minor: 1_000, owner_minor: 10_000, bank_minor: 5_000, owner_back_minor: 500, put_right: [], owed_minor: 23_500, advance_minor: 3_500, to_follow: 1 });
  });

  it('undone on the same day it nets; undone on a later day it does not make that day smaller', () => {
    const got = supplierDay([
      line('p1', 'paid', -9_000, { source: 'counter', shift_id: 'S1' }), undo('p1', 'paid', 9_000, { source: 'counter', shift_id: 'S1' }),
      line('p2', 'paid', -4_000, { source: 'owner' }), undo('p2', 'paid', 4_000, { source: 'owner' }),
      line('p3', 'paid', -6_000, { source: 'owner', business_day_id: 'D1' }), undo('p3', 'paid', 6_000, { source: 'owner' }),
    ], 'D2');
    expect(got).toMatchObject({ counter_minor: 0, owner_minor: 0, owed_minor: 0, advance_minor: 0 });
  });

  it('put right after its shift: apart, never in the drawer', () => {
    const got = supplierDay([
      line('p1', 'paid', -8_900, { source: 'counter', shift_id: 'S1', business_day_id: 'D1' }),
      undo('p1', 'paid', 8_900, { source: 'counter' }),
      line('p1b', 'paid', -9_000, { source: 'counter', corrects_entry_id: 'p1' }),
      line('p2', 'paid', -700, { source: 'counter', shift_id: 'S1', business_day_id: 'D1' }),
      undo('p2', 'paid', 700, { source: 'counter' }),
    ], 'D2');
    expect(got).toMatchObject({ counter_minor: 0, put_right: [{ from_minor: 8_900, to_minor: 9_000 }, { from_minor: 700, to_minor: null }] });
  });
});
