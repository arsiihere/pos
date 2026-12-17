import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage, t } from '../../../../i18n';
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

// ⚠️ 01a v2.19 CR-1 / 02b v1.0.66 QA28-3 (QA27 #47, owner ruling 14): one list of comp reasons — the owner app's. The
// default chips (the cloud's and the test snapshot's) are the owner app's reasons, and every staff surface (the waiter
// tablet's and the counter's chips, the waiting line, the approval card) shows them in the owner app's own words
describe('[02b v1.0.66 QA28-3] the comp reasons are the owner app\'s list, everywhere', () => {
  it('the default chips read exactly as the owner app lists its reasons (en, ur), plus the fixed Other; the card reads the same', async () => {
    const { aBranchConfig } = await import('@pos/events/testing');
    const { reasonText } = await import('../../../alerts/labels');
    const defaults = aBranchConfig().engine_settings.comp_reason_chips;
    const OWNER_APP = ['guest_comp', 'remake_quality', 'staff_meal', 'owner_meal', 'other'] as const;
    for (const lang of ['en', 'ur'] as const) {
      setLanguage(lang);
      const ownerWords = OWNER_APP.map((k) => t(`branches.chips.kind.${k}`));
      // shown on the waiter tablet / the counter (one CompSheet, reasonChips)
      expect(reasonChips(defaults).map((c) => c.label)).toEqual(ownerWords);
      // shown on the waiting line and on the manager's approval card, for the reason the chip sent
      expect(reasonChips(defaults).map((c) => compReasonText(c.code))).toEqual(ownerWords);
      expect(reasonChips(defaults).map((c) => reasonText(c.code, { kind_label_key: 'alert.comp.card' }))).toEqual(ownerWords);
    }
    // each chip's kind is its own (Staff meal → staff_meal …) in the cloud default: apps/cloud/test/db/
    // comp-reasons-owner-list-migration.int.test.ts (the test fixture leaves the kinds key out, 08c #38)
  });
});
