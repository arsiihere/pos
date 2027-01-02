// 21 §4 (02b v1.0.79 CO-2): a dish keeps its events on the order it was in when they happened. Who reads a dish's events
// by its present order reads the orders it came through as well.

/** SQL: the ids of the JSON array `param` and of every order their dishes came from, as `SELECT id …` for an IN (…). */
export const orderTrailSql = (param: string): string => `WITH RECURSIVE trail (id) AS (
    SELECT value FROM json_each(${param})
    UNION
    SELECT o.moved_from_order_id FROM trail t JOIN orders o ON o.order_id = t.id WHERE o.moved_from_order_id IS NOT NULL
  ) SELECT id FROM trail`;
