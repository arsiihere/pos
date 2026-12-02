-- ⚠️ 05 v1.0.56 L1 (lead 2026-12-02, R5-54; 03a v1.2.15 §4.2 RT-1, 03c v1.0.18 RT-2): one ready time per token. The
-- promised ready / pickup time of an order, computed ONCE when it is accepted (its OrderPlaced: the plan's latest
-- promise, or the pickup when every land is at or before it) and stored here by the `orders` projection (refolded from
-- events). The token slip, receipt, kitchen ticket, desk, tablet and customer display show the token's value (the
-- latest over its live orders); a kitchen delay never rewrites it. NULL = no kitchen time (a zone-only round) or an
-- order logged before the projection wrote it. Additive; earlier migrations are never edited.
ALTER TABLE orders ADD COLUMN ready_at_ms INTEGER;
