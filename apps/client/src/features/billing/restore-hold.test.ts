import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { billingErrorKey } from './errors';

// 10 v0.20 §8, A24d (HA5-27): when a command answers 409 RESTORE_HOLD the desk shows one plain sentence, never the code.
describe('[10 §8 A24d] the desk sentence for RESTORE_HOLD', () => {
  it('CloseSplit / a return / ReopenBill refused with RESTORE_HOLD → "This hub was restored. Ask the manager to confirm before billing."', () => {
    const key = billingErrorKey('RESTORE_HOLD', {});
    expect(key).toBe('errors.RESTORE_HOLD');
    expect(en[key]).toBe('This hub was restored. Ask the manager to confirm before billing.');
  });
});
