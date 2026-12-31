import { lineItemText, lineQtyText, type Unit } from '@pos/domain';
import { language, piece, t } from './index';

// ⚠️ 05 v1.0.94 D7G-1 (07 final kit: a 1.25 kg Fried Fish read "1×" on the desk bill and the order panel): THE client
// form of an order line's quantity — `lineQtyText` / `lineItemText` (@pos/domain, 02b v1.0.64 DN-B91) with the
// screen's own words for kg / L. Every screen that shows a line's quantity reads one of these two.

/** a line's quantity facts as the reads give them (absent `sale_unit` = an older hub's piece line) */
export interface QtyLine {
  units: number;
  sale_unit?: Unit | null;
  quantity?: number | null;
}

const words = (): { kg: string; l: string } => ({ kg: t('quantity.kg'), l: t('line.unit_l') });

/** "2×" · "1.25 kg" · "0.5 L"; a weight not set yet → null (the caller's "weigh first" / "—") */
export function qtyText(l: QtyLine): string | null {
  return lineQtyText({ sale_unit: l.sale_unit ?? null, quantity: l.quantity ?? null, units: l.units }, words());
}

/** "2 × Naan" · "1.25 kg Fried Fish"; no weight yet: the name. In Urdu one piece, so a list keeps each count at its dish (QA P9-50) */
export function itemText(name: string, l: QtyLine): string {
  return piece(lineItemText(name, { sale_unit: l.sale_unit ?? null, quantity: l.quantity ?? null, units: l.units }, words()));
}

/** a weighed line (g / ml): its units are one weighed piece, never a count to step or sum */
export const isWeighed = (l: Pick<QtyLine, 'sale_unit'>): boolean => l.sale_unit === 'g' || l.sale_unit === 'ml';

/**
 * 08e QA P9-50: a returned share as `returnLineText` (@pos/domain) writes it, on the hub too ("½ of 1 × Naan", "Share of
 * 1 × Naan"; several joined with ", "): in Urdu "1 × Naan کا ½". Any other text comes back as it is.
 */
export function shareWords(text: string): string {
  if (language() !== 'ur') return text;
  return text
    .split(', ')
    .map((x) => {
      const m = /^([½⅓¼⅕⅙]|1\/\d+|Share) of (.+)$/.exec(x);
      return m === null ? x : `${piece(m[2]!)} کا ${m[1] === 'Share' ? 'ایک حصہ' : piece(m[1]!)}`;
    })
    .join('، ');
}
