import { orderDay, orderText, type OrderTextInput, type Unit } from '@pos/domain';
import type { OrderNeedsItem, PurchaseOrderResponse, PurchaseOrderWire } from '@pos/events';
import { language, t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { timeText } from '../alerts/labels';
import { qtyText } from '../inventory/qty';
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
export const amount = (qty: number, unit: Unit): string => named(qtyText(qty, unit, qty === 0 ? 0 : undefined).replace(' ', '\u00a0'));
export const longDay = (date: string): string => named(orderDay(date, language()));
export const weekday = (date: string): string => orderDay(date, language()).split(' ')[0]!;
/** "Tuesday" for the week that comes, else with its date: "Friday 8 Jan" */
export const nearDay = (date: string, today: string): string => (date >= today && date < addDays(today, 7) ? weekday(date) : longDay(date));
/** what one rate is for */
export const perUnit = (unit: Unit): string => t(unit === 'g' ? 'inventory.unit.kg' : unit === 'ml' ? 'inventory.unit.l' : 'inventory.unit.piece_one');
export const boxUnit = (unit: Unit): string => (unit === 'piece' ? t('inventory.unit.piece') : perUnit(unit));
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
export const linesText = (lines: PurchaseOrderWire['lines']): string => joined(lines.map((l) => `${named(l.name)} ${amount(l.qty, l.stock_unit)}`));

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
