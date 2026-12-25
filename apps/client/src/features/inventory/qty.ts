import { WASTE_REASONS, type TodaysCostWire } from '@pos/events';
import type { HubError } from '../../api/hub-admin';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { money } from '../staff/orders/money';

// 08 v1.4 Part D S3, S18, §8.1, §9: the screen's texts for the hub's numbers. Quantities are shown as the hub sends
// them (stock units, never summed or converted here: owner rulings G-7 / G-10); a typed quantity becomes the wire's
// `{ qty_num, qty_den }` exactly ("18.5" → 185 / 10), the hub resolves the unit and rounds (S3).

export type WasteReason = (typeof WASTE_REASONS)[number];
export { WASTE_REASONS };

const QTY_RE = /^(\d+)(?:\.(\d{1,6}))?$/;

/** "18.5" → { qty_num: 185, qty_den: 10 }; "0" → { 0, 1 }; anything else (empty, "1,5", "-2", 7 decimals) → null. */
export function parseQty(text: string): { qty_num: number; qty_den: number } | null {
  const m = QTY_RE.exec(text.trim());
  if (m === null) return null;
  const frac = m[2] ?? '';
  const qty_num = Number(`${m[1]}${frac}`);
  if (!Number.isSafeInteger(qty_num)) return null;
  return { qty_num, qty_den: 10 ** frac.length };
}

/**
 * ⚠️ 08 v1.4.4 S1a-6: from 1 000 up a g / ml number reads in kg / L, exact (three decimals always hold it), no trailing
 * zeros: 18500 g → "18.5 kg"; below → "950 g"; pieces never. Integer arithmetic, display only. `n` is ≥ 0.
 */
export function qtyText(n: number, unit: string): string {
  if ((unit === 'g' || unit === 'ml') && n >= 1_000) {
    const part = String(n % 1_000).padStart(3, '0').replace(/0+$/, '');
    return `${Math.floor(n / 1_000).toLocaleString('en-US')}${part === '' ? '' : `.${part}`} ${t(unit === 'g' ? 'inventory.unit.kg' : 'inventory.unit.l')}`;
  }
  const name = unit === 'piece' || unit === 'g' || unit === 'ml' ? t(`inventory.unit.${unit}` as MessageKey) : unit;
  return `${n.toLocaleString('en-US')} ${name}`;
}

/**
 * S1a-6: the hub's entry summary ("Bilal: Paye 18500 g, Beef 500 g", one part per line) with each part's closing
 * quantity as `qtyText` shows it; a size inside a name ("Cola 1500 ml 12 piece") stays.
 */
export function entryText(summary: string): string {
  return summary.replace(/(\d+) (g|ml|piece)(?=, |$)/g, (whole, n: string, unit: string) => (Number.isSafeInteger(Number(n)) ? qtyText(Number(n), unit) : whole));
}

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
    case 'INVENTORY_ENTRY_REVERSED':
      return t('inventory.err.reversed');
    case 'PERMISSION_DENIED':
      return reason === 'not_own_entry' ? t('inventory.err.not_own') : t('inventory.err.permission');
    case 'VALIDATION_FAILED':
      return t('inventory.err.validation');
    default:
      return fill(t('inventory.err.generic'), { code: e.code });
  }
}
