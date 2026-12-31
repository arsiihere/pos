// ⚠️ 02b v1.0.67 DN-B93 (QA27 #46: "Food together at 4:43" while the lines showed different times): THE times of the
// waiter's Sent dialog — every shown line's time and the header, from the same numbers, so the header always says what
// its lines say. Read by SendDialog only.

export interface SentGroup {
  order_item_ids: readonly string[];
  promise_ms: number;
}
export interface SentLine {
  order_item_id: string;
  eta_ms: number | null;
  zone_served: boolean;
}

export interface SentTimes {
  /** a shown line's time: its served-together group's promise (DN-B59), else its own ready time; null = "Now" */
  at(line: SentLine): number | null;
  /** the line sits under "From the counter" (a counter-only group while the order has food, DN-B64 (1)) */
  atCounter(order_item_id: string): boolean;
  /** the header: one time over the food lines → "Food together at"; different → "Last food at" the latest; null = none */
  header: { key: 'send.food_together_at' | 'send.last_food_at'; time: number } | null;
  /** a takeaway / parking "Ready by": the latest promise of the food groups (all groups' when none holds food) */
  readyBy: number | null;
}

export function sentTimes(groups: readonly SentGroup[], shown: readonly SentLine[], isCounter: (order_item_id: string) => boolean, partsOf: (order_item_id: string) => readonly SentLine[] = () => []): SentTimes {
  const counterGroup = (g: SentGroup) => g.order_item_ids.length > 0 && g.order_item_ids.every(isCounter);
  const food = groups.filter((g) => !counterGroup(g));
  const readyBy = groups.length === 0 ? null : Math.max(...(food.length > 0 ? food : groups).map((g) => g.promise_ms));
  const atCounter = (id: string) => food.length > 0 && groups.some((g) => counterGroup(g) && g.order_item_ids.includes(id));
  const own = (l: SentLine): number | null => (l.eta_ms === null || l.zone_served ? null : (groups.find((g) => g.order_item_ids.includes(l.order_item_id))?.promise_ms ?? l.eta_ms));
  // ⚠️ 02b v1.0.74 LF-10 (QA P4-18): a deal has no time of its own; it is there when its latest part is
  const at = (l: SentLine): number | null => {
    const parts = partsOf(l.order_item_id).map(own).filter((t): t is number => t !== null);
    return parts.length > 0 ? Math.max(...parts) : own(l);
  };
  const timed = (list: readonly SentLine[]) => list.map(at).filter((t): t is number => t !== null);
  // the food lines' shown times; with none (a counter-only send), every shown line's (DN-B64 (2) "all groups'")
  const foodTimes = timed(shown.filter((l) => !atCounter(l.order_item_id)));
  const times = foodTimes.length > 0 ? foodTimes : timed(shown);
  const header = times.length === 0 ? null : { key: new Set(times).size === 1 ? ('send.food_together_at' as const) : ('send.last_food_at' as const), time: Math.max(...times) };
  return { at, atCounter, header, readyBy };
}
