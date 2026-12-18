import { TRUST_WINDOW_MS } from '../lifecycle/clock-check.js';

// 10 v0.20 A24e (HA16-1, HA17-6): the Confirm's rules, pure.
// - Jump (U9 "at least +10 000") = max(10 000, 5 000 × days); days = whole days from `backup_at` to the Confirm,
//   rounded up (5 000 = 2.5 × README R6's 2 000 orders a day per branch).
// - "The Confirm" = the latest of the hub clock, the OS clock and the last cloud `Date` (`run/clock-ok`). The clock is
//   trusted only with a fresh `clock-ok`: A31's trust window (a `Date` agreement within the last 10 min of the OS
//   clock). Not trusted → the screen asks whether today's date is right and "none found" needs the second confirmation.
// - Per series floor = max(DB max, stored floor, prior max, prior floor, paper) + jump − 1 (05's next = floor + 1).
// - `null` paper numbers only with `none_found_confirmed`; "none found" with a backup more than 3 days old (or an
//   untrusted clock) also needs `old_backup_confirmed`; a paper number more than the jump above every known value needs
//   `confirm_large`.

export const DAY_MS = 86_400_000;
export const JUMP_MIN = 10_000;
export const JUMP_PER_DAY = 5_000;
/** "more than 3 days old" */
export const OLD_BACKUP_MS = 3 * DAY_MS;

export type Series = 'sale' | 'credit';
export type PerSeries = Record<Series, number>;

export interface ConfirmInput {
  highest_sale_on_paper: number | null;
  highest_credit_on_paper: number | null;
  none_found_confirmed: boolean;
  old_backup_confirmed: boolean;
  confirm_large: boolean;
}

export function backupDays(backupAt: number, at: number): number {
  return Math.max(0, Math.ceil((at - backupAt) / DAY_MS));
}

export function jumpFor(days: number): number {
  return Math.max(JUMP_MIN, JUMP_PER_DAY * days);
}

export function confirmClock(o: { hub_now: number; os_now: number; clock_ok_at: number | null }): { at: number; clock_trusted: boolean } {
  const ok = o.clock_ok_at;
  const at = Math.max(o.hub_now, o.os_now, ok ?? Number.NEGATIVE_INFINITY);
  const clock_trusted = ok !== null && ok <= o.os_now && o.os_now - ok <= TRUST_WINDOW_MS;
  return { at, clock_trusted };
}

export type ConfirmPlan =
  | { ok: true; days: number; jump: number; old_backup: boolean; floors: PerSeries }
  | { ok: false; days: number; jump: number; old_backup: boolean; field: 'none_found_confirmed' | 'old_backup_confirmed' | 'confirm_large'; message: string };

export function confirmPlan(o: { input: ConfirmInput; known: PerSeries; backup_at: number; at: number; clock_trusted: boolean }): ConfirmPlan {
  const days = backupDays(o.backup_at, o.at);
  const jump = jumpFor(days);
  const old_backup = o.at - o.backup_at > OLD_BACKUP_MS;
  const paper: Record<Series, number | null> = { sale: o.input.highest_sale_on_paper, credit: o.input.highest_credit_on_paper };
  const refuse = (field: 'none_found_confirmed' | 'old_backup_confirmed' | 'confirm_large', message: string): ConfirmPlan => ({ ok: false, days, jump, old_backup, field, message });
  const noneFound = paper.sale === null || paper.credit === null;
  if (noneFound && !o.input.none_found_confirmed) return refuse('none_found_confirmed', 'a number left empty needs "none found" confirmed');
  if (noneFound && (old_backup || !o.clock_trusted) && !o.input.old_backup_confirmed) {
    return refuse('old_backup_confirmed', old_backup ? `the backup is ${days} days old: confirm "none found" again` : "today's date is not checked: confirm \"none found\" again");
  }
  for (const s of ['sale', 'credit'] as const) {
    const p = paper[s];
    if (p !== null && p > o.known[s] + jump && !o.input.confirm_large) return refuse('confirm_large', `the ${s} number is more than ${jump} above every known number`);
  }
  const floor = (s: Series): number => Math.max(o.known[s], paper[s] ?? 0) + jump - 1;
  return { ok: true, days, jump, old_backup, floors: { sale: floor('sale'), credit: floor('credit') } };
}
