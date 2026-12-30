import type { ReactNode } from 'react';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { shortDate } from '../../../i18n/token-label';
import { iso } from '../delivery-prices/prices';
import { qtyText, rs, whole } from '../stock-shortage/texts';

// 15 v0.4 S-13, S-14 (pictures 72 to 75): quantities, rates and counts as these two show them.

export type Unit = 'g' | 'ml' | 'piece';
export const count = (n: number): string => iso(String(n));
export const dayText = (date: string): string => whole(shortDate(date));

/** "10 kg", "26 litres", "60 pieces"; below 100 g / ml in the small unit */
export function amount(qty: number, unit: Unit): string {
  if (unit !== 'ml' || qty < 100) return qtyText(qty, unit);
  return whole(`${(qty / 1_000).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${t(qty === 1_000 ? 'sm.litre' : 'sm.litres')}`);
}
const perUnit = (unit: Unit): string => t(unit === 'g' ? 'quantity.kg' : unit === 'ml' ? 'sm.litre' : 'dp.piece');

/** picture 72: "Rs 2,267", a rate from Rs 100 up in whole rupees; a smaller one keeps its paisa */
export const rateRs = (minor: number): string => rs(minor < 10_000 ? minor : Math.round(minor / 100) * 100);

/** the sentence of a rate and its day, the rate bold */
export function Rated({ text, rate, unit, date }: { text: MessageKey; rate: number; unit: Unit; date: string }): ReactNode {
  const [before, after] = fill(t(text), { unit: iso(perUnit(unit)), date: dayText(date) }).split('{rate}');
  return (
    <>
      {before}
      <b>{rateRs(rate)}</b>
      {after}
    </>
  );
}

/** a text with its own words for 1 */
export const counted = (n: number, many: MessageKey, one: MessageKey): string => (n === 1 ? t(one) : fill(t(many), { n: count(n) }));
