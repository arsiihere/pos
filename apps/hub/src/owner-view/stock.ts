// 15 v0.4 O-44: what the hub tells the owner app about the goods that are there: per bought item "there now" by the same
// sums as `order-needs`, and what the dishes used on the sale days of the last two weeks. Ids and numbers only.
//
// Kept in memory; worked out again an hour later, or as soon as something happened to the stock, a day was opened or
// closed, or the config or the date changed. The days are read one by one, so that a sale in between never waits for all.
import type { Fraction, OwnerStock } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyBaseLogger } from 'fastify';
import { inventoryConfigured, requireInventory } from '../inventory/items.js';
import { costInputsFor } from '../inventory/inputs.js';
import { add } from '../inventory/usage.js';
import { ceilOf, onHand, readOpened, type DaySales, type OpenedDay } from '../purchase/queries/order-needs.js';
import { addDays, orderDayOf } from '../purchase/today.js';

const yieldNow = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const SALE_DATES = 14;
const HOUR_MS = 3_600_000;

const SINCE = `SELECT (SELECT COALESCE(MAX(seq), 0) FROM events) AS head,
  EXISTS (SELECT 1 FROM events WHERE branch_id = (SELECT branch_id FROM events LIMIT 1) AND seq > ? AND (stream_type = 'inventory' OR event_type IN ('BusinessDayOpened', 'BusinessDayClosed'))) AS moved`;

/** The dates among the last 14 that are closed and sold something, oldest first, each with all its days. */
function saleDates(opened: readonly OpenedDay[], today: string): Array<{ date: string; days: OpenedDay[] }> {
  return Array.from({ length: SALE_DATES }, (_, i) => addDays(today, i - SALE_DATES))
    .map((date) => ({ date, days: opened.filter((d) => d.business_date === date && d.closed === 1) }))
    .filter(({ days }) => days.some((d) => d.sold === 1));
}

/** What each date used of each item. */
function usedOn(sales: readonly DaySales[]): Map<string, Fraction> {
  const out = new Map<string, Fraction>();
  for (const s of sales) {
    for (const d of s.dishes.values()) {
      for (const [id, u] of d.usage) {
        if (u.num <= 0n) continue;
        const at = out.get(id);
        out.set(id, at === undefined ? u : add(at, u));
      }
    }
  }
  return out;
}

async function readStock(db: Database.Database, config: BranchConfig, today: string, now: number, at_seq: number): Promise<OwnerStock> {
  const opened = readOpened(db);
  const dates = saleDates(opened, today);
  const days = dates.flatMap((x) => x.days);
  const hand = onHand({ db, config, inv: requireInventory(config), now, today, at_seq, opened }, days.map((d) => ({ d, rest: false, after_ms: Number.NEGATIVE_INFINITY })));
  for (const d of hand.missing) {
    await yieldNow();
    hand.read(new Set([d]));
  }
  await yieldNow();
  const { items, dayOf, inRecipe, sales } = hand.result();

  const used = dates.map(({ days: own }) => usedOn(own.map((d) => sales[days.indexOf(d)]!)));
  const gaps = new Set(sales.flatMap((s) => [...s.gaps]));
  const left_out = new Set(sales.flatMap((s) => [...s.left_out].filter(([, d]) => d.plates > 0).map(([key]) => key.split(' ')[0]!)));
  return {
    at: now,
    dishes_left_out: left_out.size,
    items: items.map(({ t, stands }): OwnerStock['items'][number] => {
      const id = t.item.stock_item_id;
      const c = stands.counted;
      const there = stands.there === null || stands.there.qty < 0 ? null : stands.there.qty;
      const first = used.findIndex((u) => u.has(id));
      const sum = used.reduce<Fraction>((n, u) => add(n, u.get(id) ?? { num: 0n, den: 1n }), { num: 0n, den: 1n });
      return {
        stock_item_id: id,
        stock_unit: t.stock_unit,
        there,
        ...(there !== null ? {} : { why: typeof c === 'string' ? c : ('below' as const) }),
        counted: typeof c === 'string' ? null : dayOf.get(c.business_day_id)!.business_date,
        used: inRecipe.has(id) ? ceilOf(sum) : null,
        sale_days: first === -1 ? dates.length : dates.length - first,
        ...(gaps.has(id) ? { more_used: true as const } : {}),
      };
    }),
  };
}

/** `undefined`: no inventory here, or it could not be read, and the day's document goes without it. */
export type ReadStock = (db: Database.Database, config: BranchConfig, day: EngineState['business_day'], now: number) => Promise<OwnerStock | undefined>;

export function stockReader(log: Pick<FastifyBaseLogger, 'warn'>): ReadStock {
  let kept: { config: BranchConfig; today: string; seq: number; stock: OwnerStock } | null = null;
  return async (db, config, day, now) => {
    try {
      if (!inventoryConfigured(config, costInputsFor(config))) return undefined;
      const { today } = orderDayOf(day, config, now);
      const { head, moved } = db.prepare(SINCE).get(kept?.seq ?? 0) as { head: number; moved: number };
      if (kept === null || kept.config !== config || kept.today !== today || moved === 1 || now - kept.stock.at >= HOUR_MS || now < kept.stock.at) kept = { config, today, seq: head, stock: await readStock(db, config, today, now, head) };
      kept.seq = head;
      return kept.stock;
    } catch (err) {
      log.warn({ err }, 'owner_view.stock_failed');
      return undefined;
    }
  };
}
