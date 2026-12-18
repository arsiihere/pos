import { describe, expect, it } from 'vitest';
import { requestRow } from '../../../../test/alert-rows';
import { factsLine } from '../../alerts/request-facts';
import { requestOf } from './ManagerRoute';

// ⚠️ 05 v1.0.76 QA17 NITs 23, 24 (docs/reviews/00-qa17.md): Manager home's requests list.
describe('[05 v1.0.76 QA17 NIT 23] a request names its bill', () => {
  it('a void on T12 reads "T12 · …" (the inbox card does), never without its bill', () => {
    const v = { ...requestRow({ alert_id: 'V1' }), state: 'open' as const, close_reason: null, decision: null, by_name: null };
    const title = requestOf(v).title as string;
    expect(title).toMatch(/^T12 · /);
    expect(title.match(/T12/g)).toHaveLength(1);
  });
});

describe('[05 v1.0.76 QA17 NIT 24] the reason once', () => {
  it('the facts line drops the reason where the row already names it', () => {
    const f = { reason: 'Regular customer', note: null, paid_by: null, payment_of: null, discount: null };
    expect(factsLine('discount_approval', null, f)).toBe('Regular customer');
    expect(factsLine('discount_approval', null, f, undefined, true)).toBeNull();
    expect(factsLine('discount_approval', null, { ...f, note: 'family' }, undefined, true)).toBe('“family”');
  });
});
