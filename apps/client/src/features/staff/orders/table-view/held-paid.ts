import type { MessageKey } from '../../../../i18n';
import type { SeatingOrder } from '../contracts';

// ⚠️ 02b v1.0.46 DN-B49 (QA12-6), 02a v1.1.18 DN-50: the bill's Paid fires every unsent line, held rounds included
// (05 S6, by design), but never silently. The hub's `held_paid` names such a round (orders.held = 1 and billed; its reads
// say held = false once billed, S6b; a held round sent by hand has held = 0: HeldOrderSent). The ONE place: the round
// chip and the table sheet's line read it here.

/** the round was held and the bill's Paid fired it */
export const isPaidSent = (o: Pick<SeatingOrder, 'held_paid'>): boolean => o.held_paid === 'after_karahi' || o.held_paid === 'plain';

/** "Held naan sent: bill paid" (a naan-after-karahi round), else "Held items sent: bill paid"; null = none. */
export function paidSentHeld(orders: readonly SeatingOrder[]): MessageKey | null {
  const sent = orders.filter((o) => isPaidSent(o) && !o.cancelled);
  if (sent.length === 0) return null;
  return sent.some((o) => o.held_paid === 'after_karahi') ? 'dn.held.paid_naan' : 'dn.held.paid_items';
}

/** ⚠️ 05 v1.0.72 QA14-12 (lead ruling, Option 1, (3)): the held units the counter removed from the bill at pay — the
 *  table sheet says "N items removed at the counter" (never silent); 0 = none */
export const removedAtCounter = (orders: readonly SeatingOrder[]): number => orders.reduce((a, o) => a + (o.held_removed ?? 0), 0);
