// ⚠️ 05 v1.0.40 DG-6 (owner 2026-11-29 DESK-QA, D-3 "no shift, no money"; B2 BLOCKER): the money shift (B11) is the
// caller's OWN open shift only. The device's drawer shift no longer stands in for a caller without one (§3.11's
// takeover-on-a-drawer-kiosk rule, README :183 / Q10, is withdrawn), so a payment or petty entry is never booked into
// someone else's shift. Cash on a device whose drawer is held by another person's open shift is refused too (the
// cash would land in that person's drawer); card / online into the caller's own shift is fine there.
// Used by AddPayment, RecordPettyCash and SettlePettyAdvance. 0 statements: the columns join each command's one read.
import { DomainError } from '@pos/domain';
import type { CommandCtx } from '../../commands/registry.js';

/** The three columns each money command's single read selects (params `@device_id`, `@staff_id`). */
export const MONEY_SHIFT_COLUMNS = `
  (SELECT shift_id FROM shifts WHERE drawer_device_id = @device_id AND state = 'open') AS drawer_shift_id,
  (SELECT staff_id FROM shifts WHERE drawer_device_id = @device_id AND state = 'open') AS drawer_staff_id,
  (SELECT shift_id FROM shifts WHERE staff_id = @staff_id AND state = 'open') AS own_shift_id`;

export interface MoneyShiftColumns {
  drawer_shift_id: string | null;
  drawer_staff_id: string | null;
  own_shift_id: string | null;
}

/**
 * DG-6: the caller's own open shift, else `409 SHIFT_NOT_OPEN { reason: 'no_shift' }`; cash on a device whose drawer
 * is another person's open shift → `409 SHIFT_NOT_OPEN { reason: 'drawer_of_other', staff_name }`.
 */
export function moneyShiftOf(ctx: CommandCtx, r: MoneyShiftColumns, cash: boolean): string {
  if (r.own_shift_id === null) throw new DomainError('SHIFT_NOT_OPEN', { reason: 'no_shift' });
  if (cash && r.drawer_shift_id !== null && r.drawer_shift_id !== r.own_shift_id) {
    const holder = r.drawer_staff_id === null ? undefined : ctx.directory.get(r.drawer_staff_id);
    throw new DomainError('SHIFT_NOT_OPEN', { reason: 'drawer_of_other', staff_name: holder?.display_name ?? null });
  }
  return r.own_shift_id;
}
