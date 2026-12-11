-- ⚠️ 02b v1.0.58 DN-B78 (05 v1.0.84 QA22-1, 03b v1.0.38 KQ22-1): the line was closed by a return — the `orders` fold
-- sets it from `ItemServed { reason: 'refunded' }` (the tablet's line reads "Refunded", never "Served"). 0 for every
-- other serve and an unserved line. The next free hub number at merge. Additive; earlier migrations are never edited.
ALTER TABLE order_lines ADD COLUMN served_refunded INTEGER NOT NULL DEFAULT 0;
DELETE FROM projection_checkpoints WHERE projection = 'orders';             -- refold (the 0021 / 0042 pattern): lines a return closed before this build
