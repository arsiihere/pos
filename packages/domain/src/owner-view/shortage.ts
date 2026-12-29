import type { Unit } from '../units.js';
import type { OwnerShortage, OwnerShortageReason } from './types.js';

// 16 v0.2 K-1 to K-4a, K-7: what the owner sees of a closed sheet. Every figure is copied from `DailySheetClosed`;
// nothing is worked out again but the sum. Pure, browser-safe; it throws on a value that is no exact number.

/** K-2: the items named; the others are one line. */
export const SHORTAGE_TOP_MAX = 5;

/** The parts of a `DailySheetItem` (@pos/events) read here. */
export interface ShortageSheetItem {
  stock_item_id: string;
  stock_unit: Unit;
  variance_qty: number | null;
  variance_value_minor: string | null;
  flag: 'ok' | 'over' | 'under' | 'unreliable';
  unreliable_reasons: readonly Exclude<OwnerShortageReason, 'link_changed' | 'late_count' | `opening_${string}`>[];
  opening_doubt?: readonly ('estimated' | 'used_after_count' | 'incomplete_closing')[] | undefined;
  high?: object | undefined;
  baseline_cause?: 'link_changed' | undefined;
  late_count?: true | undefined;
  unpriced_qty?: number | undefined;
}
export interface ShortageSheet {
  settings: { pct_bp: number; value_minor: string };
  items: readonly ShortageSheetItem[];
  uncalculated?: readonly unknown[] | undefined;
}

function exact(n: number): number {
  if (!Number.isSafeInteger(n)) throw new Error('shortage: not an exact number');
  return n;
}
const minor = (text: string | null): number => exact(text === null ? NaN : Number(text));

const DOUBT = { estimated: 'opening_estimated', used_after_count: 'opening_used_after', incomplete_closing: 'opening_incomplete' } as const;

/** K-4: the first of the sheet's own reasons, else the first doubt of the opening. */
function reasonOf(it: ShortageSheetItem): OwnerShortageReason {
  const own = it.unreliable_reasons[0];
  if (own === 'baseline' && it.baseline_cause === 'link_changed') return 'link_changed';
  if (own === 'estimated' && it.late_count === true) return 'late_count';
  if (own !== undefined) return own;
  const doubt = it.opening_doubt?.[0];
  if (doubt === undefined) throw new Error('shortage: an unreliable row without a reason');
  return DOUBT[doubt];
}

export function shortageOf(sheet: ShortageSheet, closed_at: number): OwnerShortage {
  const leftOut = (sheet.uncalculated?.length ?? 0) > 0;
  // K-3: the row's own figures are its end nearer to zero, `high` the other
  const over = sheet.items
    .filter((it) => it.flag === 'over')
    .map((it) => ({
      stock_item_id: it.stock_item_id,
      qty: exact(it.variance_qty ?? NaN),
      stock_unit: it.stock_unit,
      value_minor: minor(it.variance_value_minor),
      ...(it.high === undefined ? {} : { at_least: true as const }),
      ...(it.unpriced_qty === undefined ? {} : { unpriced: true as const }),
      ...(leftOut ? { maybe_left_out: true as const } : {}), // E3-19: an over row may hold what is not in the calculation
    }))
    .sort((a, b) => b.value_minor - a.value_minor || (a.stock_item_id < b.stock_item_id ? -1 : 1));
  return {
    closed_at,
    items: sheet.items.length,
    limits: { pct_bp: sheet.settings.pct_bp, value_minor: minor(sheet.settings.value_minor) },
    value_minor: over.reduce((sum, it) => exact(sum + it.value_minor), 0),
    count: over.length,
    ...(over.some((it) => it.at_least) ? { at_least: true as const } : {}),
    top: over.slice(0, SHORTAGE_TOP_MAX),
    unreliable: sheet.items.filter((it) => it.flag === 'unreliable').map((it) => ({ stock_item_id: it.stock_item_id, reason: reasonOf(it) })),
    under: sheet.items.filter((it) => it.flag === 'under').length,
  };
}
