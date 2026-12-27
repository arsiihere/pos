// 08 v1.4.6 Part D §3.4 E3-3, E3-6, E3-7 (pure, browser-safe): what a prepared item touches, whether the same prepared
// items stand in last night's closing and tonight's, and the time of a count.

/** E3-3: a prepared item exploded for 1, A-items only. `all` = incomplete with nothing named: any A-item. */
export interface Reach {
  usage: string[];
  partial: string[];
  all?: true | undefined;
}

/** "Touches" = usage, partial or all. */
export function touches(reach: Reach, a_item_id: string): boolean {
  return reach.all === true || reach.usage.includes(a_item_id) || reach.partial.includes(a_item_id);
}

/**
 * E3-6: the A-items whose closing and opening do not hold the same prepared items. For each prepared item: "does it use
 * x" on last night's sheet, at each count of the day, and on this sheet; not the same everywhere → x is in the answer.
 * `null` in `counts` = count-only at that count (uses nothing). A sheet's reach without the item = it was not in it.
 */
export function linkChanged(o: {
  a_item_ids: readonly string[];
  previous: ReadonlyMap<string, Reach>;
  tonight: ReadonlyMap<string, Reach>;
  /** the prepared items of the day set and the ones counted that day, with their known reaches */
  day: ReadonlyMap<string, readonly (Reach | null)[]>;
}): Set<string> {
  const out = new Set<string>();
  for (const p of new Set([...o.previous.keys(), ...o.tonight.keys(), ...o.day.keys()])) {
    const seen = [o.previous.get(p) ?? null, ...(o.day.get(p) ?? []), o.tonight.get(p) ?? null];
    for (const x of o.a_item_ids) {
      const uses = seen.filter((r) => r !== null && r.usage.includes(x)).length;
      if (uses > 0 && uses < seen.length) out.add(x);
    }
  }
  return out;
}

/**
 * E3-7: the time of an item's last count, from its non-null counts of the day (oldest first) and the prepared waste
 * booked (as first booked). A count that equals the one before it minus the waste booked between them is that count
 * with the leftover thrown away: it keeps the earlier time, through repeats. null = no count.
 */
export function countTime(counts: readonly { qty: number; seq: number }[], waste: readonly { qty: number; seq: number }[]): number | null {
  let time: number | null = null;
  let before: { qty: number; seq: number } | null = null;
  for (const c of counts) {
    const from = before;
    const thrown = from === null ? 0 : waste.reduce((n, w) => (w.seq > from.seq && w.seq < c.seq ? n + w.qty : n), 0);
    if (from === null || thrown <= 0 || c.qty !== from.qty - thrown) time = c.seq;
    before = c;
  }
  return time;
}
