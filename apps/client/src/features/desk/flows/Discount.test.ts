import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../../i18n';
import { setDiscountReasonLabels } from '../../alerts/labels';
import { reasonText } from '../../audit/labels';
import { reasonLabel, seedReasonKey } from './Discount';

// 05 v1.0.96 DR-1 (QA27 #11): a seed discount reason the owner renamed reads the owner's label on the desk,
// the Money trail and the audit log; while its label is still the built-in English one, the desk's own en / ur word.
const SEEDS = [
  { code: 'regular_customer', label: 'Regular customer' },
  { code: 'staff', label: 'Staff' },
  { code: 'owner_guest', label: 'Owner guest' },
  { code: 'complaint', label: 'Complaint' },
  { code: 'other', label: 'Other' },
];

describe('[05 v1.0.96 DR-1] the desk shows the owner label for a discount reason', () => {
  afterEach(() => {
    setLanguage('en');
    setDiscountReasonLabels(null);
  });

  it('a seed with its built-in label reads the desk word (Urdu too); no list reads the desk word', () => {
    expect(seedReasonKey('regular_customer', 'Regular customer')).toBe('disc.r.regular');
    expect(seedReasonKey('regular_customer', undefined)).toBe('disc.r.regular');
    setLanguage('ur');
    expect(reasonLabel('regular_customer', SEEDS)).toBe('پرانا گاہک');
  });

  it('a renamed seed reads the owner label as stored, in either language', () => {
    const list = SEEDS.map((r) => (r.code === 'regular_customer' ? { ...r, label: 'Loyal guest' } : r));
    expect(seedReasonKey('regular_customer', 'Loyal guest')).toBeNull();
    expect(reasonLabel('regular_customer', list)).toBe('Loyal guest');
    setLanguage('ur');
    expect(reasonLabel('regular_customer', list)).toBe('Loyal guest');
  });

  it('an owner-made reason reads its label; an unknown code stays as stored', () => {
    expect(reasonLabel('eid_offer', [...SEEDS, { code: 'eid_offer', label: 'Eid offer' }])).toBe('Eid offer');
    expect(reasonLabel('gone', SEEDS)).toBe('gone');
  });

  it('the audit log reason reads the branch label set by the shell', () => {
    expect(reasonText('discount_applied', 'regular_customer')).toBe('Regular customer');
    setDiscountReasonLabels(SEEDS.map((r) => (r.code === 'regular_customer' ? { ...r, label: 'Loyal guest' } : r)));
    expect(reasonText('discount_applied', 'regular_customer')).toBe('Loyal guest');
    expect(reasonText('discount_applied', 'complaint')).toBe('Complaint');
  });
});
