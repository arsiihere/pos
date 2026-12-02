import { describe, expect, it } from 'vitest';
import { categoriesFor } from './Petty';

// ⚠️ 05 v1.0.58 QA6 NIT: Cash in never offers the cash-out (spending) reasons
describe('[05 v1.0.58 QA6 NIT] cash-in reasons', () => {
  const all = [{ category_id: 'ice' }, { category_id: 'gas' }, { category_id: 'bank_change' }, { category_id: 'other' }];
  it('in: no spending reasons; out: all', () => {
    expect(categoriesFor('in', all).map((c) => c.category_id)).toEqual(['bank_change', 'other']);
    expect(categoriesFor('out', all)).toHaveLength(4);
  });
  it('in with only spending reasons set: all (never an empty list)', () => {
    expect(categoriesFor('in', [{ category_id: 'ice' }])).toHaveLength(1);
  });
});
