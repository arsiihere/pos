// ⚠️ 03b v1.0.29 KQ14-1 (hostile H-13): the refunded notice always names the units — "T7 · 1 × Malai Boti"
import { describe, expect, it } from 'vitest';
import { refundedGroups, refundedText } from './RefundedNotes';

describe('[03b v1.0.29 KQ14-1] refundedText', () => {
  it('names the table and "N × item", one unit included', () => {
    expect(refundedText({ order_item_id: 'A', identifier: { kind: 'table', label: 'T7' } as never, item_name: 'Malai Boti', units: 1 })).toBe('T7 · 1 × Malai Boti');
    expect(refundedText({ order_item_id: 'B', identifier: null, item_name: 'Naan', units: 3 })).toBe('3 × Naan');
    expect(refundedText({ order_item_id: 'C', identifier: null, item_name: 'Naan', units: null })).toBe('Naan');
  });
});

// ⚠️ 03b v1.0.40 KQ23-5 (QA23-5): Token 1's Paye was Done and holding at the Pass when it was returned, and the notice still
// said "don't cook". One function words both screens' notices by the line's stage at the refund.
describe('[03b v1.0.40 KQ23-5] refundedGroups', () => {
  const n = (id: string, done: boolean) => ({ order_item_id: id, identifier: null, item_name: id, units: 1, done });
  it('a line not done: "don\'t cook"; a done line: "don\'t serve · set aside"; both kinds: one row each, cook first', () => {
    expect(refundedGroups([n('Paye', true)])).toEqual([{ kind: 'set_aside', heading: "Refunded · don't serve · set aside", lines: '1 × Paye' }]);
    expect(refundedGroups([n('Naan', false)])).toEqual([{ kind: 'dont_cook', heading: "Refunded · don't cook", lines: '1 × Naan' }]);
    expect(refundedGroups([n('Paye', true), n('Naan', false), n('Kheer', true)]).map((g) => [g.kind, g.lines])).toEqual([
      ['dont_cook', '1 × Naan'],
      ['set_aside', '1 × Paye, 1 × Kheer'],
    ]);
  });
});
