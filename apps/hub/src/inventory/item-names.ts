import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { costInputsFor } from './inputs.js';

/**
 * ⚠️ 14 v0.3 P-39: an item's name, for the goods of a delivery. One that is archived is not in the config any more: its name
 * is the one of the last order it stood on (QA P8B-23); 1 statement, only when such an item is met. Never ordered → its id.
 */
export function itemNamer(config: BranchConfig | null, db: Database.Database): (id: string) => string {
  const { items } = costInputsFor(config);
  let old: Map<string, string> | null = null;
  return (id) => {
    const now = items.get(id)?.name;
    if (now !== undefined) return now;
    old ??= new Map(db.prepare('SELECT stock_item_id, name FROM purchase_order_lines ORDER BY rowid').raw().all() as Array<[string, string]>);
    return old.get(id) ?? id;
  };
}
