// ⚠️ 05 v1.0.91 QA26-9: the share of a receipt's line, and the one text of a returned (or left) line. A receipt of an
// equal split (`bill_splits.plan` `{ n, k }`) bills each line as 1/n of it; of an amount split (`{ share_minor }`) as a
// part. Every place that names a returned line (the return request's card, the desk's "left on" and returned lines,
// the Live activity row) reads these two functions.


import { lineItemText, type Unit } from "../units.js";

export type LineShare =
  | { kind: "equal"; n: number }
  | { kind: "amount" }
  | null;

/** the share a split's plan bills of each line: equal `{ n, k }` (n ≥ 2) → 1/n; amount `{ share_minor }` → a part; else none */
export function lineShareOf(plan: unknown): LineShare {
  if (typeof plan !== "object" || plan === null) return null;
  const p = plan as { n?: unknown; share_minor?: unknown };
  if (typeof p.n === "number" && Number.isInteger(p.n) && p.n >= 2)
    return { kind: "equal", n: p.n };
  if (typeof p.share_minor === "number") return { kind: "amount" };
  return null;
}

const FRACTIONS: Readonly<Record<number, string>> = {
  2: "½",
  3: "⅓",
  4: "¼",
  5: "⅕",
  6: "⅙",
};

/** "½ of 1 × Chicken Karahi — Half" · "1/8 of 1 × Seekh" · "Share of 1 × Seekh" (amount split) · "1 × Seekh" (none) */
export function returnLineText(
  name: string,
  units: number,
  share: LineShare,
  /** ⚠️ 05 v1.0.94 D7G-1: the line's sale unit and weight — a weighed line reads "1.25 kg Fried Fish" (absent: pieces) */
  qty?: { sale_unit?: Unit | null | undefined; quantity?: number | null | undefined },
): string {
  const whole = lineItemText(name, { units, sale_unit: qty?.sale_unit ?? null, quantity: qty?.quantity ?? null });
  if (share === null) return whole;
  if (share.kind === "amount") return `Share of ${whole}`;
  return `${FRACTIONS[share.n] ?? `1/${share.n}`} of ${whole}`;
}
