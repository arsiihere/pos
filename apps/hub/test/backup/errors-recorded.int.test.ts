/// <reference types="node" />
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackupLedger, runBackup, type BackupRunDeps } from '../../src/backup/nightly';
import { createBackupScheduler } from '../../src/backup/service';
import { verifyBackup } from '../../src/backup/verify';
import { FakeHost, type FakeHostOptions } from '../../src/host/fake';
import { nodeExec } from '../../src/host/shared';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 10 v0.22 §13.4 BR-20 (R1-1): every exception inside a backup run ends in `BackupFailed { reason }`. A host command
// fails the way execFile fails on Windows: a numeric exit code, or `code: null` after the time-out kill. The failure
// is recorded, so the 6 h wait starts and the 10-min check does not copy again.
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

/** the stick is there; its flush runs a real child through nodeExec that exits 1, or outlives its time-out */
class FlushFailsHost extends FakeHost {
  flushes = 0;
  constructor(
    o: FakeHostOptions,
    private readonly how: 'exit' | 'timeout',
  ) {
    super(o);
  }
  override async flushVolume(path: string): Promise<void> {
    this.flushes += 1;
    this.calls.push(`flushVolume ${path}`);
    if (this.how === 'exit') await nodeExec(process.execPath, ['-e', 'process.exit(1)'], { timeout: 10_000 });
    else await nodeExec(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { timeout: 200 });
  }
}

async function hub(how: 'exit' | 'timeout'): Promise<{ h: TestHub; host: FlushFailsHost }> {
  const host = new FlushFailsHost({ ipv4: ['192.168.10.2'], backupVolume: tmp('usb') }, how);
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
  return { h, host };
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

describe('[10 v0.22 BR-20, R1-1] a failing host command is always recorded', () => {
  for (const how of ['exit', 'timeout'] as const) {
    it(`the stick's flush ${how === 'exit' ? 'exits 1 (numeric code)' : 'times out (code null)'} → BackupFailed usb host_command_failed; the 6 h wait holds the 10-min check`, async () => {
      const { h, host } = await hub(how);
      const d = deps(h);
      const errors: unknown[] = [];
      const s = createBackupScheduler({
        ledger: d.ledger,
        now: () => h.clock.branchNow(),
        maintenanceHour: () => 4,
        quietOk: () => false,
        probeUsb: async () => true,
        run: (plan) => runBackup(d, plan),
        onError: (error) => errors.push(error),
      });
      const r = await runBackup(d, { local: true, usb: true });
      expect(r.local).toMatchObject({ ok: true });
      expect(r.usb).toEqual({ ok: false, reason: 'host_command_failed' });
      expect(backupEvents(h).map((e) => [e.event_type, e.payload])).toEqual([
        ['BackupCompleted', expect.objectContaining({ destination: 'local' })],
        ['BackupFailed', { destination: 'usb', reason: 'host_command_failed' }],
      ]);
      // in service: the 10-min check for the next 5 h 50 min copies nothing again
      for (let t = 10 * MIN; t < 6 * 60 * MIN; t += 10 * MIN) {
        h.clock.advance(10 * MIN);
        await s.tick();
      }
      expect(host.flushes).toBe(1);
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
