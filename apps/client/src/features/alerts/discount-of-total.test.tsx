import { afterEach, describe, expect, it } from 'vitest';
import { VOID_CARD } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { detailsText, discountOfTotalText, percentText } from './labels';
import { detailLine } from './ui';

// ⚠️ 01d v1.3.13 DN-4 (05 v1.0.41 DB-7, owner R5): the manager's discount card shows the bill total, the discount and
// its percent on one line of the existing card — "Rs 286 off Rs 6,624 (4.3%)" (i18n alert.details.discount_of_total).

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
});

const DISCOUNT_CARD = { ...VOID_CARD, kind_label_key: 'alert.discount.card', details: { amount: 28_600, total: 662_400, percent_bp: 432, reason: 'regular_customer', identifier: 'T4' } };

describe('[01d DN-4, 05 DB-7 #65r] the discount card line', () => {
  // ⚠️ 05 v1.0.61 QA8-24 (lead 2026-12-04): the hub's percent is of the pre-tax subtotal (QA-15) — the card says so
  it('[05 v1.0.61 QA8-24; 05 v1.0.62 QA9-12 R9-12] reads "Rs 286 off · bill Rs 6,624 · 4.3% of the subtotal" (the bill total never named as the base); the percent has one decimal at most', () => {
    expect(discountOfTotalText(DISCOUNT_CARD.details)).toBe('Rs 286 off · bill Rs 6,624 · 4.3% of the subtotal');
    expect(percentText(1_000)).toBe('10');
    expect(percentText(432)).toBe('4.3');
    expect(percentText(5)).toBe('0.1');
    // percent_bp absent (an older card): computed from the two, so it IS of the named total
    expect(discountOfTotalText({ amount: 50_000, total: 200_000 })).toBe('Rs 500 off Rs 2,000 (25%)');
  });

  it('only with both amount and total: any other card keeps its plain amount', () => {
    expect(discountOfTotalText({ amount: 28_600 })).toBeNull();
    expect(discountOfTotalText(null)).toBeNull();
    expect(detailsText({ amount: 220_000 }, VOID_CARD)).toBe('Rs 2,200');
  });

  it('the card detail line and the card text carry it once (no second plain amount)', () => {
    m = mount();
    m.render(<div>{detailLine(DISCOUNT_CARD, true)}</div>);
    expect(m.text()).toContain('Rs 286 off · bill Rs 6,624 · 4.3% of the subtotal');
    expect(m.text().match(/Rs 286/g)).toHaveLength(1);
    m.unmount();
    m = null;
    expect(detailsText(DISCOUNT_CARD.details, DISCOUNT_CARD)).toMatch(/^Rs 286 off · bill Rs 6,624 · 4\.3% of the subtotal · /);
  });

  it('[QA P9-42] in Urdu the line is laid out from the right, the percent sign stays with its number, and the reason is the Urdu word the cashier tapped', () => {
    setLanguage('ur');
    m = mount();
    m.render(<div>{detailLine(DISCOUNT_CARD, false)}</div>);
    expect(m.container.querySelector('.num')!.classList.contains('num--line')).toBe(true);
    expect(m.text()).toContain('\u20684.3%\u2069');
    expect(m.text()).toContain('پرانا گاہک');
    expect(m.text()).not.toContain('Regular customer');
  });

  it('Urdu draft keeps the placeholders', () => {
    setLanguage('ur');
    const text = discountOfTotalText(DISCOUNT_CARD.details)!;
    expect(text).toContain('286');
    expect(text).toContain('6,624');
    expect(text).toContain('4.3');
  });
});
