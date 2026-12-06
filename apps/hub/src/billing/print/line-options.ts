// ⚠️ 05 v1.0.69 DQ2-1 (lead 2026-12-06, dine-in QA2 D2-18 / D1-7): the plain options of a bill's lines for its papers.
// The options live on the order line (02b `order_lines.options_json`, `[{ name, quantity }]`, per unit, as ordered)
// and never change, so the receipt, its reprint and the credit note read them from there by the invoice lines'
// `order_item_id` — the invoice event carries none and is not changed. The text is the domain's `optionLines`.
import type { DocLineOption, LineOptions } from '@pos/domain';

/** The options of lines already read (LineViews: the close, the check bill), by `order_item_id`; 0 statements. */
export function lineOptionsOf(lines: ReadonlyArray<{ order_item_id: string; options: readonly DocLineOption[] }>): LineOptions {
  const out: Record<string, readonly DocLineOption[]> = {};
  for (const l of lines) if (l.options.length > 0) out[l.order_item_id] = l.options.map((o) => ({ name: o.name, quantity: o.quantity }));
  return out;
}

/**
 * A scalar subquery to embed in a statement that already has the invoice's payload (`linesJson` = an SQL expression of
 * a JSON object with `lines[].order_item_id`): `{ order_item_id: options }` of its lines that have options, as JSON
 * text (NULL when none). 0 extra statements.
 */
export const lineOptionsSql = (linesJson: string): string => `(SELECT json_group_object(ol.order_item_id, json(ol.options_json))
     FROM order_lines ol
     WHERE ol.options_json IS NOT NULL
       AND ol.order_item_id IN (SELECT json_extract(x.value, '$.order_item_id') FROM json_each(${linesJson}, '$.lines') x))`;

/** The subquery's text → LineOptions (NULL → none). */
export function parseLineOptions(json: string | null): LineOptions {
  if (json === null) return {};
  const raw = JSON.parse(json) as Record<string, Array<{ name: string; quantity: number }>>;
  return Object.fromEntries(Object.entries(raw).map(([id, opts]) => [id, opts.map((o) => ({ name: o.name, quantity: o.quantity }))]));
}
