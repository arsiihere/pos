import { describe, expect, it } from 'vitest';
import { voidErrorText } from './errors';

// ⚠️ 12r QA R-12 (12r v0.10 RC-8): the hub refuses a void while the bag of a Came back is not answered
describe('[12r R-12] a void the hub refuses because of the bag', () => {
  const frozen = (state: string) => voidErrorText({ kind: 'api', status: 409, code: 'DELIVERY_BILL_FROZEN', details: { order_id: 'O16', state } } as never).key;
  it('came back: "Say first if the bag is here."; out: not that', () => {
    expect(frozen('came_back')).toBe('errors.bag_not_checked');
    expect(frozen('out')).not.toBe('errors.bag_not_checked');
  });
});
