// ⚠️ 12 v1.3 rows ID-1, K-1 (§11 1c): a delivery order's identifier `{ kind: 'delivery', token, date }` on the wire, in
// the Ready alert text and on paper ("D12", "DELIVERY D12"); an earlier business day keeps its date.
import { LineDetailSchema } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { identifierText as alertText } from '../../src/kds/commands/ready';
import { identifierText as paperText, kitchenBarText } from '../../src/print/render/jobs';

describe('[12 ID-1] delivery identifier', () => {
  it('alert and paper text: D12, D12 10 Nov; the kitchen bar reads DELIVERY D12; a takeaway token is unchanged', () => {
    expect(alertText({ kind: 'delivery', token: 12, date: null })).toBe('D12');
    expect(alertText({ kind: 'delivery', token: 12, date: '2026-11-10' })).toBe('D12 10 Nov');
    expect(paperText({ kind: 'delivery', token: 12, date: null })).toBe('D12');
    expect(paperText({ kind: 'delivery', token: 12, date: '2026-11-10' })).toBe('D12 10 Nov');
    expect(kitchenBarText({ kind: 'delivery', token: 12, date: null })).toBe('DELIVERY D12');
    expect(alertText({ kind: 'token', token: 12, date: null })).toBe('#12');
    expect(kitchenBarText({ kind: 'token', token: 12, date: null })).toBe('TOKEN 12');
  });

  it('the wire schema takes the delivery identifier', () => {
    const shape = LineDetailSchema.shape.identifier;
    expect(shape.safeParse({ kind: 'delivery', token: 12, date: null }).success).toBe(true);
    expect(shape.safeParse({ kind: 'delivery', token: 'D12', date: null }).success).toBe(false);
  });
});
