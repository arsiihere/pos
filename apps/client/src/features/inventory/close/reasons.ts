import type { DailySheetItem } from '@pos/events';

// 08 v1.4.4 §8.3 S1a-11 (T5-8): a reason that makes every row of a sheet unreliable is said once, not on every row.

export type UnreliableReason = DailySheetItem['unreliable_reasons'][number];

/**
 * The reasons every row carries, when the sheet has two or more rows and all are `unreliable`; else none.
 * `sales_after_count` stays on its row: its text holds that row's own quantity.
 */
export function sharedReasons(items: readonly DailySheetItem[]): UnreliableReason[] {
  const [first, ...rest] = items;
  if (first === undefined || rest.length === 0 || items.some((x) => x.flag !== 'unreliable')) return [];
  return first.unreliable_reasons.filter((r) => r !== 'sales_after_count' && rest.every((x) => x.unreliable_reasons.includes(r)));
}
