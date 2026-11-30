import type { MessageKey } from '../../../i18n';
import type { DeskKey } from '../i18n';
import type { DayCheck } from '../data/manager-types';

// 05 v1.0.43 DU-24 (CHANGES D-14, D-22, D-25; GAPS G-5): the day-close checklist rows in the frames' order — void
// requests, open shifts, cash differences to sign off, orders not paid, card machine settlement (a blocker, 05 v1.0.41
// DB-28), wallet payments to verify (warn, never a blocker, DB-4), PRA invoices (warn). Close the day turns on only
// when no row is red; Manager home's "{n} things to finish first" is the same count. Orders not paid are red only on
// the hub's own day-close list (`confirmed`); §6.2's open bills alone cannot tell a carried bill, so they warn and the
// hub decides at Close (409 DAY_CLOSE_BLOCKED `unbilled_orders` turns the row red with its list).

export type CheckId = 'voids' | 'shifts' | 'diffs' | 'unbilled' | 'card' | 'refunds' | 'verify' | 'fiscal';
export interface CheckRow {
  id: CheckId;
  state: 'ok' | 'bad' | 'warn';
  title: DeskKey;
  /** null = no line (wallet payments when none is left: no key in the hand-off, urdu-todo) */
  sub: DeskKey | null;
  /** a line from the app's own strings (no hand-off key), drawn when `sub` is null */
  text?: MessageKey;
  /** ⚠️ 05 v1.0.50 QD-8: a row with no hand-off keys — its title and line from the app's own strings ({n}) */
  msg?: { title: MessageKey; sub: MessageKey };
  n: number;
}

export function checkRows(c: DayCheck): CheckRow[] {
  const missing = c.card.filter((m) => m.machine_total_minor === null).length;
  const refunds = c.refunds?.length ?? 0;
  const unbilled = c.unbilled.some((o) => o.confirmed) ? 'bad' : c.unbilled.length > 0 ? 'warn' : 'ok';
  return [
    { id: 'voids', state: c.voids.count > 0 ? 'bad' : 'ok', title: 'close.voids', sub: c.voids.count > 0 ? 'close.voids_bad' : 'close.voids_ok', n: c.voids.count },
    { id: 'shifts', state: c.shifts.length > 0 ? 'bad' : 'ok', title: 'close.shifts', sub: c.shifts.length > 0 ? 'close.shifts_bad' : 'close.shifts_ok', n: c.shifts.length },
    { id: 'diffs', state: c.diffs.length > 0 ? 'bad' : 'ok', title: 'close.diffs', sub: c.diffs.length > 0 ? 'close.diffs_bad' : 'close.diffs_ok', n: c.diffs.length },
    { id: 'unbilled', state: unbilled, title: 'close.unbilled', sub: unbilled === 'ok' ? 'close.unbilled_ok' : 'close.unbilled_bad', n: unbilled === 'bad' ? c.unbilled.filter((o) => o.confirmed).length : c.unbilled.length },
    { id: 'card', state: missing > 0 ? 'bad' : 'ok', title: 'close.card', sub: missing > 0 ? 'close.card_bad' : 'close.card', n: missing },
    // ⚠️ 05 v1.0.50 QD-8 (R3-8, R3-Q1 6): an open customer refund (a card charged on a paid bill) blocks the close;
    // the row shows once the hub's read (or its 409 refunds_open) says
    ...(c.refunds === undefined ? [] : [{ id: 'refunds' as const, state: refunds > 0 ? 'bad' : 'ok', title: 'close.card', sub: null, msg: { title: 'desk.close.refunds', sub: refunds > 0 ? 'desk.close.refunds_bad' : 'desk.close.refunds_ok' }, n: refunds } satisfies CheckRow]),
    { id: 'verify', state: c.verify.count > 0 ? 'warn' : 'ok', title: 'close.verify', sub: c.verify.count > 0 ? 'close.verify_warn' : null, n: c.verify.count },
    // ⚠️ 05 v1.0.47 QA-13 (F42): a day whose invoices are all `not_required` reads "Not needed", never "All sent"
    c.fiscal_pending === 0 && c.fiscal_not_needed === true
      ? { id: 'fiscal', state: 'ok', title: 'close.fiscal', sub: null, text: 'desk.fiscal.not_needed', n: 0 }
      : { id: 'fiscal', state: c.fiscal_pending > 0 ? 'warn' : 'ok', title: 'close.fiscal', sub: c.fiscal_pending > 0 ? 'close.fiscal_warn' : 'close.fiscal_ok', n: c.fiscal_pending },
  ];
}

export const blockers = (c: DayCheck) => checkRows(c).filter((r) => r.state === 'bad').length;
