import { lateFromDishes, type LateDishAt } from '@pos/domain';
import { itemLateText } from '../../../../i18n/item-late';
import { shareWords } from '../../../../i18n/line-qty';

// ⚠️ 03b v1.0.55 KR4-2: how late the food of a table, a round or a token is, counted live from what the hub sent
// (`late_dishes`, `late_queue_ms`) by `@pos/domain` lateFromDishes, the rule the Pass counts by: one number on every
// screen. A hub before v1.0.55 sends neither field: the caller keeps its old reading.

export interface LateSent {
  late_dishes?: LateDishAt[] | undefined;
  late_queue_ms?: number | null | undefined;
}

export interface LateNow {
  minutes: number;
  /** the latest dish; null = none is named (a dish still waits for the kitchen and the promise has passed) */
  name: string | null;
  /** the instant the minutes count from */
  due_ms: number;
}

/** null = not late; undefined = the hub does not say (an older hub). */
export function lateNowOf(sent: readonly LateSent[], now_ms: number): LateNow | null | undefined {
  const known = sent.filter((s) => s.late_dishes !== undefined);
  if (known.length === 0) return undefined;
  const late_dishes = known.flatMap((s) => s.late_dishes!);
  const waits = known.flatMap((s) => s.late_queue_ms ?? []);
  const late_queue_ms = waits.length === 0 ? null : Math.min(...waits);
  const late = lateFromDishes({ late_dishes, late_queue_ms, now_ms });
  if (late === null) return null;
  const due = late_dishes.filter((d) => now_ms >= d.orange_ms).map((d) => d.due_ms);
  return { ...late, due_ms: due.length === 0 ? late_queue_ms! : Math.min(...due) };
}

/** ⚠️ 03b v1.0.55 KR4-5 (QA KR-9): how many more dishes are late than the one named (the pieces of one line count once) */
export function lateMoreOf(sent: readonly LateSent[], now_ms: number): number {
  const late = sent.flatMap((s) => s.late_dishes ?? []).filter((d) => now_ms >= d.orange_ms);
  return Math.max(0, new Set(late.map((d) => d.order_item_id.replace(/-p\d+$/, ''))).size - 1);
}

/** "Karahi 8 min late", or "8 min late" when no dish is named: the Pass's words. */
export const lateText = (late: Pick<LateNow, 'minutes' | 'name'>): string => itemLateText(late.name === null ? null : shareWords(late.name), late.minutes);
