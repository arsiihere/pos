/**
 * ⚠️ 05 v1.0.56 L5 (lead 2026-12-02, R5-2 follow-up): after a return, reopening and re-closing a bill never leaves the
 * customer owed or owing Re 1. Each credit note rounds its OWN amount (v1.0.54 R5-2), so the credits of a sale invoice
 * no longer telescope: original − Σ its credits (the returns' and the reopen's) can be ±1 rupee. That difference is
 * the bill's money already settled (paid in − given back) that its recomputed lines no longer explain; the next close
 * of the reopened bill carries it in its rounding line (the open remainder is rounded as rnd(G − Σ R_closed − carry)),
 * so the customer pays exactly the net they owe. Only sale invoices with a return and credited by a reopen count; a
 * carry beyond one major unit is not rounding and is ignored (0).
 */
export const RETURN_CARRY_SQL = (bill: string): string => `COALESCE((SELECT SUM(i.total_minor
      - COALESCE((SELECT SUM(c.total_minor) FROM invoices c WHERE c.series = 'credit' AND c.ref_invoice_id = i.invoice_id), 0))
    FROM invoices i WHERE i.bill_id = ${bill} AND i.series = 'sale' AND i.credited_by IS NOT NULL
      AND EXISTS (SELECT 1 FROM bill_returns r WHERE r.invoice_id = i.invoice_id)), 0)`;

/** The carry a reopened bill's open remainder takes, clamped: |carry| ≤ one major unit (Rs 1), else 0. */
export function returnCarry(raw: number | null | undefined, currency_exponent: number): number {
  const v = raw ?? 0;
  return Math.abs(v) <= 10 ** currency_exponent ? v : 0;
}
