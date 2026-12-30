-- 12r v0.12 second round, PH-2 (QA R-58): the rider's phone said with the payment (#16 `with_photo`) that a picture is on its
-- way. 1 until the picture is here; null = no picture, or an app that does not say. Hub state, as `photo_at` beside it.
ALTER TABLE door_payment_proofs ADD COLUMN photo_due INTEGER;
