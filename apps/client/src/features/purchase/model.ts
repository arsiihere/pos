// 15 v0.3 §3.2 (O-4 – O-9, O-12): what this tablet makes of the hub's `order-needs`: the sum again on each change, who
// brings what, and one card per supplier. Pure; quantities are whole stock units; what is not known is null, never 0.
import { orderNeed, orderTotal, toPacks, usageNeed, type NeedAnswer, type Unit } from '@pos/domain';
import type { OrderNeedsItem, OrderNeedsOpenLine, OrderNeedsResponse } from '@pos/events';
import { newUlid } from '../../app/ulid';
import { parseQty } from '../inventory/qty';

/** a box is typed in kg, litres or pieces */
export const boxPer = (unit: Unit): number => (unit === 'piece' ? 1 : 1_000);
export const MAX_QTY = 1_000_000_000;
/** "12.5" kg → 12500; empty, no number or a part of a piece → null */
export function readBox(text: string, unit: Unit): number | null {
  const q = parseQty(text);
  if (q === null) return null;
  const n = (q.qty_num * boxPer(unit)) / q.qty_den;
  if (unit === 'piece' && !Number.isInteger(n)) return null;
  const whole = Math.round(n);
  return whole <= MAX_QTY ? whole : null;
}
export const boxText = (qty: number, unit: Unit): string => (unit === 'piece' ? String(qty) : (qty / 1_000).toFixed(3).replace(/\.?0+$/, ''));

export interface DraftLine {
  supplier_id: string | null;
  text: string;
  /** O-8 "Keep 12 kg": not made whole packs */
  keep: boolean;
}
export interface CardLine {
  order_line_id: string;
  stock_item_id: string;
  name: string;
  stock_unit: Unit;
  qty: number;
  proposed_qty: number | null;
  rate_minor: number | null;
  pack_qty: number | null;
}
export interface Card {
  order_id: string;
  supplier_id: string;
  due_date: string;
  /** O-8: it comes after the first whole day that is bought for */
  after: string | null;
  lines: CardLine[];
  /** sent, and no answer yet: only the same order can be sent again */
  locked: { by: 'print' | 'copy' | 'phone'; confirm: boolean } | null;
  sent: { order_no: number; waits: boolean } | null;
}
export interface OrderDraft {
  /** the day it was begun on */
  today: string | null;
  until: string | null;
  plates: Record<string, string>;
  there: Record<string, string>;
  /** what the hub knew when each of them was written */
  there_seq: Record<string, number>;
  lines: Record<string, DraftLine[]>;
  /** `item|supplier` → rupees per kg, litre or piece */
  rates: Record<string, string>;
  added: string[];
  /** O-12: "No, it is not that order": the lines that stay on the way (order line | delivery) */
  not_it: string[];
  cards: Card[];
  as_of_seq: number;
  sent_here: string[];
}
export const EMPTY_ORDER: OrderDraft = { today: null, until: null, plates: {}, there: {}, there_seq: {}, lines: {}, rates: {}, added: [], not_it: [], cards: [], as_of_seq: 0, sent_here: [] };

const saved = (d: OrderDraft): boolean => d.cards.some((c) => c.locked !== null || c.sent !== null);
/** an order with no answer yet stands through the night, as it was sent; a sum of yesterday and what was typed for it do not */
export const ofToday = (d: OrderDraft, today: string): OrderDraft => {
  if (d.today === null || d.today === today) return d;
  const cards = d.cards.filter((c) => c.locked !== null);
  return cards.length === 0 ? EMPTY_ORDER : { ...EMPTY_ORDER, today, cards, as_of_seq: d.as_of_seq, sent_here: d.sent_here };
};
/**
 * O-6 (QA P8B-43): goods came, went or were counted after the person wrote what is there: that number is old and nobody
 * knows the new one. The box is empty again, with what was made of it by hand, so that they look once more.
 */
export function lookAgain(d: OrderDraft, data: Pick<OrderNeedsResponse, 'items'>): OrderDraft {
  const old = new Set(data.items.filter((i) => d.there[i.stock_item_id] !== undefined && i.changed_seq > (d.there_seq[i.stock_item_id] ?? 0)).map((i) => i.stock_item_id));
  if (old.size === 0) return d;
  const without = <T,>(r: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(r).filter(([id]) => !old.has(id)));
  return { ...d, there: without(d.there), there_seq: without(d.there_seq), lines: without(d.lines) };
}
/** the page of the cards comes first while one of them waits for an answer */
export const mustFinish = (d: OrderDraft): boolean => d.cards.some((c) => c.locked !== null);
export { saved as someSent };

export const rateKey = (item: string, supplier: string): string => `${item}|${supplier}`;
export const cameKey = (l: OrderNeedsOpenLine): string => `${l.order_line_id}|${l.came?.event_id ?? ''}`;
/** O-12: goods came, and nobody has said whether it was this order */
export const cameLines = (d: OrderNeedsResponse, draft: OrderDraft): OrderNeedsOpenLine[] => d.open_lines.filter((l) => l.came !== null && !l.waits && !draft.not_it.includes(cameKey(l)));

export interface LineState extends DraftLine {
  /** what was typed; null = no number */
  typed: number | null;
  /** what is ordered: whole packs unless "Keep" */
  qty: number;
  pack_qty: number | null;
  /** whole packs would make it another number: "5 kg packs: 15 kg" */
  packs: number | null;
  rate_minor: number | null;
  /** the rate's day; null = typed here, or none */
  rate_date: string | null;
}
export interface ItemState {
  item: OrderNeedsItem;
  sum: NeedAnswer;
  there: number | null;
  below_zero: boolean;
  way: OrderNeedsOpenLine[];
  waits: OrderNeedsOpenLine[];
  /** the sum's answer; null = a person says it */
  proposed: number | null;
  lines: LineState[];
  /** all of it, as it will be ordered; null = nothing said yet */
  qty: number | null;
  at: 'order' | 'look' | 'enough' | 'by_hand';
  /** O-4, O-6: more may be needed than the sum knows */
  need_about: boolean;
  /** the plates of a dish that uses it cannot be read: no number stands for it */
  unread: boolean;
  /** nobody knows how much to order: `unread`, or none is needed for sure and what is there was only just written */
  open: boolean;
  wrong: boolean;
}

export const minorOf = (rupees: string): number | null => {
  const m = /^(\d{1,3}(?:,\d{2,3})*|\d+)(?:\.(\d{1,2}))?$/.exec(rupees.trim());
  if (m === null) return null;
  const n = Number(m[1]!.replaceAll(',', '')) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

export function rateOf(item: OrderNeedsItem, supplier_id: string | null, draft: Pick<OrderDraft, 'rates'>): { minor: number | null; date: string | null; wrong: boolean } {
  const typed = supplier_id === null ? undefined : draft.rates[rateKey(item.stock_item_id, supplier_id)];
  if (typed !== undefined) return { minor: minorOf(typed), date: null, wrong: typed.trim() !== '' && minorOf(typed) === null };
  const last = item.suppliers.find((s) => s.supplier_id === supplier_id)?.last_rate ?? null;
  return last === null || last.rate_minor === 0 ? { minor: null, date: null, wrong: false } : { minor: last.rate_minor, date: last.business_date, wrong: false };
}

export const platesOf = (d: OrderNeedsResponse['dishes'][number], draft: Pick<OrderDraft, 'plates'>): number | null => {
  const typed = draft.plates[d.item_id];
  return typed === undefined ? d.plates : readBox(typed, d.sale_unit);
};

/** O-4: a number that cannot be read, or one taken out: never 0. Nothing to copy and nothing written is no mistake. */
export const wrongPlates = (d: OrderNeedsResponse, draft: Pick<OrderDraft, 'plates'>): OrderNeedsResponse['dishes'] =>
  d.dishes.filter((x) => platesOf(x, draft) === null && (x.plates !== null || (draft.plates[x.item_id] ?? '').trim() !== ''));

/** O-7, D-12: sent, and due after the last day bought for: said, never taken off */
export const lateLines = (s: ItemState, until: string): ItemState['way'] => (s.sum.by === 'recipe' ? s.way.filter((l) => l.due_date > until) : []);

export function itemStates(d: OrderNeedsResponse, draft: OrderDraft): ItemState[] {
  const need = usageNeed(
    d.dishes.map((x) => ({
      plates: platesOf(x, draft) ?? 0,
      usage: new Map(x.usage.map((u) => [u.stock_item_id, { num: BigInt(u.num), den: BigInt(u.den) * BigInt(x.usage_plates) }])),
    })),
  );
  const usedIn = (dishes: OrderNeedsResponse['dishes']): Set<string> => new Set(dishes.flatMap((x) => x.usage.map((u) => u.stock_item_id)));
  const noNumber = usedIn(d.dishes.filter((x) => platesOf(x, draft) === null));
  const misread = usedIn(wrongPlates(d, draft));
  const active = new Set(d.suppliers.filter((s) => s.active).map((s) => s.supplier_id));
  const open = d.open_lines.filter((l) => l.due_date >= d.today && (l.came === null || draft.not_it.includes(cameKey(l))));
  return d.items.map((item): ItemState => {
    const id = item.stock_item_id;
    const mine = open.filter((l) => l.stock_item_id === id && l.stock_unit === item.stock_unit);
    const way = mine.filter((l) => !l.waits);
    const sumOf = (l: readonly OrderNeedsOpenLine[]): bigint => l.reduce((n, x) => n + BigInt(x.qty), 0n);
    const typedThere = draft.there[id];
    const written = typedThere === undefined ? null : readBox(typedThere, item.stock_unit);
    const there = written ?? (item.there === null ? null : Math.max(0, item.there.qty));
    const uses = need.get(id) ?? (item.in_recipe ? { num: 0n, den: 1n } : null);
    const sum = orderNeed({
      there: there === null ? null : BigInt(there),
      on_the_way: sumOf(way),
      on_the_way_in_time: sumOf(way.filter((l) => l.due_date <= d.until)),
      need: uses,
      safety_bp: item.safety_bp,
      limits: item.limits === null ? null : { min: BigInt(item.limits.min), max: BigInt(item.limits.max) },
    });
    const byRecipe = sum.by === 'recipe';
    const unread = byRecipe && misread.has(id);
    // O-4, O-6: needed by a dish with a gap in its recipe, or without a number, is not "nothing needed"
    const unsure = item.need_about || noNumber.has(id);
    const nothing = byRecipe && sum.need === 0n && !unsure;
    const proposed = nothing ? 0 : sum.qty === null ? null : Number(sum.qty);
    const first = item.suppliers.find((s) => active.has(s.supplier_id));
    const given = draft.lines[id];
    const raw: DraftLine[] = given ?? (proposed !== null && proposed > 0 ? [{ supplier_id: first?.supplier_id ?? null, text: boxText(proposed, item.stock_unit), keep: false }] : []);
    let wrong = false;
    const lines = raw.map((l): LineState => {
      const typed = given === undefined ? proposed : l.text.trim() === '' ? 0 : readBox(l.text, item.stock_unit);
      if (typed === null) wrong = true;
      const pack = item.suppliers.find((s) => s.supplier_id === l.supplier_id)?.pack_qty ?? null;
      const whole = Number(toPacks(BigInt(typed ?? 0), pack === null ? null : BigInt(pack)));
      const rate = rateOf(item, l.supplier_id, draft);
      if (rate.wrong) wrong = true;
      return { ...l, typed, qty: l.keep ? (typed ?? 0) : whole, pack_qty: pack, packs: whole !== (typed ?? 0) ? whole : null, rate_minor: rate.minor, rate_date: rate.date };
    });
    const asks = item.there === null && !nothing && sum.by !== 'hand';
    const at = asks ? 'look' : given !== undefined || draft.added.includes(id) || (proposed ?? 0) > 0 || unread ? 'order' : sum.by === 'hand' ? 'by_hand' : 'enough';
    return {
      item, sum, there, below_zero: item.there !== null && item.there.qty < 0 && written === null, way, waits: mine.filter((l) => l.waits), proposed, lines,
      qty: raw.length === 0 ? proposed : lines.reduce((n, l) => n + l.qty, 0), at, wrong,
      need_about: byRecipe && unsure, unread,
      open: unread || (item.there === null && byRecipe && unsure && given === undefined && (proposed ?? 0) === 0),
    };
  });
}

export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const LINES_MAX = 20;

/** O-8, O-9: one card per supplier, at most 20 lines each. Items nobody brings yet are not here (`homeless`). */
export function cardsOf(d: OrderNeedsResponse, states: readonly ItemState[], newId: () => string = newUlid): Card[] {
  const by = new Map<string, { line: CardLine; lead: number }[]>();
  for (const s of states) {
    for (const l of s.lines) {
      if (l.qty <= 0 || l.supplier_id === null) continue;
      const lead = s.item.suppliers.find((x) => x.supplier_id === l.supplier_id)?.lead_days ?? 1;
      const line: CardLine = { order_line_id: newId(), stock_item_id: s.item.stock_item_id, name: s.item.name, stock_unit: s.item.stock_unit, qty: l.qty, proposed_qty: s.proposed, rate_minor: l.rate_minor, pack_qty: l.pack_qty };
      const at = by.get(l.supplier_id) ?? [];
      const same = at.find((x) => x.line.stock_item_id === line.stock_item_id);
      if (same === undefined) by.set(l.supplier_id, [...at, { line, lead }]);
      else same.line.qty += line.qty;
    }
  }
  const whole = d.days.find((x) => !x.rest)?.date ?? null;
  return [...by].flatMap(([supplier_id, all]) => {
    const out: Card[] = [];
    for (let i = 0; i < all.length; i += LINES_MAX) {
      const part = all.slice(i, i + LINES_MAX);
      out.push({ order_id: newId(), supplier_id, due_date: addDays(d.today, Math.max(...part.map((x) => x.lead))), after: whole, lines: part.map((x) => x.line), locked: null, sent: null });
    }
    return out;
  });
}
/** ordered, but from nobody */
export const homeless = (states: readonly ItemState[]): ItemState[] => states.filter((s) => s.lines.some((l) => l.qty > 0 && l.supplier_id === null));

export const totalOf = (lines: ReadonlyArray<{ stock_unit: Unit; qty: number; rate_minor: number | null }>): { minor: number | null; without_rate: number } => {
  const t = orderTotal(lines.map((l) => ({ stock_unit: l.stock_unit, qty: BigInt(l.qty), rate_minor: l.rate_minor === null ? null : BigInt(l.rate_minor) })));
  return { minor: t.minor === null ? null : Number(t.minor), without_rate: t.without_rate };
};

/** in the order they came */
export function groupBy<T>(list: readonly T[], key: (x: T) => string): T[][] {
  const by = new Map<string, T[]>();
  for (const x of list) by.set(key(x), [...(by.get(key(x)) ?? []), x]);
  return [...by.values()];
}
