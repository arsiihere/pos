import { describe, expect, it } from 'vitest';
import { emptyLedger, foldBackupEvent, type BackupLedger, type RunPlan, type RunResult } from '../../src/backup/nightly';
import { createBackupScheduler } from '../../src/backup/service';
import { backupAgeCheck, pairStem } from '../../src/backup/schedule';

// 10 v0.20 A19, A22a, row B-2: when the backup runs, and what GET /backup/status says. A fake runner folds the events
// it would write into the ledger; the clock is injected (no timers).
const H = 3_600_000;
const at = (iso: string): number => new Date(iso).getTime();

function rig(o: { now: number; quiet?: boolean; usb?: boolean; local?: 'ok' | string; openingHours?: { opens: number; closes: number } }) {
  const ledger: BackupLedger = emptyLedger();
  const state = { now: o.now, quiet: o.quiet ?? false, usb: o.usb ?? true, local: o.local ?? 'ok', probes: 0 };
  const plans: RunPlan[] = [];
  let n = 0;
  const fold = (event_type: string, payload: unknown): void => foldBackupEvent(ledger, { event_id: `E${(n += 1)}`, event_type, payload, recorded_at: state.now });
  const s = createBackupScheduler({
    ledger: () => ledger,
    now: () => state.now,
    maintenanceHour: () => 4,
    openingHours: () => o.openingHours,
    quietOk: () => state.quiet,
    probeUsb: async () => {
      state.probes += 1;
      return state.usb;
    },
    run: async (plan): Promise<RunResult> => {
      plans.push(plan);
      const file = `${pairStem('b', state.now)}.sqlite.enc`;
      const r: RunResult = { local: null, usb: null };
      if (plan.local) {
        if (state.local === 'ok') {
          fold('BackupCompleted', { destination: 'local', file, max_seq: 1, bytes: 1 });
          r.local = { ok: true, file };
        } else {
          fold('BackupFailed', { destination: 'local', reason: state.local });
          r.local = { ok: false, reason: state.local };
        }
      }
      if (plan.usb) {
        if (state.usb) {
          fold('BackupCompleted', { destination: 'usb', file: ledger.facts.local.file ?? file, max_seq: 1, bytes: 1 });
          r.usb = { ok: true, file };
        } else {
          fold('BackupFailed', { destination: 'usb', reason: 'not_found' });
          r.usb = { ok: false, reason: 'not_found' };
        }
      }
      return r;
    },
  });
  return { s, state, plans, ledger, fold };
}

describe('[10 A19, A22a] the scheduler', () => {
  it('right after the day close: both destinations, at once, whatever the ages; status running until it ends', async () => {
    const r = rig({ now: at('2026-12-18T23:10:00') });
    r.fold('BackupCompleted', { destination: 'local', file: `${pairStem('b', r.state.now - H)}.sqlite.enc`, max_seq: 1, bytes: 1 });
    const closing = r.s.dayClosed();
    expect(r.s.status().state).toBe('running'); // set before the run starts (row B-2 reads it right after the close)
    await closing;
    expect(r.plans).toEqual([{ local: true, usb: true }]);
    expect(r.s.status()).toEqual({ state: 'done', reason: null, local_at: at('2026-12-18T23:10:00'), usb_at: at('2026-12-18T23:10:00') });
  });

  it('row B-2: done / local_only with the USB reason / failed with the local reason', async () => {
    const usbMissing = rig({ now: at('2026-12-18T23:10:00'), usb: false });
    await usbMissing.s.dayClosed();
    expect(usbMissing.s.status()).toEqual({ state: 'local_only', reason: 'not_found', local_at: at('2026-12-18T23:10:00'), usb_at: null });
    const diskFull = rig({ now: at('2026-12-18T23:10:00'), local: 'disk_full' });
    await diskFull.s.dayClosed();
    expect(diskFull.s.status()).toMatchObject({ state: 'failed', reason: 'disk_full', local_at: null });
    // v0.23 BR-39 (R2-12): a brand-new hub (no pair, no closing, no failure) is due, not failed
    expect(rig({ now: 1 }).s.status()).toEqual({ state: 'due', reason: null, local_at: null, usb_at: null });
  });

  it('at maintenance_hour when the PC is on: once that hour', async () => {
    const r = rig({ now: at('2026-12-18T03:50:00') });
    r.fold('BackupCompleted', { destination: 'local', file: `${pairStem('b', r.state.now - H)}.sqlite.enc`, max_seq: 1, bytes: 1 });
    r.fold('BackupCompleted', { destination: 'usb', file: `${pairStem('b', r.state.now - H)}.sqlite.enc`, max_seq: 1, bytes: 1 });
    await r.s.tick();
    expect(r.plans).toEqual([]);
    for (const m of [0, 10, 20, 50]) {
      r.state.now = at(`2026-12-18T04:${String(m).padStart(2, '0')}:00`);
      await r.s.tick();
    }
    expect(r.plans).toEqual([{ local: true, usb: true }]);
  });

  it('catch-up: > 20 h waits for quiet.ok; at boot at once with the day open; > 48 h at once while working', async () => {
    const r = rig({ now: at('2026-12-18T12:00:00') });
    const pair = `${pairStem('b', r.state.now - 21 * H)}.sqlite.enc`;
    r.fold('BackupCompleted', { destination: 'local', file: pair, max_seq: 1, bytes: 1 });
    r.fold('BackupCompleted', { destination: 'usb', file: pair, max_seq: 1, bytes: 1 });
    await r.s.tick();
    expect(r.plans).toEqual([]);
    await r.s.tick({ atBoot: true });
    expect(r.plans).toEqual([{ local: true, usb: true }]);
    const old = rig({ now: at('2026-12-18T12:00:00') });
    old.fold('BackupCompleted', { destination: 'local', file: `${pairStem('b', old.state.now - 49 * H)}.sqlite.enc`, max_seq: 1, bytes: 1 });
    old.fold('BackupCompleted', { destination: 'usb', file: `${pairStem('b', old.state.now - 3 * H)}.sqlite.enc`, max_seq: 1, bytes: 1 });
    await old.s.tick();
    expect(old.plans).toEqual([{ local: true, usb: false }]);
  });

  it('a failed USB is retried every 6 h; a stick that appears is probed at most once an hour and copied at once', async () => {
    const r = rig({ now: at('2026-12-18T23:10:00'), usb: false });
    await r.s.dayClosed();
    r.state.now += 21 * H; // next evening; USB overdue, local fresh-ish (21 h → quiet only)
    r.state.quiet = false;
    const before = r.plans.length;
    const startProbes = r.state.probes;
    for (let i = 0; i < 6; i += 1) {
      await r.s.tick();
      r.state.now += 10 * 60_000;
    }
    // the 6 h retry is due (last failure 21 h ago): one USB attempt, then quiet for 6 h
    expect(r.plans.slice(before)).toEqual([{ local: false, usb: true }]);
    const failedAt = r.ledger.facts.usb.failedAt!;
    // within the 6 h: probes at most once an hour, no run while the stick is away
    const probesBefore = r.state.probes;
    while (r.state.now < failedAt + 5 * H) {
      await r.s.tick();
      r.state.now += 10 * 60_000;
    }
    expect(r.state.probes - probesBefore).toBeLessThanOrEqual(5);
    expect(r.plans.length).toBe(before + 1);
    expect(startProbes).toBeLessThanOrEqual(r.state.probes);
    r.state.usb = true;
    r.state.now += H;
    await r.s.tick();
    expect(r.plans.at(-1)).toEqual({ local: false, usb: true });
    expect(r.ledger.facts.usb.pairAt).not.toBeNull();
  });

  it('one run at a time: a tick while a run is going does nothing; a day close queues behind it', async () => {
    const r = rig({ now: at('2026-12-18T12:00:00') });
    const first = r.s.tick({ atBoot: true });
    await r.s.tick({ atBoot: true });
    const second = r.s.dayClosed();
    await Promise.all([first, second]);
    expect(r.plans).toEqual([
      { local: true, usb: true },
      { local: true, usb: true },
    ]);
  });

  it('T13 scenario A: local disk full and the stick read-only for 3 nights → backup_age amber then red with the reason; the heartbeat keeps the last good time', async () => {
    const r = rig({ now: at('2026-12-15T23:10:00') });
    await r.s.dayClosed(); // night 0: good
    const good = r.ledger.facts.local.pairAt;
    r.state.local = 'disk_full';
    r.state.usb = false;
    const levels: string[] = [];
    for (const night of ['2026-12-16', '2026-12-17', '2026-12-18']) {
      r.state.now = at(`${night}T11:45:00`);
      levels.push(backupAgeCheck('local', r.state.now, r.ledger.facts.local).level);
      r.state.now = at(`${night}T23:10:00`);
      await r.s.dayClosed();
    }
    r.state.now = at('2026-12-19T11:45:00');
    expect(levels).toEqual(['green', 'amber', 'red']);
    expect(backupAgeCheck('local', r.state.now, r.ledger.facts.local)).toEqual({ id: 'backup_age_local', level: 'red', detail: 'local: 2026-12-15 23:10; failed: disk_full' });
    expect(backupAgeCheck('usb', r.state.now, r.ledger.facts.usb)).toEqual({ id: 'backup_age_usb', level: 'red', detail: 'usb: 2026-12-15 23:10; failed: not_found' });
    expect(r.s.status()).toMatchObject({ state: 'failed', reason: 'disk_full', local_at: good });
  });
});

// 10 v0.22 §13.4 BR-23 (R1-7): "Backup done" means a local pair after the last closing — the closing by opening_hours,
// or the day close itself when that was later — and no run going; otherwise `due`. The review's three `done` cases.
describe('[10 v0.22 BR-23, R1-7] B-2 done only with a pair since the last closing', () => {
  const OH = { opens: 12, closes: 3 };
  const pair = (r: ReturnType<typeof rig>, ms: number, destination: 'local' | 'usb' = 'local') =>
    r.fold('BackupCompleted', { destination, file: `${pairStem('b', ms)}.sqlite.enc`, max_seq: 1, bytes: 1 });

  it('a 47 h old pair (both destinations) → due "not made since closing", never done', async () => {
    const r = rig({ now: at('2026-12-18T21:00:00'), openingHours: OH });
    pair(r, r.state.now - 47 * H);
    pair(r, r.state.now - 47 * H, 'usb');
    expect(r.s.status()).toEqual({ state: 'due', reason: null, local_at: r.state.now - 47 * H, usb_at: r.state.now - 47 * H });
  });

  it('the day closed at 02:16 and the closing backup was killed by a restart → 02:17 due; the boot catch-up runs at once', async () => {
    const r = rig({ now: at('2026-12-18T02:16:30'), openingHours: OH });
    pair(r, at('2026-12-17T11:00:00'));
    pair(r, at('2026-12-17T11:00:00'), 'usb');
    r.fold('BusinessDayOpened', {});
    r.fold('BusinessDayClosed', {}); // its run never ended: no BackupCompleted after it
    r.state.now = at('2026-12-18T02:17:00');
    expect(r.s.status().state).toBe('due');
    await r.s.tick({ atBoot: true });
    expect(r.plans).toEqual([{ local: true, usb: true }]);
    expect(r.s.status().state).toBe('done');
  });

  it('in service at 21:00: a day closed at 20:30 whose backup never came (11:00 pair) → due; the pair after the close → done', async () => {
    const r = rig({ now: at('2026-12-18T20:30:00'), openingHours: OH });
    pair(r, at('2026-12-18T11:00:00'));
    pair(r, at('2026-12-18T11:00:00'), 'usb');
    r.fold('BusinessDayOpened', {});
    r.fold('BusinessDayClosed', {});
    r.state.now = at('2026-12-18T21:00:00');
    expect(r.s.status().state).toBe('due');
    await r.s.dayClosed();
    expect(r.s.status()).toMatchObject({ state: 'done', local_at: at('2026-12-18T21:00:00') });
  });

  it('a pair made after the 03:00 closing (the 11:00 boot backup) is the backup since closing: done at 21:00; at 03:30 the next day due', () => {
    const r = rig({ now: at('2026-12-18T21:00:00'), openingHours: OH });
    pair(r, at('2026-12-18T11:00:00'));
    pair(r, at('2026-12-18T11:00:00'), 'usb');
    expect(r.s.status().state).toBe('done');
    r.state.now = at('2026-12-19T03:30:00');
    expect(r.s.status().state).toBe('due');
  });

  it('the review\'s first case: 21:00 in service (day open) with an 11:00 pair → due, never "you may switch off"; the close → running → done', async () => {
    const r = rig({ now: at('2026-12-18T11:00:00'), openingHours: OH, usb: true });
    pair(r, r.state.now);
    pair(r, r.state.now, 'usb');
    r.state.now = at('2026-12-18T12:05:00');
    r.fold('BusinessDayOpened', {});
    r.state.now = at('2026-12-18T21:00:00');
    expect(r.s.status()).toEqual({ state: 'due', reason: null, local_at: at('2026-12-18T11:00:00'), usb_at: at('2026-12-18T11:00:00') });
    // a USB failure does not turn an open day into local_only either
    r.fold('BackupFailed', { destination: 'usb', reason: 'not_found' });
    expect(r.s.status().state).toBe('due');
    // the day close: running at once, then done with tonight's pair
    r.state.now = at('2026-12-19T02:10:00');
    r.fold('BusinessDayClosed', {});
    const closing = r.s.dayClosed();
    expect(r.s.status().state).toBe('running');
    await closing;
    expect(r.s.status()).toMatchObject({ state: 'done', local_at: at('2026-12-19T02:10:00') });
  });

  it('no opening_hours: the closing is the newest day close, else 24 h ago; a USB failure after a fresh local pair is still local_only', async () => {
    const r = rig({ now: at('2026-12-18T21:00:00'), usb: false });
    pair(r, r.state.now - 25 * H);
    expect(r.s.status().state).toBe('due');
    await r.s.dayClosed();
    expect(r.s.status()).toMatchObject({ state: 'local_only', reason: 'not_found' });
  });

  it('the B-2 text for due is "Backup not made since closing"', async () => {
    const { EN } = await import('../../src/lib/strings');
    expect(EN['admin.backup.state_due']).toBe('Backup not made since closing');
  });
});

// 10 v0.23 §13.5 BR-39 (R2-6, R2-12): the closing backup counts. "The last closing" = the newest of the day close and the
// latest closing hour not later than now that is not already covered by a day close of its business day; a pair made
// after the day close is that closing's backup. The review's run X3, and the install-day banner.
describe('[10 v0.23 BR-39, R2-6, R2-12] the closing backup counts; a new hub is due', () => {
  const OH = { opens: 12, closes: 3 };
  const pair = (r: ReturnType<typeof rig>, ms: number, destination: 'local' | 'usb' = 'local') =>
    r.fold('BackupCompleted', { destination, file: `${pairStem('b', ms)}.sqlite.enc`, max_seq: 1, bytes: 1 });

  it('X3: day closed 02:16 (closes 03) with its pair → 02:20 done, 03:05 still done; boot at 11:00 backs up nothing', async () => {
    const r = rig({ now: at('2026-12-17T12:05:00'), openingHours: OH });
    r.fold('BusinessDayOpened', {});
    r.state.now = at('2026-12-18T02:16:20');
    r.fold('BusinessDayClosed', {});
    await r.s.dayClosed();
    r.state.now = at('2026-12-18T02:20:00');
    expect(r.s.status()).toEqual({ state: 'done', reason: null, local_at: at('2026-12-18T02:16:00'), usb_at: at('2026-12-18T02:16:00') });
    r.state.now = at('2026-12-18T03:05:00');
    expect(r.s.status().state).toBe('done');
    r.state.now = at('2026-12-18T11:00:00');
    await r.s.tick({ atBoot: true });
    expect(r.plans).toEqual([{ local: true, usb: true }]); // the closing run only
    expect(r.s.status().state).toBe('done');
  });

  it('the next business day: opened and not closed → due; the 03:00 after a day with no close (shut all day) → due again', () => {
    const r = rig({ now: at('2026-12-18T02:16:00'), openingHours: OH });
    r.fold('BusinessDayOpened', {});
    r.fold('BusinessDayClosed', {});
    pair(r, at('2026-12-18T02:16:00'));
    pair(r, at('2026-12-18T02:16:00'), 'usb');
    r.state.now = at('2026-12-19T03:05:00'); // no day opened on the 18th: the 19th's 03:00 closing has no backup after it
    expect(r.s.status().state).toBe('due');
    r.state.now = at('2026-12-18T12:05:00');
    r.fold('BusinessDayOpened', {});
    expect(r.s.status().state).toBe('due');
  });

  it('a pair made before the day close is not the closing backup, even before the closing hour', () => {
    const r = rig({ now: at('2026-12-18T01:00:00'), openingHours: OH });
    pair(r, at('2026-12-18T01:00:00'));
    pair(r, at('2026-12-18T01:00:00'), 'usb');
    r.fold('BusinessDayOpened', {});
    r.state.now = at('2026-12-18T02:16:00');
    r.fold('BusinessDayClosed', {});
    r.state.now = at('2026-12-18T03:05:00');
    expect(r.s.status().state).toBe('due');
  });

  it('a brand-new hub: due before the first pair (never "call support"); a recorded local failure is still failed', async () => {
    const r = rig({ now: at('2026-12-18T15:00:00'), openingHours: OH, local: 'disk_full' });
    expect(r.s.status()).toEqual({ state: 'due', reason: null, local_at: null, usb_at: null });
    await r.s.dayClosed();
    expect(r.s.status()).toMatchObject({ state: 'failed', reason: 'disk_full' });
  });
});
