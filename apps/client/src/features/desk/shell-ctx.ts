import type { HubResult } from '../../api/hub-admin';
import { clockText } from './format';
import { dt } from './i18n';

// 02b v1.0.37 SH-3 (build-shots A-13): the shift line the desk routes put in the shell's context slot. "No shift open"
// only when the hub says so (404 SHIFT_NOT_FOUND); a read that fails (offline, an error) keeps the last known line —
// null while none is known (the slot then shows no sub-line rather than a guess).

export function shiftSubOf(prev: string | null, r: HubResult<{ opened_at: number }>, utcOffsetMs: number): string | null {
  if (r.ok) return dt('shell.ctx.shift', { t: clockText(r.data.opened_at, utcOffsetMs) });
  if (r.error.kind === 'api' && r.error.code === 'SHIFT_NOT_FOUND') return dt('shell.ctx.no_shift');
  return prev;
}
