// 23 v0.2 (owner 2027-01-02): every business decision is a setting with a default. THE one place of the keys, their
// defaults, ranges and levels, and of the rule "the nearest one wins". The cloud and the hub read a setting through
// `resolveRule`, nobody else looks into `order_rules` (a source test). Each part adds its keys at the end of `RULES`.

/** the word for a limit that is switched off (null deletes a row, 23 §3) */
export const RULE_OFF = 'off';
export type RuleOff = typeof RULE_OFF;

export type RuleLevel = 'restaurant' | 'branch' | 'category' | 'item';

interface NumberRule<O extends boolean> {
  kind: 'number';
  default: number;
  min: number;
  max: number;
  /** may be switched off */
  off: O;
  levels: readonly RuleLevel[];
}
interface ChoiceRule<C extends string> {
  kind: 'choice';
  default: C;
  choices: readonly C[];
  levels: readonly RuleLevel[];
}
/** 'all' (everybody the command itself lets), or the role ids */
export type RuleRoles = 'all' | readonly string[];
interface RolesRule {
  kind: 'roles';
  default: RuleRoles;
  levels: readonly RuleLevel[];
}
export const RULE_ROLES_MAX = 50;
const ALL_LEVELS: readonly RuleLevel[] = ['restaurant', 'branch', 'category', 'item'];
const number = <O extends boolean>(def: number, min: number, max: number, off: O): NumberRule<O> => Object.freeze({ kind: 'number', default: def, min, max, off, levels: ALL_LEVELS });

const BRANCH_LEVELS: readonly RuleLevel[] = ['restaurant', 'branch'];
const yesNo = (def: 'yes' | 'no'): ChoiceRule<'yes' | 'no'> => Object.freeze({ kind: 'choice', default: def, choices: ['yes', 'no'] as const, levels: BRANCH_LEVELS });
const roles = (): RolesRule => Object.freeze({ kind: 'roles', default: 'all', levels: BRANCH_LEVELS });

export const RULES = Object.freeze({
  // 23 §5, late times (03b KR4-3, KR4-4, KR4-10)
  'late.orange_pct': number(125, 110, 400, false),
  'late.orange_min': number(2, 0, 60, false),
  'late.alert_pct': number(150, 110, 500, true),
  'late.alert_min': number(3, 0, 120, false),
  'late.press_start_min': number(2, 1, 60, true),
  'late.stands_min': number(5, 1, 240, true),
  // 24 T-8, taking back a dish given out by mistake
  'handover.back_who': roles(),
  'handover.back_ok': yesNo('no'),
  'handover.back_paid': yesNo('yes'),
});

export type RuleKey = keyof typeof RULES;
export type RuleValue<K extends RuleKey = RuleKey> = (typeof RULES)[K] extends infer R
  ? R extends { off: infer O }
    ? true extends O
      ? number | RuleOff
      : number
    : R extends ChoiceRule<infer C>
      ? C
      : R extends RolesRule
        ? RuleRoles
        : never
  : never;
/** the value of any setting */
export type AnyRuleValue = RuleValue;
export const RULE_KEYS = Object.keys(RULES) as RuleKey[];

/** One key as a branch gets it (23 §3, snapshot): worked out for the branch, only what differs. */
export interface BranchRule<V = AnyRuleValue> {
  base?: V;
  categories?: Record<string, V>;
  items?: Record<string, V>;
}
export type OrderRules = { [K in RuleKey]?: BranchRule<RuleValue<K>> };

export const isRuleKey = (key: string): key is RuleKey => Object.hasOwn(RULES, key);

export function ruleValueOk(key: RuleKey, value: unknown): value is AnyRuleValue {
  const r = RULES[key];
  if (r.kind === 'choice') return (r.choices as readonly unknown[]).includes(value);
  if (r.kind === 'roles') {
    if (value === 'all') return true;
    return Array.isArray(value) && value.length > 0 && value.length <= RULE_ROLES_MAX && value.every((id) => typeof id === 'string' && id !== '') && new Set(value).size === value.length;
  }
  return value === RULE_OFF ? r.off : typeof value === 'number' && Number.isInteger(value) && value >= r.min && value <= r.max;
}

/** 23 E-3: may this setting be set there? */
export const ruleHasLevel = (key: RuleKey, level: RuleLevel): boolean => RULES[key].levels.includes(level);

const plain = (v: unknown): string => JSON.stringify(Array.isArray(v) ? [...(v as unknown[])].sort() : v);
/** The same value? Roles are a set: their order says nothing. */
export const sameRuleValue = (a: unknown, b: unknown): boolean => plain(a) === plain(b);

export interface RuleSubject {
  item_id?: string | null | undefined;
  category_id?: string | null | undefined;
}

const own = <V>(map: Record<string, V> | undefined, id: string | null | undefined): V | undefined => (map !== undefined && id != null && Object.hasOwn(map, id) ? map[id] : undefined);

/** 23 E-1: the dish's own value → its category's → the branch's → the default. Taken whole, never mixed. */
export function resolveRule<K extends RuleKey>(rules: OrderRules | undefined, key: K, of: RuleSubject = {}): RuleValue<K> {
  const r = rules?.[key] as BranchRule<RuleValue<K>> | undefined;
  return own(r?.items, of.item_id) ?? own(r?.categories, of.category_id) ?? r?.base ?? (RULES[key].default as RuleValue<K>);
}

/** A row as the owner saved it: for all branches (`branch_id` null) or one; for a category, a dish, or everything. */
export interface RuleRow {
  key: string;
  branch_id: string | null;
  category_id: string | null;
  item_id: string | null;
  value: unknown;
}

/**
 * 23 E-2, E-5: the rows as one branch gets them: a branch's row goes before the same row for all branches. `items` = the
 * dishes this branch sells: a row of another dish or category waits. A value is left out when the dish gets the same one
 * without it. undefined = nothing differs from the defaults.
 */
export function branchRules(rows: readonly RuleRow[], branch_id: string, items: ReadonlyArray<{ item_id: string; category_id: string }>): OrderRules | undefined {
  const categoryOf = new Map(items.map((i) => [i.item_id, i.category_id]));
  const categories = new Set(categoryOf.values());
  const sorted = [...rows].filter((r) => r.branch_id === null || r.branch_id === branch_id).sort((a, b) => Number(a.branch_id !== null) - Number(b.branch_id !== null));
  const out: Record<string, BranchRule> = {};
  for (const key of RULE_KEYS) {
    let base: AnyRuleValue | undefined;
    const byCategory = new Map<string, AnyRuleValue>();
    const byItem = new Map<string, AnyRuleValue>();
    for (const r of sorted) {
      if (r.key !== key || !ruleValueOk(key, r.value)) continue;
      if ((r.item_id !== null && !ruleHasLevel(key, 'item')) || (r.category_id !== null && !ruleHasLevel(key, 'category'))) continue;
      if (r.item_id !== null) byItem.set(r.item_id, r.value);
      else if (r.category_id !== null) byCategory.set(r.category_id, r.value);
      else base = r.value;
    }
    const rule: BranchRule = {};
    const top = base ?? RULES[key].default;
    if (!sameRuleValue(top, RULES[key].default)) rule.base = top;
    const c = [...byCategory].filter(([id, v]) => categories.has(id) && !sameRuleValue(v, top)).sort(byId);
    const i = [...byItem].filter(([id, v]) => categoryOf.has(id) && !sameRuleValue(v, byCategory.get(categoryOf.get(id)!) ?? top)).sort(byId);
    if (c.length > 0) rule.categories = Object.fromEntries(c);
    if (i.length > 0) rule.items = Object.fromEntries(i);
    if (Object.keys(rule).length > 0) out[key] = rule;
  }
  return Object.keys(out).length === 0 ? undefined : (out as OrderRules);
}
const byId = (a: readonly [string, unknown], b: readonly [string, unknown]): number => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * 23 E-7: the snapshot's `order_rules`, key by key and value by value. What this version does not know or cannot read counts
 * as not set and is named to `onBad`; it never throws.
 */
export function readRules(raw: unknown, onBad: (what: string) => void): OrderRules | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObject(raw)) {
    onBad('order_rules');
    return undefined;
  }
  const out: Record<string, BranchRule> = {};
  for (const [key, r] of Object.entries(raw)) {
    if (!isRuleKey(key) || !isObject(r)) {
      onBad(key);
      continue;
    }
    const rule: BranchRule = {};
    if (r['base'] !== undefined) {
      if (ruleValueOk(key, r['base'])) rule.base = r['base'];
      else onBad(`${key} base`);
    }
    for (const level of ['categories', 'items'] as const) {
      if (r[level] === undefined) continue;
      if (!isObject(r[level]) || !ruleHasLevel(key, level === 'items' ? 'item' : 'category')) {
        onBad(`${key} ${level}`);
        continue;
      }
      const good: Array<[string, AnyRuleValue]> = [];
      for (const [id, v] of Object.entries(r[level])) {
        if (ruleValueOk(key, v)) good.push([id, v]);
        else onBad(`${key} ${level} ${id}`);
      }
      if (good.length > 0) rule[level] = Object.fromEntries(good);
    }
    if (Object.keys(rule).length > 0) out[key] = rule;
  }
  return Object.keys(out).length === 0 ? undefined : (out as OrderRules);
}

// ------------------------------------------------------------------------------------------------ late times (23 §5)

/** The six worked-out values of one dish (23 E-11), as the hub sends them with its line. */
export interface LateRuleValues {
  orange_pct: number;
  orange_min: number;
  alert_pct: number | RuleOff;
  alert_min: number;
  press_start_min: number | RuleOff;
  stands_min: number | RuleOff;
}

export const LATE_RULE_DEFAULTS: LateRuleValues = Object.freeze({
  orange_pct: RULES['late.orange_pct'].default,
  orange_min: RULES['late.orange_min'].default,
  alert_pct: RULES['late.alert_pct'].default,
  alert_min: RULES['late.alert_min'].default,
  press_start_min: RULES['late.press_start_min'].default,
  stands_min: RULES['late.stands_min'].default,
});

/** A dish's six values; nothing set for the branch = `LATE_RULE_DEFAULTS` itself. */
export function lateRuleOf(rules: OrderRules | undefined, of: RuleSubject): LateRuleValues {
  if (rules === undefined) return LATE_RULE_DEFAULTS;
  return {
    orange_pct: resolveRule(rules, 'late.orange_pct', of),
    orange_min: resolveRule(rules, 'late.orange_min', of),
    alert_pct: resolveRule(rules, 'late.alert_pct', of),
    alert_min: resolveRule(rules, 'late.alert_min', of),
    press_start_min: resolveRule(rules, 'late.press_start_min', of),
    stands_min: resolveRule(rules, 'late.stands_min', of),
  };
}

/** What goes out with a line (23 E-11a): the six values, or nothing when all are the usual ones. */
export function ownLateRule(rule: LateRuleValues): LateRuleValues | undefined {
  return (Object.keys(LATE_RULE_DEFAULTS) as Array<keyof LateRuleValues>).every((k) => rule[k] === LATE_RULE_DEFAULTS[k]) ? undefined : rule;
}
