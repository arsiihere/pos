import { createHash } from 'node:crypto';
import { DomainError } from '@pos/domain';
import { billView } from '../../billing/queries/bill.js';
import type { BillRef } from '../../billing/commands/ensure-bill.js';
import type { CommandCtx } from '../../commands/registry.js';
import type { LineView } from '../contracts.js';
import { orderLines } from '../exports.js';
import type { Blocker } from './blockers.js';
import type { ChangeBody } from './body.js';
import { carryOut, tableUsed, type Carried, type CarryInput } from './carry.js';
import { openRounds, type BillGroup } from './dishes.js';
import { nameOfOrder } from './moved.js';
import { factsOf, type Facts } from './facts.js';

// 21 §4: one function for the preview and the command. The preview carries the change out inside the writer and takes it
// back (WriterTx.dryRun), so what the sheet shows is what the bill will say.
export type Reason =
  | { code: 'prices'; dishes: number } // "2 dishes at the delivery price"
  | { code: 'service_charge'; old_minor: number; new_minor: number }
  | { code: 'delivery_charge'; side: 'source' | 'target'; old_minor: number | null; new_minor: number | null }
  | { code: 'cooking_now' } // R-12
  | { code: 'other_station'; dishes: number }
  | { code: 'check_printed'; side: 'source' | 'target' }; // §6 "the printed bill is no longer right"

export interface Totals {
  source: { old_total: number; new_total: number | null };
  target: { old_total: number | null; new_total: number | null };
}
/** what one price answer makes of it */
export interface Variant extends Totals {
  needs_ok: { fall_minor: number } | null;
  seen: string;
  reasons: Reason[];
  lines: Array<{ order_item_id: string; units: number | null; started: boolean; old_minor: number; new_minor: number }>;
}
export interface Preview extends Variant {
  /** R-6 "staff chooses": both, old first; the command must name one. Null = not possible with the rest of the form (the
   *  customer pays with less than that bill) */
  price_choice?: { old: Variant | null; new: Variant | null };
  drops_split_plan: boolean;
  /** R-21: the old table, when nothing stays on it; `served` = something was served there, it goes to "To clean" */
  table: { table_id: string; served: boolean } | null;
  /** with one of them nothing was worked out: the new totals are null */
  blockers: Blocker[];
}

interface Money {
  total: number;
  /** without the bill's own rounding: a fall is no rounding (R-23a) */
  exact: number;
  service: number;
}
const NOTHING: Money = { total: 0, exact: 0, service: 0 };

function moneyOf(ctx: CommandCtx, f: Facts, ref: BillRef | null): Money {
  if (ref === null) return NOTHING;
  // `guest`: the numbers without the grant of the billing screens. Who may change an order sees its totals here (R-10, R-23).
  const view = billView(
    { db: ctx.tx.db, config: f.config, directory: ctx.directory, staffId: null, openDay: ctx.state.business_day?.business_date ?? null, permissions: [], now: ctx.clock.branchNow(), guest: true },
    ref,
  );
  const t = view.totals_default;
  return { total: t.total_minor, exact: t.total_minor - t.rounding_minor, service: t.service_charge_minor };
}

const OPEN = `SELECT order_id FROM orders WHERE order_id IN (SELECT value FROM json_each(?)) AND cancelled_at IS NULL AND billed_at IS NULL ORDER BY placed_at, order_id LIMIT 1`;
function refOf(ctx: CommandCtx, g: BillGroup | null): BillRef | null {
  if (g === null) return null;
  const order_id = ctx.tx.db.prepare(OPEN).pluck().get(JSON.stringify(openRounds(g).map((o) => o.order_id))) as string | undefined;
  return order_id === undefined ? null : { order_id };
}

/** what a dish costs on its bill: itself and its extras; a deal's parts are in its own line */
function dishMinor(lines: readonly LineView[], ids: ReadonlySet<string>): number {
  return lines.filter((l) => l.line_kind !== 'deal_part' && ids.has(l.order_item_id)).reduce((a, l) => a + l.billed_minor, 0);
}

const seenOf = (shown: unknown): string => createHash('sha256').update(JSON.stringify(shown)).digest('hex').slice(0, 32);

interface Before {
  source: Money;
  target: Money | null;
  lines: Map<string, LineView[]>;
  /** R-17, read before the plan loses its rows */
  drops: boolean;
}

function before(ctx: CommandCtx, f: Facts): Before {
  // a bill open for corrections only is no bill of its table or token any more: nothing to show beside its reason
  if (f.blockers.some((b) => b.blocker === 'corrections')) return { source: NOTHING, target: null, lines: new Map(), drops: false };
  return {
    source: moneyOf(ctx, f, refOf(ctx, f.source)),
    target: f.target.group === null ? null : moneyOf(ctx, f, refOf(ctx, f.target.group)),
    lines: orderLines(ctx.tx.db, f.source.orders.map((o) => o.order_id)),
    drops: dropsPlan(ctx, f),
  };
}

const sameBody = (b: ChangeBody) => ({ from: b.from, lines: b.lines, to: b.to, held: b.held ?? null, free_table: b.free_table ?? null, guest_has_not: b.guest_has_not ?? [] });

/** the change with one price answer, done and measured; the caller decides whether it stays */
function measured(ctx: CommandCtx, body: ChangeBody, f: Facts, b: Before, change: Pick<CarryInput, 'change_id' | 'started_price' | 'fall_minor' | 'log'>): { carried: Carried; variant: Variant; fall_minor: number } {
  const carried = carryOut(ctx, f, { ...change, ok_alert_id: null, free_table: body.free_table, dueOf: (order_id) => moneyOf(ctx, f, { order_id }).total });
  const source = moneyOf(ctx, f, refOf(ctx, f.source));
  const target = moneyOf(ctx, f, { order_id: carried.rounds[0]!.order_id });
  const after = orderLines(ctx.tx.db, [...carried.rounds.map((r) => r.order_id), ...f.source.orders.map((o) => o.order_id)]);
  const all = [...after.values()].flat();

  const lines = f.going.map((g) => {
    const root = g.dish.root.order_item_id;
    const ids = new Set(g.dish.lines.map((l) => l.order_item_id));
    const was = dishMinor(b.lines.get(g.dish.order_id) ?? [], ids);
    const id = carried.ids.get(root)!;
    return {
      order_item_id: root,
      units: g.units,
      started: g.started,
      old_minor: g.units === null ? was : was - dishMinor(all, ids),
      new_minor: g.units === null ? dishMinor(all, ids) : dishMinor(all, new Set([id])),
    };
  });
  const reasons: Reason[] = [];
  if (carried.repriced > 0) reasons.push({ code: 'prices', dishes: carried.repriced });
  const service = { old_minor: b.source.service + (b.target?.service ?? 0), new_minor: source.service + target.service };
  if (service.old_minor !== service.new_minor) reasons.push({ code: 'service_charge', ...service });
  for (const c of carried.delivery_charges) reasons.push({ code: 'delivery_charge', ...c });
  if (carried.cooking_now) reasons.push({ code: 'cooking_now' });
  if (carried.other_station > 0) reasons.push({ code: 'other_station', dishes: carried.other_station });
  if (f.source_bill?.head.check_printed_at != null) reasons.push({ code: 'check_printed', side: 'source' });
  if (f.target_bill?.head.check_printed_at != null) reasons.push({ code: 'check_printed', side: 'target' });

  const totals: Totals = { source: { old_total: b.source.total, new_total: source.total }, target: { old_total: b.target?.total ?? null, new_total: target.total } };
  const fall_minor = b.source.exact + (b.target?.exact ?? 0) - source.exact - target.exact;
  const shown = { ...totals, needs_ok: null, reasons, lines };
  return { carried, fall_minor, variant: { ...shown, seen: seenOf({ body: sameBody(body), ...shown, drops: b.drops, table: carried.table, dropped: f.dropped.map((d) => d.root.order_item_id) }) } };
}

const PLAN_ROWS = "SELECT EXISTS (SELECT 1 FROM bill_split_lines WHERE bill_id = ? AND order_item_id IN (SELECT value FROM json_each(?)))";
/** R-17: a split by amount of either bill, or parts of a plan by dishes that leave */
function dropsPlan(ctx: CommandCtx, f: Facts): boolean {
  if (f.source_bill?.head.split_mode === 'amount' || f.target_bill?.head.split_mode === 'amount') return true;
  const id = f.source_bill?.head.bill_id ?? null;
  const ids = JSON.stringify(f.going.flatMap((g) => g.dish.lines.map((l) => l.order_item_id)));
  return id !== null && f.source_bill!.head.split_mode === 'items' && (ctx.tx.db.prepare(PLAN_ROWS).pluck().get(id, ids) as number) === 1;
}

function tableLeft(ctx: CommandCtx, f: Facts): Preview['table'] {
  const at = f.source_bill?.head.seating ?? null;
  const stays = f.dishes.some((d) => d.live > 0 && !f.dropped.includes(d) && !f.going.some((g) => g.dish === d && g.units === null));
  if (at === null || stays) return null;
  const used = tableUsed(ctx.tx.db, f.source);
  return { table_id: at.primary_table_id, served: used.served || used.paid };
}

/** What the sheet shows. Writes nothing that stays; runs inside the writer. */
export function previewChange(ctx: CommandCtx, body: ChangeBody, deliveryReady: () => boolean): Preview {
  const f = factsOf(ctx, body, deliveryReady);
  const b = before(ctx, f);
  const common = { drops_split_plan: b.drops, table: f.going.length === 0 ? null : tableLeft(ctx, f), blockers: f.blockers };
  if (f.blockers.length > 0) {
    const shown = { source: { old_total: b.source.total, new_total: null }, target: { old_total: b.target?.total ?? null, new_total: null }, needs_ok: null, reasons: [], lines: [] };
    return { ...shown, seen: seenOf({ body: sameBody(body), ...shown, ...common }), ...common };
  }
  const trial = (started_price: 'old' | 'new') => ctx.tx.dryRun(() => measured(ctx, body, f, b, { change_id: 'preview', started_price, fall_minor: 0 }).variant);
  if (!f.asks_price) return { ...trial('old'), ...common };
  const wanted = body.started_price;
  let refused: DomainError | undefined;
  const attempt = (price: 'old' | 'new'): Variant | null => {
    try {
      return trial(price);
    } catch (error) {
      if (!(error instanceof DomainError) || price === wanted) throw error;
      refused ??= error;
      return null;
    }
  };
  const price_choice = { old: attempt('old'), new: attempt('new') };
  const shown = price_choice[wanted ?? 'old'] ?? price_choice.new;
  if (shown === null) throw refused!; // neither price is possible
  return { ...shown, price_choice, ...common };
}

/** R-24: the settings that decided something, in the log's words */
function settingsUsed(f: Facts, chosen: 'old' | 'new'): NonNullable<CarryInput['log']>['settings'] {
  const used = new Set<NonNullable<CarryInput['log']>['settings'][number]>();
  for (const g of f.going) {
    if (g.started && g.prices !== null) used.add(g.rule === 'staff' ? `started_staff_${chosen}` : `started_${g.rule}`);
    if (f.source.order_type === 'dine_in' && f.target.type !== 'dine_in' && f.kitchen.servedPieces(g.dish).some((l) => (l.served_as ?? 'dine_in') === 'dine_in')) used.add('served_moves');
  }
  return [...used].sort();
}

export interface ChangeResult {
  change_id: string;
  /** the first new round: the root of a new token or delivery */
  order_id: string;
  rounds: Carried['rounds'];
  token: number | null;
  seating_id: string | null;
  table: Carried['table'];
  source: Totals['source'];
  target: Totals['target'];
}

/** The change, when everything is as the sheet showed it; else the fresh preview. The caller's transaction. */
export function changeOrder(ctx: CommandCtx, body: ChangeBody, seen: string, deliveryReady: () => boolean): ChangeResult {
  const f = factsOf(ctx, body, deliveryReady);
  const first = f.blockers[0];
  if (first !== undefined) throw new DomainError('ORDER_CHANGE_BLOCKED', { ...first });
  const b = before(ctx, f);
  if (f.asks_price !== (body.started_price !== undefined)) {
    // the choice came or went since the sheet was open (a dish started): the sheet asks again; else the body is wrong
    const now = previewChange(ctx, body, deliveryReady);
    if (![now.seen, now.price_choice?.old?.seen, now.price_choice?.new?.seen].includes(seen)) throw new DomainError('ORDER_CHANGED', { preview: now });
    throw new DomainError('ORDER_CHANGE_INVALID', { reason: 'price_choice' });
  }
  const change_id = ctx.ids.next();
  const started_price = body.started_price ?? 'old';
  const from = nameOfOrder(ctx.tx.db, f.going[0]!.dish.order_id);
  // the fall, the totals and the target's name stand in the event, so they are found first
  const trial = ctx.tx.dryRun(() => {
    const m = measured(ctx, body, f, b, { change_id, started_price, fall_minor: 0 });
    return { ...m, to: nameOfOrder(ctx.tx.db, m.carried.rounds[0]!.order_id) };
  });
  if (trial.variant.seen !== seen) throw new DomainError('ORDER_CHANGED', { preview: previewChange(ctx, body, deliveryReady) });
  const t = trial.variant;
  const log: CarryInput['log'] = {
    from: { ...from, old_minor: t.source.old_total, new_minor: t.source.new_total! },
    to: { ...trial.to, old_minor: t.target.old_total, new_minor: t.target.new_total! },
    lines: f.going.map((g) => ({ order_item_id: g.dish.root.order_item_id, units: g.units ?? g.dish.live })),
    settings: settingsUsed(f, started_price),
  };
  const { carried, variant } = measured(ctx, body, f, b, { change_id, started_price, fall_minor: trial.fall_minor, log });
  return {
    change_id,
    order_id: carried.rounds[0]!.order_id,
    rounds: carried.rounds,
    token: carried.token,
    seating_id: carried.seating_id,
    table: carried.table,
    source: variant.source,
    target: variant.target,
  };
}
