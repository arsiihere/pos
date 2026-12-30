import { orderDay, orderText, type OrderTextInput, type Unit } from '@pos/domain';
import type { OrderNeedsItem, OrderNeedsOpenLine, OrderNeedsResponse, PurchaseOrderResponse, PurchaseOrderWire } from '@pos/events';
import { language, t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { qtyText, unitLabel } from '../inventory/qty';
import { shownRupees } from '../owner/money';
import { day, named, rs } from '../suppliers/format';
import { addDays, someSent } from './model';

// 15 v0.3 §8: the texts of the order pages. A name, a number or a time stands in its own direction.
export { day, named, rs, someSent };
export const po = (key: string, values: Record<string, string> = {}): string => fill(t(`po.${key}` as MessageKey), values);
const ltr = (x: string): string => `\u2066${x}\u2069`;
export const at = (ms: number, offset: number): string => ltr(timeText(ms, offset));
const dateOf = (ms: number, offset: number): string => new Date(ms + offset).toISOString().slice(0, 10);
/** "4:02 PM"; of another day than today "28 Dec, 4:02 PM" */
export const when = (ms: number, offset: number, today: string): string => (dateOf(ms, offset) === today ? at(ms, offset) : joined([day(dateOf(ms, offset)), at(ms, offset)]));
export const num = (n: number): string => ltr(String(n));
/** the unit words of these pages: the ones the supplier reads (O-17) */
const unitWord = (qty: number, unit: Unit): string => (unit === 'piece' ? t(qty === 1 ? 'inventory.unit.piece_one' : 'inventory.unit.piece') : po(`unit.${unit === 'g' ? (qty >= 1_000 || qty === 0 ? 'kg' : 'g') : qty >= 1_000 || qty === 0 ? 'l' : 'ml'}`));
const figure = (qty: number, unit: Unit): string => qtyText(qty, unit, qty === 0 ? 0 : undefined).split(' ')[0]!;
/** the same without marks, for a box or a sentence of the count page */
export const plainAmount = (qty: number, unit: Unit): string => `${figure(qty, unit)} ${unitWord(qty, unit)}`;
export const amount = (qty: number, unit: Unit): string => named(plainAmount(qty, unit).replace(' ', '\u00a0'));
/** "5 kg to 20 kg"; in Urdu the unit once: "5 سے 20 کلو" */
export const between = (min: number, max: number, unit: Unit): string => po('between', { min: language() === 'ur' && unitWord(min, unit) === unitWord(max, unit) ? ltr(figure(min, unit)) : amount(min, unit), max: amount(max, unit) });
/** the stop at the end of a sentence */
export const stop = (): string => (language() === 'ur' ? '۔' : '.');
export const longDay = (date: string): string => named(orderDay(date, language()));
export const weekday = (date: string): string => orderDay(date, language()).split(' ')[0]!;
/** "Tuesday" for the week that comes, else with its date: "Friday 8 Jan" */
export const nearDay = (date: string, today: string): string => (date >= today && date < addDays(today, 7) ? weekday(date) : longDay(date));
const soon = (date: string, today: string): string | null => (date === addDays(today, 1) ? po('tomorrow') : date === addDays(today, 2) ? po('day_after') : null);
/** D-12: "20 kg comes the day after tomorrow, not counted for tomorrow". The rest of the open day is no day of its own here. */
export const lateText = (l: OrderNeedsOpenLine, d: Pick<OrderNeedsResponse, 'today' | 'until' | 'days'>): string =>
  po(l.stock_unit === 'piece' && l.qty !== 1 ? 'comes_late_pieces' : 'comes_late', {
    qty: amount(l.qty, l.stock_unit),
    when: soon(l.due_date, d.today) ?? po('comes_late_on', { day: longDay(l.due_date) }),
    what: d.days.filter((x) => !x.rest).length > 1 ? po('comes_late_up_to', { day: longDay(d.until) }) : (soon(d.until, d.today) ?? longDay(d.until)),
  });
/** what one rate is for */
export const perUnit = (unit: Unit): string => (unit === 'piece' ? t('inventory.unit.piece_one') : po(unit === 'g' ? 'unit.kg' : 'unit.l'));
export const boxUnit = (unit: Unit): string => (unit === 'piece' ? t('inventory.unit.piece') : perUnit(unit));
/** goods as they were written, in their own unit: "50 pieces", "10 L"; in Urdu "5 کلو" */
export const inOwnUnit = (i: { qty_num: number; qty_den: number; unit_name: string }): string => {
  const n = i.qty_num / i.qty_den;
  return named(`${n.toLocaleString('en-US', { maximumFractionDigits: 3 })}\u00a0${i.unit_name === 'piece' ? unitWord(n, 'piece') : countUnit(i.unit_name)}`);
};
/** a unit in the list beside a count (picture 54); one the owner named stays as named */
export const countUnit = (unit: string): string => (unit === 'kg' || unit === 'g' || unit === 'l' || unit === 'ml' ? po(`unit.${unit}`) : unitLabel(unit));
export const joined = (parts: readonly string[]): string => parts.join(language() === 'ur' ? '، ' : ', ');

export function countAge(item: OrderNeedsItem, today: string): string {
  if (item.last_count === null) return po('why.never');
  const n = Math.round((Date.parse(today) - Date.parse(item.last_count.business_date)) / 86_400_000);
  return n <= 0 ? po('counted_today') : n === 1 ? po('counted_night') : po('counted_ago', { n: num(n) });
}
/** the day an order may come: today and two weeks on, and the day it has */
export const comingDays = (today: string, has: string): string[] => [...new Set([...Array.from({ length: 15 }, (_, i) => addDays(today, i)), ...(has >= today ? [has] : [])])].sort();

export const textInput = (p: PurchaseOrderResponse, offset: number): OrderTextInput => ({
  shop: p.shop,
  order_no: p.order.order_no,
  supplier_name: p.order.supplier_name ?? '',
  due_date: p.order.due_date,
  lines: p.order.lines.filter((l) => l.closed_reason === null),
  replaces: p.replaces_at === null ? null : timeText(p.replaces_at, offset),
  replaces_date: p.replaces_at === null || dateOf(p.replaces_at, offset) === p.today ? null : dateOf(p.replaces_at, offset),
});
/** O-17: the words the supplier gets */
export const supplierText = (o: OrderTextInput, lang: 'en' | 'ur'): string => orderText(o, { lang, number: (m) => shownRupees(m), money: (m) => `Rs ${shownRupees(m)}` });
export const linesText = (lines: readonly Pick<PurchaseOrderWire['lines'][number], 'name' | 'qty' | 'stock_unit'>[]): string => joined(lines.map((l) => `${named(l.name)} ${amount(l.qty, l.stock_unit)}`));

const LANG = 'pos.order.lang';
/** the language the supplier reads, as last chosen on this device */
export const paperLang = (): 'en' | 'ur' => {
  try {
    const l = localStorage.getItem(LANG);
    return l === 'en' || l === 'ur' ? l : language();
  } catch {
    return language();
  }
};
export const keepLang = (l: 'en' | 'ur'): void => {
  try {
    localStorage.setItem(LANG, l);
  } catch {
    // no storage: the choice holds for this page
  }
};
