// 15 v0.3 O-17: an order as the words that go to the supplier, on paper and as text, from one home. No name of a person,
// no "there now", no proposal. Pure.
import type { Doc, DocBlock } from '../print.js';
import { kvBlocks } from '../print-layout.js';
import { isUrduText } from '../slip-svg.js';
import { statementDay, type StatementFormat, type StatementLang } from '../suppliers/paper.js';
import type { Unit } from '../units.js';
import { orderTotal } from './need.js';

export interface OrderTextLine {
  name: string;
  stock_unit: Unit;
  qty: number;
  /** this supplier's pack, in stock units; null = loose */
  pack_qty: number | null;
  rate_minor: number | null;
}
export interface OrderTextInput {
  /** the restaurant; '' = not set */
  shop: string;
  order_no: number;
  supplier_name: string;
  due_date: string;
  lines: readonly OrderTextLine[];
  /** the clock time of the version it replaces: "4:02 PM" */
  replaces: string | null;
  /** and its day, when that is not today */
  replaces_date?: string | null;
}

const DAYS: Record<StatementLang, readonly string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  ur: ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'],
};
/** never with a year: an order is of these days. "Tuesday 29 Dec" / "منگل 29 دسمبر" */
export const orderDay = (date: string, lang: StatementLang): string => `${DAYS[lang][new Date(`${date}T00:00:00Z`).getUTCDay()]!} ${statementDay(date, lang, date)}`;

const WORDS = {
  en: {
    order: (n: number) => `Order ${n}`, needed: 'Needed on', total: 'Total', without: (n: number) => `+ ${n} item${n === 1 ? '' : 's'} without a rate`,
    replaces: (at: string) => `Replaces the order of ${at}`, per: (m: string, u: string) => `${m} per ${u}`, packs: (n: number, q: string) => `${n} pack${n === 1 ? '' : 's'} (${q})`,
    units: { kg: 'kg', g: 'g', l: 'litre', ml: 'ml', piece: 'pcs' }, per_unit: { g: 'kg', ml: 'litre', piece: 'piece' }, comma: ', ',
  },
  ur: {
    order: (n: number) => `آرڈر ${n}`, needed: 'کب چاہیے', total: 'ٹوٹل', without: (n: number) => `+ ${n} آئٹم کا ریٹ نہیں`,
    replaces: (at: string) => `${at} والے آرڈر کی جگہ`, per: (m: string, u: string) => `${m} فی ${u}`, packs: (n: number, q: string) => `${n} پیکٹ (${q})`,
    units: { kg: 'کلو', g: 'گرام', l: 'لیٹر', ml: 'ملی لیٹر', piece: 'عدد' }, per_unit: { g: 'کلو', ml: 'لیٹر', piece: 'عدد' }, comma: '، ',
  },
} as const;

/** "12 kg", "250 g", "2 packs (20 pcs)" */
export function orderQty(l: Pick<OrderTextLine, 'stock_unit' | 'qty' | 'pack_qty'>, lang: StatementLang): string {
  const w = WORDS[lang];
  const big = l.stock_unit !== 'piece' && l.qty >= 1000;
  const unit = l.stock_unit === 'piece' ? 'piece' : l.stock_unit === 'g' ? (big ? 'kg' : 'g') : big ? 'l' : 'ml';
  const loose = `${(big ? l.qty / 1000 : l.qty).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${w.units[unit]}`;
  return l.pack_qty !== null && l.pack_qty > 1 && l.qty % l.pack_qty === 0 ? w.packs(l.qty / l.pack_qty, loose) : loose;
}
/** "4:02 PM"; of another day "28 Dec, 4:02 PM" */
const replacedAt = (o: OrderTextInput, lang: StatementLang, apart: (x: string) => string = (x) => x): string =>
  `${o.replaces_date == null ? '' : `${statementDay(o.replaces_date, lang, o.due_date)}${WORDS[lang].comma}`}${apart(o.replaces ?? '')}`;
const totalOf = (o: OrderTextInput) => orderTotal(o.lines.map((l) => ({ stock_unit: l.stock_unit, qty: BigInt(l.qty), rate_minor: l.rate_minor === null ? null : BigInt(l.rate_minor) })));

/**
 * For the clipboard. Nobody knows which way the box it is pasted into runs, and a line that begins with a Latin name would
 * run left to right: so each Urdu line is held right to left, and in it the name, the amount and the rate stand apart.
 */
export function orderText(o: OrderTextInput, f: StatementFormat): string {
  const w = WORDS[f.lang];
  const ur = f.lang === 'ur';
  const apart = (x: string): string => (ur ? `\u2066${x}\u2069` : x); // a figure keeps its order in an Urdu line
  const held = (x: string): string => (ur ? `\u2067${x}\u2069` : x);
  const name = (x: string): string => (ur ? `\u2068${x}\u2069` : x);
  const total = totalOf(o);
  const money = total.minor === null ? [] : [`${w.total} ${apart(f.money(Number(total.minor)))}`];
  const foot = [...money, ...(total.without_rate > 0 && total.minor !== null ? [w.without(total.without_rate)] : [])].join(' ');
  return [
    ...(o.shop === '' ? [] : [name(o.shop)]),
    w.order(o.order_no),
    `${w.needed}: ${orderDay(o.due_date, f.lang)}`,
    '',
    ...o.lines.map((l) => `${name(l.name)}: ${held(orderQty(l, f.lang))}${l.rate_minor === null ? '' : `${w.comma}${held(w.per(apart(f.money(l.rate_minor)), w.per_unit[l.stock_unit]))}`}`),
    ...(foot === '' && o.replaces === null ? [] : ['']),
    ...(foot === '' ? [] : [foot]),
    ...(o.replaces === null ? [] : [w.replaces(replacedAt(o, f.lang, apart))]),
  ].map((l) => (ur && l !== '' ? `\u200f${held(l)}` : l)).join('\n');
}

/** On paper. Urdu is drawn as a picture (03c IM-1); so is an English paper with a name typed in Urdu, on 80 mm (14 P-42). */
export function orderDoc(o: OrderTextInput, f: StatementFormat, cols: 32 | 48, printable: (text: string) => string): Doc {
  const w = WORDS[f.lang];
  const ur = f.lang === 'ur';
  const drawn = !ur && cols === 48 && [o.shop, o.supplier_name, ...o.lines.map((l) => l.name)].some(isUrduText);
  const asTyped = (text: string): boolean => drawn && isUrduText(text);
  const words = (text: string, bold = false): DocBlock => ({ text: ur || asTyped(text) ? text : printable(text), ...(bold ? { bold: true } : {}), ...(asTyped(text) ? { align: 'right' as const } : {}) });
  const pair = (a: string, b: string): DocBlock[] =>
    ur ? [words(`${a}: ${b}`, true)] : asTyped(a) ? [words(a, true), ...kvBlocks('', b, cols, { bold: true })] : kvBlocks(printable(a), b, cols, { bold: true });
  const total = totalOf(o);
  return {
    width_cols: cols,
    blocks: [
      ...(o.shop === '' ? [] : [words(o.shop, true)]),
      { text: w.order(o.order_no), h: 2, bold: true },
      words(o.supplier_name),
      words(`${w.needed}: ${orderDay(o.due_date, f.lang)}`),
      { rule: true },
      ...o.lines.flatMap((l) => [...pair(l.name, orderQty(l, f.lang)), ...(l.rate_minor === null ? [] : [words(w.per(f.money(l.rate_minor), w.per_unit[l.stock_unit]))])]),
      { rule: true },
      ...(total.minor === null ? [] : pair(w.total, f.money(Number(total.minor)))),
      ...(total.without_rate > 0 && total.minor !== null ? [words(w.without(total.without_rate))] : []),
      ...(o.replaces === null ? [] : [words(w.replaces(replacedAt(o, f.lang)))]),
      { cut: true },
    ],
    ...(ur || drawn ? { picture: { brand: '', initials: null, latin_digits: true } } : {}),
  };
}
