import type Database from 'better-sqlite3';
import type { TileMarks, TileMarksReader } from './contracts.js';

// ⚠️ 02a v1.1.9 §4.2 (05 row T-4, R-30 (b)): an ordered list of tile-mark readers (the registerMergeGuard pattern).
// 05 registers one reader of its own tables at startup; 02a never reads another module's tables. None registered →
// every seating answers `{ reopened: false, check_printed_at: null }` and no statement runs.

const readers: TileMarksReader[] = [];

export function registerTileMarks(fn: TileMarksReader): void {
  if (!readers.includes(fn)) readers.push(fn);
}

/** Tests only: back to "no reader registered". */
export function resetTileMarks(): void {
  readers.length = 0;
}

type Combined = Required<Omit<TileMarks, 'check_old' | 'refunded'>> & Pick<TileMarks, 'check_old' | 'refunded'>;
const NONE: Combined = { reopened: false, check_printed_at: null, ready_lines: 0, ready_units: 0, handed_units: 0, handed_item_ids: [], refunded_unserved: 0 };

/**
 * Asks every registered reader once with the whole list (registration order) and combines per seating: `reopened` =
 * any true, `check_printed_at` = the largest non-null, `ready_lines` (02a v1.1.14 DN-3, 03b v1.0.24) = the sum. A seating absent from every answer → false / null / 0. An empty
 * list asks nothing. 0 statements of its own; 1 per reader (the reader's).
 */
export function tileMarksOf(db: Database.Database, seating_ids: string[]): Map<string, Combined> {
  const out = new Map<string, Combined>();
  for (const id of seating_ids) out.set(id, { ...NONE, handed_item_ids: [] });
  if (seating_ids.length === 0) return out;
  for (const reader of readers) {
    for (const [id, marks] of reader(db, seating_ids)) {
      const cur = out.get(id);
      if (cur === undefined) continue;
      if (marks.reopened) cur.reopened = true;
      if (marks.check_printed_at !== null && (cur.check_printed_at === null || marks.check_printed_at > cur.check_printed_at)) {
        cur.check_printed_at = marks.check_printed_at;
      }
      if (marks.check_old === true) cur.check_old = true; // ⚠️ 05 v1.0.68 QA11-9: any
      cur.ready_lines += marks.ready_lines ?? 0;
      cur.ready_units += marks.ready_units ?? 0; // ⚠️ 03b v1.0.26 KQ2-5: the sum, as ready_lines
      cur.handed_units += marks.handed_units ?? 0; // ⚠️ 02a v1.1.29 DN-86: the sum
      if (marks.handed_item_ids !== undefined) cur.handed_item_ids = [...cur.handed_item_ids, ...marks.handed_item_ids]; // ⚠️ 02a v1.1.31 DN-94: the union
      if (marks.refunded === true) cur.refunded = true; // ⚠️ 02a v1.1.20 DN-58: any
      cur.refunded_unserved += marks.refunded_unserved ?? 0; // ⚠️ 02a v1.1.30 DN-93: the sum
    }
  }
  return out;
}
