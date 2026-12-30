import { billCheck } from '@pos/domain';
import type { LastDeliveryWire, ReceiptWire } from '@pos/events';
import type { MessageKey } from '../../i18n';
import { parseRupees, shownRupees } from '../owner/money';
import type { ForOrders, Line } from './draft';
import { MAX_PRICE, parseQty, readQty, unitLabel } from './qty';
import { po } from '../purchase/words';

// 08 v1.4.8 §8.7 E5-13, E5-14 (08e S-5, S-7): a rate or an amount, and the bill against the items. Pure; money in paisa
// as bigint. Only what a person typed, or what a matching bill confirmed, is ever sent: grey is last time's.

/** what the money of a row needs to know of its item */
export interface BillItem {
  stock_item_id: string;
  name: string;
  stock_unit: string;
  units: readonly { unit_name: string; num: string; den: string }[];
  last_delivery: LastDeliveryWire | null;
  /** ⚠️ 15 v0.3 O-18: `last_delivery` stands for the order's rate */
  of_order?: true;
}

/** `wait`: not known yet (its quantity is not a number, or a rate has none to stand for) */
export type Amount = { k: 'typed' | 'grey'; minor: bigint } | { k: 'none' | 'wait' } | { k: 'bad'; at: 'rate' | 'price'; why: MessageKey };

const half = (a: bigint, b: bigint): bigint => (2n * a + b) / (2n * b);
export const rupees = (minor: bigint): string => shownRupees(Number(minor));

type Fraction = { qty_num: number; qty_den: number };
/** ⚠️ 15 v0.3 O-26: what is good of a row: what came without the bad; null = not a number, or none is good */
export function goodOf(l: Line): Fraction | null {
  const came = parseQty(l.qty);
  const bad = l.bad === undefined ? null : parseQty(l.bad.qty);
  if (came === null || bad === null) return l.bad === undefined ? came : null;
  // decimals: the longer denominator holds both
  const qty_den = Math.max(came.qty_den, bad.qty_den);
  const qty_num = came.qty_num * (qty_den / came.qty_den) - bad.qty_num * (qty_den / bad.qty_den);
  return qty_num > 0 ? { qty_num, qty_den } : null;
}
/** O-26 (QA P8B-44): what a row puts into the stock, as typed, and beside it what was bad: "5 kg" and "(1 kg bad, sent back)" */
export function lineQty(l: Line): { qty: string; bad?: string } {
  const [good, bad] = [goodOf(l), l.bad === undefined ? null : parseQty(l.bad.qty)];
  const unit = unitLabel(l.unit);
  if (good === null || bad === null || bad.qty_num === 0) return { qty: `${l.qty.trim()} ${unit}` };
  return { qty: `${decimal(good.qty_num, good.qty_den) ?? l.qty.trim()} ${unit}`, bad: `(${po('bad.line', { qty: `\u2066${l.bad!.qty.trim()} ${unit}\u2069` })})` };
}
/** the weight was made smaller than what was bad of it (QA P8B-22): no delivery until one of them is put right */
export function moreBad(l: Line): boolean {
  const [came, bad] = [parseQty(l.qty), l.bad === undefined ? null : parseQty(l.bad.qty)];
  return l.absent !== true && came !== null && bad !== null && bad.qty_num * came.qty_den > came.qty_num * bad.qty_den;
}
/** nothing of this row goes into the stock: it did not come, or all of it was bad */
export const isOut = (l: Line): boolean => l.absent === true || (l.bad !== undefined && parseQty(l.qty) !== null && parseQty(l.bad.qty) !== null && goodOf(l) === null && !moreBad(l));

const stockText = (qty: number, unit: { num: string; den: string }): string | null => {
  const [num, den] = [BigInt(qty) * BigInt(unit.den), BigInt(unit.num)];
  return num <= BigInt(Number.MAX_SAFE_INTEGER) && den <= BigInt(Number.MAX_SAFE_INTEGER) ? decimal(Number(num), Number(den)) : null;
};
/** a stock quantity in a unit of the item, as typed; the stock unit itself always holds it */
export function inUnit(qty: number, item: Pick<BillItem, 'stock_unit' | 'units'>, unit: string): { qty: string; unit: string } {
  const u = item.units.find((x) => x.unit_name === unit);
  const text = u === undefined ? null : stockText(qty, u);
  return text === null ? { qty: String(qty), unit: item.stock_unit } : { qty: text, unit };
}

/** what an amount is for, as a fraction and in stock units: the good, with the bad that they charged for (O-26, O-27) */
function qtyOf(l: Line, item: BillItem): { num: bigint; den: bigint; stockNum: bigint; stockDen: bigint } | null {
  const u = item.units.find((x) => x.unit_name === l.unit);
  const read = readQty(l.qty, item, l.unit);
  const q = !read.ok || l.bad === undefined || l.bad.charged ? read : { ok: true as const, q: goodOf(l) };
  if (!q.ok || q.q === null || u === undefined) return null;
  const [num, den] = [BigInt(q.q.qty_num), BigInt(q.q.qty_den)];
  return { num, den, stockNum: num * BigInt(u.num), stockDen: den * BigInt(u.den) };
}

/** E5-13: the amount of a row: the box typed last leads; both empty → last time's, grey */
export function amountOf(l: Line, item: BillItem): Amount {
  const at = l.price.trim() !== '' ? 'price' : (l.rate ?? '').trim() !== '' ? 'rate' : null;
  const q = qtyOf(l, item);
  if (at === null) {
    if (item.last_delivery === null) return { k: 'none' };
    if (q === null) return { k: 'wait' };
    const { price_total_minor, qty_stock_units } = item.last_delivery;
    const minor = half(BigInt(price_total_minor) * q.stockNum, q.stockDen * BigInt(qty_stock_units));
    return minor === 0n || minor > BigInt(MAX_PRICE) ? { k: 'none' } : { k: 'grey', minor };
  }
  const typed = parseRupees(at === 'price' ? l.price : l.rate!);
  if (!typed.ok) return { k: 'bad', at, why: 'inventory.count.bad_number' };
  if (typed.value === 0) return { k: 'bad', at, why: 'inventory.f.price_zero' };
  if (at === 'rate' && q === null) return { k: 'wait' };
  const minor = at === 'price' ? BigInt(typed.value) : half(BigInt(typed.value) * q!.num, q!.den);
  if (minor === 0n) return { k: 'bad', at, why: 'inventory.f.price_zero' };
  return minor > BigInt(MAX_PRICE) ? { k: 'bad', at, why: 'inventory.f.too_large' } : { k: 'typed', minor };
}

/** E5-13: what the two boxes show: the typed text, the worked-out other one, or last time's as grey */
export function boxesOf(l: Line, item: BillItem): { rate: string; price: string; greyRate: string; greyPrice: string } {
  const a = amountOf(l, item);
  const out = { rate: l.rate ?? '', price: l.price, greyRate: '', greyPrice: '' };
  const text = (minor: bigint) => (minor === 0n ? '' : rupees(minor));
  if (a.k === 'typed') {
    if (l.price.trim() === '') return { ...out, price: rupees(a.minor) };
    const q = qtyOf(l, item);
    return q === null ? out : { ...out, rate: text(half(a.minor * q.den, q.num)) };
  }
  if (a.k !== 'grey' && !(a.k === 'wait' && out.rate.trim() === '')) return out;
  const u = item.units.find((x) => x.unit_name === l.unit);
  const last = item.last_delivery;
  if (u === undefined || last === null) return out;
  return { ...out, greyRate: text(half(BigInt(last.price_total_minor) * BigInt(u.num), BigInt(u.den) * BigInt(last.qty_stock_units))), greyPrice: a.k === 'grey' ? rupees(a.minor) : '' };
}

export type BillState =
  | { k: 'idle' }
  /** one item, no bill total: its amount is the bill, and it is grey (last time's, or the order's: `greyOf`) */
  | { k: 'one_grey' }
  | { k: 'sum'; sum: bigint; grey: boolean }
  | { k: 'no_rate'; names: string[]; sum: bigint; total: bigint }
  | { k: 'match'; rounded: bigint | null }
  | { k: 'different'; diff: bigint; canRound: boolean; grey: boolean };

export interface BillView {
  /** a bill total is asked (E5-14: from two items on, or one already typed) */
  ask: boolean;
  /** everything typed or grey */
  together: bigint;
  total: bigint | null;
  totalBad: MessageKey | null;
  state: BillState;
  /** ⚠️ 15 v0.3 O-18: whose rate the grey amounts are at */
  greyOf: 'last' | 'order' | 'both';
}

export interface Goods {
  lines: readonly Line[];
  total?: string | undefined;
  /** E5-14: the difference, bill − items in paisa, that the person said the seller rounded off */
  rounded?: string | undefined;
}

/** E5-14: the bill against the items, with E5-3's one question for hub and screen */
export function billView(g: Goods, items: readonly BillItem[]): BillView {
  const rows = g.lines.flatMap((l) => {
    if (isOut(l)) return []; // ⚠️ 15 v0.3 O-26
    const item = items.find((x) => x.stock_item_id === l.stock_item_id);
    return item === undefined ? [] : [{ item, a: amountOf(l, item) }];
  });
  const text = (g.total ?? '').trim();
  const read = parseRupees(text);
  const totalBad: MessageKey | null = text === '' ? null : !read.ok ? 'inventory.count.bad_number' : read.value === 0 ? 'inventory.f.price_zero' : read.value > MAX_PRICE ? 'inventory.f.too_large' : null;
  const total = text === '' || totalBad !== null || !read.ok ? null : BigInt(read.value);
  const sumOf = (k: readonly Amount['k'][]) => rows.reduce((s, r) => s + (k.includes(r.a.k) ? (r.a as { minor: bigint }).minor : 0n), 0n);
  const together = sumOf(['typed', 'grey']);
  const ask = rows.length >= 2 || text !== '';
  const greys = rows.filter((r) => r.a.k === 'grey');
  const grey = greys.length > 0;
  const greyOf = !greys.some((r) => r.item.of_order) ? 'last' : greys.every((r) => r.item.of_order) ? 'order' : 'both';
  const is = (state: BillState): BillView => ({ ask, together, total, totalBad, state, greyOf });
  if (rows.length === 0 || totalBad !== null || rows.some((r) => r.a.k === 'bad' || r.a.k === 'wait')) return is({ k: 'idle' });
  if (!ask) return is(grey ? { k: 'one_grey' } : { k: 'idle' });
  if (total === null) return is(together === 0n ? { k: 'idle' } : { k: 'sum', sum: sumOf(['typed']), grey });
  const bare = rows.filter((r) => r.a.k === 'none');
  if (bare.length > 0) return is({ k: 'no_rate', names: bare.map((r) => r.item.name), sum: together, total });
  const amounts = rows.map((r) => (r.a as { minor: bigint }).minor);
  const diff = total - together;
  if (billCheck({ bill_total: total, rounded: false, amounts }).state === 'match') return is({ k: 'match', rounded: null });
  const canRound = billCheck({ bill_total: total, rounded: true, amounts }).state === 'match';
  if (canRound && g.rounded === String(diff)) return is({ k: 'match', rounded: diff });
  return is({ k: 'different', diff, canRound, grey });
}

/** a quantity as a person types it; null = no decimal of six places holds it */
function decimal(num: number, den: number): string | null {
  for (let d = 0; d <= 6; d += 1) {
    const n = BigInt(num) * 10n ** BigInt(d);
    if (n % BigInt(den) !== 0n) continue;
    const s = String(n / BigInt(den)).padStart(d + 1, '0');
    return d === 0 ? s : `${s.slice(0, -d)}.${s.slice(-d)}`;
  }
  return null;
}

/** E5-17, E5-18: a form's rows as the hub has the receipt: the amounts lead; each row knows its old line */
export function goodsOfReceipt(r: ReceiptWire): ForOrders & { supplier: string; supplier_id?: string; lines: Line[]; total: string; rounded?: string } {
  const only = r.refused.filter((x) => !r.lines.some((l) => l.stock_item_id === x.stock_item_id));
  const sum = r.lines.reduce((s, l) => s + BigInt(l.price_total_minor ?? 0), 0n);
  return {
    supplier: r.supplier ?? '',
    ...(r.bill?.supplier_id != null && { supplier_id: r.bill.supplier_id }),
    lines: r.lines.map((l) => {
      // ⚠️ 15 v0.3 O-26, O-29: the box holds what came, the bad with it, in one unit
      const x = r.refused.find((y) => y.stock_item_id === l.stock_item_id);
      const same = x === undefined || x.unit_name === l.unit_name;
      const den = x === undefined ? l.qty_den : Math.max(l.qty_den, x.qty_den);
      const bad = x === undefined || !same ? null : decimal(x.qty_num, x.qty_den);
      const came = !same || (x !== undefined && (den % l.qty_den !== 0 || den % x.qty_den !== 0)) ? null : l.qty_num * (den / l.qty_den) + (x === undefined ? 0 : x.qty_num * (den / x.qty_den));
      const qty = came === null || (x !== undefined && bad === null) ? null : decimal(came, den);
      return {
        stock_item_id: l.stock_item_id,
        unit: qty === null ? l.stock_unit : l.unit_name,
        qty: qty ?? String(l.qty_stock_units + (x?.qty_stock_units ?? 0)),
        ...(x !== undefined && { bad: { qty: qty === null ? String(x.qty_stock_units) : bad!, charged: x.charged } }),
        pieces: l.piece_count === null ? '' : String(l.piece_count),
        price: l.price_total_minor === null ? '' : rupees(BigInt(l.price_total_minor)),
        from: l.line_no,
      };
    }),
    ...(only.length > 0 && { refused_only: only.map((x) => ({ stock_item_id: x.stock_item_id, unit_name: x.unit_name, qty_num: x.qty_num, qty_den: x.qty_den, charged: x.charged })) }),
    total: r.bill_total_minor === null ? '' : rupees(BigInt(r.bill_total_minor)),
    ...(r.rounded && r.bill_total_minor !== null && { rounded: String(BigInt(r.bill_total_minor) - sum) }),
  };
}

/** `INVENTORY_PRICE_CHANGED`: the receipt read again; a row whose stored amount moved shows the new one, the rest stays typed */
export function afterChange<G extends { lines: Line[]; total?: string | undefined; rounded?: string | undefined }>(g: G, was: ReceiptWire, now: ReceiptWire): G {
  const fresh = goodsOfReceipt(now);
  const stored = (r: ReceiptWire, no: number | undefined) => r.lines.find((l) => l.line_no === no)?.price_total_minor ?? null;
  // a total the person typed over stays; the seller's rounding belongs to the stored one
  const moved = was.bill_total_minor !== now.bill_total_minor || (was.rounded !== now.rounded && g.total === goodsOfReceipt(was).total);
  return {
    ...g,
    lines: g.lines.map((l) => (l.from === undefined || stored(was, l.from) === stored(now, l.from) ? l : { ...l, rate: '', price: fresh.lines.find((x) => x.from === l.from)?.price ?? '' })),
    ...(moved && { total: fresh.total, rounded: fresh.rounded }),
  };
}
