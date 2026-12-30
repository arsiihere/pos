import { WASTE_REASONS, type TodaysCostWire } from '@pos/events';
import type { HubError } from '../../api/hub-admin';
import { t, type MessageKey } from '../../i18n';
import { errorKey, fill } from '../../i18n/en';
import { money } from '../staff/orders/money';
import { unitWord } from '../../i18n/units';

// 08 v1.4 Part D S3, S18, §8.1, §9: the screen's texts for the hub's numbers. Quantities are shown as the hub sends
// them (stock units, never summed or converted here: owner rulings G-7 / G-10); a typed quantity becomes the wire's
// `{ qty_num, qty_den }` exactly ("18.5" → 185 / 10), the hub resolves the unit and rounds (S3).

export type WasteReason = (typeof WASTE_REASONS)[number];
export { WASTE_REASONS };

/** S1a-15 D-1: thousands commas, "1,000" and "1,20,000": the last group three digits, those before it two or three */
const QTY_RE = /^(\d+|[1-9]\d{0,2}(?:,\d{2,3})*,\d{3})(?:\.(\d{1,6}))?$/;

/** "18.5" → { qty_num: 185, qty_den: 10 }; "0" → { 0, 1 }; "1,000" → { 1000, 1 }; anything else (empty, "1,5", "-2", 7 decimals) → null. */
export function parseQty(text: string): { qty_num: number; qty_den: number } | null {
  const m = QTY_RE.exec(text.trim());
  if (m === null) return null;
  const frac = m[2] ?? '';
  const qty_num = Number(`${m[1]!.replaceAll(',', '')}${frac}`);
  if (!Number.isSafeInteger(qty_num)) return null;
  return { qty_num, qty_den: 10 ** frac.length };
}

/** S1a-15 D-6: does this come to whole pieces in its unit? 2.5 eggs no, 0.5 dozen (12 / 1) yes. */
export const wholePieces = (q: { qty_num: number; qty_den: number }, unit: { num: string; den: string }): boolean =>
  (BigInt(q.qty_num) * BigInt(unit.num)) % (BigInt(q.qty_den) * BigInt(unit.den)) === 0n;

interface Measured {
  stock_unit: string;
  units?: readonly { unit_name: string; num: string; den: string }[];
}

/** D-6: refused for this item of the day? Only one kept in pieces; a prepared item (no `units`) has only its stock unit. */
export function brokenPieces(q: { qty_num: number; qty_den: number }, item: Measured | undefined, unit: string): boolean {
  if (item === undefined || item.stock_unit !== 'piece') return false;
  const u = item.units === undefined ? { num: '1', den: '1' } : item.units.find((x) => x.unit_name === unit);
  return u !== undefined && !wholePieces(q, u);
}

/** §3.3: the most of a quantity as sent, and in the item's stock unit */
const MAX_QTY = 1_000_000_000n;
/** §3.3: the most a line can cost, in paisa */
export const MAX_PRICE = 10_000_000_000;

/** S1a-8: a typed quantity of an item, or what is wrong with it. More than 0, but for a count (`zero`), where 0 is a number too. */
export function readQty(text: string, item: Measured | undefined, unit: string, zero = false): { ok: true; q: { qty_num: number; qty_den: number } } | { ok: false; why: MessageKey } {
  const q = parseQty(text);
  if (q === null) return { ok: false, why: QTY_RE.test(text.trim()) ? 'inventory.f.too_large' : 'inventory.count.bad_number' };
  if (q.qty_num === 0) return zero ? { ok: true, q } : { ok: false, why: 'inventory.f.qty_zero' };
  if (brokenPieces(q, item, unit)) return { ok: false, why: 'inventory.f.whole_pieces' };
  const u = item?.units?.find((x) => x.unit_name === unit) ?? { num: '1', den: '1' };
  // twice the quantity in stock units, as a fraction: the hub rounds half up
  const twice = 2n * BigInt(q.qty_num) * BigInt(u.num);
  const den = BigInt(q.qty_den) * BigInt(u.den);
  if (BigInt(q.qty_num) > MAX_QTY || twice >= (2n * MAX_QTY + 1n) * den) return { ok: false, why: 'inventory.f.too_large' };
  if (!zero && twice < den) return { ok: false, why: 'inventory.f.qty_zero' };
  return { ok: true, q };
}

/**
 * ⚠️ 08 v1.4.4 S1a-6: from `from` (1 000) up a g / ml number reads in kg / L, exact (three decimals always hold it), no
 * trailing zeros: 18500 g → "18.5 kg"; below → "950 g"; pieces never. Integer arithmetic, display only. `n` is ≥ 0.
 */
export function qtyText(n: number, unit: string, from = 1_000): string {
  if ((unit === 'g' || unit === 'ml') && n >= from) {
    const part = String(n % 1_000).padStart(3, '0').replace(/0+$/, '');
    return `${Math.floor(n / 1_000).toLocaleString('en-US')}${part === '' ? '' : `.${part}`} ${t(unit === 'g' ? 'inventory.unit.kg' : 'inventory.unit.l')}`;
  }
  const name = unit === 'piece' && n === 1 ? t('inventory.unit.piece_one') : unit === 'piece' || unit === 'g' || unit === 'ml' ? t(`inventory.unit.${unit}` as MessageKey) : unit;
  return `${n.toLocaleString('en-US')} ${name}`;
}

/** a sign and its number, the unit after them: beside an Urdu unit the sign would jump to the number's other side */
export const signed = (sign: string, text: string): string => (URDU.test(text) ? text.replace(/^[\d.,]+/, (n) => `\u2066${sign}${n}\u2069`) : `${sign}${text}`);

/** S1a-6 on a closed sheet: kg / L from 100 up ("0.6 kg"), zero is "0", below zero keeps its sign. */
export function sheetQty(n: number, unit: string): string {
  if (n === 0) return '0';
  return n < 0 ? signed('−', qtyText(-n, unit, 100)) : qtyText(n, unit, 100);
}

/** S1a-5: the unit an item starts with when the device has no last one: kg / l when it can be entered so, else its own. */
export function firstUnit(stockUnit: string, units: readonly string[]): string {
  const big = stockUnit === 'g' ? 'kg' : stockUnit === 'ml' ? 'l' : null;
  return big !== null && units.includes(big) ? big : stockUnit;
}

/** a unit in a pick list: `piece` → "pcs"; kg, g, L and ml in the screen's language; one the owner named as named */
export function unitLabel(unit: string): string {
  if (unit === 'piece') return t('inventory.unit.pcs');
  return unitWord(unit);
}

/**
 * S1a-6: the hub's entry summary ("Bilal: Paye 18500 g, Beef 500 g"; §6.6) in parts: who recorded it (only when the
 * hub names another person) and what, each quantity that follows a known item's name as `qtyText` shows it. A size
 * inside a name, or an item this day does not know, stays as sent.
 */
export function entryParts(summary: string, names: readonly string[]): { who: string | null; text: string } {
  const known = [...names].sort((a, b) => b.length - a.length);
  if (known.length === 0) return { who: null, text: summary };
  const starts = (x: string) => known.some((n) => x.startsWith(`${n} `));
  const m = /^(.+?): ([\s\S]*)$/.exec(summary);
  const named = m !== null && !starts(summary) && starts(m[2]!);
  const any = known.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return {
    who: named ? m[1]! : null,
    text: (named ? m[2]! : summary).replace(new RegExp(`(^|, )(${any}) (\\d+) (g|ml|piece)(?=, |$)`, 'g'), (whole, sep: string, name: string, n: string, unit: string) =>
      Number.isSafeInteger(Number(n)) ? `${sep}${name} ${qtyText(Number(n), unit)}` : whole,
    ),
  };
}

/**
 * S1a-14 (QA P1-09): an entry's text cut where a known item's name and its amount meet: [text, name, " ", amount, text, …],
 * joined it is the same text. The screen draws each name and each amount in its own direction.
 */
export function summaryBits(text: string, names: readonly string[]): string[] {
  const any = [...names]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  if (any === '') return [text];
  const out: string[] = [];
  let at = 0;
  for (const m of text.matchAll(new RegExp(`(?<=^|, )(${any}) (–|\\d[\\d.,]* [^\\d,]+)(?=, |$)`, 'g'))) {
    out.push(text.slice(at, m.index), m[1]!, ' ', m[2]!);
    at = m.index + m[0].length;
  }
  return [...out, text.slice(at)];
}

const URDU = /[\u0600-\u06ff]/;
/** `fill`, and an Urdu name in an English line is isolated, so it never moves the number beside it (S1a-14, QA P1-09) */
export function fillLine(text: string, values: Record<string, string>): string {
  if (URDU.test(text)) return fill(text, values);
  return fill(text, Object.fromEntries(Object.entries(values).map(([k, v]) => [k, isolated(v)])));
}
/** a name that stands in a list or a line of the other direction */
export const isolated = (name: string): string => (URDU.test(name) && !name.startsWith('\u2068') ? `\u2068${name}\u2069` : name);

/** S1b-8, S1a-14 (QA P2-15): an item and its amount in a card's line, name first; an Urdu name never turns the number round */
export const itemText = (name: string, qty: string): string => (qty === '' ? isolated(name) : URDU.test(name + qty) ? `${isolated(name)} \u2068${qty}\u2069` : `${name} ${qty}`);
/** the same for the text of an entry, whose items are known by name */
export function itemsText(text: string, names: readonly string[]): string {
  const b = summaryBits(text, names);
  let out = b[0]!;
  for (let i = 1; i < b.length; i += 4) out += itemText(b[i]!, b[i + 2]!) + b[i + 3]!;
  return out;
}

/** S1a-9: what a read that got no answer says (nothing was sent, QA P1-11) */
export const readErrorText = (e: HubError): string => (e.kind === 'network' ? t('inventory.hub_down') : errorText(e));

/** S18: the label of a cost — "Menu cost" when its source is the menu (always for a packet, G-6), else "Today's cost". */
export function costLabel(c: TodaysCostWire | null): string {
  return c !== null && c.source === 'menu' ? t('inventory.menu_cost') : t('inventory.todays_cost');
}

/** S18 / §4.2 `display_per`: "Rs 1,800 / kg"; none → "No cost yet" (never 0, S6). */
export function costValue(c: TodaysCostWire | null): string {
  if (c === null) return t('inventory.no_cost');
  const minor = Number(c.display_per.minor);
  const shown = Number.isSafeInteger(minor) ? money(minor) : `Rs ${c.display_per.minor}`;
  return fill(t('inventory.cost_per'), { money: shown, unit: t(`inventory.per.${c.display_per.unit}`) });
}

/** 08 v1.4.6 E3-16: "Rs 150/kg", what the last delivery of an item came to */
export function lastPrice(per: TodaysCostWire['display_per']): string {
  const minor = Number(per.minor);
  const shown = Number.isSafeInteger(minor) ? money(minor) : `Rs ${per.minor}`;
  const unit = unitLabel(per.unit);
  return URDU.test(unit) ? `\u2068${shown}\u2069/${unit}` : `${shown}/${unit}`;
}

/** ⚠️ 08 v1.4.8 E5-15: "Rs 7,000 per kg" in words */
export const perWords = (per: TodaysCostWire['display_per']): { money: string; unit: string } => ({ money: money(Number(per.minor)), unit: t(`inventory.per_word.${per.unit}`) });

/** §9 and the shared codes: the line a refused command shows (BUSINESS_DAY_NOT_OPEN: "Start the day first", S14). */
export function errorText(e: HubError): string {
  // a lost reply: the hub may have stored it (the retry re-sends the same command_id, §6.1); never "Not saved"
  if (e.kind === 'network') return t('inventory.err.network');
  if (e.kind === 'signed_out') return t('inventory.err.signed_out');
  const reason = typeof e.details['reason'] === 'string' ? e.details['reason'] : null;
  switch (e.code) {
    case 'BUSINESS_DAY_NOT_OPEN':
      return t('inventory.start_day');
    case 'INVENTORY_NOT_CONFIGURED':
      return t('inventory.not_set_up');
    case 'INVENTORY_ITEM_NOT_TRACKED':
      return reason === 'not_packet' ? t('inventory.err.not_packet') : t('inventory.err.not_tracked');
    case 'STOCK_ITEM_NOT_FOUND':
      return t('inventory.err.item_not_found');
    case 'CONFIG_REFERENCE_INVALID':
      return reason === 'weigh_required' ? t('inventory.err.weigh_required') : t('inventory.err.not_convertible');
    case 'INVENTORY_DAY_NOT_ALLOWED':
      return t('inventory.err.day_not_allowed');
    case 'BUSINESS_DAY_NOT_FOUND':
      return t('inventory.err.day_not_found');
    case 'INVENTORY_ENTRY_NOT_FOUND':
      return t('inventory.err.entry_gone');
    case 'INVENTORY_PRICE_CHANGED':
      return t('inventory.price.changed');
    case 'INVENTORY_ENTRY_REVERSED':
      return t('inventory.err.reversed');
    case 'PERMISSION_DENIED':
      return reason === 'not_own_entry' ? t('inventory.err.not_own') : t('inventory.err.permission');
    case 'VALIDATION_FAILED':
      return t('inventory.err.validation');
    default:
      if (e.code.startsWith('SUPPLIER_') && errorKey(e.code) !== 'errors.UNKNOWN') return t(errorKey(e.code)); // ⚠️ 14 v0.3 P-14, P-19
      return fill(t('inventory.err.generic'), { code: e.code });
  }
}
