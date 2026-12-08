import { describe, expect, it } from 'vitest';
import { BRANCH_ENGINE_SETTING_KEYS, BranchEngineSettings, BranchSettingsPatchBody, CreateMealPersonBody, MealPeopleListResponse, MealPersonResponse, PatchMealPersonBody } from '../index';

// 08 v1.4 Part C §6.8 (C11a) wires and 01b row B-1 (C9) on BranchEngineSettings (schemas only; the routes are w1 / w2).
describe('[08c §6.8] Meal people wires', () => {
  it('[08c §6.8] POST body: name 1–60 after trim; phone ^\\+?[0-9]{7,19}$ after removing spaces and dashes', () => {
    expect(CreateMealPersonBody.parse({ name: '  Abbu ', phone: '+92 300-123 4567' })).toEqual({ name: 'Abbu', phone: '+923001234567' });
    const pathOf = (body: unknown) => {
      const r = CreateMealPersonBody.safeParse(body);
      return r.success ? null : r.error.issues.map((i) => i.path.join('.'));
    };
    expect(pathOf({ name: '   ', phone: '03001234567' })).toEqual(['name']);
    expect(pathOf({ name: 'x'.repeat(61), phone: '03001234567' })).toEqual(['name']);
    expect(pathOf({ name: 'x'.repeat(60), phone: '03001234567' })).toBeNull();
    expect(pathOf({ name: 'Abbu', phone: '123456' })).toEqual(['phone']); // 6 digits
    expect(pathOf({ name: 'Abbu', phone: '1'.repeat(20) })).toEqual(['phone']);
    expect(pathOf({ name: 'Abbu', phone: '0300 12a4567' })).toEqual(['phone']);
    expect(pathOf({ name: 'Abbu', phone: '92+3001234567' })).toEqual(['phone']);
    expect(pathOf({ name: 'Abbu', phone: '0300\t1234567' })).toEqual(['phone']); // review: only spaces and dashes are stripped
    expect(pathOf({ name: 'Abbu', phone: '0300\n1234567' })).toEqual(['phone']);
  });

  it('[08c §6.8] PATCH body: at least one of name / phone / archived; each validated as POST', () => {
    expect(PatchMealPersonBody.parse({ archived: true })).toEqual({ archived: true });
    expect(PatchMealPersonBody.parse({ name: ' Ammi ' })).toEqual({ name: 'Ammi' });
    expect(PatchMealPersonBody.safeParse({}).success).toBe(false);
    expect(PatchMealPersonBody.safeParse({ phone: '12' }).success).toBe(false);
  });

  it('[08c §6.8] GET / POST / PATCH responses: { meal_person_id, name, phone, archived }', () => {
    const person = { meal_person_id: 'MP1', name: 'Abbu', phone: '+923001234567', archived: false };
    expect(MealPeopleListResponse.parse({ data: { meal_people: [person] } }).data.meal_people).toEqual([person]);
    expect(MealPersonResponse.parse({ data: { meal_person: person } }).data.meal_person).toEqual(person);
    expect(MealPersonResponse.safeParse({ data: { meal_person: { ...person, archived: undefined } } }).success).toBe(false);
  });
});

describe('[08c B-1] BranchEngineSettings.comp_reason_chip_kinds', () => {
  it('[08c B-1] an array of COMP_CATEGORIES, required on the branch wire, optional in the PATCH body; a generic PATCH column (AD-20)', () => {
    expect(BranchEngineSettings.shape.comp_reason_chip_kinds.safeParse(['guest_comp', 'other']).success).toBe(true);
    // [08c B-1] the wire matches B-1: z.array(z.enum(COMP_CATEGORIES)), no longer .optional() (the PATCH body is .partial())
    expect(BranchEngineSettings.shape.comp_reason_chip_kinds.safeParse(undefined).success).toBe(false);
    expect(BranchSettingsPatchBody.safeParse({ expected_version: 'v1', comp_reason_chips: ['Late'] }).success).toBe(true);
    expect(BranchEngineSettings.shape.comp_reason_chip_kinds.safeParse(['birthday']).success).toBe(false);
    expect(BranchSettingsPatchBody.safeParse({ expected_version: 'v1', comp_reason_chip_kinds: ['staff_meal'] }).success).toBe(true);
    expect(BranchSettingsPatchBody.safeParse({ expected_version: 'v1', comp_reason_chip_kinds: ['nope'] }).success).toBe(false);
    expect(BRANCH_ENGINE_SETTING_KEYS).toContain('comp_reason_chip_kinds'); // 08c B-1 (AD-20): a real member of the settings PATCH
    expect(BRANCH_ENGINE_SETTING_KEYS).toContain('comp_reason_chips');
  });
});
