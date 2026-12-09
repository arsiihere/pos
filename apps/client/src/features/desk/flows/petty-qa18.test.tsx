import { afterEach, describe, expect, it } from 'vitest';
import { defaultBillingSettings } from '@pos/events';
import { setLanguage } from '../../../i18n';
import { categoriesFor, categoryLabel } from './Petty';

// ⚠️ 05 v1.0.79 QA18-7 (lead ruling): Counter 2 in Urdu — the built-in petty-cash reasons read in Urdu ("Staff advance"
// was English); the owner's own categories stay as named.
describe('[05 v1.0.79 QA18-7] petty cash reasons in Urdu', () => {
  afterEach(() => setLanguage('en'));
  it('every built-in category of the 05 defaults is translated: Cash in lists عملے کو ایڈوانس · دیگر (never "Staff advance")', () => {
    setLanguage('ur');
    const all = defaultBillingSettings({ currency_code: 'PKR', currency_exponent: 2 }).petty_categories;
    const shown = all.map(categoryLabel);
    expect(shown.filter((x) => /[A-Za-z]/.test(x)), 'no English built-in reason').toEqual([]);
    expect(categoriesFor('in', all).map(categoryLabel)).toEqual(['عملے کو ایڈوانس', 'دیگر']);
  });
  it('an owner category keeps its own name', () => {
    setLanguage('ur');
    expect(categoryLabel({ category_id: 'cat-x', name: 'Milk' })).toBe('Milk');
  });
});
