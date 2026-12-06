-- 05 v1.0.41 DB-12, DB-23 (R10, R2-3, REFUND RULE): returns from a closed bill. Billing-projection tables, filled by
-- the `ItemsReturned` fold (and `PaymentAdded { return_id }` for the refund); new events with no history, so no
-- checkpoint is deleted and no row is updated here.

-- one approved return of units from a live sale invoice; refunded_at = the RecordReturnRefund's PaymentAdded
CREATE TABLE bill_returns (
  return_id          TEXT PRIMARY KEY,
  bill_id            TEXT NOT NULL,
  invoice_id         TEXT NOT NULL,                       -- the sale invoice the units came off (stays live)
  credit_invoice_id  TEXT NOT NULL,                       -- its partial InvoiceCredited
  credit_minor       INTEGER NOT NULL CHECK (credit_minor >= 0),
  refunds_json       TEXT NOT NULL,                       -- [{ mode_id, amount_minor }] apportioned by the invoice's modes
  reason_code        TEXT NOT NULL,
  note_id            TEXT,                                -- the text is in bill_texts (H3-5)
  requester_staff_id TEXT NOT NULL,
  approver_staff_id  TEXT NOT NULL,
  alert_id           TEXT NOT NULL,
  returned_at        INTEGER NOT NULL,
  refunded_at        INTEGER
);
CREATE INDEX bill_returns_bill ON bill_returns (bill_id, returned_at);
CREATE INDEX bill_returns_invoice ON bill_returns (invoice_id);

-- the units of each return (Σ per invoice line = units already returned)
CREATE TABLE bill_return_lines (
  return_id     TEXT NOT NULL,
  order_item_id TEXT NOT NULL,
  units         INTEGER NOT NULL CHECK (units > 0),
  PRIMARY KEY (return_id, order_item_id)
);

-- the return a refund payment (an `out`) gives back; NULL = not a refund
ALTER TABLE bill_payments ADD COLUMN return_id TEXT;
