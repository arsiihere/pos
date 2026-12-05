-- ⚠️ 02b v1.0.42 DN-4 (DN-G4; hostile H-2; owner answer 2026-12-03 Q-A1), built in the U3 lane (02b v1.0.43): who served
-- the line — the staff actor of the `ItemServed { source: 'tap' }` that served it (the `MarkServed` session). NULL for
-- `estimated` / `zone`, a station-session actor (no staff), not served, or a line served before this migration (the
-- projection refolds it from the events on a rebuild). Additive; earlier migrations are never edited.
ALTER TABLE order_lines ADD COLUMN served_by TEXT;
