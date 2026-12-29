// 08 v1.4.9 Part D §3.7 (E6-2, E6-5, E6-12): what a delivery cost against the owner's set price and against the
// delivery before it. Pure and browser-safe; exact fractions (bigint), rounded only for display.
import type { Unit } from '../units.js';
import type { Rate } from './bill.js';
import type { Fraction } from './conversions.js';
import { displayPer } from './prices.js';

/** E6-3: how many lines of an item are looked at for one of the same supplier. */
export const DELIVERY_LINES_MAX = 200;
/** E6-12: the dearer / cheaper list goes this many business dates back from the document's date. */
export const DELIVERY_CHANGE_DAYS = 30;
export const SUPPLIER_SHOWN_MAX = 60;

/** E6-2: a name to compare by; a line without one is never the same as another. */
export function supplierKey(typed: string | null): string | null {
  const key = (typed ?? '').trim().replace(/\s+/gu, ' ').toLowerCase();
  return key === '' ? null : key;
}

// 7 or more digits of any script with no letter between them, with the sign and the brackets around them
const PHONE = /[+(]*\p{Nd}(?:[^\p{L}\p{Nd}]*\p{Nd}){6,}\)*/gu;

/** ⚠️ 14 v0.3 P-34: free text as it may leave the hub: its phone numbers cut, null when nothing is left. */
export function withoutPhone(text: string | null): string | null {
  const rest = (text ?? '').replace(PHONE, ' ').replace(/\s+/gu, ' ').trim();
  return /[\p{L}\p{N}]/u.test(rest) ? rest : null;
}

/** E6-2: the typed name as it may leave the hub: without a phone number, at most 60 characters, null when nothing is left. */
export function supplierShown(typed: string | null): string | null {
  const rest = withoutPhone(typed);
  return rest === null ? null : [...rest].slice(0, SUPPLIER_SHOWN_MAX).join('').trim();
}

interface OfSupplier {
  supplier: string | null;
  /** ⚠️ 14 v0.3 P-5: from the list, as the delivery stands now; absent or null = only typed */
  supplier_id?: string | null;
}

/** E6-2: the line before the newest: the latest of the same supplier, else the latest of any other. `earlier` is newest first.
 * ⚠️ 14 v0.3 P-5: two picked from the list are compared by their id; one only typed, by the name. */
export function lineBefore<T extends OfSupplier>(newest: OfSupplier, earlier: Iterable<T>): { line: T; same_supplier: boolean } | null {
  const key = supplierKey(newest.supplier);
  const id = newest.supplier_id ?? null;
  const same = (l: T) => (id !== null && (l.supplier_id ?? null) !== null ? l.supplier_id === id : key !== null && supplierKey(l.supplier) === key);
  let other: T | null = null;
  let seen = 0;
  for (const line of earlier) {
    if (same(line)) return { line, same_supplier: true };
    other ??= line;
    seen += 1;
    if ((key === null && id === null) || seen === DELIVERY_LINES_MAX) break;
  }
  return other === null ? null : { line: other, same_supplier: false };
}

/** num / den, rounded half away from zero; den > 0. */
function rounded(num: bigint, den: bigint): bigint {
  const abs = num < 0n ? -num : num;
  const r = (2n * abs + den) / (2n * den);
  return num < 0n ? -r : r;
}

/** (r − ref) / ref in basis points; null when the reference is free of charge. */
function apartBp(r: Rate, ref: Rate): number | null {
  const base = ref.amount * r.qty;
  return base === 0n ? null : Number(rounded((r.amount * ref.qty - base) * 10_000n, base));
}

export type PriceQuestion = 'price_differs' | 'no_price';

/** E6-5: does the newest delivery ask the owner about the set price? `alert_bp` 0 = never. */
export function priceQuestion(newest: Rate, set: Fraction | null, stock_unit: Unit, alert_bp: number): { ask: PriceQuestion | null; gap_bp: number | null } {
  if (set === null) return { ask: alert_bp === 0 ? null : 'no_price', gap_bp: null };
  const ref: Rate = { amount: set.num, qty: set.den };
  const gap_bp = apartBp(newest, ref);
  const base = ref.amount * newest.qty;
  const off = newest.amount * ref.qty - base;
  const beyond = (off < 0n ? -off : off) * 10_000n > BigInt(alert_bp) * base;
  if (alert_bp === 0 || !beyond) return { ask: null, gap_bp };
  const a = displayPer({ num: newest.amount, den: newest.qty }, stock_unit);
  const b = displayPer(set, stock_unit);
  return { ask: a.minor === b.minor && a.below_one_minor === b.below_one_minor ? null : 'price_differs', gap_bp };
}

/** E6-12: the newest rate against the one before; null when they are equal, or so near that this delivery cost nothing more. */
export function rateChange(newest: Rate, before: Rate): { change_bp: number | null; effect_minor: bigint } | null {
  const diff = newest.amount * before.qty - before.amount * newest.qty;
  const effect_minor = rounded(diff, before.qty);
  return effect_minor === 0n ? null : { change_bp: apartBp(newest, before), effect_minor };
}
