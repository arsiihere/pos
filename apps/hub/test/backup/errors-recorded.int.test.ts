/// <reference types="node" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackupLedger, runBackup, type BackupRunDeps } from '../../src/backup/nightly';
import { backupAgeCheck, USB_NOT_FLUSHED } from '../../src/backup/schedule';
import { createBackupScheduler } from '../../src/backup/service';
import { verifyBackup } from '../../src/backup/verify';
import { FakeHost, type FakeHostOptions } from '../../src/host/fake';
import { nodeExec } from '../../src/host/shared';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 10 v0.22 §13.4 BR-20 (R1-1): every exception inside a backup run is recorded. A host command fails the way execFile
// fails on Windows: a numeric exit code, or `code: null` after the time-out kill.
// 10 v0.23 §13.5 BR-35 (R2-2, owner 2026-12-19; changes BR-20): a failure **before** the rename on the stick stays
// `BackupFailed usb` (the 6 h wait starts, the 10-min check does not copy again); once both files are copied, hashed and
// renamed, a failed flush (`Write-VolumeCache` / fsync) is `BackupCompleted usb` with `flush: 'failed'`, an amber
// `backup_age_usb` line "USB stick not flushed: …" and no retry.
const KEY = Buffer.alloc(32, 1);
const MIN = 60_000;
const hubs: TestHub[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const h of hubs.splice(0)) await h.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp(name: string): string {
  const d = mkdtempSync(join(tmpdir(), `pos-${name}-`));
  dirs.push(d);
  return d;
}

type How = 'exit' | 'timeout';

/** a real child through nodeExec that exits 1, or outlives its time-out */
async function failingCommand(how: How): Promise<void> {
  if (how === 'exit') await nodeExec(process.execPath, ['-e', 'process.exit(1)'], { timeout: 10_000 });
  else await nodeExec(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { timeout: 200 });
}

/** the stick is there; `where` fails: its flush after the rename, the stick's fsync after the rename, or the stick
 *  lookup before any copy */
class FailingHost extends FakeHost {
  flushes = 0;
  lookups = 0;
  constructor(
    o: FakeHostOptions,
    private readonly how: How,
    public where: 'flush' | 'fsync' | 'lookup' | 'none',
  ) {
    super(o);
  }
  override async flushVolume(path: string): Promise<void> {
    this.flushes += 1;
    this.calls.push(`flushVolume ${path}`);
    if (this.where === 'flush') await failingCommand(this.how);
  }
  override fsyncDir(dir: string): void {
    if (this.where === 'fsync' && dir.endsWith('pos-backups')) throw Object.assign(new Error('EIO: i/o error, fsync'), { code: 'EIO' });
    super.fsyncDir(dir);
  }
  override async findBackupVolume(): Promise<string | null> {
    this.lookups += 1;
    if (this.where === 'lookup') await failingCommand(this.how);
    return super.findBackupVolume();
  }
}

async function hub(how: How, where: 'flush' | 'fsync' | 'lookup' = 'flush'): Promise<{ h: TestHub; host: FailingHost; usb: string }> {
  const usb = tmp('usb');
  const host = new FailingHost({ ipv4: ['192.168.10.2'], backupVolume: usb }, how, where);
  const h = await createTestHub({ config: { backup_dir: join(tmp('backups'), 'backups') }, host });
  hubs.push(h);
  h.clock.set(new Date('2026-12-18T20:00:00').getTime());
  h.deps.writer.run((tx) => {
    tx.append([
      {
        stream_type: 'hub',
        stream_id: 'branch-1',
        event_type: 'HubStarted',
        schema_version: 1,
        payload: { hub_down_at: null, hub_up_at: h.clock.branchNow(), events_replayed: 0, missed_fires: 0, boot_ms: 1 },
        occurred_at: h.clock.branchNow(),
        actor_id: null,
        device_id: 'hub',
      },
    ]);
  });
  return { h, host, usb };
}

function deps(h: TestHub): BackupRunDeps {
  return {
    db: h.deps.db,
    writer: h.deps.writer,
    clock: h.deps.clock,
    config: h.deps.config,
    host: h.deps.host,
    branchId: 'branch-1',
    ledger: createBackupLedger(h.deps.db, h.deps.writer, 'branch-1'),
    iv: () => h.deps.secrets.bytes(12),
    verify: (file, minSeq) => verifyBackup({ file, key: KEY, dataDir: h.deps.config.data_dir, minSeq, now: h.clock.branchNow() }),
    sleep: async () => undefined,
  };
}

const backupEvents = (h: TestHub): PosEvent[] => h.published.flat().filter((e) => e.event_type === 'BackupCompleted' || e.event_type === 'BackupFailed');

function scheduler(h: TestHub, d: BackupRunDeps, errors: unknown[]) {
  return createBackupScheduler({
    ledger: d.ledger,
    now: () => h.clock.branchNow(),
    maintenanceHour: () => 4,
    quietOk: () => false,
    probeUsb: async () => true,
    run: (plan) => runBackup(d, plan),
    onError: (error) => errors.push(error),
  });
}

/** in service: the 10-min check for the next 5 h 50 min */
async function tenMinuteChecks(h: TestHub, s: ReturnType<typeof scheduler>): Promise<void> {
  for (let t = 10 * MIN; t < 6 * 60 * MIN; t += 10 * MIN) {
    h.clock.advance(10 * MIN);
    await s.tick();
  }
}

describe('[10 v0.23 BR-35, R2-2] a verified, renamed USB pair whose flush fails is a USB backup with a warning', () => {
  for (const how of ['exit', 'timeout'] as const) {
    it(`Write-VolumeCache ${how === 'exit' ? 'exits 1 (numeric code)' : 'times out (code null)'} after the rename → BackupCompleted usb flush 'failed'; amber "not flushed"; no retry`, async () => {
      const { h, host, usb } = await hub(how);
      const d = deps(h);
      const errors: unknown[] = [];
      const s = scheduler(h, d, errors);
      const r = await runBackup(d, { local: true, usb: true });
      expect(r.local).toMatchObject({ ok: true });
      expect(r.usb).toEqual({ ok: true, file: (r.local as { file: string }).file, flush: 'failed' });
      expect(backupEvents(h).map((e) => [e.event_type, e.payload])).toEqual([
        ['BackupCompleted', expect.not.objectContaining({ flush: expect.anything() as unknown })],
        ['BackupCompleted', expect.objectContaining({ destination: 'usb', file: (r.local as { file: string }).file, flush: 'failed' })],
      ]);
      // both files are on the stick under their final names
      const { readdirSync } = await import('node:fs');
      expect(readdirSync(join(usb, 'pos-backups')).sort()).toEqual([(r.local as { file: string }).file.replace('.sqlite.enc', '.config.enc'), (r.local as { file: string }).file].sort());
      // the host check: amber with the words, never red; the B-2 banner is not "USB failed"
      const usbCheck = backupAgeCheck('usb', h.clock.branchNow(), d.ledger().facts.usb);
      expect(usbCheck.level).toBe('amber');
      expect(usbCheck.detail).toContain(USB_NOT_FLUSHED);
      expect(USB_NOT_FLUSHED).toBe('USB stick not flushed: remove it only after Windows says it is safe');
      expect(backupAgeCheck('local', h.clock.branchNow(), d.ledger().facts.local).level).toBe('green');
      expect(s.status().usb_at).toBe(d.ledger().facts.local.pairAt);
      // no retry: the 10-min check copies nothing again, and the flush is not repeated
      await tenMinuteChecks(h, s);
      expect(host.flushes).toBe(1);
      expect(backupEvents(h)).toHaveLength(2);
      expect(errors).toEqual([]);
    });
  }

  it('the stick\'s fsync after the rename fails (EIO) → the same: BackupCompleted usb flush \'failed\', amber', async () => {
    const { h } = await hub('exit', 'fsync');
    const d = deps(h);
    const r = await runBackup(d, { local: true, usb: true });
    expect(r.usb).toMatchObject({ ok: true, flush: 'failed' });
    expect(backupEvents(h).map((e) => e.event_type)).toEqual(['BackupCompleted', 'BackupCompleted']);
    expect(backupAgeCheck('usb', h.clock.branchNow(), d.ledger().facts.usb).level).toBe('amber');
  });

  it('the next good USB copy clears the warning: green, no "not flushed"', async () => {
    const { h, host } = await hub('exit');
    const d = deps(h);
    await runBackup(d, { local: true, usb: true });
    host.where = 'none';
    h.clock.advance(60 * MIN);
    const r = await runBackup(d, { local: true, usb: true });
    expect(r.usb).toEqual({ ok: true, file: (r.local as { file: string }).file });
    const check = backupAgeCheck('usb', h.clock.branchNow(), d.ledger().facts.usb);
    expect(check.level).toBe('green');
    expect(check.detail).not.toContain(USB_NOT_FLUSHED);
  });
});

describe('[10 v0.22 BR-20, R1-1; v0.23 BR-35] a failing host command before the rename is recorded as BackupFailed', () => {
  for (const how of ['exit', 'timeout'] as const) {
    it(`the stick lookup ${how === 'exit' ? 'exits 1 (numeric code)' : 'times out (code null)'} → BackupFailed usb host_command_failed; the 6 h wait holds the 10-min check`, async () => {
      const { h, host } = await hub(how, 'lookup');
      const d = deps(h);
      const errors: unknown[] = [];
      const s = scheduler(h, d, errors);
      const r = await runBackup(d, { local: true, usb: true });
      expect(r.local).toMatchObject({ ok: true });
      expect(r.usb).toEqual({ ok: false, reason: 'host_command_failed' });
      expect(backupEvents(h).map((e) => [e.event_type, e.payload])).toEqual([
        ['BackupCompleted', expect.objectContaining({ destination: 'local' })],
        ['BackupFailed', { destination: 'usb', reason: 'host_command_failed' }],
      ]);
      await tenMinuteChecks(h, s);
      expect(host.lookups).toBe(1);
      expect(host.flushes).toBe(0);
      expect(backupEvents(h)).toHaveLength(2);
      expect(errors).toEqual([]);
    });
  }

  it('an error with an odd code (a string, a number, an object without a message) never escapes the run', async () => {
    const { h } = await hub('exit');
    for (const code of ['EIO', 5, null] as const) {
      const r = await runBackup({ ...deps(h), verify: async () => Promise.reject(Object.assign(Object.create(null) as object, { code })) }, { local: true, usb: false });
      expect(r.local).toEqual({ ok: false, reason: code === 'EIO' ? 'eio' : 'host_command_failed' });
    }
    expect(backupEvents(h).map((e) => (e.payload as { reason: string }).reason)).toEqual(['eio', 'host_command_failed', 'host_command_failed']);
  });
});
