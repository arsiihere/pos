import { describe, expect, it } from 'vitest';
import { currencyExponent } from './currency.js';
import { typePrice, typePricer } from './type-price.js';

const RS = 2; // PKR
const rs = (n: number) => Math.round(n * 100);

// A small seeded generator: the same numbers on every run.
function seeded(seed: number): (max: number) => number {
  let s = seed >>> 0;
  return (max) => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((s / 4_294_967_296) * (max + 1));
  };
}

describe('typePrice [20 P-3 to P-6, P-8]', () => {
  // 20 §3: delivery +10 %, category Drinks 0 %, deal "Family" fixed 2,500.
  it.each([
    ['Karahi, by the type', { menu_minor: rs(1200), type_bp: 1000 }, rs(1320)],
    ['Cola, its category says 0 %', { menu_minor: rs(150), category_bp: 0, type_bp: 1000 }, rs(150)],
    ['Naan, 38.5 goes up', { menu_minor: rs(35), type_bp: 1000 }, rs(39)],
    ['Roti, 15.4 goes down', { menu_minor: rs(14), type_bp: 1000 }, rs(15)],
    ['Extra cheese, by the type', { menu_minor: rs(50), type_bp: 1000 }, rs(55)],
    ['Deal Family, fixed', { menu_minor: rs(2400), fixed_minor: rs(2500), type_bp: 1000 }, rs(2500)],
    ['Fish per kg, 2,579.5 goes up', { menu_minor: rs(2345), type_bp: 1000 }, rs(2580)],
    ['Tikka, its category 15 % and not 25 %', { menu_minor: rs(400), category_bp: 1500, type_bp: 1000 }, rs(460)],
    ['Karahi after 8 PM', { menu_minor: rs(1300), type_bp: 1000 }, rs(1430)],
    ['a fixed price does not move with the menu price', { menu_minor: rs(1300), fixed_minor: rs(1350), type_bp: 1000 }, rs(1350)],
    ['a fixed price keeps its paisa', { menu_minor: rs(100), fixed_minor: 9_950, category_bp: 2000 }, 9_950],
    ['a fixed price of 0 is a price', { menu_minor: rs(100), fixed_minor: 0, type_bp: 1000 }, 0],
    ['nothing set', { menu_minor: 12_345 }, 12_345],
    ['0 % keeps the paisa of the menu price', { menu_minor: 12_345, type_bp: 0 }, 12_345],
    ['a category of 0 % keeps them too', { menu_minor: 12_345, category_bp: 0, type_bp: 1000 }, 12_345],
    ['free stays free', { menu_minor: 0, type_bp: 20_000 }, 0],
    ['below one rupee stays', { menu_minor: 60, type_bp: 10_000 }, 60],
    ['never below one rupee', { menu_minor: rs(3), type_bp: -9000 }, rs(1)],
    ['one decimal of a percent', { menu_minor: rs(1000), type_bp: 1250 }, rs(1125)],
    ['a discount by type, 50 paisa go up', { menu_minor: rs(15), type_bp: -1000 }, rs(14)],
  ])('%s', (_name, input, expected) => {
    expect(typePrice({ ...input, exponent: RS })).toBe(expected);
  });

  it('rounds once, then multiplies: 5 roti are 75, not 77', () => {
    expect(5 * typePrice({ menu_minor: rs(14), type_bp: 1000, exponent: RS })).toBe(rs(75));
  });

  it("the currency's own unit: no decimals, three, four", () => {
    expect(typePrice({ menu_minor: 1234, type_bp: 1000, exponent: currencyExponent('JPY') })).toBe(1357); // 1357.4
    expect(typePrice({ menu_minor: 12_345, type_bp: 1000, exponent: currencyExponent('KWD') })).toBe(14_000); // 13.5795
    expect(typePrice({ menu_minor: 900, type_bp: 1000, exponent: currencyExponent('KWD') })).toBe(900); // below one dinar
    expect(typePrice({ menu_minor: 52_000, type_bp: 500, exponent: currencyExponent('CLF') })).toBe(50_000); // 5.46
  });

  it('whole units, never below one unit for a paid thing, 0 % is identity, monotone in the menu price', () => {
    const next = seeded(20);
    for (let n = 0; n < 20_000; n += 1) {
      const exponent = ([0, 2, 3] as const)[next(2)]!;
      const unit = 10 ** exponent;
      const menu = next(next(1) === 0 ? 5_000 * unit : 300);
      const bp = (next(2_900) - 900) * 10; // -90 % to +200 %, one decimal
      const price = typePrice({ menu_minor: menu, type_bp: bp, exponent });
      const seen = `menu ${menu}, bp ${bp}, exponent ${exponent}`;
      expect(Number.isSafeInteger(price), seen).toBe(true);
      expect(typePrice({ menu_minor: menu, type_bp: 0, exponent }), seen).toBe(menu);
      expect(typePrice({ menu_minor: menu, category_bp: bp, type_bp: 5_000, exponent }), seen).toBe(price);
      if (menu < unit || bp === 0) expect(price, seen).toBe(menu);
      else {
        expect(price % unit, seen).toBe(0);
        expect(price, seen).toBeGreaterThanOrEqual(unit);
        // half up, within half a unit of the exact amount, unless the floor of one unit lifted it
        if (price > unit) expect(Math.abs(price - (menu * (10_000 + bp)) / 10_000), seen).toBeLessThanOrEqual(unit / 2);
      }
      expect(typePrice({ menu_minor: menu + 1 + next(50 * unit), type_bp: bp, exponent }), seen).toBeGreaterThanOrEqual(
        menu < unit ? Math.min(price, unit) : price,
      );
    }
  });

  it('the largest price and percentage stay exact; a broken input throws', () => {
    expect(typePrice({ menu_minor: 1_000_000_000, type_bp: 20_000, exponent: RS })).toBe(3_000_000_000);
    for (const bad of [
      { menu_minor: -1 },
      { menu_minor: 1.5 },
      { menu_minor: 100, type_bp: 10.5 },
      { menu_minor: 100, type_bp: -10_001 },
      { menu_minor: 100, fixed_minor: -1 },
    ]) {
      expect(() => typePrice({ ...bad, exponent: RS }), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("typePricer: one branch's set [20 §3, P-3, P-8, P-9]", () => {
  const p = typePricer(
    {
      percents: [
        { order_type: 'delivery', category_id: null, percent_bp: 1000 },
        { order_type: 'delivery', category_id: 'DRINKS', percent_bp: 0 },
        { order_type: 'delivery', category_id: 'BBQ', percent_bp: 1500 },
        { order_type: 'dine_in', category_id: 'BBQ', percent_bp: -1000 },
      ],
      fixed: [
        { order_type: 'delivery', kind: 'deal', ref_id: 'FAMILY', price_minor: rs(2500) },
        { order_type: 'delivery', kind: 'option', ref_id: 'OWN', price_minor: 4_250 },
        { order_type: 'delivery', kind: 'item', ref_id: 'NAAN-FIXED', price_minor: rs(50) },
      ],
    },
    RS,
  );
  const naan = { item_id: 'NAAN', category_id: 'TANDOOR', menu_minor: rs(35) };
  const cola = { item_id: 'COLA', category_id: 'DRINKS', menu_minor: rs(150) };

  it('items: fixed, category, type, menu; each type for itself', () => {
    expect(p.item('delivery', naan)).toEqual({ price_minor: rs(39), by: 'type', percent_bp: 1000 });
    expect(p.item('delivery', cola)).toEqual({ price_minor: rs(150), by: 'category', percent_bp: 0 });
    expect(p.item('delivery', { item_id: 'TIKKA', category_id: 'BBQ', menu_minor: rs(400) })).toEqual({ price_minor: rs(460), by: 'category', percent_bp: 1500 });
    expect(p.item('dine_in', { item_id: 'TIKKA', category_id: 'BBQ', menu_minor: rs(400) }).price_minor).toBe(rs(360));
    expect(p.item('takeaway', naan)).toEqual({ price_minor: rs(35), by: 'menu', percent_bp: 0 });
  });

  it("extras: the type's percentage, never a category's; without a price of its own it follows its item", () => {
    const cheese = { option_id: 'CHEESE', menu_minor: rs(50) };
    expect(p.option('delivery', cheese, null)).toEqual({ price_minor: rs(55), by: 'type', percent_bp: 1000 });
    expect(p.option('delivery', { option_id: 'X-NAAN', menu_minor: rs(35) }, naan).price_minor).toBe(rs(39));
    expect(p.option('delivery', { option_id: 'X-COLA', menu_minor: rs(150) }, cola)).toEqual({ price_minor: rs(150), by: 'category', percent_bp: 0 });
    expect(p.option('delivery', { option_id: 'X', menu_minor: rs(35) }, { ...naan, item_id: 'NAAN-FIXED' }).price_minor).toBe(rs(50));
    expect(p.option('delivery', { option_id: 'OWN', menu_minor: rs(35) }, naan)).toEqual({ price_minor: 4_250, by: 'fixed', percent_bp: 0 });
    expect(p.option('delivery', { option_id: 'NO-ONION', menu_minor: 0 }, null).price_minor).toBe(0);
  });

  it("deals: as an item; the surcharge takes the deal's percentage, and stays with a fixed deal price", () => {
    const family = { deal_id: 'FAMILY', category_id: 'DEALS', menu_minor: rs(2400) };
    expect(p.deal('delivery', family)).toEqual({ price_minor: rs(2500), by: 'fixed', percent_bp: 0 });
    expect(p.surcharge('delivery', family, rs(100))).toBe(rs(100));
    expect(p.surcharge('delivery', { ...family, deal_id: 'OTHER' }, rs(100))).toBe(rs(110));
    expect(p.surcharge('delivery', { ...family, deal_id: 'GRILL', category_id: 'BBQ' }, rs(100))).toBe(rs(115));
    expect(p.surcharge('delivery', { ...family, deal_id: 'DRINKS', category_id: 'DRINKS' }, rs(100))).toBe(rs(100));
    expect(p.surcharge('delivery', { ...family, deal_id: 'OTHER' }, 0)).toBe(0);
  });
});
