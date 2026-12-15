import { isWeighed, qtyText as lineQtyFor } from '../../../i18n/line-qty';
// ⚠️ 03b v1.0.26 KQ2-4 (QA2 D2-33, D1-46, D2-41): the quantity before an item name on the KDS, the Pass, the Ready and
// Hand-over sheets: "2 × Naan" with "×" (was "2 x"); a no-break space keeps the number and "×" together, and the
// quantity span runs straight into the name, so quantity and name stay on one line.
export const qtyText = (units: number): string => `${units}\u00a0×`;

/**
 * ⚠️ 05 v1.0.94 D7G-1 (07 final kit): a line's quantity on the KDS and the Pass — a weighed line its weight ("1.25 kg",
 * the one `lineQtyText` through `i18n/line-qty`), never "1 ×"; a piece line `qtyText(units)`. A weight not set yet:
 * `qtyText(units)` (its "Weigh first" mark says the rest).
 */
export const lineQty = (l: { units: number; sale_unit?: 'piece' | 'g' | 'ml' | null; quantity?: number | null }): string =>
  isWeighed(l) ? (weightOf(l) ?? qtyText(l.units)) : qtyText(l.units);
const weightOf = (l: { units: number; sale_unit?: 'piece' | 'g' | 'ml' | null; quantity?: number | null }): string | null => {
  const q = lineQtyFor(l);
  return q === null ? null : q.replace(' ', ' ');
};

/** ⚠️ 05 v1.0.94 D7G-1: the Pass card's count after a name — a piece line "×2"; a weighed line its weight ("1.25 kg") */
export const passQty = (l: { units: number; sale_unit?: 'piece' | 'g' | 'ml' | null; quantity?: number | null }): string =>
  isWeighed(l) ? (weightOf(l) ?? `×${l.units}`) : `×${l.units}`;
