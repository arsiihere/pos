import type { MessageKey } from '../../../../i18n';
import type { SeatingOrder } from '../contracts';

// ⚠️ 02b v1.0.46 DN-B49 (QA12-6), 02a v1.1.18 DN-50: the bill's Paid fires every unsent line, held rounds included
// (05 S6, by design), but never silently. A round with `held = true` and `billed = true` was fired by Paid (a held round
// sent by hand is `held = false`: HeldOrderSent). The ONE place that names it: the table sheet's line.

/** "Held naan sent: bill paid" (a naan-after-karahi round), else "Held items sent: bill paid"; null = none. */
export function paidSentHeld(orders: readonly SeatingOrder[]): MessageKey | null {
  const sent = orders.filter((o) => o.held === true && o.billed && !o.cancelled);
  if (sent.length === 0) return null;
  return sent.some((o) => o.held_after === 'karahi') ? 'dn.held.paid_naan' : 'dn.held.paid_items';
}
