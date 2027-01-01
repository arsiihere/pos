import { lateMinutes, type Identifier, type LineDetail } from '@pos/domain';
import type { AlertCard, AlertLinkTarget, AlertLock, AlertView } from '@pos/events';
import { deliveryLabel, tokenLabel, withShortDate } from '../../i18n/token-label';

// ⚠️ 03b v1.0.35 KQ21-7 (QA21-7, lead 11 Dec): a kitchen notice (03a EF-2 `line_not_started` / `line_cooking_long`)
// reaches the station's KDS and the Pass point as a device target, so the hub sends them the lock view only (01d §3.12,
// AD-23: "T7 · Not started"). The screens that operate the station already show that line: they name it from their own
// line data with the card text `alert.<kind>.card` — "T5 + T6 · Halwa Puri · Handi · not started" (every joined table,
// the item with its count, the station). A screen registers its lines while it lives (the Pass live, the KDS app); a
// phone registers none, so its lock text never names an item. A card the hub sent (a signed-in person's view) is kept.

export const KITCHEN_LINE_KINDS: ReadonlySet<string> = new Set(['line_not_started', 'line_cooking_long']);

/** What a screen knows of one cart line: its parts' details, and its station's name. */
export interface KitchenLineFacts {
  details: readonly LineDetail[];
  station_name: string | null;
  stage: string;
}

export type KitchenLineLookup = (order_id: string, order_item_id: string) => KitchenLineFacts | null;

const lookups = new Set<KitchenLineLookup>();

/** A screen's lines, while it lives; returns the unregister. */
export function registerKitchenLines(lookup: KitchenLineLookup): () => void {
  lookups.add(lookup);
  return () => {
    lookups.delete(lookup);
  };
}

/** The details of a cart line and its one-unit parts (02b §3.2 step 4a: part k's `part_of` = the line). Memory. */
export function partsOf(all: Iterable<LineDetail>, order_item_id: string): LineDetail[] {
  return [...all].filter((d) => d.order_item_id === order_item_id || d.part_of === order_item_id);
}

/** "T5 + T6", "Token 7" (05 QA5-18: the one token helper), a car number: the lock-safe code of the line's bill. */
function codeOf(id: Identifier): string {
  switch (id.kind) {
    case 'table':
      return id.label;
    case 'token':
      return id.date === null ? tokenLabel(id.token) : withShortDate(`${tokenLabel(id.token)} ${id.date}`); // 08e QA P9-64: a carried one names its day
    case 'parking':
      return id.car_number;
    case 'delivery': // ⚠️ 12 v1.3 ID-1
      return id.date === null ? deliveryLabel(id.token) : withShortDate(`${deliveryLabel(id.token)} ${id.date}`);
  }
}

interface KitchenRow {
  kind: string;
  lock: AlertLock;
  card?: AlertCard | undefined;
  target?: AlertLinkTarget | null | undefined;
  /** ⚠️ 03b v1.0.55 KR4-3: since when the dish is late, on the lock view too */
  late?: AlertView['late'];
  raised_at?: number | undefined;
}

/** at least 1 once the time is over; 0 before it (QA KR-12: a dish started after its alert has a new time, still ahead) */
export const minutesNow = (now_ms: number, since_ms: number): number => (now_ms < since_ms ? 0 : Math.max(1, lateMinutes(now_ms, since_ms)));

/**
 * ⚠️ 03b v1.0.55 KR4-3, KR4-5: a late dish's notice with its minutes as they are now, counted from the same due time as the
 * tile, the sheet and the Pass. Any other row stays as it is.
 */
export function lateNow<T extends KitchenRow>(row: T, now_ms: number): T {
  const d = row.card?.details;
  if (row.card !== undefined && d?.late_since_ms !== undefined) return { ...row, card: { ...row.card, details: { ...d, minutes_late: minutesNow(now_ms, d.late_since_ms) } } };
  return row.late === undefined ? row : { ...row, raised_at: now_ms };
}

/** The card a kitchen notice reads on this screen: the hub's when sent, else built from a registered screen's line. */
export function kitchenCard(row: KitchenRow): AlertCard | null {
  if (row.card !== undefined || !KITCHEN_LINE_KINDS.has(row.kind)) return null;
  const target = row.target;
  if (target === null || target === undefined || target.type !== 'order_line') return null;
  for (const lookup of lookups) {
    const facts = lookup(target.order_id, target.order_item_id);
    const first = facts?.details[0];
    if (facts === null || first === undefined) continue;
    const code = codeOf(first.identifier);
    const quantity = facts.details.reduce((n, d) => n + Math.max(1, d.units), 0);
    return {
      kind_label_key: `alert.${row.kind}.card`,
      table_code: code,
      point_code: row.lock.point_code,
      requester_name: null,
      device_name: null,
      details: {
        identifier: code,
        lines: [{ name: first.item_name, quantity, state: facts.stage }],
        ...(row.late === undefined || row.raised_at === undefined ? {} : { minutes_late: Math.max(1, lateMinutes(row.raised_at, row.late.since_ms)), late_since_ms: row.late.since_ms, late_why: row.late.why }),
        ...(facts.station_name === null || facts.station_name === '' ? {} : { station_name: facts.station_name }),
      },
    };
  }
  return null;
}

/** The row with its kitchen card when this screen can name the line; else the row as it is. */
export function withKitchenCard<T extends KitchenRow>(row: T): T {
  const card = kitchenCard(row);
  return card === null ? row : { ...row, card };
}
