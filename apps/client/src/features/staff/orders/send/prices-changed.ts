import type { BranchConfig } from '@pos/events';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { money } from '../money';
import { cartTotal, type Cart, type UnitOf } from '../order-screen/cart';
import type { ToastBus } from '../../shell/toast';
import type { CartSum, SubmitResult } from '../contracts';

// 20 P-12 (02b v1.0.78 TP-2): a tablet may show older prices than the hub has. The cart's own sum of the dishes goes with
// each round (on the device only, never to the hub); the hub answers with its sum; where they differ, the person is told.

/** What the cart said at Send; undefined while a price is unknown ("—"): nothing was said, so nothing can differ. */
export function cartSumOf(config: BranchConfig | null, cart: Cart, unitOf: UnitOf, place: string): CartSum | undefined {
  const food_minor = config === null ? null : cartTotal(config, cart, unitOf);
  return food_minor === null ? undefined : { food_minor, place };
}

/** The sentence, or null when nothing differs or an older hub did not say its sum. */
export function pricesChangedText(sum: CartSum | undefined, result: unknown): string | null {
  const r = result as Partial<SubmitResult> | null | undefined;
  const now = r?.food_total_minor;
  if (sum === undefined || typeof now !== 'number' || now === sum.food_minor) return null;
  const token = r?.delivery?.token_label ?? (r?.token == null ? null : String(r.token));
  return fill(t('send.prices_changed'), { place: token === null ? sum.place : `${sum.place} ${token}`, new: money(now), old: money(sum.food_minor) });
}

/** It stays until it is tapped away: the guest may have been told the old sum. */
export function sayPricesChanged(toasts: Pick<ToastBus, 'show'>, sum: CartSum | undefined, result: unknown): void {
  const text = pricesChangedText(sum, result);
  if (text !== null) toasts.show({ text, tone: 'warn', stay: true });
}
