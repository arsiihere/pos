// 14 v0.3 P-30: who may take back an entry, and whether its drawer is put right with it. One home for the command and
// for the statement, which shows the button only where the command would say yes.
import type { StaffDirectory } from '../auth/staff-directory.js';

const UNDOABLE: readonly string[] = ['opening', 'advance_before', 'bill', 'paid', 'reduced', 'money_back', 'agreed'];
/** A delivery is undone in 08. */
export const isUndoable = (kind: string): boolean => UNDOABLE.includes(kind);

export interface UndoFacts {
  source: string | null;
  approved: boolean;
  /** the drawer it moved; null = none */
  shift_id: string | null;
  shift_state: string | null;
  shift_staff_id: string | null;
}

/** `drawer` = the open drawer is put right too, `page` = only the supplier's page; null = not by this person. */
export function undoFor(directory: Pick<StaffDirectory, 'resolve'>, staff_id: string, f: UndoFacts): 'drawer' | 'page' | null {
  const may = (p: 'manage-suppliers' | 'close-shift-for-others') => directory.resolve(staff_id, p).grant === 'allowed';
  if (f.source !== 'counter') return may('manage-suppliers') ? 'page' : null;
  const how = f.shift_id !== null && f.shift_state === 'open' ? 'drawer' : 'page';
  if (may('close-shift-for-others')) return how;
  const own = how === 'drawer' && !f.approved && f.shift_staff_id === staff_id;
  const cash = directory.resolve(staff_id, 'record-petty-cash').grant;
  return own && (cash === 'allowed' || cash === 'requires_approval') ? how : null;
}
