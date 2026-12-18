import { describe, expect, it } from 'vitest';
import { compsByCategory, coverageText, moneyText, returnReasonLabel, uncoveredText, unreliableText } from './format';
import type { FoodCostCompRow } from './types';

// 08 v1.4 Part C §6.6 client bullets, C17, C18: the Food cost page's pure texts (review fixes on u3-r).

describe('food cost texts (08 C§6.6, C18)', () => {
  it('[08c #35] coverage is floored to tenths: 9 499 bp under the < 95 % Unreliable mark reads 94.9 %, never 95 %', () => {
    expect(unreliableText(9_499)).toBe('Unreliable — recipes cover 94.9 % of sales');
    expect(coverageText(9_499)).toBe('94.9 %');
    expect(coverageText(9_495)).toBe('94.9 %');
    expect(unreliableText(8_200)).toBe('Unreliable — recipes cover 82 % of sales');
    expect(coverageText(10_000)).toBe('100 %');
  });

  it('[08c #35] money from a decimal string is exact (BigInt), whole rupees half away from zero', () => {
    expect(moneyText('150000')).toBe('Rs 1,500');
    expect(moneyText('900719925474099250')).toBe('Rs 9,007,199,254,740,993'); // past 2^53: no float
    expect(moneyText('-28650')).toBe('−Rs 287');
    expect(moneyText('49')).toBe('Rs 0');
    expect(moneyText(null)).toBe('—');
    expect(moneyText('x')).toBe('—');
  });

  it('[08c #35] comps groups: every category with rows OR a comp cost (remake_quality / other carry cost without a comps[] row, AD-39)', () => {
    const row: FoodCostCompRow = { order_item_id: 'L1', name: 'Daal', units: 1, comp_category: 'staff_meal', reason_code: 'Staff', consumed_by_name: null, consumed_by_kind: null, cost_minor: 100 };
    const groups = compsByCategory([row], { staff_meal: 100, owner_meal: 0, guest_comp: 0, remake_quality: 450, other: 0 });
    expect(groups.map((g) => [g.category, g.rows.length])).toEqual([
      ['staff_meal', 1],
      ['remake_quality', 0],
    ]);
    expect(compsByCategory([], { staff_meal: 0, owner_meal: 0, guest_comp: 0, remake_quality: 0, other: 0 })).toEqual([]);
  });

  it('[08c #35] returned reasons use the billing return labels, a code without one shows as it is', () => {
    expect(returnReasonLabel('cold')).toBe('Cold / not fresh');
    expect(returnReasonLabel('wrong_item')).toBe('Wrong item served');
    expect(returnReasonLabel('Too salty')).toBe('Too salty');
  });

  it('[08c #35] "Why not covered": recipe_not_in_config (AD-44) has its own label', () => {
    expect(uncoveredText({ name: 'Naan', reason: 'recipe_not_in_config', revenue_minor: 30_000 })).toBe(
      'Naan — recipe changed or missing in the current config, usage not counted — Rs 300',
    );
  });
});
