// 10 v0.22 §13.4 BR-21 (R1-6): a backup never holds the hub's event loop more than ~50 ms. 03a AD-32: a wall-clock
// bound, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub, real disk), never in the
// normal gate (the gate's twin, usb-copy.int.test.ts, only counts ticks). No agent runs it; the owner does, on the
// pilot hub with the POSBACKUP stick as the target (set POS_PERF_USB_DIR to a folder on the stick; default: tmpdir()).
//
// One sample = the USB step of a backup run on a 300 MB pair file (the review's size): copy, fsync, SHA-256 of both.
// v0.23 §13.5 (R2-13): a second sample = the local pair of a run (makeLocalPair through runBackup, local only) on a
// ~300 MB live DB: `db.backup()`, encrypt, A20's verify in its child, the renames. Its DB and backup folder are on the
// real disk (tmpdir(); POS_PERF_DB_DIR to choose another).
// The longest event-loop delay seen by perf_hooks' monitorEventLoopDelay (10 ms resolution) is the result.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { afterAll, describe, expect, it } from 'vitest';
import { createBackupLedger, copyVerified, runBackup } from '../../src/backup/nightly';
import { verifyInChild } from '../../src/backup/verify';
import { createTestHub } from '../helpers/test-hub';

const SIZE = 300 * 1024 * 1024;
const MAX_STALL_MS = 50; // BR-21
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('[10 v0.22 BR-21] the USB copy never stalls the event loop', () => {
  it(`a ${SIZE / 1024 / 1024} MB pair file: the longest event-loop delay ≤ ${MAX_STALL_MS} ms`, async () => {
    const src = mkdtempSync(join(tmpdir(), 'pos-perf-usb-src-'));
    const dst = mkdtempSync(join(process.env.POS_PERF_USB_DIR ?? tmpdir(), 'pos-perf-usb-dst-'));
    dirs.push(src, dst);
    const file = join(src, 'pair.sqlite.enc');
    const chunk = randomBytes(16 * 1024 * 1024);
    writeFileSync(file, Buffer.concat(Array.from({ length: SIZE / chunk.length }, () => chunk)));
    const h = monitorEventLoopDelay({ resolution: 10 });
    h.enable();
    await copyVerified(file, join(dst, 'pair.sqlite.enc.new'));
    h.disable();
    const maxMs = h.max / 1e6;
    console.log(`[perf] BR-21 USB copy ${SIZE / 1024 / 1024} MB: max event-loop delay ${maxMs.toFixed(1)} ms`);
    expect(maxMs).toBeLessThanOrEqual(MAX_STALL_MS);
  });
});

describe('[10 v0.23 R2-13, v0.22 BR-21] the local pair never stalls the event loop', () => {
  it(`a ~${SIZE / 1024 / 1024} MB live DB: db.backup + encrypt + verify child + renames, longest event-loop delay ≤ ${MAX_STALL_MS} ms`, async () => {
    const root = mkdtempSync(join(process.env.POS_PERF_DB_DIR ?? tmpdir(), 'pos-perf-local-'));
    dirs.push(root);
    const h = await createTestHub({ config: { backup_dir: join(root, 'backups') } });
    try {
      // the live DB grows to ~SIZE: 1 MB rows in a side table (db.backup copies every page)
      h.deps.db.exec('CREATE TABLE perf_filler (b BLOB NOT NULL)');
      const insert = h.deps.db.prepare('INSERT INTO perf_filler (b) VALUES (randomblob(1048576))');
      h.deps.db.transaction(() => {
        for (let i = 0; i < SIZE / (1024 * 1024); i += 1) insert.run();
      })();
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
      const configPath = join(root, 'config.json');
      writeFileSync(configPath, JSON.stringify(h.deps.config));
      const d = {
        db: h.deps.db,
        writer: h.deps.writer,
        clock: h.deps.clock,
        config: h.deps.config,
        host: h.deps.host,
        branchId: 'branch-1',
        ledger: createBackupLedger(h.deps.db, h.deps.writer, 'branch-1'),
        iv: () => h.deps.secrets.bytes(12),
        verify: (file: string, minSeq: number) => verifyInChild({ file, minSeq, configPath }),
      };
      const loop = monitorEventLoopDelay({ resolution: 10 });
      loop.enable();
      const r = await runBackup(d, { local: true, usb: false });
      loop.disable();
      expect(r.local).toMatchObject({ ok: true });
      const maxMs = loop.max / 1e6;
      console.log(`[perf] R2-13 local pair ~${SIZE / 1024 / 1024} MB: max event-loop delay ${maxMs.toFixed(1)} ms`);
      expect(maxMs).toBeLessThanOrEqual(MAX_STALL_MS);
    } finally {
      await h.close();
    }
  });
});
