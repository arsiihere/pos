// ⚠️ 03b v1.0.29 KQ14-1 (hostile H-13): the refunded notice always names the units — "T7 · 1 × Malai Boti"
import { describe, expect, it } from 'vitest';
import { refundedText } from './RefundedNotes';

describe('[03b v1.0.29 KQ14-1] refundedText', () => {
  it('names the table and "N × item", one unit included', () => {
    expect(refundedText({ order_item_id: 'A', identifier: { kind: 'table', label: 'T7' } as never, item_name: 'Malai Boti', units: 1 })).toBe('T7 · 1 × Malai Boti');
    expect(refundedText({ order_item_id: 'B', identifier: null, item_name: 'Naan', units: 3 })).toBe('3 × Naan');
    expect(refundedText({ order_item_id: 'C', identifier: null, item_name: 'Naan', units: null })).toBe('Naan');
  });
});
