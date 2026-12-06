import type { Permissions } from '../staff/shell/permissions';

// ⚠️ 05 v1.0.67 SM-5 (lead 2026-12-06, system map B5.2; amends 05a M-1 for `apply-discount` only): what the discount
// button does for the signed-in person — ONE rule for the desk and the phone.
//   'give'     — the role allows it on this device: applied at once ("Give discount").
//   'give_pin' — the role allows it, but this is a shared screen (05a M-1 downgraded the grant): applied at once after
//                the giver types their OWN PIN (a wrong PIN = no discount); never a manager.
//   'ask'      — the role needs approval (or has none): "Ask a manager", as before.
// The cap (`max_discount_pct`) is the hub's, the same on every path. 0 statements.
export type DiscountRight = 'give' | 'give_pin' | 'ask';

export function discountRight(perms: Pick<Permissions, 'allowed' | 'masked'>): DiscountRight {
  if (perms.allowed('apply-discount')) return 'give';
  if (perms.masked('apply-discount') === 'downgraded') return 'give_pin';
  return 'ask';
}

/** a PIN as the sign-in pad takes it: 4–12 digits */
export const pinOk = (pin: string): boolean => /^\d{4,12}$/.test(pin);
