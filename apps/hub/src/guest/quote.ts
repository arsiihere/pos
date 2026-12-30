import { DomainError } from '@pos/domain';
import { checkOrderable, openDayStartMs, planOrder, reserveStock, type EngineState, type ProposedOrder } from '@pos/engine';
import type { BranchConfig, ItemAddedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import { newRoundTotals, type RoundTotal } from '../billing/queries/new-round.js';
import { canonicalJson, sha256hex } from '../lib/hash.js';
import { buildSubmit } from '../orders/build-submit.js';
import { stockUnitsOf, submitBuildCtx, soldOutDetails, zoneServe } from '../orders/commands/submit-order.js';
import type { SubmitInput } from '../orders/contracts.js';
import { expandParts } from '../orders/expand-parts.js';
import { normalChoice, submitLines, type CartLine } from './cart-lines.js';
import type { Why } from './menu.js';

// 02q §3.4 (1), §3.7: the cart as the hub would take it now. The checks are the steps of `SubmitOrder` (02b §3.2 steps 4
// to 8) with nothing written; a refused line names itself, the others go on.

/** `left`: how many there still are, for "Only 2 left" */
export interface LineRefusal {
  why: Why | 'gone';
  left?: number;
}
export interface CartCheck {
  refused: Map<string, LineRefusal>;
  /** what would be written for the lines that are not refused */
  items: ItemAddedPayload[];
  /** when its food would be ready, worked out only when asked for; null = nothing for the kitchen */
  promise(): number | null;
}

const WHY: Record<string, Why | 'gone'> = {
  ITEM_UNAVAILABLE: 'off',
  STATION_PAUSED: 'off',
  ITEM_OUT_OF_HOURS: 'out_of_hours',
  ITEM_SOLD_OUT: 'sold_out',
  OPTION_CHOICE_INVALID: 'off', // an option of it was switched off
};

export interface CheckContext {
  db: Database.Database;
  config: BranchConfig;
  state: EngineState;
  /** the table whose zone decides the stations: the visit's */
  table_id: string;
  now: number;
  utc_offset_ms: number;
}

/** 1 statement (On / Off), + 1 when a dish may come from the counter of the table's zone; 0 for an empty cart. */
export function checkCart(c: CheckContext, lines: readonly CartLine[], serve?: 'sync' | 'immediate'): CartCheck {
  const refused = new Map<string, LineRefusal>();
  if (lines.length === 0) return { refused, items: [], promise: () => null };
  const { db, config, state } = c;
  const known = lines.filter((l) => isOnMenu(config, l));
  for (const l of lines) if (!known.includes(l)) refused.set(l.line_id, { why: 'gone' });
  const order = (own: SubmitInput['lines']): SubmitInput => ({ order_id: 'quote', order_type: 'dine_in', seating_id: 'quote', lines: own, ...(serve === undefined ? {} : { serve_mode: serve }) });
  const all = submitLines(config, known);
  const ctx = submitBuildCtx(db, state, config, order(all), { now: c.now, utc_offset_ms: c.utc_offset_ms }, c.table_id, false);
  const owner = new Map<string, string>();
  const built: Array<{ line_id: string; b: ReturnType<typeof buildSubmit> }> = [];
  const refuse = (line_id: string, err: unknown): void => {
    if (!(err instanceof DomainError)) throw err;
    refused.set(line_id, { why: WHY[err.code] ?? 'gone' });
  };
  known.forEach((l, i) => {
    try {
      const b = buildSubmit(config, expandParts(config, order([all[i]!]), ctx), ctx);
      for (const a of b.itemAdded) owner.set(a.order_item_id, l.line_id);
      built.push({ line_id: l.line_id, b });
    } catch (err) {
      refuse(l.line_id, err);
    }
  });
  const zone = zoneServe(db, c.table_id, built.flatMap((x) => x.b.itemAdded), built.flatMap((x) => x.b.zoneCandidates));
  const kitchen = built.flatMap(({ line_id, b }) => {
    const proposed = { ...b.proposed, lines: b.proposed.lines.filter((l) => !zone.served.has(l.order_item_id)) };
    try {
      checkOrderable(state, proposed);
      return [proposed];
    } catch (err) {
      refuse(line_id, err);
      return [];
    }
  });
  const dayStart = openDayStartMs(state);
  const cooked = (): ProposedOrder => ({ ...kitchen[0]!, lines: kitchen.flatMap((p) => p.lines).filter((l) => !refused.has(owner.get(l.order_item_id)!)) });
  let from_stock: Readonly<Record<string, boolean>> = {};
  if (dayStart !== null && kitchen.length > 0) {
    const units = stockUnitsOf(config);
    // one at a time: what a refused line would have taken is there for the next ones
    for (;;) {
      const proposed = cooked();
      if (proposed.lines.length === 0) break;
      const reserved = reserveStock(state, proposed, dayStart, config.stock_items, units);
      from_stock = reserved.from_stock;
      const id = reserved.refused[0];
      if (id === undefined) break;
      const line_id = owner.get(id)!;
      const { item_id, available } = soldOutDetails(state, config, proposed.lines, reserved, dayStart, units, id);
      // pieces of a deal's part or of an option are not "how many of this"
      const own = lines.find((l) => l.line_id === line_id)!.item_id === item_id;
      refused.set(line_id, { why: 'sold_out', ...(own ? { left: available } : {}) });
    }
  }
  return {
    refused,
    items: built.filter((x) => !refused.has(x.line_id)).flatMap((x) => x.b.itemAdded),
    promise: () => {
      const order = kitchen.length === 0 ? null : cooked();
      if (order === null || order.lines.length === 0) return null;
      return Math.max(c.now, ...planOrder(state, order, c.now, from_stock).groups.map((g) => g.promise_ms));
    },
  };
}

const isOnMenu = (config: BranchConfig, l: CartLine): boolean =>
  l.item_id !== undefined ? config.items.some((i) => i.item_id === l.item_id) : config.deals.some((d) => d.deal_id === l.deal_id);

export interface Quote extends CartCheck {
  totals: RoundTotal[];
  /** what the guest has agreed to: the lines, the menu's version and the money */
  quote_hash: string;
}

export function quoteCart(c: CheckContext, o: { lines: readonly CartLine[]; seating_id: string | null; business_date: string; config_hash: string; serve?: 'sync' | 'immediate' | undefined }): Quote {
  const check = checkCart(c, o.lines, o.serve);
  const totals = newRoundTotals(c.db, c.config, o.business_date, o.seating_id, check.items);
  const said = o.lines.map((l) => ({ ...normalChoice(l), quantity: l.quantity, wanted_g: l.wanted_g, line_id: l.line_id }));
  return { ...check, totals, quote_hash: sha256hex(canonicalJson({ said, config: o.config_hash, totals })) };
}
