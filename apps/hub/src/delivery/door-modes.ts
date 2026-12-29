// ⚠️ 12 v1.4 R-6, S-12, Q2 `door_dues` (owner 12-Q37, R5-m1): the modes a rider may take at the door — cash, and each
// active wallet-class mode S-12 would accept (payment_class ≠ cash, kind ≠ card, a rate set by keyCashDue's dues, an
// authority code for the branch's adapter when delivery is fiscalized now). One filter for the slip and Q2. 0 statements.
// ⚠️ 12r v0.10 DP-1: with the branch's `door_card_enabled` (`o.card`) the active card modes too, under the wallets' tests.
import type { HubBilling } from '../billing/defaults.js';

type Mode = HubBilling['settings']['payment_modes'][number];

export function doorModes(billing: HubBilling, now: number, o: { card?: boolean | undefined } = {}): Mode[] {
  const f = billing.settings.fiscal;
  const fiscalized = f.fiscalize_by_order_type.delivery && billing.jurisdiction.adapter_key !== 'none' && (f.switched_at === null || now >= Date.parse(f.switched_at));
  return billing.settings.payment_modes.filter(
    (m) => m.is_active && (m.payment_class === 'cash' || ((m.kind !== 'card' || o.card === true) && (!fiscalized || m.authority_codes.some((c) => c.adapter_key === billing.jurisdiction.adapter_key)))),
  );
}
