import { createContext, useEffect, useState } from 'react';

/** 02q S-1a: the seatings whose phone order waits for its five seconds */
export const SendingCtx = createContext<ReadonlySet<string>>(new Set());

export interface BillPart {
  order_item_id: string;
  name: string;
  units: number;
  /** a paid option or a deal's part goes with its line */
  parent_order_item_id?: string | null;
}
const SAID_MS = 30_000;

/** "4 Naan, 1 Raita": what the bill has now and had not `before`. */
export function addedSince(before: readonly BillPart[], now: readonly BillPart[]): string {
  const had = new Set(before.map((l) => l.order_item_id));
  const more = new Map<string, number>();
  for (const l of now) if (!had.has(l.order_item_id) && l.units > 0 && (l.parent_order_item_id ?? null) === null) more.set(l.name, (more.get(l.name) ?? 0) + l.units);
  return [...more].map(([name, n]) => `${n} ${name}`).join(', ');
}

/** 02q S-1a: after the five seconds, what the guests' order put on the bill that is open here; '' = nothing. */
export function useJustAdded(key: string | null, sending: boolean, lines: readonly BillPart[] | null): string {
  const [at, setAt] = useState<{ key: string; lines: readonly BillPart[] } | null>(null);
  // the bill as it stood when the order was announced
  if (sending && key !== null && lines !== null && at?.key !== key) setAt({ key, lines });
  useEffect(() => {
    if (sending || at === null) return;
    const over = setTimeout(() => setAt(null), SAID_MS);
    return () => clearTimeout(over);
  }, [sending, at]);
  return at === null || at.key !== key || lines === null ? '' : addedSince(at.lines, lines);
}
