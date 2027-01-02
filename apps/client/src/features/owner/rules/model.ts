import { branchRules, dishLateAt, isRuleKey, lateRuleOf, RULE_OFF, RULES, ruleValueOk, sameRuleValue, type AnyRuleValue, type LateRuleValues, type RuleKey, type RuleOff, type RuleRow } from '@pos/domain';
import type { PutRulesRequest } from '@pos/events';
import type { WholeMenu } from '../menu-pages';

// 23 v0.2 §2, §5: what the page "Rules" works with. The page never searches a value itself: `branchRules` and `lateRuleOf`
// (@pos/domain) say what a dish gets, as on the hub.

export const LATE_KEYS = ['late.orange_pct', 'late.orange_min', 'late.alert_pct', 'late.alert_min', 'late.press_start_min', 'late.stands_min'] as const satisfies readonly RuleKey[];
export type LateKey = (typeof LATE_KEYS)[number];
/** 24 T-8, the card "Giving out" */
export const GIVING_KEYS = ['handover.back_who', 'handover.back_ok', 'handover.back_paid'] as const satisfies readonly RuleKey[];
export type GivingKey = (typeof GIVING_KEYS)[number];
const FIELD: Record<LateKey, keyof LateRuleValues> = {
  'late.orange_pct': 'orange_pct',
  'late.orange_min': 'orange_min',
  'late.alert_pct': 'alert_pct',
  'late.alert_min': 'alert_min',
  'late.press_start_min': 'press_start_min',
  'late.stands_min': 'stands_min',
};
export const valueOf = (v: LateRuleValues, key: LateKey): number | RuleOff => v[FIELD[key]];

/** What the limits can be set for: everything, a category, or a dish (all sizes of one: each size has its own row, E-4). */
export type Target =
  | { kind: 'all' }
  | { kind: 'category'; id: string; name: string }
  | { kind: 'item'; ids: readonly string[]; name: string; size: string | null; sizes: number; category: { id: string; name: string }; cook_ms: number | null };
export const ALL: Target = { kind: 'all' };
export const targetKey = (t: Target): string => (t.kind === 'all' ? 'all' : t.kind === 'category' ? `c|${t.id}` : `i|${t.ids.join('|')}`);

/** The own rows of the scope on the page (all branches, or one), as typed: row → text, 'off', or a list of roles as JSON. */
export type Draft = Readonly<Record<string, string>>;
const rowId = (key: string, category_id: string | null, item_id: string | null): string => JSON.stringify([key, category_id, item_id]);
const parts = (id: string) => JSON.parse(id) as [string, string | null, string | null];
const rowsOf = (t: Target, key: RuleKey): string[] => (t.kind === 'all' ? [rowId(key, null, null)] : t.kind === 'category' ? [rowId(key, t.id, null)] : t.ids.map((id) => rowId(key, null, id)));

export function parse(key: RuleKey, text: string): AnyRuleValue | null {
  if (RULES[key].kind !== 'number') {
    const chosen: unknown = text.startsWith('[') ? JSON.parse(text) : text;
    return ruleValueOk(key, chosen) ? chosen : null;
  }
  const value = text === RULE_OFF ? RULE_OFF : /^\d{1,4}$/.test(text.trim()) ? Number(text.trim()) : null;
  return value !== null && ruleValueOk(key, value) ? value : null;
}
/** the order of roles says nothing: one list, one text */
export const textOf = (value: unknown): string => (Array.isArray(value) ? JSON.stringify([...(value as string[])].sort()) : String(value));
export const draftOf = (rows: readonly RuleRow[], scope: string | null): Draft =>
  Object.fromEntries(rows.filter((r) => r.branch_id === scope && isRuleKey(r.key)).map((r) => [rowId(r.key, r.category_id, r.item_id), textOf(r.value)]));

export interface Sold {
  items: Array<{ item_id: string; category_id: string }>;
  targets: Target[];
}
/** The dishes and categories to choose from: all active ones, or what the branch sells. */
export function soldAt(menu: WholeMenu, scope: string | null): Sold {
  const items = menu.items.filter((i) => i.archived_at === null && (scope === null || i.routes.some((r) => r.branch_id === scope)));
  const categories = new Map(menu.categories.map((c) => [c.category_id, c.name]));
  const groups = new Map(menu.variant_groups.filter((g) => g.archived_at === null).map((g) => [g.variant_group_id, g.name]));
  const targets: Target[] = [];
  for (const c of menu.categories) if (items.some((i) => i.category_id === c.category_id)) targets.push({ kind: 'category', id: c.category_id, name: c.name });
  const seen = new Set<string>();
  for (const i of items) {
    const category = { id: i.category_id, name: categories.get(i.category_id) ?? '' };
    const group = i.variant_group_id === null ? undefined : groups.get(i.variant_group_id);
    const sizes = group === undefined ? [] : items.filter((x) => x.variant_group_id === i.variant_group_id);
    if (sizes.length > 1 && !seen.has(i.variant_group_id!)) {
      seen.add(i.variant_group_id!);
      const times = new Set(sizes.map((s) => s.cook_time_ms));
      targets.push({ kind: 'item', ids: sizes.map((s) => s.item_id), name: group!, size: null, sizes: sizes.length, category, cook_ms: times.size === 1 ? i.cook_time_ms : null });
    }
    targets.push({ kind: 'item', ids: [i.item_id], name: group ?? i.name, size: group === undefined ? null : i.variant_name, sizes: 1, category, cook_ms: i.cook_time_ms });
  }
  return { items: items.map((i) => ({ item_id: i.item_id, category_id: i.category_id })), targets };
}

export interface View {
  scope: string | null;
  /** the rows for all branches; on that page itself they are the draft */
  above: readonly RuleRow[];
  items: Sold['items'];
}
/** on a branch's page: the rows set for all branches, and the same with the branch's own on top (all branches: nothing above) */
export const aboveOf = (view: View): Draft => (view.scope === null ? {} : draftOf(view.above, null));
export const withAbove = (view: View, draft: Draft): Draft => ({ ...aboveOf(view), ...draft });
/** The six values a target gets; `without` = as if it had none of its own (what it follows). A size group = its first size. */
export function valuesOf(view: View, draft: Draft, t: Target, without = false): LateRuleValues {
  const skip = new Set(without ? LATE_KEYS.flatMap((k) => rowsOf(t, k)) : []);
  const own = Object.entries(draft).flatMap(([id, text]): RuleRow[] => {
    const [key, category_id, item_id] = parts(id);
    const value = isRuleKey(key) ? parse(key, text) : null;
    return skip.has(id) || value === null ? [] : [{ key, branch_id: view.scope, category_id, item_id, value }];
  });
  const rules = branchRules([...(view.scope === null ? [] : view.above), ...own], view.scope ?? '', view.items);
  return lateRuleOf(rules, t.kind === 'all' ? {} : t.kind === 'category' ? { category_id: t.id } : { item_id: t.ids[0]!, category_id: t.category.id });
}

/** What is typed for the target itself: text, null = nothing, 'differs' = its sizes do not agree. */
export function ownText(draft: Draft, t: Target, key: RuleKey): { text: string } | { differs: true } | null {
  const texts = new Set(rowsOf(t, key).map((id) => draft[id]));
  if (texts.size > 1) return { differs: true };
  const [text] = texts;
  return text === undefined ? null : { text };
}
export function setOwn(draft: Draft, t: Target, key: RuleKey, text: string | null): Draft {
  const next = { ...draft };
  for (const id of rowsOf(t, key)) {
    if (text === null) delete next[id];
    else next[id] = text;
  }
  return next;
}
export const backToUsual = (draft: Draft, t: Target, keys: readonly RuleKey[] = LATE_KEYS): Draft => keys.reduce<Draft>((d, key) => setOwn(d, t, key, null), draft);
export const hasOwn = (draft: Draft, t: Target, keys: readonly RuleKey[] = LATE_KEYS): boolean => keys.some((k) => rowsOf(t, k).some((id) => draft[id] !== undefined));

/** "Different for …": who has values of its own; sizes that all have the same stand in one line. */
export function differentOnes(sold: Sold, draft: Draft, keys: readonly LateKey[] = LATE_KEYS): Target[] {
  const together = new Set<string>();
  return sold.targets.filter((t) => {
    if (t.kind !== 'item' || t.sizes === 1) return !(t.kind === 'item' && together.has(t.ids[0]!)) && hasOwn(draft, t, keys);
    const same = hasOwn(draft, t, keys) && LATE_KEYS.every((k) => new Set(rowsOf(t, k).map((id) => draft[id])).size === 1);
    if (same) for (const id of t.ids) together.add(id);
    return same;
  });
}
export const found = (sold: Sold, typed: string): Target[] => {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return sold.targets.filter((t) => t.kind !== 'all' && words.every((w) => `${t.name} ${t.kind === 'item' ? (t.size ?? '') : ''}`.toLowerCase().includes(w)));
};

/** rows whose text is no value of their setting; `not before` of a switched-off alert is not asked */
export const badRows = (draft: Draft): string[] =>
  Object.entries(draft).flatMap(([id, text]) => {
    const key = parts(id)[0];
    return isRuleKey(key) && parse(key, text) === null ? [id] : [];
  });
export const isBad = (draft: Draft, t: Target, key: LateKey): boolean => rowsOf(t, key).some((id) => draft[id] !== undefined && parse(key, draft[id]) === null);

export function changesOf(stored: Draft, draft: Draft): PutRulesRequest['changes'] {
  return [...new Set([...Object.keys(stored), ...Object.keys(draft)])].flatMap((id) => {
    const [key, category_id, item_id] = parts(id);
    const was = stored[id] === undefined ? null : parse(key as RuleKey, stored[id]);
    const value = draft[id] === undefined ? null : parse(key as RuleKey, draft[id]);
    return sameRuleValue(was, value) ? [] : [{ key, category_id, item_id, value: typeof value === 'object' && value !== null ? [...value] : value }];
  });
}
/** someone else saved first: what was typed here, on top of what stands there now */
export function carryOver(stored: Draft, draft: Draft, theirs: Draft): Draft {
  const next: Record<string, string> = { ...theirs };
  for (const id of new Set([...Object.keys(stored), ...Object.keys(draft)])) {
    if (stored[id] === draft[id]) continue;
    if (draft[id] === undefined) delete next[id];
    else next[id] = draft[id];
  }
  return next;
}

/** 24 T-8: what the restaurant or the branch has now for a setting of "Giving out", as text */
export function givingText(view: View, draft: Draft, key: GivingKey, without = false): string {
  const own = without ? null : ownText(draft, ALL, key);
  if (own !== null && 'text' in own) return own.text;
  const above = ownText(aboveOf(view), ALL, key);
  return above !== null && 'text' in above ? above.text : textOf(RULES[key].default);
}
export const setGiving = (view: View, draft: Draft, key: GivingKey, text: string): Draft => setOwn(draft, ALL, key, text === givingText(view, draft, key, true) ? null : text);
/** The roles chosen that are still there; null = everybody (also when none is left, as on the hub). */
export function chosenRoles(text: string, roles: readonly string[]): string[] | null {
  if (!text.startsWith('[')) return null;
  const ids = JSON.parse(text) as string[];
  const there = ids.filter((id) => roles.includes(id));
  return ids.length > 0 && there.length === 0 ? null : there;
}

const MINUTE = 60_000;
/** "Time 20 minutes: orange at 25, alert at 30", by the one place that counts a dish (dish-late.ts) */
export function exampleOf(rule: LateRuleValues, cook_ms = 20 * MINUTE): { time: number; orange: number; alert: number | null } {
  const at = dishLateAt({ stage: 'cooking', fired_at: 0, started_at: 0, prep_ms: 0, cook_ms, cooked: true, rule })!;
  const min = (ms: number) => Math.round(ms / 6_000) / 10;
  return { time: min(cook_ms), orange: min(at.orange), alert: at.alert === null ? null : min(at.alert) };
}
export const limitsOf = (key: LateKey) => RULES[key];
