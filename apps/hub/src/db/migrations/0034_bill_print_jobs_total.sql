-- ⚠️ 05 v1.0.49 QC-5 (owner 2026-11-30, DESK QA2 follow-up): every check bill print is recorded with the total it
-- printed. `bill_print_jobs.total_minor` = the check bill's total at the default class (`totals_default.total_minor`),
-- written by `queueCheckBill` for the desk's PrintCheckBill and the tablet's RequestBill print fold (§6.4) alike; NULL
-- on every other doc_kind and on a check row written before this migration. Additive: no row changes, no checkpoint
-- deleted (bill_print_jobs is hub state written by plain statements, never refolded). Earlier migrations are never edited.
ALTER TABLE bill_print_jobs ADD COLUMN total_minor INTEGER;
