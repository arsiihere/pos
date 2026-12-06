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
