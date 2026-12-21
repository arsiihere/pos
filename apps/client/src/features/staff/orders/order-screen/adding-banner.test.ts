import { describe, expect, it } from 'vitest';
import { addingBanner } from './adding-banner';

// ⚠️ 12 v1.6 (QA) R3-07 (1): adding items to a delivery says "Adding to D3" — "token" is the takeaway word
describe('[12 v1.6 (QA) R3-07 (1)] the adding banner', () => {
  it('a delivery reads "Adding to D3"; a takeaway keeps "Adding to token 48"', () => {
    expect(addingBanner('delivery')).toBe('Adding to');
    expect(addingBanner('takeaway')).toBe('Adding to token');
  });
});
