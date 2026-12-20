import { TRUST_WINDOW_MS } from '../lifecycle/clock-check.js';

// 10 v0.20 A24e (HA16-1, HA17-6): the Confirm's rules, pure.
// - Jump (U9 "at least +10 000") = max(10 000, 5 000 × days); days = whole days from `backup_at` to the Confirm,
//   rounded up (5 000 = 2.5 × README R6's 2 000 orders a day per branch). v0.22 BR-18 (R1-2, owner 2026-12-19; lead
//   2026-12-19: additive): + 4 × minutes, minutes = whole minutes from `backup_at` to the Confirm, rounded up — a later
//   restore of the same backup always starts above an earlier one while sales average under 4 a minute.
// - "The Confirm" = the latest of the hub clock, the OS clock and the last cloud `Date` (`run/clock-ok`). The clock is
//   trusted only with a fresh `clock-ok`: A31's trust window (a `Date` agreement within the last 10 min of the OS
//   clock). Not trusted → the screen asks whether today's date is right and "none found" needs the second confirmation.
// - Per series floor = max(DB max, stored floor, prior max, prior floor, paper) + jump − 1 (05's next = floor + 1).
//   v0.22 BR-18: also ≥ every floor of the PC restore record (`<home>/restores.json`, record.ts) + jump − 1; those floors
//   are known values for `confirm_large` too; a damaged record needs `confirm_large` (in its place in the order).
// - `null` paper numbers only with `none_found_confirmed`; "none found" with a backup more than 3 days old (or an
//   untrusted clock) also needs `old_backup_confirmed`; a paper number more than the jump above every known value needs
//   `confirm_large`. 10 v0.21 §9 (owner 2026-12-18): a missing one → 422 RESTORE_CONFIRMATION_REQUIRED `{ needed, … }`, one
//   per call: the first missing in that order.
// - v0.23 BR-40 (R2-10): a `confirm_large` caused only by a damaged record carries `record_damaged: true` (422 details).
// - v0.23 BR-34 (R2-1, R2-13, owner 2026-12-19): with no fresh `clock-ok` the jump adds 50 000 (≈ 8.7 days at 4 a minute):
//   an OS clock behind and offline can no longer make the minute term ≈ 0. "The Confirm" is also the latest of the
//   newest `at` in restores.json and the newest event time of the restored DB (the trust still comes from clock-ok alone).

export const DAY_MS = 86_400_000;
export const JUMP_MIN = 10_000;
export const JUMP_PER_DAY = 5_000;
export const MINUTE_MS = 60_000;
/** v0.22 BR-18 */
export const JUMP_PER_MINUTE = 4;
/** v0.23 BR-34: added when the Confirm has no fresh `clock-ok` */
export const JUMP_UNTRUSTED = 50_000;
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

/** v0.22 BR-18: whole minutes from `backup_at` to the Confirm, rounded up */
export function backupMinutes(backupAt: number, at: number): number {
  return Math.max(0, Math.ceil((at - backupAt) / MINUTE_MS));
}

export function jumpFor(days: number, minutes = 0): number {
  return Math.max(JUMP_MIN, JUMP_PER_DAY * days) + JUMP_PER_MINUTE * minutes;
}

/** the jump of a Confirm at `at` for a backup of `backupAt` (A24e + BR-18; + 50 000 when the clock is not trusted, BR-34) */
export function jumpAt(backupAt: number, at: number, clockTrusted = true): { days: number; jump: number } {
  const days = backupDays(backupAt, at);
  return { days, jump: jumpFor(days, backupMinutes(backupAt, at)) + (clockTrusted ? 0 : JUMP_UNTRUSTED) };
}

export function confirmClock(o: {
  hub_now: number;
  os_now: number;
  clock_ok_at: number | null;
  /** BR-34: the newest `at` of the PC restore record (null = none) */
  record_at?: number | null;
  /** BR-34: the newest event time of the restored DB (null = none) */
  newest_event_at?: number | null;
}): { at: number; clock_trusted: boolean } {
  const ok = o.clock_ok_at;
  const at = Math.max(o.hub_now, o.os_now, ...[ok, o.record_at, o.newest_event_at].filter((t): t is number => typeof t === 'number' && Number.isFinite(t)));
  const clock_trusted = ok !== null && ok <= o.os_now && o.os_now - ok <= TRUST_WINDOW_MS;
  return { at, clock_trusted };
}

export type ConfirmPlan =
  | { ok: true; days: number; jump: number; old_backup: boolean; floors: PerSeries }
  | { ok: false; days: number; jump: number; old_backup: boolean; needed: Needed; record_damaged?: true };

export type Needed = 'none_found_confirmed' | 'old_backup_confirmed' | 'confirm_large';

export function confirmPlan(o: {
  input: ConfirmInput;
  known: PerSeries;
  backup_at: number;
  at: number;
  clock_trusted: boolean;
  /** BR-18: the highest floors of the PC restore record (null = none) */
  recorded?: PerSeries | null;
  /** BR-18: the record could not be read whole */
  record_damaged?: boolean;
}): ConfirmPlan {
  const { days, jump } = jumpAt(o.backup_at, o.at, o.clock_trusted);
  const rec = o.recorded ?? null;
  const known: PerSeries = rec === null ? o.known : { sale: Math.max(o.known.sale, rec.sale), credit: Math.max(o.known.credit, rec.credit) };
  const old_backup = o.at - o.backup_at > OLD_BACKUP_MS;
  const paper: Record<Series, number | null> = { sale: o.input.highest_sale_on_paper, credit: o.input.highest_credit_on_paper };
  const refuse = (needed: Needed, extra: { record_damaged?: true } = {}): ConfirmPlan => ({ ok: false, days, jump, old_backup, needed, ...extra });
  const noneFound = paper.sale === null || paper.credit === null;
  if (noneFound && !o.input.none_found_confirmed) return refuse('none_found_confirmed');
  if (noneFound && (old_backup || !o.clock_trusted) && !o.input.old_backup_confirmed) return refuse('old_backup_confirmed');
  for (const s of ['sale', 'credit'] as const) {
    const p = paper[s];
    if (p !== null && p > known[s] + jump && !o.input.confirm_large) return refuse('confirm_large');
  }
  // v0.23 BR-40: this confirm_large comes only from the damaged record (no paper number is the cause): the screen says so
  if (o.record_damaged === true && !o.input.confirm_large) return refuse('confirm_large', { record_damaged: true });
  const floor = (s: Series): number => Math.max(known[s], paper[s] ?? 0) + jump - 1;
  return { ok: true, days, jump, old_backup, floors: { sale: floor('sale'), credit: floor('credit') } };
}
