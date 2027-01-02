import { DomainError } from '@pos/domain';
import { configForType, type BranchConfig } from '@pos/events';
import type { OpenBill } from '../../billing/commands/ensure-bill.js';
import type { CommandCtx } from '../../commands/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { requireLockHolder } from '../../tables/lock.js';
import { billOfGroup, blockersOf, type Blocker } from './blockers.js';
import type { ChangeBody } from './body.js';
import { choose, dishesOf, groupOf, Kitchen, openRounds, type BillGroup, type Chosen, type ChangeLine, type Dish } from './dishes.js';
import { dishPrices, type NewPrice } from './price.js';
import { changeRules, type ChangeSubject } from './settings.js';
import { targetOf, type Target } from './target.js';

// 21 §4: what a change is before anything is written. The preview and the command both start here.
export interface Facts {
  config: BranchConfig;
  source: BillGroup;
  source_bill: OpenBill | null;
  target: Target;
  target_bill: OpenBill | null;
  kitchen: Kitchen;
  dishes: Dish[];
  /** what goes, without the dishes of a held round that are left out */
  going: Going[];
  /** R-18 'drop': removed as a staff member removes them */
  dropped: Dish[];
  /** the rounds on hold stay on hold at the target */
  stays_held: boolean;
  charge: ChangeLine | null;
  type_changes: boolean;
  /** R-6: a started dish whose price the staff chooses */
  asks_price: boolean;
  guest_has_not: string[];
  blockers: Blocker[];
}

export interface Going extends Chosen {
  started: boolean;
  /** the prices at the target's type; null = none (same type, comped, or no longer on the menu) */
  prices: Map<string, NewPrice> | null;
  rule: 'old' | 'new' | 'staff';
}

const invalid = (reason: string, more: Record<string, unknown> = {}) => new DomainError('ORDER_CHANGE_INVALID', { reason, ...more });

function subjectOf(config: BranchConfig, d: Dish): ChangeSubject {
  if (d.root.line_kind === 'deal') return { item_id: null, category_id: config.deals.find((x) => x.deal_id === d.root.deal_id)?.category_id ?? null };
  return { item_id: d.root.item_id, category_id: config.items.find((x) => x.item_id === d.root.item_id)?.category_id ?? null };
}

/** an extra's price stands in its dish's line; while the weight is missing, and for a part of a line, no total shows it */
const extrasDiffer = (l: ChangeLine, p: NewPrice): boolean => {
  const had = new Map((JSON.parse(l.option_prices_json ?? '[]') as Array<{ option_id: string; price_minor: number }>).map((o) => [o.option_id, o.price_minor]));
  return p.options.some((o) => had.has(o.option_id) && had.get(o.option_id) !== o.price_minor);
};
const differs = (d: Dish, units: number | null, prices: Map<string, NewPrice>): boolean =>
  d.lines.some((l) => {
    const p = prices.get(l.order_item_id);
    if (p === undefined) return false;
    if (extrasDiffer(l, p)) return true;
    if (units !== null) return p.price_minor !== l.price_minor; // a plain dish, and the total is for other pieces
    return (p.price_minor !== l.price_minor || p.line_total_minor !== l.line_total_minor || p.extra_price_minor !== l.extra_price_minor || p.allocated_price_minor !== l.allocated_price_minor);
  });

export function factsOf(ctx: CommandCtx, body: ChangeBody, deliveryReady: () => boolean): Facts {
  const db = ctx.tx.db;
  const config = branchConfig();
  if (ctx.state.business_day === null || config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const rules = changeRules();
  const source = groupOf(db, body.from.order_ids, 'from.order_ids');
  const source_bill = billOfGroup(ctx, source);
  // R-23: for a table also 02a's rule, the holder or who may order anywhere
  const seating = source_bill?.head.seating ?? null;
  if (source.order_type === 'dine_in' && seating !== null) requireLockHolder(ctx, { table_id: seating.primary_table_id, holder_staff_id: seating.holder_staff_id });
  const target = targetOf(ctx, config, body.to, source, deliveryReady);
  const target_bill = target.group === null ? null : billOfGroup(ctx, target.group);

  const open = openRounds(source);
  const kitchen = new Kitchen(ctx.state);
  const { dishes, charge } = dishesOf(db, open.map((o) => o.order_id));
  const blockers = blockersOf(ctx, 'source', source, source_bill, body.from.order_ids);
  if (target.group !== null) blockers.push(...blockersOf(ctx, 'target', target.group, target_bill, []));
  const facts = (o: Pick<Facts, 'going' | 'dropped' | 'stays_held' | 'type_changes' | 'asks_price' | 'guest_has_not'>): Facts => ({ config, source, source_bill, target, target_bill, kitchen, dishes, charge, blockers, ...o });
  const none = { going: [], dropped: [], stays_held: false, type_changes: false, asks_price: false, guest_has_not: [] };
  if (open.length === 0) return facts(none); // all of it is paid: the blocker says so

  let chosen = choose(db, dishes, body.lines, kitchen);
  if (chosen.length === 0) throw invalid('nothing_left');

  // R-18: no hold as takeaway or delivery, and a pay-first delivery that is on hold is asked too
  const held = new Set(open.filter((o) => o.held === 1).map((o) => o.order_id));
  const no_hold = target.type === 'takeaway' || target.type === 'delivery' || source.order_type === 'delivery';
  const waiting = chosen.filter((c) => held.has(c.dish.order_id));
  let dropped: Dish[] = [];
  if (no_hold && waiting.length > 0) {
    if (body.held === undefined) blockers.push({ side: 'source', blocker: 'held', order_item_ids: waiting.map((c) => c.dish.root.order_item_id) });
    if (body.held === 'drop') {
      chosen = chosen.filter((c) => !waiting.includes(c));
      dropped = waiting.map((c) => c.dish);
      if (chosen.length === 0) throw invalid('nothing_left');
    }
  }

  const type_changes = target.type !== source.order_type;
  const priced = type_changes ? configForType(config, target.type) : null;
  const going = chosen.map((c): Going => {
    const comped = c.dish.lines.filter((l) => l.line_kind === 'item' || l.line_kind === 'deal_part').every((l) => l.comped_units >= l.units - l.removed_units - l.voided_units);
    const own = priced === null || comped ? null : dishPrices(priced, c.dish, c.units);
    const prices = own !== null && differs(c.dish, c.units, own) ? own : null;
    return { ...c, started: kitchen.started(c.dish), prices, rule: rules.started_price(subjectOf(config, c.dish)) };
  });

  // R-4: food the guest has
  const has_not = new Set(body.guest_has_not ?? []);
  const asked: string[] = [];
  const answered: string[] = [];
  for (const g of going) {
    const d = g.dish;
    const moves = rules.served_moves(subjectOf(config, d));
    const served = kitchen.servedPieces(d);
    if (target.type === 'delivery' && served.length > 0) throw invalid('served_at_table', { order_item_id: d.root.order_item_id });
    const at_table = served.some((l) => (l.served_as ?? source.order_type) === 'dine_in');
    if ((target.type === 'takeaway' || target.type === 'parking') && at_table && !moves) throw invalid('served_at_table', { order_item_id: d.root.order_item_id });
    if (source.order_type !== 'dine_in' || target.type === 'dine_in' || !kitchen.unsure(d)) continue;
    // where served food may go, the answer matters only when it changes a price (R-5: served = started)
    if (moves && target.type !== 'delivery' && (g.started || g.prices === null || g.rule === 'new')) continue;
    (d.lines.some((l) => has_not.has(l.order_item_id)) ? answered : asked).push(d.root.order_item_id);
  }
  if (asked.length > 0) blockers.push({ side: 'source', blocker: 'guest_has', order_item_ids: asked });

  // R-4 "one bill": the guest has eaten a part at this table, so the rest is packed, not billed apart
  if (source.order_type === 'dine_in' && target.group === null && (target.type === 'takeaway' || target.type === 'parking') && rules.rest_packed() === 'one_bill') {
    const goes = new Map(going.map((g) => [g.dish, g.units]));
    if (dishes.some((d) => d.live > 0 && kitchen.servedPieces(d).length > 0 && goes.get(d) !== null)) throw invalid('one_bill');
  }

  return facts({
    going,
    dropped,
    stays_held: !no_hold,
    type_changes,
    asks_price: going.some((g) => g.started && g.prices !== null && g.rule === 'staff'),
    guest_has_not: answered,
  });
}
