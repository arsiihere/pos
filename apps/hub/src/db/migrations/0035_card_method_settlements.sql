-- ⚠️ 05 v1.0.50 S1 (owner 2026-11-30 DESK simplify): card machines are not a product concept. The day-close card check
-- is one typed total per card METHOD (a `card`-kind payment mode) per business day: `CardMethodSettlementRecorded`
-- folds here (billing projection); re-recording before the close replaces the row. A new event with no history, so no
-- checkpoint is deleted and no row is copied. The machine-keyed `card_settlements` (0030) is abandoned: nothing reads
-- or writes it any more (left in place, so the earlier migrations and their rewind tests stay as they are), and
-- `bill_payments.card_machine_id` (0030) is abandoned the same way (only events written before v1.0.50 carry it).
-- MERGE NOTE (lane S1): numbered 0035 after 0034_bill_print_jobs_total; renumber at merge if another lane took 0035.
CREATE TABLE card_method_settlements (
  business_date     TEXT NOT NULL,
  mode_id           TEXT NOT NULL,
  pos_total_minor   INTEGER NOT NULL,
  typed_total_minor INTEGER NOT NULL CHECK (typed_total_minor >= 0),
  difference_minor  INTEGER NOT NULL,
  by_staff_id       TEXT NOT NULL,
  at                INTEGER NOT NULL,
  note_id           TEXT,
  PRIMARY KEY (business_date, mode_id)
);
