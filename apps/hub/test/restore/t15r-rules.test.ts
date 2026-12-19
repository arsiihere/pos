import { describe, expect, it } from 'vitest';
import { backupDays, backupMinutes, confirmClock, confirmPlan, jumpFor } from '../../src/restore/confirm-rules';

// 10 v0.20 A24e (HA16-1, HA17-6), T15r: the jump by the backup's age, the clock-safe "now", the confirmations.
const DAY = 86_400_000;
const MIN = 60_000;
const T = Date.UTC(2026, 11, 19, 12, 0, 0);
const none = { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: false, confirm_large: false };

describe('[10 A24e HA16-1] jump = max(10 000, 5 000 × days), days rounded up', () => {
  it('0–2 days → 10 000; 4 days → 20 000; 6 days → 30 000; 6 days + 1 min → 7 days → 35 000', () => {
    expect(jumpFor(backupDays(T, T))).toBe(10_000);
    expect(jumpFor(backupDays(T - 2 * DAY, T))).toBe(10_000);
    expect(jumpFor(backupDays(T - 4 * DAY, T))).toBe(20_000);
    expect(jumpFor(backupDays(T - 6 * DAY, T))).toBe(30_000);
    expect(backupDays(T - 6 * DAY - MIN, T)).toBe(7);
    expect(jumpFor(7)).toBe(35_000);
    expect(backupDays(T + DAY, T)).toBe(0); // a backup "after" now never makes the jump smaller than 10 000
  });
});

describe('[10 A24e HA17-6] the Confirm\'s time = the latest of hub, OS and the last cloud Date; trusted only with a fresh clock-ok', () => {
  it('latest wins; clock-ok within 10 min of the OS clock → trusted', () => {
    expect(confirmClock({ hub_now: T, os_now: T - DAY, clock_ok_at: null })).toEqual({ at: T, clock_trusted: false });
    expect(confirmClock({ hub_now: T - DAY, os_now: T, clock_ok_at: T - 5 * MIN })).toEqual({ at: T, clock_trusted: true });
    expect(confirmClock({ hub_now: T - DAY, os_now: T, clock_ok_at: T - 11 * MIN })).toEqual({ at: T, clock_trusted: false });
    // the OS clock set back to 2020 after a cloud Date: the cloud time is the latest, and not fresh
    const y2020 = Date.UTC(2020, 0, 1);
    expect(confirmClock({ hub_now: T - 3 * DAY, os_now: y2020, clock_ok_at: T - 2 * DAY })).toEqual({ at: T - 2 * DAY, clock_trusted: false });
  });
});

describe('[10 A24e] confirmPlan: floors per series = max(known, paper) + jump − 1; the confirmations', () => {
  const base = { known: { sale: 130, credit: 7 }, backup_at: T - DAY, at: T, clock_trusted: true };

  it('paper numbers → floors + jump over the largest; next = floor + 1', () => {
    const r = confirmPlan({ ...base, input: { ...none, none_found_confirmed: false, highest_sale_on_paper: 250, highest_credit_on_paper: 3 } });
    expect(r).toEqual({ ok: true, days: 1, jump: 10_000, old_backup: false, floors: { sale: 250 + 9_999, credit: 7 + 9_999 } });
  });

  it('"none found" → floors from the known values alone', () => {
    expect(confirmPlan({ ...base, input: none })).toMatchObject({ ok: true, floors: { sale: 130 + 9_999, credit: 7 + 9_999 } });
  });

  it('null only with none_found_confirmed (per series)', () => {
    expect(confirmPlan({ ...base, input: { ...none, none_found_confirmed: false } })).toMatchObject({ ok: false, needed: 'none_found_confirmed' });
    expect(confirmPlan({ ...base, input: { ...none, none_found_confirmed: false, highest_sale_on_paper: 140 } })).toMatchObject({ ok: false, needed: 'none_found_confirmed' });
  });

  it('backup more than 3 days old + "none found" → old_backup_confirmed needed; with paper numbers it is not', () => {
    const old = { ...base, backup_at: T - 3 * DAY - MIN };
    expect(confirmPlan({ ...old, input: none })).toMatchObject({ ok: false, needed: 'old_backup_confirmed', days: 4 });
    expect(confirmPlan({ ...old, input: { ...none, old_backup_confirmed: true } })).toMatchObject({ ok: true, jump: 20_000 });
    expect(confirmPlan({ ...old, input: { ...none, none_found_confirmed: false, highest_sale_on_paper: 200, highest_credit_on_paper: 9 } })).toMatchObject({ ok: true });
    expect(confirmPlan({ ...base, backup_at: T - 3 * DAY, input: none })).toMatchObject({ ok: true }); // exactly 3 days: not "more than"
  });

  it('the clock not trusted + "none found" → the second confirmation too, whatever the age', () => {
    expect(confirmPlan({ ...base, clock_trusted: false, input: none })).toMatchObject({ ok: false, needed: 'old_backup_confirmed' });
    expect(confirmPlan({ ...base, clock_trusted: false, input: { ...none, old_backup_confirmed: true } })).toMatchObject({ ok: true });
  });

  it('a paper number more than the jump above every known value needs confirm_large; at the edge it does not', () => {
    const edge = { ...none, none_found_confirmed: false, highest_sale_on_paper: 130 + 10_000, highest_credit_on_paper: 1 };
    expect(confirmPlan({ ...base, input: edge })).toMatchObject({ ok: true });
    const big = { ...edge, highest_sale_on_paper: 130 + 10_001 };
    expect(confirmPlan({ ...base, input: big })).toMatchObject({ ok: false, needed: 'confirm_large' });
    expect(confirmPlan({ ...base, input: { ...big, confirm_large: true } })).toMatchObject({ ok: true, floors: { sale: 130 + 10_001 + 9_999 } });
    expect(confirmPlan({ ...base, input: { ...edge, highest_credit_on_paper: 7 + 10_001 } })).toMatchObject({ ok: false, needed: 'confirm_large' });
  });

  it('10 v0.21 §9: one missing confirmation per call, the first in the order none found → old backup → large', () => {
    const old = { ...base, backup_at: T - 3 * DAY - MIN };
    const all = { highest_sale_on_paper: null, highest_credit_on_paper: 7 + 20_001, none_found_confirmed: false, old_backup_confirmed: false, confirm_large: false };
    expect(confirmPlan({ ...old, input: all })).toMatchObject({ ok: false, needed: 'none_found_confirmed' });
    expect(confirmPlan({ ...old, input: { ...all, none_found_confirmed: true } })).toMatchObject({ ok: false, needed: 'old_backup_confirmed' });
    expect(confirmPlan({ ...old, input: { ...all, none_found_confirmed: true, old_backup_confirmed: true } })).toMatchObject({ ok: false, needed: 'confirm_large', jump: 20_000 });
    expect(confirmPlan({ ...old, input: { ...all, none_found_confirmed: true, old_backup_confirmed: true, confirm_large: true } })).toMatchObject({ ok: true });
  });
});

describe('[10 v0.22 BR-18] jump = max(10 000, 5 000 × days, 4 × minutes), minutes rounded up from backup_at to the Confirm', () => {
  it('minutes rounded up; 4 × minutes wins past 2 500 minutes; the day term below it', () => {
    expect(backupMinutes(T - MIN + 1, T)).toBe(1);
    expect(backupMinutes(T - 61 * MIN, T)).toBe(61);
    expect(backupMinutes(T + MIN, T)).toBe(0);
    expect(jumpFor(backupDays(T - 60 * MIN, T), backupMinutes(T - 60 * MIN, T))).toBe(10_000);
    expect(jumpFor(2, 2_501)).toBe(10_004);
    expect(jumpFor(backupDays(T - 6 * DAY, T), backupMinutes(T - 6 * DAY, T))).toBe(4 * 6 * 1_440); // 34 560 > 30 000
    expect(jumpFor(1, 1)).toBe(10_000);
  });

  it('confirmPlan reports the new jump (screen and 422 details)', () => {
    const at = T;
    const backup_at = T - 3 * DAY - 10 * MIN; // 4 days, 4 330 minutes → 17 320 < 20 000
    expect(confirmPlan({ known: { sale: 1, credit: 1 }, backup_at, at, clock_trusted: true, input: none })).toMatchObject({ ok: false, needed: 'old_backup_confirmed', jump: 20_000 });
    const older = T - 5 * DAY; // 7 200 minutes → 28 800 > 25 000
    expect(confirmPlan({ known: { sale: 1, credit: 1 }, backup_at: older, at, clock_trusted: true, input: { ...none, old_backup_confirmed: true } })).toMatchObject({ ok: true, jump: 28_800, floors: { sale: 28_800 } });
  });
});

describe('[10 v0.22 BR-18] the PC restore record: per series floor ≥ every recorded floor + jump − 1', () => {
  const base = { known: { sale: 3, credit: 0 }, backup_at: T - 60 * MIN, at: T, clock_trusted: true };

  it('a recorded floor above the known values lifts the floor by a whole jump', () => {
    expect(confirmPlan({ ...base, recorded: { sale: 10_002, credit: 9_999 }, record_damaged: false, input: none })).toMatchObject({
      ok: true,
      jump: 10_000,
      floors: { sale: 10_002 + 9_999, credit: 9_999 + 9_999 },
    });
  });

  it('recorded floors below the known values change nothing', () => {
    expect(confirmPlan({ ...base, known: { sale: 50_000, credit: 0 }, recorded: { sale: 10_002, credit: 0 }, record_damaged: false, input: none })).toMatchObject({
      floors: { sale: 50_000 + 9_999, credit: 9_999 },
    });
  });

  it('a damaged record → confirm_large needed (after the none-found and old-backup questions); with it the parsable floors still count', () => {
    const r = { ...base, recorded: { sale: 10_002, credit: 0 }, record_damaged: true };
    expect(confirmPlan({ ...r, input: { ...none, none_found_confirmed: false } })).toMatchObject({ ok: false, needed: 'none_found_confirmed' });
    expect(confirmPlan({ ...r, input: none })).toMatchObject({ ok: false, needed: 'confirm_large', jump: 10_000 });
    expect(confirmPlan({ ...r, input: { ...none, confirm_large: true } })).toMatchObject({ ok: true, floors: { sale: 10_002 + 9_999 } });
  });
});
