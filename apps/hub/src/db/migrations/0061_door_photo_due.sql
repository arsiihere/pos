-- 12r v0.12 second round, PH-2 (QA R-58): the rider's phone said with the payment (#16 `with_photo`) that a picture is on its
-- way. 1 until the picture is here; null = no picture, or an app that does not say. Hub state, as `photo_at` beside it.
ALTER TABLE door_payment_proofs ADD COLUMN photo_due INTEGER;

-- 12r v0.12 DP-12, 12-Q70 (QA R-36): what the customer had already got back in cash when the payment turned out never to have
-- come: part of the loss. `cashier_minor` = what stands on the cashier's shift from `cashier_from`: a closed shift keeps it.
-- Null (every answer of before) = nothing given back, and the payment's own amount.
ALTER TABLE payment_verifications ADD COLUMN given_back_minor INTEGER;
ALTER TABLE payment_verifications ADD COLUMN cashier_minor INTEGER;
