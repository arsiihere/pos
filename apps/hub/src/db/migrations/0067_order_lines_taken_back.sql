-- 24 v0.3 §3, T-6a: when a dish that was given out was last taken back, and by whom. They stay after it is given out again:
-- its units are never removed without the count a manager writes, and 21 R-4 reads them. Null = never taken back.
ALTER TABLE order_lines ADD COLUMN taken_back_at INTEGER;
ALTER TABLE order_lines ADD COLUMN taken_back_by TEXT;
