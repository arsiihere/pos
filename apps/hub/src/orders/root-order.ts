/**
 * ⚠️ 02b v1.0.75 TR-1 (QA P9-57): the order a token belongs to, from `bill_key` ('takeaway:<root>', an addition carries its root's; a
 * delivery's 'delivery:<root>'), also once paid. Parking (one key per plate and date) and dine-in: null.
 */
export function rootOrderIdOf(bill_key: string | null): string | null {
  const m = /^(?:takeaway|delivery):(.+)$/.exec(bill_key ?? '');
  return m === null ? null : m[1]!;
}
