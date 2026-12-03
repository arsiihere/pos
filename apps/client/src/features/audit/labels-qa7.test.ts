import { describe, expect, it } from 'vitest';
import { billText, targetOf } from './labels';
import { entry } from './test-fixtures';

// ⚠️ 05 v1.0.60 QA7-27 (R7-27): the activity log names a bill and an item as people read them, never the hub's raw text

describe('[05 v1.0.60 QA7-27; R7-27] activity log labels', () => {
  it('a parking key reads "Parking · LEC 2210", never "PARKING LEC 2210 SEDAN"; a token "Token 6"; a table as it is', () => {
    expect(billText('PARKING LEC 2210 SEDAN')).toBe('Parking · LEC 2210');
    expect(billText('PARKING LEA 4471 SUV')).toBe('Parking · LEA 4471');
    expect(billText('#6')).toBe('Token 6');
    expect(billText('T4 + T5')).toBe('T4 + T5');
  });

  it('an item whose name already ends in "×6" gets its units in front ("1 × Seekh Kabab ×6"), never "×6 ×1"; others keep "item ×units"', () => {
    const pack = targetOf(entry({ action: 'void_requested', table_code: 'T11', detail_json: JSON.stringify({ item: 'Seekh Kabab ×6', units: 1 }) }));
    expect(pack.text).toBe('1 × Seekh Kabab ×6');
    expect(pack.text).not.toMatch(/×6 ×1/);
    const plain = targetOf(entry({ action: 'void_requested', table_code: 'T11', detail_json: JSON.stringify({ item: 'Naan', units: 2 }) }));
    expect(plain.text).toBe('Naan ×2');
  });

  it('a payment row of a parking bill names the plate as a label', () => {
    const row = targetOf(entry({ action: 'payment_added', bill_identifier: 'PARKING LEC 2210 SEDAN', table_code: null, detail_json: '{}' }));
    expect(row.table).toBe('Parking · LEC 2210');
  });
});
