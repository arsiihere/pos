import { LATE_RULE_DEFAULTS, lateRuleOf, readRules, resolveRule, ruleValueOk, type LateRuleValues, type OrderRules, type RuleKey, type RuleSubject, type RuleValue } from '@pos/domain';
import type { BranchConfig, PosEvent } from '@pos/events';
import type { FastifyBaseLogger } from 'fastify';
import { lineItem } from '../kds/line-names.js';
import { branchConfig, onBranchConfigApplied } from './branch-config-holder.js';

// 23 v0.2 §3, E-7, E-11a, E-12: the branch's order settings on the hub, from the applied snapshot, in memory (0 statements).
// `order_rules` is read key by key once per applied config: what this version cannot read counts as not set, with one line
// in the log; a snapshot is never refused for it.

interface Read {
  rules: OrderRules | undefined;
  categoryOf: ReadonlyMap<string, string>;
}
const reads = new WeakMap<BranchConfig, Read>();
let log: Pick<FastifyBaseLogger, 'warn'> | null = null;

/** the config before the last apply, for the lines whose late times that apply changed (E-13) */
let before: BranchConfig | null = null;

/** At the server build: where a value nobody understands is named (23 E-7). Returns the stop of its config hook. */
export function registerOrderRules(logger: Pick<FastifyBaseLogger, 'warn'>): () => void {
  log = logger;
  return onBranchConfigApplied((prev, _next, tx) => tx.onCommit(() => void (before = prev)));
}

function readOf(config: BranchConfig): Read {
  let read = reads.get(config);
  if (read === undefined) {
    const bad: string[] = [];
    let rules = readRules(config.order_rules, (what) => bad.push(what));
    if (bad.length > 0) log?.warn({ values: bad.slice(0, 20), count: bad.length }, 'order_rules: some settings could not be read and count as not set');
    // E-12: a cloud or a stored snapshot from before `order_rules` has the branch's percent in the old key only
    const old = config.engine_settings.dish_late_pct;
    if (old !== undefined && rules?.['late.orange_pct']?.base === undefined && ruleValueOk('late.orange_pct', old)) {
      rules = { ...rules, 'late.orange_pct': { ...rules?.['late.orange_pct'], base: old } };
    }
    read = { rules, categoryOf: new Map(config.items.map((i) => [i.item_id, i.category_id])) };
    reads.set(config, read);
  }
  return read;
}

function ruleIn(config: BranchConfig | null, item_id: string | null): LateRuleValues {
  if (config === null) return LATE_RULE_DEFAULTS;
  const { rules, categoryOf } = readOf(config);
  const of: RuleSubject = { item_id, category_id: item_id === null ? null : categoryOf.get(item_id) };
  return lateRuleOf(rules, of);
}

/** A dish's six late times as the applied settings say them now. A dish the snapshot no longer holds: its own, else the base. */
export const lateRuleNow = (item_id: string | null): LateRuleValues => ruleIn(branchConfig(), item_id);

/** A setting of the whole branch (24 T-8) as the applied settings say it now. */
export function orderRuleNow<K extends RuleKey>(key: K): RuleValue<K> {
  const config = branchConfig();
  return resolveRule(config === null ? undefined : readOf(config).rules, key);
}

/** The same for a kitchen line. */
export const lineLateRule = (order_item_id: string): LateRuleValues => lateRuleNow(lineItem(order_item_id));

/** E-13: after a commit that applied new settings, the held lines whose late times are others now: their details go out again. */
export function heldWithNewRule(held: ReadonlySet<string>, appended: readonly PosEvent[]): string[] {
  if (!appended.some((e) => e.event_type === 'BranchConfigApplied')) return [];
  return [...held].filter((id) => {
    const item = lineItem(id);
    const was = ruleIn(before, item);
    const now = lateRuleNow(item);
    return (Object.keys(now) as Array<keyof LateRuleValues>).some((k) => was[k] !== now[k]);
  });
}
