import type { DailySheetItem } from '@pos/events';

// 08 v1.4.4 §8.3 S1a-11 (T5-8): a reason that makes every row of a sheet unreliable is said once, not on every row.
// ⚠️ 08 v1.4.6 §8.5 E3-18: reasons and doubts of the opening together, each with the cause the row names.

export type RowReason = DailySheetItem['unreliable_reasons'][number] | 'link_changed' | 'late_count' | 'opening_estimated' | 'opening_incomplete';

/** what makes this row unreliable, as its line says it; `used_after_count` is never one: its line holds the row's own quantity */
export function rowReasons(it: DailySheetItem): RowReason[] {
  const own = it.unreliable_reasons.map((r): RowReason => (r === 'baseline' && it.baseline_cause === 'link_changed' ? 'link_changed' : r === 'estimated' && it.late_count === true ? 'late_count' : r));
  const doubts = (it.opening_doubt ?? []).flatMap((d): RowReason[] => (d === 'estimated' ? ['opening_estimated'] : d === 'incomplete_closing' ? ['opening_incomplete'] : []));
  return [...own, ...doubts];
}

/**
 * The reasons every row carries, when the sheet has two or more rows and all are `unreliable`; else none.
 * `sales_after_count` stays on its row: its text holds that row's own quantity.
 */
export function sharedReasons(items: readonly DailySheetItem[]): RowReason[] {
  if (items.length < 2 || items.some((x) => x.flag !== 'unreliable')) return [];
  const [first, ...rest] = items.map(rowReasons);
  return first!.filter((r) => r !== 'sales_after_count' && rest.every((x) => x.includes(r)));
}
