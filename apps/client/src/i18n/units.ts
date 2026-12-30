import { formatQuantity, type Unit } from '@pos/domain';
import { language, t } from './index';

// 08e, owner 2026-12-30: one word for a unit on every page, in Urdu کلو، گرام، لیٹر. Every screen that shows a
// quantity or a unit's name reads one of these two; @pos/domain's own text stays English (parsing, the printer).

/** "kg" · "g" · "L" · "ml" · "piece" in the screen's language; a unit the owner named stays as named */
export function unitWord(unit: string): string {
  switch (unit) {
    case 'kg':
      return t('quantity.kg');
    case 'l':
    case 'L':
      return t('quantity.l');
    case 'g':
      return t('stock_unit.g');
    case 'ml':
      return t('stock_unit.ml');
    case 'piece':
      return t('stock_unit.piece');
    default:
      return unit;
  }
}

/** `formatQuantity` with the screen's word: "2.6 kg", "0.5 L"; pieces the number alone */
export const quantityText = (n: number, unit: Unit): string => formatQuantity(n, unit).replace(/ (kg|L)$/, (_m, u: string) => ` ${unitWord(u)}`);

/** in an Urdu line: what belongs together stays together and has its own direction (08e P9-18) */
export const whole = (text: string): string => (language() === 'ur' ? `\u2068${text}\u2069` : text);
/** `quantityText` inside a longer line */
export const quantityWhole = (n: number, unit: Unit): string => whole(quantityText(n, unit));
