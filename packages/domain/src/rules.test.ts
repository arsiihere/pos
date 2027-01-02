/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { branchRules, lateRuleOf, LATE_RULE_DEFAULTS, readRules, resolveRule, ruleHasLevel, RULES, ruleValueOk, sameRuleValue, type RuleRow } from './rules.js';

const KEY = 'late.alert_min' as const;
const DISH = { item_id: 'karahi', category_id: 'mains' };
const ITEMS = [{ item_id: 'karahi', category_id: 'mains' }, { item_id: 'daal', category_id: 'mains' }, { item_id: 'coke', category_id: 'drinks' }];
const row = (value: unknown, o: Partial<RuleRow> = {}): RuleRow => ({ key: KEY, branch_id: null, category_id: null, item_id: null, value, ...o });

// 23 E-2: nearest first, each with a value of its own
const STEPS: RuleRow[] = [
  row(10, { item_id: 'karahi', branch_id: 'B1' }),
  row(11, { item_id: 'karahi' }),
  row(12, { category_id: 'mains', branch_id: 'B1' }),
  row(13, { category_id: 'mains' }),
  row(14, { branch_id: 'B1' }),
  row(15),
];

describe('[23 E-1, E-2] the nearest value wins', () => {
  it('every mix of the six steps and the default: the nearest one that is set', () => {
    for (let mask = 0; mask < 2 ** STEPS.length; mask++) {
      const rows = STEPS.filter((_, i) => (mask & (1 << i)) !== 0);
      const want = rows.length === 0 ? RULES[KEY].default : rows[0]!.value;
      expect(resolveRule(branchRules(rows, 'B1', ITEMS), KEY, DISH), `mask ${mask}`).toBe(want);
    }
  });

  it('another branch, category or dish gets nothing of it', () => {
    const rules = branchRules(STEPS, 'B2', ITEMS);
    expect(resolveRule(rules, KEY, DISH)).toBe(11);
    expect(resolveRule(rules, KEY, { item_id: 'daal', category_id: 'mains' })).toBe(13);
    expect(resolveRule(rules, KEY, { item_id: 'coke', category_id: 'drinks' })).toBe(15);
    expect(resolveRule(rules, 'late.orange_min', DISH)).toBe(2);
  });

  it('a dish the snapshot no longer holds: its own value if sent, else the base', () => {
    const rules = branchRules([row(20, { item_id: 'karahi' }), row(30, { category_id: 'mains' }), row(40)], 'B1', ITEMS);
    expect(resolveRule(rules, KEY, { item_id: 'karahi', category_id: null })).toBe(20);
    expect(resolveRule(rules, KEY, { item_id: 'gone', category_id: null })).toBe(40);
  });
});

describe('[23 E-5, §3] what the snapshot carries', () => {
  it('nothing set, or only the default: absent', () => {
    expect(branchRules([], 'B1', ITEMS)).toBeUndefined();
    expect(branchRules([row(RULES[KEY].default), row(3, { item_id: 'karahi' })], 'B1', ITEMS)).toBeUndefined();
  });
  it('an own value equal to the default under a category with another one is sent; one that says the same is not', () => {
    expect(branchRules([row(9, { category_id: 'mains' }), row(3, { item_id: 'karahi' }), row(9, { item_id: 'daal' })], 'B1', ITEMS)).toEqual({ [KEY]: { categories: { mains: 9 }, items: { karahi: 3 } } });
  });
  it('an archived category or a dish not sold here is left out', () => {
    expect(branchRules([row(9, { category_id: 'old' }), row(8, { item_id: 'gone' })], 'B1', ITEMS)).toBeUndefined();
  });
  it('a category equal to the base is left out', () => {
    expect(branchRules([row(9), row(9, { category_id: 'mains' })], 'B1', ITEMS)).toEqual({ [KEY]: { base: 9 } });
  });
});

describe('[23 E-7] a value nobody understands counts as not set', () => {
  it('key by key, value by value; each is named once', () => {
    const bad: string[] = [];
    const rules = readRules(
      { 'late.orange_pct': { base: 'x', items: { karahi: 140, daal: 9999 } }, 'late.alert_pct': { base: 'off' }, 'late.alert_min': 7, 'later.key': { base: 1 }, 'late.stands_min': { categories: { mains: 1.5, drinks: 2 } } },
      (what) => bad.push(what),
    );
    expect(rules).toEqual({ 'late.orange_pct': { items: { karahi: 140 } }, 'late.alert_pct': { base: 'off' }, 'late.stands_min': { categories: { drinks: 2 } } });
    expect(bad).toEqual(['late.orange_pct base', 'late.orange_pct items daal', 'late.alert_min', 'later.key', 'late.stands_min categories mains']);
  });
  it('no object at all: nothing set', () => {
    for (const raw of [undefined, null, 7, 'x', []]) expect(readRules(raw, () => {})).toBeUndefined();
    const proto = readRules(JSON.parse('{"__proto__":{"base":1},"constructor":{"base":1}}'), () => {});
    expect(proto).toBeUndefined();
    expect(resolveRule({ [KEY]: { items: {} } }, KEY, { item_id: 'constructor', category_id: 'toString' })).toBe(3);
  });
});

describe('[23 §5] the six late times', () => {
  it('the defaults are the numbers of 03b KR4-3, KR4-4, KR4-10; the ranges hold at their ends', () => {
    expect(LATE_RULE_DEFAULTS).toEqual({ orange_pct: 125, orange_min: 2, alert_pct: 150, alert_min: 3, press_start_min: 2, stands_min: 5 });
    const ends: Array<[keyof typeof RULES, number, number, boolean]> = [
      ['late.orange_pct', 110, 400, false],
      ['late.orange_min', 0, 60, false],
      ['late.alert_pct', 110, 500, true],
      ['late.alert_min', 0, 120, false],
      ['late.press_start_min', 1, 60, true],
      ['late.stands_min', 1, 240, true],
    ];
    expect(ends.map((e) => e[0]).sort()).toEqual(Object.keys(RULES).filter((k) => k.startsWith('late.')).sort());
    for (const [key, min, max, off] of ends) {
      expect([min, max, min - 1, max + 1, min + 0.5, 'off', null, String(min)].map((v) => ruleValueOk(key, v)), key).toEqual([true, true, false, false, false, off, false, false]);
    }
  });
  it('a dish\'s six values, each from its own nearest step', () => {
    const rules = { 'late.orange_pct': { base: 140 }, 'late.alert_pct': { categories: { mains: 'off' as const } }, 'late.stands_min': { items: { karahi: 9 } } };
    expect(lateRuleOf(rules, DISH)).toEqual({ orange_pct: 140, orange_min: 2, alert_pct: 'off', alert_min: 3, press_start_min: 2, stands_min: 9 });
    expect(lateRuleOf(undefined, DISH)).toBe(LATE_RULE_DEFAULTS);
  });
});

const SOURCES = (): Array<{ file: string; text: string }> => {
  const root = join(import.meta.dirname, '../../..');
  return ['packages', 'apps'].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\/src\/.*\.tsx?$/.test(`/${f}`) && !/node_modules|\/dist\/|\.test\./.test(f) && !f.endsWith('domain/src/rules.ts'))
      .map((f) => ({ file: f, text: readFileSync(join(root, dir, f), 'utf8') })),
  );
};

it('[23 §3] resolveRule is the only reader: nobody else takes a value out of `order_rules`', () => {
  const found = SOURCES().filter((s) => /order_rules\??\.?\[|\.(categories|items)\??\.?\[['"`]late\./.test(s.text)).map((s) => s.file);
  expect(found).toEqual([]);
});

it('[23 E-11] no late limit stands anywhere but in rules.ts; the old percent is read on the hub in one place only', () => {
  const all = SOURCES();
  expect(all.filter((s) => /\b(DISH_LATE|STANDS_ORANGE_MIN|NOT_STARTED_AFTER_MS|DISH_LATE_PCT_DEFAULT)\b/.test(s.text)).map((s) => s.file)).toEqual([]);
  expect(all.filter((s) => /^(hub|client)\//.test(s.file) && !/features\/owner\/|\/i18n\//.test(s.file) && s.text.includes('dish_late_pct')).map((s) => s.file)).toEqual(['hub/src/sync/order-rules.ts']);
});

// 24 v0.3 T-8: the first settings that are no number, and that only a restaurant and a branch have
describe('[24 T-8] settings with words and with roles', () => {
  const at = (key: string, value: unknown, o: Partial<RuleRow> = {}): RuleRow => ({ key, branch_id: null, category_id: null, item_id: null, value, ...o });
  it('the defaults: everybody who can hand over, no OK, also on paid bills', () => {
    expect([resolveRule(undefined, 'handover.back_who'), resolveRule(undefined, 'handover.back_ok'), resolveRule(undefined, 'handover.back_paid')]).toEqual(['all', 'no', 'yes']);
  });
  it('what each takes', () => {
    for (const v of ['yes', 'no']) expect([ruleValueOk('handover.back_ok', v), ruleValueOk('handover.back_paid', v)], v).toEqual([true, true]);
    for (const v of ['off', 'maybe', 1, true, null, ['yes']]) expect(ruleValueOk('handover.back_ok', v), String(v)).toBe(false);
    for (const v of ['all', ['r1'], ['r1', 'r2']]) expect(ruleValueOk('handover.back_who', v), String(v)).toBe(true);
    for (const v of [[], ['r1', 'r1'], [''], [1], 'off', 'r1', 5, null]) expect(ruleValueOk('handover.back_who', v), JSON.stringify(v)).toBe(false);
    expect([ruleValueOk('late.alert_min', ['r1']), ruleValueOk('late.alert_min', 'yes')]).toEqual([false, false]);
  });
  it('the branch wins, also back to "everybody"; the same roles in another order are the same', () => {
    const rows = [at('handover.back_who', ['r2', 'r1']), at('handover.back_who', 'all', { branch_id: 'B1' }), at('handover.back_ok', 'yes', { branch_id: 'B2' })];
    expect(branchRules(rows, 'B1', ITEMS)).toBeUndefined();
    expect(branchRules(rows, 'B2', ITEMS)).toEqual({ 'handover.back_who': { base: ['r2', 'r1'] }, 'handover.back_ok': { base: 'yes' } });
    expect([sameRuleValue(['r2', 'r1'], ['r1', 'r2']), sameRuleValue(['r1'], ['r1', 'r2']), sameRuleValue(null, null), sameRuleValue('all', ['all']), sameRuleValue(5, 5), sameRuleValue(5, '5')]).toEqual([true, false, true, false, true, false]);
  });
  it('a category or a dish never counts for them, neither when sent out nor when read', () => {
    expect([ruleHasLevel('handover.back_ok', 'branch'), ruleHasLevel('handover.back_ok', 'category'), ruleHasLevel('handover.back_who', 'item'), ruleHasLevel('late.alert_min', 'item')]).toEqual([true, false, false, true]);
    expect(branchRules([at('handover.back_ok', 'yes', { category_id: 'mains' }), at('handover.back_ok', 'yes', { item_id: 'karahi' })], 'B1', ITEMS)).toBeUndefined();
    const bad: string[] = [];
    const rules = readRules({ 'handover.back_ok': { base: 'yes', items: { karahi: 'no' } }, 'handover.back_who': { base: [] }, 'handover.back_paid': { base: 'no' } }, (w) => bad.push(w));
    expect(rules).toEqual({ 'handover.back_ok': { base: 'yes' }, 'handover.back_paid': { base: 'no' } });
    expect(bad).toEqual(['handover.back_ok items', 'handover.back_who base']);
  });
});
