// ⚠️ 05 v1.0.69 DQ2-1 (lead 2026-12-06, dine-in QA2 D2-18 / D1-7): the plain options of a bill's lines for its papers.
// The options live on the order line (02b `order_lines.options_json`, `[{ name, quantity }]`, per unit, as ordered)
// and never change, so the receipt, its reprint and the credit note read them from there by the invoice lines'
// `order_item_id` — the invoice event carries none and is not changed. The text is the domain's `optionLines`.
import { lineQtyText, type DocLineOption, type LineOptions, type LineWeights } from '@pos/domain';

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

/**
 * ⚠️ 03c v1.0.35 PQ24-16 (05 v1.0.88 QA24-16): THE comped mark of a paper's line — the order line has a comped unit
 * (02b `comped_units` > 0); its 0 amount prints "Free" (domain `lineAmountText`). From lines already read (0 statements).
 */
export const isFreeLine = (l: { comped_units: number }): boolean => l.comped_units > 0;
export function freeLinesOf(lines: ReadonlyArray<{ order_item_id: string; comped_units: number }>): string[] {
  return lines.filter(isFreeLine).map((l) => l.order_item_id);
}

/** ⚠️ PQ24-16: as {@link lineOptionsSql} — the invoice's comped lines' ids as a JSON array (NULL when none). 0 extra statements. */
export const lineFreeSql = (linesJson: string): string => `(SELECT json_group_array(ol.order_item_id)
     FROM order_lines ol
     WHERE ol.comped_units > 0
       AND ol.order_item_id IN (SELECT json_extract(x.value, '$.order_item_id') FROM json_each(${linesJson}, '$.lines') x))`;

/** The subquery's text → the ids (NULL / "[]" → none). */
export function parseFreeLines(json: string | null): string[] {
  return json === null ? [] : (JSON.parse(json) as string[]);
}

/**
 * ⚠️ 05 v1.0.94 D7G-1 (07 final kit: "Fried Fish 1.25 kg" printed "1"): the weights of a paper's weighed lines, by
 * `order_item_id` — THE quantity text `lineQtyText` ("1.25 kg", "0.5 L"); a piece line or a weight not set: none. From
 * lines already read (0 statements).
 */
export function lineWeightsOf(lines: ReadonlyArray<{ order_item_id: string; sale_unit: 'piece' | 'g' | 'ml'; quantity: number | null; units: number }>): LineWeights {
  const out: Record<string, string> = {};
  for (const l of lines) {
    if (l.sale_unit === 'piece') continue;
    const q = lineQtyText(l);
    if (q !== null) out[l.order_item_id] = q;
  }
  return out;
}

/** ⚠️ D7G-1: as {@link lineOptionsSql} — the invoice's weighed lines `{ order_item_id: [sale_unit, quantity] }` (NULL when none). 0 extra statements. */
export const lineWeightsSql = (linesJson: string): string => `(SELECT json_group_object(ol.order_item_id, json_array(ol.sale_unit, ol.quantity))
     FROM order_lines ol
     WHERE ol.sale_unit <> 'piece' AND ol.quantity IS NOT NULL
       AND ol.order_item_id IN (SELECT json_extract(x.value, '$.order_item_id') FROM json_each(${linesJson}, '$.lines') x))`;

/** The subquery's text → LineWeights (NULL → none). */
export function parseLineWeights(json: string | null): LineWeights {
  if (json === null) return {};
  const raw = JSON.parse(json) as Record<string, ['g' | 'ml', number]>;
  return lineWeightsOf(Object.entries(raw).map(([order_item_id, [sale_unit, quantity]]) => ({ order_item_id, sale_unit, quantity, units: 1 })));
}
