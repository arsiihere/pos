-- 15 v0.3 O-18a: the ordered weight is filled in on Receive; false = the receiver writes the weight (owner, 2026-12-29).
ALTER TABLE branch_engine_settings ADD COLUMN receive_prefilled BOOLEAN NOT NULL DEFAULT false;
