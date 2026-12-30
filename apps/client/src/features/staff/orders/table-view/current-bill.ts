// 02b QA7-7: the rounds of the bill the table view shows — a pure helper (OrdersPart and the U3 sheet's model, 02a
// v1.1.15 DN-22, read it; kept out of the component so a mocked OrdersPart never takes it away).

/**
 * ⚠️ 02b v1.0.41 QA7-7 (R7-7, lead ruling): the table panel shows only the current bill's orders — the orders not yet on
 * a closed bill; when every order is on a closed bill (paid, still seated), the last closed bill's. A new bill started
 * after a paid one ("Start a new bill") never shows the paid bill's rounds or adds them to its total.
 */
export function currentBillOrders<T extends { billed: boolean; billed_at?: number | null }>(orders: readonly T[]): T[] {
  const open = orders.filter((o) => !o.billed);
  if (open.length > 0) return open;
  const last = Math.max(...orders.map((o) => o.billed_at ?? -Infinity));
  return Number.isFinite(last) ? orders.filter((o) => o.billed_at === last) : [...orders];
}

/** The rounds the table's sheet shows, in the order that numbers them ("Round 2" = the second of these). */
export function sheetRounds<T extends { billed: boolean; billed_at?: number | null; cancelled: boolean; placed_at: number; lines: readonly CookingLine[] }>(orders: readonly T[]): T[] {
  return [...currentBillOrders(orders), ...paidStillCooking(orders)].sort((a, b) => a.placed_at - b.placed_at);
}

type CookingLine = { line_kind?: string; live_units: number; served_at: number | null; stage?: string | null };

/**
 * ⚠️ 02b v1.0.56 DN-B74 (QA21-13): the earlier paid rounds whose food is not all served — shown beside the current
 * bill's rounds (marked Paid), never in its total or order count. Once served they leave the list (QA7-7).
 */
export function paidStillCooking<T extends { billed: boolean; billed_at?: number | null; cancelled: boolean; lines: readonly CookingLine[] }>(orders: readonly T[]): T[] {
  const shown = new Set(currentBillOrders(orders));
  return orders.filter(
    (o) => !shown.has(o) && o.billed && !o.cancelled && o.lines.some((l) => l.line_kind !== 'deal' && l.live_units > 0 && l.served_at === null && l.stage !== 'served'),
  );
}
