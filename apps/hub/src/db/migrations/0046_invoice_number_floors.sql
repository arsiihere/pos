-- 05 v1.0.97 row B-1 (10 v0.19 A24e, §4.3 B-1): the invoice number floors per series, a `billing` projection table
-- (reset with it). Its only writer is the AdvanceInvoiceNumbers fold; `nextInvoiceNumber` reads
-- next = max(MAX(number), floor) + 1. No row = no floor (numbering unchanged). No backfill.
CREATE TABLE invoice_number_floors (
  branch_id TEXT NOT NULL,
  series    TEXT NOT NULL CHECK (series IN ('sale','credit')),
  floor     INTEGER NOT NULL CHECK (floor >= 0),
  PRIMARY KEY (branch_id, series)
);
