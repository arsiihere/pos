// 08 v1.4.7 Part D §3.5 (08e Phase 4, S-4), E4-1 – E4-4: what is not counted yet, for the X report (the open day) and
// for `GET /queries/business-day` (the latest closed day with no sheet). A reminder only: it stops nothing, writes
// nothing and never fails the read it is part of (a failure is said as "could not be read").
//
// Statements: 1, the day with its frozen set, its current counts and "a sheet on it or a later day" (one read for both
// callers); 0 when the setting is off or the config has nothing to count.
import { HUB_ENGINE_SETTING_DEFAULTS, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { costInputsFor } from './inputs.js';
import { noLongerTracked, requiredSetNow, trackedSets, type RequiredSet, type TrackedSets } from './items.js';

/** The X's `inventory_count` (E4-3) */
export type InventoryCountView = { not_counted: number; needed: number; names: string[]; total: number } | { unreadable: true };
/** The business day's `inventory_sheet` (E4-4) */
export type InventorySheetView = { business_day_id: string; business_date: string; /** its report number, only when another business day has the same date */ z_no?: number } & ({ not_counted: number; needed: number } | { not_counted: null });

export interface DayCount {
  stock_item_id: string;
  qty_stock_units: number | null;
  stock_unit: string | null;
}

/**
 * E4-2: the day's set (`frozen`, else the set now) without what is no longer tracked, minus what has a count in its unit
 * of now. `needed` = the missing ones CloseDailySheet asks for (every one but the count-only), first in `missing`;
 * inside each part by name.
 */
export function notCounted(frozen: RequiredSet | null, counts: readonly DayCount[], sets: TrackedSets): { missing: string[]; needed: number; total: number } {
  const required = frozen ?? requiredSetNow(sets);
  const gone = new Set(noLongerTracked(required, sets));
  const ids = [...new Set([...required.a_item_ids, ...required.cooked_item_ids])].filter((id) => !gone.has(id));
  const of = (id: string) => (sets.a_items.get(id) ?? sets.cooked.get(id))!;
  const counted = new Set(counts.filter((c) => c.qty_stock_units !== null).map((c) => `${c.stock_item_id} ${c.stock_unit}`));
  const forClose = (id: string): boolean => sets.a_items.has(id) || sets.cooked.get(id)!.reach !== null;
  const missing = ids
    .filter((id) => !counted.has(`${id} ${of(id).stock_unit}`))
    .sort((a, b) => Number(forClose(b)) - Number(forClose(a)) || of(a).item.name.localeCompare(of(b).item.name) || (a < b ? -1 : 1));
  return { missing, needed: missing.filter(forClose).length, total: ids.length };
}

/**
 * `:skip` business days back from the latest opened one: 0 = the latest, 1 = the one before it. The day is picked first, so
 * its counts are the only ones read. `z`: the latest report (the latest closed day's own) and how many days have its date.
 */
const DAY = `
SELECT o.event_id AS business_day_id, json_extract(o.payload, '$.business_date') AS business_date,
       EXISTS (SELECT 1 FROM daily_sheets s WHERE s.day_seq >= o.seq) AS sheeted,
       (SELECT json_object('a_item_ids', json(d.a_item_ids), 'cooked_item_ids', json(d.cooked_item_ids))
          FROM inventory_day_sets d WHERE d.business_day_id = o.event_id) AS day_set,
       (SELECT json_group_array(json_object('stock_item_id', c.stock_item_id, 'qty_stock_units', c.qty_stock_units, 'stock_unit', h.stock_unit))
          FROM inventory_counts c LEFT JOIN inventory_count_history h ON h.event_id = c.event_id
         WHERE c.business_day_id = o.event_id) AS counts,
       (SELECT MAX(z_no) FROM z_reports) AS z_no,
       (SELECT COUNT(*) FROM z_reports z WHERE z.business_date = json_extract(o.payload, '$.business_date')) AS same_date
  FROM (SELECT event_id, seq, payload FROM events
         WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened'
         ORDER BY seq DESC LIMIT 1 OFFSET :skip) o`;

interface DayRow {
  business_day_id: string;
  business_date: string;
  sheeted: number;
  day_set: string | null;
  counts: string;
  z_no: number | null;
  same_date: number;
}
const dayRow = (db: Database.Database, skip: 0 | 1): DayRow | undefined => db.prepare(DAY).get({ skip }) as DayRow | undefined;

/** E4-1, E4-3: the tracked sets, `null` = no reminder (off, or nothing to count), `'unreadable'` = entries, none readable */
function setsFor(config: BranchConfig | null): TrackedSets | null | 'unreadable' {
  const setting = config?.engine_settings.inventory_count_at_close ?? HUB_ENGINE_SETTING_DEFAULTS.inventory_count_at_close;
  if (setting === 'off' || config?.inventory === undefined || config.inventory === null) return null;
  const inputs = costInputsFor(config);
  const sets = trackedSets(inputs);
  if (inputs.items.size === sets.dropped - inputs.dropped) return sets.dropped > 0 ? 'unreadable' : null;
  return sets;
}

const read = (row: DayRow, sets: TrackedSets) => notCounted(row.day_set === null ? null : (JSON.parse(row.day_set) as RequiredSet), JSON.parse(row.counts) as DayCount[], sets);
export type ReminderFailed = (error: unknown) => void;

/** E4-3: the open day's count; undefined = no field. */
export function openDayCount(db: Database.Database, config: BranchConfig | null, failed?: ReminderFailed): InventoryCountView | undefined {
  try {
    const sets = setsFor(config);
    if (sets === null) return undefined;
    if (sets === 'unreadable') throw new Error('no readable inventory item');
    const n = read(dayRow(db, 0)!, sets);
    if (n.total === 0) return undefined;
    return { not_counted: n.missing.length, needed: n.needed, names: n.missing.slice(0, 3).map((id) => (sets.a_items.get(id) ?? sets.cooked.get(id))!.item.name), total: n.total };
  } catch (error) {
    failed?.(error);
    return { unreadable: true };
  }
}

/** E4-4: the latest closed day while neither it nor a later day has a sheet; undefined = no field. `openDate`: the open day's date, null = none open. */
export function closedDayWithoutSheet(db: Database.Database, config: BranchConfig | null, openDate: string | null, failed?: ReminderFailed): InventorySheetView | undefined {
  let row: DayRow | undefined;
  const named = (r: DayRow) => ({
    business_day_id: r.business_day_id,
    business_date: r.business_date,
    ...(r.z_no !== null && (r.same_date > 1 || r.business_date === openDate) ? { z_no: r.z_no } : {}),
  });
  try {
    const sets = setsFor(config);
    if (sets === null) return undefined;
    row = dayRow(db, openDate === null ? 0 : 1);
    if (row === undefined || row.sheeted === 1) return undefined;
    if (sets === 'unreadable') throw new Error('no readable inventory item');
    const n = read(row, sets);
    return n.total === 0 ? undefined : { ...named(row), not_counted: n.missing.length, needed: n.needed };
  } catch (error) {
    failed?.(error);
    return row === undefined ? undefined : { ...named(row), not_counted: null };
  }
}
