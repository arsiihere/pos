import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../../../i18n';
import { compPayload, compReasonText, reasonChips } from './comp-reasons';

afterEach(() => setLanguage('en'));

describe('[02b §3.9] comp reasons', () => {
  it('[02b Q-19] config chips send reason_code = label; one fixed Other chip sends "other" + required note', () => {
    // H9 fallback: the stored cloud default still has "Other" — it is not drawn, only the fixed one
    const chips = reasonChips(['Late', 'Wrong item', 'Quality', 'Guest', 'Other']);
    expect(chips.map((c) => [c.label, c.code])).toEqual([
      ['Late', 'Late'],
      ['Wrong item', 'Wrong item'],
      ['Quality', 'Quality'],
      ['Guest', 'Guest'],
      ['Other', 'other'],
    ]);
    expect(reasonChips([]).map((c) => c.code)).toEqual(['other']);

    const quality = chips[2]!;
    const other = chips[4]!;
    expect(compPayload({ order_item_id: 'L1', units: 1, max_units: 1, chip: quality, note: '' })).toEqual({ order_item_id: 'L1', units: 1, reason_code: 'Quality' });
    expect(compPayload({ order_item_id: 'L1', units: 1, max_units: 1, chip: other, note: '  ' })).toBeNull();
    expect(compPayload({ order_item_id: 'L1', units: 1, max_units: 1, chip: other, note: ' cold ' })).toEqual({ order_item_id: 'L1', units: 1, reason_code: 'other', note: 'cold' });
    expect(compPayload({ order_item_id: 'L1', units: 1, max_units: 1, chip: other, note: 'x'.repeat(200) })?.note).toHaveLength(120);
    expect(compPayload({ order_item_id: 'L1', units: 1, max_units: 1, chip: null, note: '' })).toBeNull();
    expect(compPayload({ order_item_id: 'L1', units: 2, max_units: 1, chip: quality, note: '' })).toBeNull();
  });
});

// ⚠️ 02b v1.0.58 DN-B73 (QA22-4): on the Urdu tablet the reason chips read "Late", "Wrong item", "Quality", "Guest"; the
// pending line "Halwa Puri ×1 · Late". The built-in defaults are words of the app; an owner's own chip is data.
describe('[02b v1.0.58 DN-B73] QA22-4: built-in comp reasons are translated, owner-typed ones stay as typed', () => {
  it('Urdu: the default chips read Urdu and still send their label; "Staff khana" stays as typed', () => {
    setLanguage('ur');
    const chips = reasonChips(['Late', 'Wrong item', 'Quality', 'Guest', 'Staff khana']);
    expect(chips.map((c) => [c.label, c.code])).toEqual([
      ['دیر', 'Late'],
      ['غلط آئٹم', 'Wrong item'],
      ['معیار', 'Quality'],
      ['مہمان', 'Guest'],
      ['Staff khana', 'Staff khana'],
      ['دیگر', 'other'],
    ]);
    expect(compPayload({ order_item_id: 'L1', units: 1, max_units: 1, chip: chips[0]!, note: '' })?.reason_code).toBe('Late');
    // the waiting card's reason (the code it sent) in the screen's language
    expect([compReasonText('Late'), compReasonText('other'), compReasonText('late'), compReasonText('Family')]).toEqual(['دیر', 'دیگر', 'late', 'Family']);
  });
});
