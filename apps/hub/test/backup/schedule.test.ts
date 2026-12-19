import { describe, expect, it } from 'vitest';
import {
  backupAgeCheck,
  catchUpDue,
  pairStem,
  pairTimeOf,
  prunePlan,
  type DestinationFacts,
} from '../../src/backup/schedule';
import { lastClosingAt } from '../../src/lifecycle/opening-hours';

// 10 v0.20 §3.6: the pure parts of the nightly backup — names (A19), catch-up (A22a), pruning (A20b), age (A22b).
// The vitest root sets TZ = Asia/Karachi (no DST): local time below is +05:00.
const H = 3_600_000;
const at = (iso: string): number => new Date(iso).getTime(); // local time (no zone in the string)
const none: DestinationFacts = { pairAt: null, file: null, completedAt: null, failedAt: null, failReason: null };
const done = (pairAt: number): DestinationFacts => ({ pairAt, file: pairStem('b-1', pairAt) + '.sqlite.enc', completedAt: pairAt, failedAt: null, failReason: null });

describe('[10 A19] pair names carry the hub local time', () => {
  it('pos-<branch_id>-<YYYYMMDD>-<HHmm>; parsed back to the same minute; branch ids with dashes', () => {
    const t = at('2026-12-18T23:07:41');
    expect(pairStem('branch-1', t)).toBe('pos-branch-1-20261218-2307');
    expect(pairTimeOf('pos-branch-1-20261218-2307.sqlite.enc')).toBe(at('2026-12-18T23:07:00'));
    expect(pairTimeOf('pos-branch-1-20261218-2307.config.enc')).toBe(at('2026-12-18T23:07:00'));
    for (const bad of ['pos-branch-1-20261218-2307.sqlite.enc.new', 'pre-migrate-1-2.sqlite.enc', 'pos-x-2026121-2307.sqlite.enc', 'pos-x-20261318-2307.sqlite.enc']) {
      expect(pairTimeOf(bad), bad).toBeNull();
    }
  });
});

describe('[10 A22a] catch-up per destination', () => {
  const now = at('2026-12-18T12:00:00');
  it('no BackupCompleted at all = overdue (older than any limit): at once, also at boot and while working', () => {
    expect(catchUpDue(now, none, { atBoot: true, quietOk: false })).toBe(true);
    expect(catchUpDue(now, none, { atBoot: false, quietOk: false })).toBe(true);
  });

  it('≤ 20 h never; > 20 h at boot (also with the day open) or at quiet.ok; > 48 h at once', () => {
    expect(catchUpDue(now, done(now - 20 * H), { atBoot: true, quietOk: true })).toBe(false);
    expect(catchUpDue(now, done(now - 20 * H - 60_000), { atBoot: false, quietOk: false })).toBe(false);
    expect(catchUpDue(now, done(now - 20 * H - 60_000), { atBoot: false, quietOk: true })).toBe(true);
    expect(catchUpDue(now, done(now - 20 * H - 60_000), { atBoot: true, quietOk: false })).toBe(true);
    expect(catchUpDue(now, done(now - 48 * H), { atBoot: false, quietOk: false })).toBe(false);
    expect(catchUpDue(now, done(now - 48 * H - 60_000), { atBoot: false, quietOk: false })).toBe(true);
  });

  it('a destination is tried again at most every 6 h after a BackupFailed (since its last good one)', () => {
    const failed = { ...done(now - 50 * H), failedAt: now - 6 * H + 60_000, failReason: 'not_found' };
    expect(catchUpDue(now, failed, { atBoot: true, quietOk: true })).toBe(false);
    expect(catchUpDue(now, { ...failed, failedAt: now - 6 * H }, { atBoot: false, quietOk: false })).toBe(true);
    const neverFailedRecently = { ...none, failedAt: now - H, failReason: 'disk_full' };
    expect(catchUpDue(now, neverFailedRecently, { atBoot: true, quietOk: true })).toBe(false);
    // a failure older than the last good backup does not count
    const old = { ...done(now - 21 * H), failedAt: now - 22 * H, failReason: 'x' };
    expect(catchUpDue(now, old, { atBoot: true, quietOk: false })).toBe(true);
  });
});

describe('[10 v0.21 BR-1] at boot: a pair since the last closing', () => {
  it('lastClosingAt: the newest `closes`:00 at or before now; after midnight; none when open 24 h', () => {
    expect(lastClosingAt({ opens: 12, closes: 23 }, at('2026-12-18T11:45:00'))).toBe(at('2026-12-17T23:00:00'));
    expect(lastClosingAt({ opens: 12, closes: 23 }, at('2026-12-18T23:00:00'))).toBe(at('2026-12-18T23:00:00'));
    expect(lastClosingAt({ opens: 12, closes: 3 }, at('2026-12-18T11:45:00'))).toBe(at('2026-12-18T03:00:00'));
    expect(lastClosingAt({ opens: 12, closes: 3 }, at('2026-12-18T02:00:00'))).toBe(at('2026-12-17T03:00:00'));
    expect(lastClosingAt({ opens: 9, closes: 9 }, at('2026-12-18T11:45:00'))).toBeNull();
  });
  it('a pair younger than 20 h but before the last closing → at once at boot only; the 6 h wait after a failure still holds', () => {
    const now = at('2026-12-18T11:45:00');
    const lastClosing = at('2026-12-17T23:00:00');
    const midDay = done(at('2026-12-17T18:00:00'));
    expect(catchUpDue(now, midDay, { atBoot: true, quietOk: false, lastClosing })).toBe(true);
    expect(catchUpDue(now, midDay, { atBoot: false, quietOk: true, lastClosing })).toBe(false);
    expect(catchUpDue(now, midDay, { atBoot: true, quietOk: false, lastClosing: null })).toBe(false);
    expect(catchUpDue(now, done(at('2026-12-17T23:05:00')), { atBoot: true, quietOk: false, lastClosing })).toBe(false);
    expect(catchUpDue(now, { ...midDay, failedAt: now - H, failReason: 'disk_full' }, { atBoot: true, quietOk: false, lastClosing })).toBe(false);
  });
});

describe('[10 A22b] backup_age per destination: age from the pair\'s own time', () => {
  const now = at('2026-12-18T12:00:00');
  it('green ≤ 26 h, amber > 26 h, red > 48 h, red when never; detail = its time and the last BackupFailed.reason since', () => {
    expect(backupAgeCheck('local', now, done(now - 26 * H))).toEqual({ id: 'backup_age_local', level: 'green', detail: 'local: 2026-12-17 10:00' });
    expect(backupAgeCheck('usb', now, done(now - 26 * H - 60_000)).level).toBe('amber');
    expect(backupAgeCheck('usb', now, done(now - 48 * H)).level).toBe('amber');
    expect(backupAgeCheck('usb', now, { ...done(now - 48 * H - 60_000), failedAt: now - H, failReason: 'read_only' })).toEqual({
      id: 'backup_age_usb',
      level: 'red',
      detail: 'usb: 2026-12-16 11:59; failed: read_only',
    });
    expect(backupAgeCheck('usb', now, none)).toEqual({ id: 'backup_age_usb', level: 'red', detail: 'usb: never' });
    expect(backupAgeCheck('local', now, { ...none, failedAt: now, failReason: 'disk_full' })).toEqual({ id: 'backup_age_local', level: 'red', detail: 'local: never; failed: disk_full' });
    // the pair time, not the copy time: a stick filled today with a 30 h old pair is amber
    expect(backupAgeCheck('usb', now, { ...done(now - 30 * H), completedAt: now }).level).toBe('amber');
  });
});

describe('[10 A20b] pruning per destination', () => {
  const pair = (stem: string): string[] => [`${stem}.sqlite.enc`, `${stem}.config.enc`];
  const stem = (iso: string): string => pairStem('b-1', at(iso));

  it('keeps the newest pair of each of the last 7 business days with a BackupCompleted; every pair of today', () => {
    const files: string[] = [];
    const completed: Array<{ file: string; business_day: string | null }> = [];
    for (let d = 1; d <= 9; d += 1) {
      const day = `2026-12-0${d}`;
      for (const time of ['23:10', '23:40']) {
        const s = stem(`${day}T${time}:00`);
        files.push(...pair(s));
        completed.push({ file: `${s}.sqlite.enc`, business_day: `D${d}` });
      }
    }
    // today (the 10th), a day still open: per calendar day, every pair of today kept
    for (const time of ['01:00', '09:00']) {
      const s = stem(`2026-12-10T${time}:00`);
      files.push(...pair(s));
      completed.push({ file: `${s}.sqlite.enc`, business_day: null });
    }
    const deleted = prunePlan({ files, completed, now: at('2026-12-10T10:00:00') });
    const kept = files.filter((f) => !deleted.includes(f) && f.endsWith('.sqlite.enc')).sort();
    // today + 6 newest closed days (D4…D9), newest pair of each
    expect(kept).toEqual(
      [...['04', '05', '06', '07', '08', '09'].map((d) => `pos-b-1-202612${d}-2340.sqlite.enc`), 'pos-b-1-20261210-0100.sqlite.enc', 'pos-b-1-20261210-0900.sqlite.enc'].sort(),
    );
    // both files of a pair go together
    expect(deleted).toContain('pos-b-1-20261209-2310.config.enc');
    expect(deleted).toContain('pos-b-1-20261209-2310.sqlite.enc');
  });

  it('a business day still open counts per calendar day: 10 open days → 7 pairs kept, the oldest 6 days old', () => {
    const files: string[] = [];
    const completed: Array<{ file: string; business_day: string | null }> = [];
    for (let d = 1; d <= 10; d += 1) {
      const s = stem(`2026-12-${String(d).padStart(2, '0')}T11:45:00`);
      files.push(...pair(s));
      completed.push({ file: `${s}.sqlite.enc`, business_day: null });
    }
    const deleted = prunePlan({ files, completed, now: at('2026-12-10T12:00:00') });
    const kept = files.filter((f) => !deleted.includes(f) && f.endsWith('.sqlite.enc')).sort();
    expect(kept).toHaveLength(7);
    expect(kept[0]).toBe('pos-b-1-20261204-1145.sqlite.enc');
  });

  it('never deletes a file with no matching event unless more than 30 files are there, then oldest first', () => {
    const unknown: string[] = [];
    for (let d = 1; d <= 20; d += 1) unknown.push(...pair(stem(`2026-11-${String(d).padStart(2, '0')}T23:00:00`)));
    expect(prunePlan({ files: unknown.slice(0, 30), completed: [], now: at('2026-12-10T12:00:00') })).toEqual([]);
    const deleted = prunePlan({ files: [...unknown, 'notes.txt', 'pos-b-1-20261101-2300.sqlite.enc.new'], completed: [], now: at('2026-12-10T12:00:00') });
    expect(deleted.sort()).toEqual([...pair(stem('2026-11-01T23:00:00')), ...pair(stem('2026-11-02T23:00:00')), ...pair(stem('2026-11-03T23:00:00')), ...pair(stem('2026-11-04T23:00:00')), ...pair(stem('2026-11-05T23:00:00'))].sort());
  });
});
