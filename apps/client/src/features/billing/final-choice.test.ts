// ⚠️ 05 v1.0.101 FB-t7 / v1.0.103 FB-12: the two buttons' rules.
import { describe, expect, it } from 'vitest';
import type { FinalChoiceView } from './contracts';
import { finalButtons, fiscalizeField, pickFinal } from './final-choice';

const FC: FinalChoiceView = { available: true, authority: 'PRA', by_order_type: { dine_in: true, takeaway: false, parking: true, delivery: true }, override: 'not_granted', no_code_mode_ids: ['voucher'] };
const shape = (bs: ReturnType<typeof finalButtons>) => bs.map((b) => ({ f: b.fiscalize, label: b.label, primary: b.primary, off: b.disabled_reason }));

describe('[05 FB-t7] Final with PRA / Final bill', () => {
  it('not available, or an older hub: one "Final bill", no fiscalize field', () => {
    for (const fc of [undefined, null, { ...FC, available: false }, { ...FC, authority: null }]) {
      const bs = finalButtons(fc, 'dine_in', []);
      expect(shape(bs)).toEqual([{ f: undefined, label: 'Final bill', primary: true, off: null }]);
      expect(fiscalizeField(bs[0])).toEqual({});
    }
  });

  it('default Final with PRA: the primary; the override hidden without the permission, shown for allowed and ask-a-manager', () => {
    expect(shape(finalButtons(FC, 'dine_in', ['cash']))).toEqual([{ f: true, label: 'Final with PRA', primary: true, off: null }]);
    for (const override of ['allowed', 'requires_approval'] as const)
      expect(shape(finalButtons({ ...FC, override }, 'dine_in', ['cash']))).toEqual([
        { f: true, label: 'Final with PRA', primary: true, off: null },
        { f: false, label: 'Final bill', primary: false, off: null },
      ]);
  });

  it('default Final bill: the primary, and Final with PRA always offered (no permission needed)', () => {
    const bs = finalButtons(FC, 'takeaway', ['cash']);
    expect(shape(bs)).toEqual([
      { f: false, label: 'Final bill', primary: true, off: null },
      { f: true, label: 'Final with PRA', primary: false, off: null },
    ]);
    expect(fiscalizeField(bs[0])).toEqual({ fiscalize: false });
    expect(fiscalizeField(bs[1])).toEqual({ fiscalize: true });
  });

  it('05-Q4: a payment with no PRA code greys Final with PRA with its reason; Final bill stays', () => {
    const bs = finalButtons({ ...FC, override: 'allowed' }, 'delivery', ['cash', 'voucher']);
    expect(bs[0]).toMatchObject({ fiscalize: true, disabled_reason: 'This payment has no PRA code' });
    expect(bs[1]).toMatchObject({ fiscalize: false, disabled_reason: null });
  });

  it('pickFinal: the tapped one while enabled, else the primary, else the first enabled; null when all are greyed', () => {
    const both = finalButtons({ ...FC, override: 'allowed' }, 'dine_in', ['cash']);
    expect(pickFinal(both, null)?.fiscalize).toBe(true);
    expect(pickFinal(both, false)?.fiscalize).toBe(false);
    const greyed = finalButtons({ ...FC, override: 'allowed' }, 'dine_in', ['voucher']);
    expect(pickFinal(greyed, true)?.fiscalize).toBe(false);
    expect(pickFinal(finalButtons(FC, 'dine_in', ['voucher']), null)).toBeNull();
    expect(pickFinal(finalButtons(null, 'dine_in', []), null)?.fiscalize).toBeUndefined();
  });
});
