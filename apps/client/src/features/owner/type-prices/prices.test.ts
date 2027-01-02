import type { TypePricesData } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { cellOf, changesOf, copyOnto, draftOf, onlyHere, farOff, parsePercent, percentText, pricerOf, replacedBy, sameSet, sectionsOf, setOf, surchargeOf, type Draft } from './prices';
import { aMenu } from './test-data';

// 20 §2, §3: what the owner's page works out; the numbers are the spec's examples.

const price = (data: TypePricesData, draft: Draft, type: 'delivery' | 'parking', name: string) => {
  const row = sectionsOf(data).flatMap((s) => s.rows).find((r) => r.thing.name === name)!;
  return cellOf(pricerOf(data, draft), type, row).price_minor / 100;
};

describe('[20 §3] the examples', () => {
  const data = aMenu({ percents: [{ order_type: 'delivery', category_id: null, percent_bp: 1_000 }, { order_type: 'delivery', category_id: 'C_DRINKS', percent_bp: 0 }], fixed: [{ order_type: 'delivery', kind: 'deal', ref_id: 'D_FAMILY', price_minor: 250_000 }] });
  it.each([['Karahi', 1_320], ['Cola', 150], ['Naan', 39], ['Roti', 15], ['Extra cheese', 55], ['Extra naan', 39], ['Extra cola', 150], ['Family', 2_500], ['Fish', 2_580]])('%s on delivery is %d', (name, rupees) => {
    expect(price(data, draftOf(data), 'delivery', name)).toBe(rupees);
  });
  it('a surcharge: nothing with a fixed deal price, the percentage of the deal without', () => {
    const family = sectionsOf(data).flatMap((s) => s.rows).find((r) => r.thing.kind === 'deal')!;
    expect(family.surcharges.map((s) => s.name)).toEqual(['Mutton']);
    const of = (draft: Draft) => surchargeOf(pricerOf(data, draft), 'delivery', family, family.surcharges[0]!);
    expect(of(draftOf(data))).toBe(10_000);
    expect(of({ ...draftOf(data), fixed: {} })).toBe(11_000);
  });
  it('the sections follow the menu; the extras stand at the end', () => {
    expect(sectionsOf(data).map((s) => s.category?.name ?? 'Extras')).toEqual(['Karahi', 'Drinks', 'Tandoor', 'Extras']);
  });
});

describe('[20 P-5] a percentage as typed', () => {
  it.each([['10', 1_000], ['+10 %', 1_000], ['−5.5', -550], ['-5,5%', -550], ['0', 0], ['200', 20_000], ['-90', -9_000], ['', undefined], ['201', null], ['-91', null], ['10.55', null], ['ten', null], ['1e1', null]])('%s → %s', (text, bp) => {
    expect(parsePercent(text)).toBe(bp);
  });
  it('reads back what it writes', () => {
    for (const bp of [1_000, -550, 0, 20_000, -9_000, 10]) expect(parsePercent(percentText(bp))).toBe(bp);
  });
});

describe('the set to save', () => {
  it("a whole type's 0 is none, a category's 0 is kept; what sleeps is not sent", () => {
    const data = aMenu({ percents: [{ order_type: 'parking', category_id: 'C_GONE', percent_bp: 700 }], fixed: [{ order_type: 'parking', kind: 'item', ref_id: 'I_GONE', price_minor: 100 }], sleeping: [{ kind: 'category', ref_id: 'C_GONE' }, { kind: 'item', ref_id: 'I_GONE' }] });
    const draft = draftOf(data);
    expect(setOf(draft)).toEqual({ percents: [], fixed: [] });
    expect(setOf({ ...draft, percents: { 'delivery|': '0 %', 'delivery|C_DRINKS': '0' } })).toEqual({ percents: [{ order_type: 'delivery', category_id: 'C_DRINKS', percent_bp: 0 }], fixed: [] });
    expect(sameSet({ percents: { 'delivery|': '10' }, fixed: {} }, { percents: { 'delivery|': '+10 %', 'parking|': '' }, fixed: {} })).toBe(true);
  });
});

describe('[20 P-19] more than half away', () => {
  it.each([[1_000, 500, null], [1_000, 499, -50], [1_000, 380, -62], [1_000, 1_500, null], [1_000, 3_000, 200], [0, 500, null]])('menu %d, price %d → %s', (menu, now, percent) => {
    expect(farOff(menu, now)).toBe(percent);
  });
});

describe('the summary', () => {
  it('every price that changes, the biggest first, surcharges too', () => {
    const data = aMenu();
    const all = changesOf(data, draftOf(data), { percents: { 'delivery|': '10' }, fixed: {} });
    expect(all.map((c) => [c.name, c.was_minor / 100, c.now_minor / 100]).slice(0, 3)).toEqual([['Family', 2_400, 2_640], ['Fish', 2_345, 2_580], ['Mutton', 1_800, 1_980]]);
    expect(all.find((c) => c.name === 'Family + Mutton')).toMatchObject({ was_minor: 10_000, now_minor: 11_000 });
    expect(all.every((c) => c.type === 'delivery')).toBe(true);
  });
});

describe('[20 P-2] copy to another branch', () => {
  it("worked out on that branch's menu; what only it has stays; what it does not sell is left out; its own prices that go are named", () => {
    const here = aMenu({ karahi: 125_000, percents: [{ order_type: 'parking', category_id: null, percent_bp: 500 }], fixed: [{ order_type: 'delivery', kind: 'item', ref_id: 'I_KARAHI', price_minor: 140_000 }, { order_type: 'delivery', kind: 'item', ref_id: 'I_ROTI', price_minor: 2_000 }] });
    const from: Draft = { percents: { 'delivery|': '+10 %', 'delivery|C_ELSEWHERE': '+50 %' }, fixed: { 'delivery|item|I_KARAHI': 137_500, 'delivery|item|I_ELSEWHERE': 100 } };
    const next = copyOnto(here, draftOf(here), from);
    expect(setOf(next)).toEqual({
      percents: [{ order_type: 'delivery', category_id: null, percent_bp: 1_000 }, { order_type: 'parking', category_id: null, percent_bp: 500 }],
      fixed: [{ order_type: 'delivery', kind: 'item', ref_id: 'I_KARAHI', price_minor: 137_500 }, { order_type: 'delivery', kind: 'item', ref_id: 'I_ROTI', price_minor: 2_000 }],
    });
    expect([...replacedBy(here, draftOf(here), next)]).toEqual([['delivery|item|I_KARAHI', 140_000]]);
  });

  it("a category's own 0 % is an answer of this branch: when it goes, its prices are named too", () => {
    const here = aMenu({ percents: [{ order_type: 'delivery', category_id: 'C_DRINKS', percent_bp: 0 }] });
    const next = copyOnto(here, draftOf(here), { percents: { 'delivery|C_DRINKS': '+15 %' }, fixed: {} });
    expect([...replacedBy(here, draftOf(here), next).entries()]).toEqual(expect.arrayContaining([['delivery|item|I_COLA', 15_000], ['delivery|option|O_COLA', 15_000]]));
  });
});

describe('[20 §4, §6] what is not sold here any more', () => {
  it('leaves the page, or no save would ever go', () => {
    const { things, categories, ...menu } = aMenu();
    const now = { ...menu, things: things.filter((x) => x.ref_id !== 'I_KARAHI'), categories: categories.filter((c) => c.category_id !== 'C_DRINKS') };
    const draft: Draft = { percents: { 'delivery|': '+10 %', 'delivery|C_DRINKS': '0 %', 'parking|C_TANDOOR': '+5 %' }, fixed: { 'delivery|item|I_KARAHI': 1, 'delivery|item|I_NAAN': 2 } };
    expect(onlyHere(now, draft)).toEqual({ percents: { 'delivery|': '+10 %', 'parking|C_TANDOOR': '+5 %' }, fixed: { 'delivery|item|I_NAAN': 2 } });
  });
});
