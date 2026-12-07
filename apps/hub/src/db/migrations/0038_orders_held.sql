-- ⚠️ 02b v1.0.38 S6b (lead 2026-12-01, QA4 R4-4): a round held on an existing open dine-in / parking bill is an order
-- on that bill whose lines wait for Send (HeldOrderSent) or the bill's Paid (05 S6 fires them). `held` = 1 from its
-- OrderHeld until HeldOrderSent (the `orders` projection; refolded from events); a billed order is never read as held.
-- Additive: every existing order reads 0. Earlier migrations are never edited.
ALTER TABLE orders ADD COLUMN held INTEGER NOT NULL DEFAULT 0 CHECK (held IN (0,1));
