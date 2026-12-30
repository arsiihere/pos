// 14 v0.3 P-33 (KR-28): the entries the owner sees apart: a debt went down and no cash left the drawer for it.
import type { SupplierLine } from './settle.js';

export const LOWERED = [
  'owner_paid', 'bank_paid', 'put_right', 'already_paid', 'sent_back', 'let_off', 'bill_undone', 'delivery_undone', 'opening_undone',
  'amount_lowered', 'amount_taken', 'moved', 'back_to_owner', 'back_to_bank', 'back_undone', 'advance_before',
  'joined', // 15 v0.3 O-37
] as const;
export type Lowered = (typeof LOWERED)[number];

export interface LoweredLine extends SupplierLine {
  source: 'counter' | 'owner' | 'bank' | null;
  reason: 'sent_back' | 'let_off' | null;
  undoes_kind: string | null;
  corrects_entry_id: string | null;
  /** cash went into or out of a drawer with it */
  drawer: boolean;
}

/** What a line is in that list, with its amount (never below 0); null = not in it. */
export function loweredOf(l: LoweredLine): { what: Lowered; amount_minor: number } | null {
  const as = (what: Lowered, amount_minor = -l.debt_minor) => (amount_minor > 0 ? { what, amount_minor } : null);
  switch (l.kind) {
    case 'paid':
      return l.source === 'counter' ? (l.corrects_entry_id === null ? null : as('put_right')) : as(l.source === 'bank' ? 'bank_paid' : 'owner_paid');
    case 'reduced':
      return as(l.reason === 'sent_back' ? 'sent_back' : 'let_off');
    case 'money_back':
      return l.source === 'counter' ? null : as(l.source === 'bank' ? 'back_to_bank' : 'back_to_owner', l.debt_minor);
    case 'advance_before':
      return as('advance_before');
    case 'petty':
      return as('joined');
    case 'moved_out':
      return as('moved');
    case 'delivery':
    case 'amount_written':
    case 'moved_in':
      return l.settle === 'petty_cash' && l.amount_minor !== null ? as('already_paid', l.amount_minor) : null;
    case 'amount_changed':
      return as(l.amount_minor === null ? 'amount_taken' : 'amount_lowered');
    case 'undone':
      if (l.drawer) return null; // money back into the counter, given out again
      return as(l.undoes_kind === 'bill' ? 'bill_undone' : l.undoes_kind === 'opening' ? 'opening_undone' : l.undoes_kind === 'money_back' ? 'back_undone' : 'delivery_undone');
    default:
      return null;
  }
}
