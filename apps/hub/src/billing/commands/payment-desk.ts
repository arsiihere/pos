// ⚠️ 05 v1.0.41 DB-1, DB-3, DB-4 (owner 2026-11-29 DESK-BUILD; R1 – R3, R2-10): the cash-desk rules of `AddPayment`
// that read only the mode (0 statements), kept out of payments.ts so its money path stays one block:
// - DB-3: the reference is trimmed (blank = none); on a `card`-kind mode upper-cased before the check and before it is
//   stored; after PAYMENT_REFERENCE_REQUIRED a reference that does not match the effective pattern (the mode's
//   `reference_pattern`, else for kind `card` CARD_REFERENCE_PATTERN_DEFAULT, else none) → 422 PAYMENT_REFERENCE_INVALID
//   { pattern }.
// - DB-4: an `in` on a `static_qr` mode lands in To verify (`verify_state: 'unverified'`).
// ⚠️ 05 v1.0.50 S1 (owner 2026-11-30 DESK simplify): card machines are not a product concept — DB-5's machine rule is
// gone. A card is a payment method like a wallet: several card modes may exist ("Card · HBL", "Card · Meezan"), each
// held to its own `reference_pattern` by the rule above.
import { CARD_REFERENCE_PATTERN_DEFAULT, DomainError } from '@pos/domain';
import type { BillingSettings } from '@pos/events';

type Mode = BillingSettings['payment_modes'][number];

/** DB-3: the pattern a reference on this mode must match, or null. */
export function effectivePattern(mode: Pick<Mode, 'kind' | 'reference_pattern'>): string | null {
  return mode.reference_pattern ?? (mode.kind === 'card' ? CARD_REFERENCE_PATTERN_DEFAULT : null);
}

/** DB-3: trimmed, blank = none, upper-cased on a card mode. */
export function normalizedReference(mode: Pick<Mode, 'kind'>, reference: string | undefined): string | undefined {
  const trimmed = reference?.trim();
  if (trimmed === undefined || trimmed === '') return undefined;
  return mode.kind === 'card' ? trimmed.toUpperCase() : trimmed;
}

export interface DeskPaymentFacts {
  verify_state: 'unverified' | null;
}

/**
 * DB-3 pattern (the caller has already applied PAYMENT_REFERENCE_REQUIRED to the normalized reference), then DB-4 the
 * verify state (⚠️ 12r v0.10 DP-12, 05 v1.0.112 B-1 (a): a payment taken at the door lands in To verify whatever its kind). 0 statements.
 */
export function deskPaymentFacts(mode: Mode, p: { direction: 'in' | 'out'; reference: string | undefined; door?: boolean }): DeskPaymentFacts {
  const pattern = effectivePattern(mode);
  if (p.reference !== undefined && pattern !== null && !new RegExp(pattern).test(p.reference)) {
    throw new DomainError('PAYMENT_REFERENCE_INVALID', { pattern });
  }
  return { verify_state: (mode.kind === 'static_qr' || p.door === true) && p.direction === 'in' ? 'unverified' : null };
}
