import { afterEach, describe, expect, it } from 'vitest';
import { drawerText } from '../features/owner/stock-items/stock';
import { setLanguage } from '.';
import { quantityWhole } from './units';

afterEach(() => setLanguage('en'));
describe('[QA P9-18, P9-19] a weight stays in one piece with its unit in an Urdu line', () => {
  const full = { item_id: 'I2', name: 'Karahi, Full', variant_name: 'Full', quantity_per_sale_unit: 1000 };
  it('in Urdu the number and its unit are one isolate, and so is the size with its weight', () => {
    setLanguage('ur');
    expect(quantityWhole(1000, 'g')).toBe('\u20681 کلو\u2069');
    expect(drawerText(full, 'g')).toBe('\u2068Full \u20681 کلو\u2069\u2069');
  });
  it('in English nothing is added', () => {
    expect([quantityWhole(1000, 'g'), drawerText(full, 'g')]).toEqual(['1 kg', 'Full 1 kg']);
  });
});
