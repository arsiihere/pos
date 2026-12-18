import { resolveCompCategory } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { aBranchConfig } from '../testing/index';
import { BranchConfigSnapshotSchemaV4 } from './config';

// 08 v1.4 Part C §10.3 test 38 (schema half; AD-5: the keys sit on BranchConfigSnapshotSchemaV4): rows A-1, A-2, m-1.
describe('[08c #38] snapshot keys comp_reason_chip_kinds and meal_people (hub schema, loose)', () => {
  it('[08c #38] both keys absent → the snapshot parses; readers treat them as empty / all other', () => {
    const config = aBranchConfig();
    expect(config.engine_settings).not.toHaveProperty('comp_reason_chip_kinds');
    expect(config).not.toHaveProperty('meal_people');
    const parsed = BranchConfigSnapshotSchemaV4.parse(config);
    expect(parsed.engine_settings.comp_reason_chip_kinds).toBeUndefined();
    expect(parsed.meal_people ?? []).toEqual([]);
    expect(resolveCompCategory(parsed.engine_settings.comp_reason_chips, parsed.engine_settings.comp_reason_chip_kinds, 'Late')).toBe('other');
  });

  it('[08c #38] an unknown category value from a newer cloud parses as a string and reads as other; the apply succeeds (m-1)', () => {
    const config = aBranchConfig();
    const snapshot = {
      ...config,
      engine_settings: { ...config.engine_settings, comp_reason_chips: ['Late', 'Birthday'], comp_reason_chip_kinds: ['guest_comp', 'birthday_treat'] },
    };
    const parsed = BranchConfigSnapshotSchemaV4.parse(snapshot);
    expect(parsed.engine_settings.comp_reason_chip_kinds).toEqual(['guest_comp', 'birthday_treat']);
    expect(resolveCompCategory(parsed.engine_settings.comp_reason_chips, parsed.engine_settings.comp_reason_chip_kinds, 'Late')).toBe('guest_comp');
    expect(resolveCompCategory(parsed.engine_settings.comp_reason_chips, parsed.engine_settings.comp_reason_chip_kinds, 'Birthday')).toBe('other');
    expect(BranchConfigSnapshotSchemaV4.safeParse({ ...snapshot, engine_settings: { ...snapshot.engine_settings, comp_reason_chip_kinds: [1] } }).success).toBe(false);
  });

  it('[08c #38, C11a] meal_people: { meal_person_id, name, active } elements, unknown element fields kept (passthrough)', () => {
    const people = [
      { meal_person_id: 'MP1', name: 'Abbu', active: true },
      { meal_person_id: 'MP2', name: 'Chacha', active: false, since: 1 },
    ];
    const parsed = BranchConfigSnapshotSchemaV4.parse({ ...aBranchConfig(), meal_people: people });
    expect(parsed.meal_people).toEqual(people);
    expect(BranchConfigSnapshotSchemaV4.safeParse({ ...aBranchConfig(), meal_people: [{ meal_person_id: 'MP1', name: 'Abbu' }] }).success).toBe(false);
  });
});
