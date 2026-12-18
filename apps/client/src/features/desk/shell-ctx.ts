import type { HubResult } from '../../api/hub-admin';
import { clockText } from './format';
import { dt } from './i18n';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { dayLabel } from './manager/parts';

// 02b v1.0.37 SH-3 (build-shots A-13): the shift line the desk routes put in the shell's context slot. "No shift open"
// only when the hub says so (404 SHIFT_NOT_FOUND); a read that fails (offline, an error) keeps the last known line —
// null while none is known (the slot then shows no sub-line rather than a guess).

export function shiftSubOf(prev: string | null, r: HubResult<{ opened_at: number; drawer_name?: string | null }>, utcOffsetMs: number): string | null {
  // ⚠️ 05 v1.0.48 QB-11 (R2-28): the drawer by name when the hub gives it ("Shift since 2:34 PM · Counter 1 drawer")
  if (r.ok && r.data.drawer_name) return fill(t('billing.desk.ctx_shift'), { t: clockText(r.data.opened_at, utcOffsetMs), drawer: r.data.drawer_name });
  if (r.ok) return dt('shell.ctx.shift', { t: clockText(r.data.opened_at, utcOffsetMs) });
  if (r.error.kind === 'api' && r.error.code === 'SHIFT_NOT_FOUND') return dt('shell.ctx.no_shift');
  return prev;
}

/** ⚠️ 05 v1.0.76 QA17-8 (MINOR, lead ruling): the counter header names the day and its day report before the shift line
 *  ("Day 9 Dec · DR-0002 · Shift since 12:51 PM · Counter 1 drawer"); the hub's open-bills `day` (null: no day open) */
export function deskSubOf(day: { business_date: string; dr: string } | null, shift: string | null): string | null {
  const d = day === null ? null : fill(t('billing.desk.ctx_day'), { d: dayLabel(day.business_date), dr: day.dr });
  return d === null ? shift : shift === null ? d : `${d} · ${shift}`;
}
