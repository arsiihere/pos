// ⚠️ 05 v1.0.41 DB-1, DB-3, DB-4, DB-5 (owner 2026-11-29 DESK-BUILD; R1 – R3, R2-10): the cash-desk rules of
// `AddPayment` that read only the mode and the settings (0 statements), kept out of payments.ts so its money path
// stays one block:
// - DB-3: the reference is trimmed (blank = none); on a `card`-kind mode upper-cased before the check and before it is
//   stored; after PAYMENT_REFERENCE_REQUIRED a reference that does not match the effective pattern (the mode's
//   `reference_pattern`, else for kind `card` CARD_REFERENCE_PATTERN_DEFAULT, else none) → 422 PAYMENT_REFERENCE_INVALID
//   { pattern }.
// - DB-5: `card_machine_id` on a `card`-kind mode — required with more than one active machine (VALIDATION_FAILED
//   { field }), unknown / inactive → 422 CONFIG_REFERENCE_INVALID { field }; absent with one machine = that one.
// - DB-4: an `in` on a `static_qr` mode lands in To verify (`verify_state: 'unverified'`).
import { CARD_REFERENCE_PATTERN_DEFAULT, DEFAULT_CARD_MACHINE, DomainError } from '@pos/domain';
import type { BillingSettings } from '@pos/events';

type Mode = BillingSettings['payment_modes'][number];

/** DB-3: the pattern a reference on this mode must match, or null. */
export function effectivePattern(mode: Pick<Mode, 'kind' | 'reference_pattern'>): string | null {
  return mode.reference_pattern ?? (mode.kind === 'card' ? CARD_REFERENCE_PATTERN_DEFAULT : null);
}

/** DB-5 / 01a BD-3: the branch's card machines (absent = DEFAULT_CARD_MACHINE alone). */
export function cardMachinesOf(settings: Pick<BillingSettings, 'card_machines'>): ReadonlyArray<{ machine_id: string; name: string; is_active: boolean }> {
  return settings.card_machines ?? [DEFAULT_CARD_MACHINE];
}

/** DB-3: trimmed, blank = none, upper-cased on a card mode. */
export function normalizedReference(mode: Pick<Mode, 'kind'>, reference: string | undefined): string | undefined {
  const trimmed = reference?.trim();
  if (trimmed === undefined || trimmed === '') return undefined;
  return mode.kind === 'card' ? trimmed.toUpperCase() : trimmed;
}

export interface DeskPaymentFacts {
  card_machine_id: string | null;
  verify_state: 'unverified' | null;
}

/**
 * DB-3 pattern (the caller has already applied PAYMENT_REFERENCE_REQUIRED to the normalized reference), then DB-5 the
 * card machine, then DB-4 the verify state. 0 statements.
 */
export function deskPaymentFacts(
  mode: Mode,
  settings: Pick<BillingSettings, 'card_machines'>,
  p: { direction: 'in' | 'out'; reference: string | undefined; card_machine_id?: string | undefined },
): DeskPaymentFacts {
  const pattern = effectivePattern(mode);
  if (p.reference !== undefined && pattern !== null && !new RegExp(pattern).test(p.reference)) {
    throw new DomainError('PAYMENT_REFERENCE_INVALID', { pattern });
  }
  let card_machine_id: string | null = null;
  if (mode.kind === 'card') {
    const active = cardMachinesOf(settings).filter((m) => m.is_active);
    if (p.card_machine_id !== undefined) {
      if (!active.some((m) => m.machine_id === p.card_machine_id)) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'card_machine_id' });
      card_machine_id = p.card_machine_id;
    } else if (active.length > 1) {
      throw new DomainError('VALIDATION_FAILED', { field: 'card_machine_id', issues: [{ path: 'card_machine_id', message: 'pick the card machine' }] });
    } else {
      card_machine_id = active[0]?.machine_id ?? null;
    }
  } else if (p.card_machine_id !== undefined) {
    throw new DomainError('VALIDATION_FAILED', { field: 'card_machine_id', issues: [{ path: 'card_machine_id', message: 'only on a card payment' }] });
  }
  return { card_machine_id, verify_state: mode.kind === 'static_qr' && p.direction === 'in' ? 'unverified' : null };
}
