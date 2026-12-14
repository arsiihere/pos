// ⚠️ 05 v1.0.88 QA24-13: the ONE rule "what a receipt was paid by" — the payment modes of THAT invoice's money in, each
// once, first taken first (never the whole bill's: a split bill's receipts each have their own). Every place that names
// a receipt's methods reads it: the Cash desk's receipt rows (bills-today `invoices[].methods`) and a return request's
// "Paid by …" (request-note `paid_by`, the approver's dialog and card).

/** the SELECT of the mode ids of invoice `invoiceIdExpr` (an SQL expression: a column or a `?` parameter) */
export function invoiceModeIdsSql(invoiceIdExpr: string): string {
  return `SELECT p.mode_id FROM bill_payments p WHERE p.invoice_id = ${invoiceIdExpr} AND p.direction = 'in' AND p.removed_at IS NULL GROUP BY p.mode_id ORDER BY MIN(p.added_at), p.mode_id`;
}
