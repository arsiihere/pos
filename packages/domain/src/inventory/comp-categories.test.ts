import { describe, expect, it } from 'vitest';
import * as root from '../index';
import { COMP_CATEGORIES, CONSUMER_KINDS, MEAL_CATEGORIES, resolveCompCategory } from './comp-categories';

// 08 v1.4 Part C §10.1 test 4 (C9) and §4.4 shapes.
const CHIPS = ['Late', 'Wrong item', 'Quality', 'Guest', 'Staff khana'];
const KINDS = ['guest_comp', 'remake_quality', 'remake_quality', 'guest_comp', 'staff_meal'];

describe('[08c §4.4, C9] comp categories (packages/domain/src/inventory/comp-categories.ts)', () => {
  it('[08c §4.4] the five categories, the meal categories and the consumer kinds, on the package root', () => {
    expect(COMP_CATEGORIES).toEqual(['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other']);
    expect(MEAL_CATEGORIES).toEqual(['staff_meal', 'owner_meal']);
    expect(CONSUMER_KINDS).toEqual(['staff', 'meal_person']);
    for (const name of ['COMP_CATEGORIES', 'MEAL_CATEGORIES', 'CONSUMER_KINDS', 'resolveCompCategory']) {
      expect((root as Record<string, unknown>)[name]).toBeDefined();
    }
  });

  it('[08c #4] C9 resolution: trim(lower()) match; the first of two duplicate labels wins; the other chip; renamed chip; absent kinds', () => {
    expect(resolveCompCategory(CHIPS, KINDS, 'Late')).toBe('guest_comp');
    expect(resolveCompCategory(CHIPS, KINDS, '  staff KHANA ')).toBe('staff_meal');
    expect(resolveCompCategory(['  Quality', 'quality'], ['remake_quality', 'owner_meal'], 'QUALITY')).toBe('remake_quality'); // first wins
    expect(resolveCompCategory(['Other', 'Late'], ['staff_meal', 'guest_comp'], 'other')).toBe('other'); // the fixed "Other" chip
    expect(resolveCompCategory(CHIPS, KINDS, 'Lateness')).toBe('other'); // renamed since: no match
    expect(resolveCompCategory(CHIPS, undefined, 'Late')).toBe('other'); // absent comp_reason_chip_kinds
    expect(resolveCompCategory(CHIPS, ['guest_comp'], 'Guest')).toBe('other'); // index past the kinds
  });

  it('[08c #38] an unknown category value from a newer cloud reads as other (m-1)', () => {
    expect(resolveCompCategory(['Late'], ['birthday_treat'], 'Late')).toBe('other');
    expect(resolveCompCategory(['Late'], [42 as unknown as string], 'Late')).toBe('other');
  });
});
