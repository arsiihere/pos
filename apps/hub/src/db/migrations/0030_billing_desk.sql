-- 05 v1.0.41 DB-23: PLACEHOLDER kept only so this lane's 0031 has its predecessor (migration versions are sequential).
-- The lane that builds DB-4 / DB-5 owns 0030_billing_desk.sql (payment_verifications, card_settlements,
-- bill_payments.card_machine_id, .verify_state); at merge its file replaces this one. This file changes nothing.
SELECT 1;
