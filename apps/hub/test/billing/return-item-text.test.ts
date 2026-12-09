import { describe, expect, it } from 'vitest';
import { returnItemText } from '../../src/billing/commands/return-items';

// ⚠️ 05 v1.0.74 QA16 NIT: Imran's return request read "1 × Kulcha, 1 × Kulcha" (two order lines of one item)
describe('[05 v1.0.74 QA16 NIT] returnItemText', () => {
  it('two Kulcha lines → "2 × Kulcha"; other names keep their order', () => {
    expect(returnItemText([{ name: 'Kulcha', units: 1 }, { name: 'Raita', units: 1 }, { name: 'Kulcha', units: 1 }])).toBe('2 × Kulcha, 1 × Raita');
    expect(returnItemText([{ name: 'Karahi', units: 1 }, { name: 'Roti', units: 2 }])).toBe('1 × Karahi, 2 × Roti');
  });
});
