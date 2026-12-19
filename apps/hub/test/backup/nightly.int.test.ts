/// <reference types="node" />
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackupLedger, runBackup, sweepBackupLeftovers, type BackupRunDeps } from '../../src/backup/nightly';
import { pairStem } from '../../src/backup/schedule';
import { verifyBackup } from '../../src/backup/verify';
import { openReadOnly } from '../../src/db/connection';
import { FakeHost } from '../../src/host/fake';
import { decryptFile } from '../../src/lib/crypto-file';
import { sha256hex } from '../../src/lib/hash';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 10 v0.20 §3.6 A19–A21, T13 (the I/O rows): a backup pair through the writer connection, encrypted once into the local
// backups folder, byte-copied to <POSBACKUP>/pos-backups/; `.new` + verify in a child + rename (config, then DB).
const KEY = Buffer.alloc(32, 1); // test-hub's backup_encryption_key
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

async function hubWithEvents(o: { usb?: boolean } = {}): Promise<{ h: TestHub; backupDir: string; usbRoot: string; host: FakeHost }> {
  const backupDir = join(tmp('backups'), 'backups');
  const usbRoot = tmp('usb');
  const host = new FakeHost({ ipv4: ['192.168.10.2'], backupVolume: o.usb === false ? null : usbRoot });
  const h = await createTestHub({ config: { backup_dir: backupDir }, host });
  hubs.push(h);
  h.clock.set(new Date('2026-12-18T23:10:30').getTime());
  for (let i = 0; i < 3; i += 1) appendHubStarted(h);
  return { h, backupDir, usbRoot, host };
}

function appendHubStarted(h: TestHub): void {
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
}

function deps(h: TestHub, extra: Partial<BackupRunDeps> = {}): BackupRunDeps {
  const dataDir = h.deps.config.data_dir;
  return {
    db: h.deps.db,
    writer: h.deps.writer,
    clock: h.deps.clock,
    config: h.deps.config,
    host: h.deps.host,
    branchId: 'branch-1',
    ledger: createBackupLedger(h.deps.db, h.deps.writer, 'branch-1'),
    iv: () => h.deps.secrets.bytes(12),
    // in-process verify for speed; the child itself is T13's verify.int.test.ts row
    verify: (file, minSeq) => verifyBackup({ file, key: KEY, dataDir, minSeq, now: h.clock.branchNow() }),
    sleep: async () => undefined,
    ...extra,
  };
}

const backupEvents = (h: TestHub): PosEvent[] =>
  h.published.flat().filter((e) => e.event_type === 'BackupCompleted' || e.event_type === 'BackupFailed');

describe('[10 A19, A19a, A19b, A20, A21] runBackup', () => {
  it('a pair via the writer connection: one encryption, the USB files are byte copies (hash equal); events on stream hub', async () => {
    const { h, backupDir, usbRoot } = await hubWithEvents();
    const live = h.deps.writer.lastSeq();
    const r = await runBackup(deps(h), { local: true, usb: true });
    const stem = 'pos-branch-1-20261218-2310';
    expect(r).toEqual({ local: { ok: true, file: `${stem}.sqlite.enc` }, usb: { ok: true, file: `${stem}.sqlite.enc` } });
    expect(readdirSync(backupDir).sort()).toEqual([`${stem}.config.enc`, `${stem}.sqlite.enc`]);
    const usbDir = join(usbRoot, 'pos-backups');
    expect(readdirSync(usbDir).sort()).toEqual([`${stem}.config.enc`, `${stem}.sqlite.enc`]);
    for (const f of [`${stem}.config.enc`, `${stem}.sqlite.enc`]) {
      expect(sha256hex(readFileSync(join(usbDir, f)))).toBe(sha256hex(readFileSync(join(backupDir, f))));
    }
    // the DB file decrypts to the live data
    const plain = join(tmp('check'), 'x.sqlite');
    await decryptFile(join(backupDir, `${stem}.sqlite.enc`), plain, KEY);
    const copy = openReadOnly(plain);
    expect(copy.prepare('SELECT MAX(seq) FROM events').pluck().get()).toBe(live);
    copy.close();
    // the config file: provisioned (incl. the branch API key) and the address fields; never the backup key
    const cfgPlain = join(tmp('check'), 'c.json');
    await decryptFile(join(backupDir, `${stem}.config.enc`), cfgPlain, KEY);
    const cfg = JSON.parse(readFileSync(cfgPlain, 'utf8')) as Record<string, unknown>;
    expect(Object.keys(cfg).sort()).toEqual(['advertised_host', 'cloud_base_url', 'guest_network_cidrs', 'http_port', 'provisioned']);
    expect((cfg.provisioned as { branch_api_key: string }).branch_api_key).toBe('test-branch-api-key');
    expect(JSON.stringify(cfg)).not.toContain(KEY.toString('base64'));
    // plaintext only ever in data_dir, and gone afterwards
    expect(readdirSync(h.deps.config.data_dir).filter((f) => f.startsWith('nightly-'))).toEqual([]);
    const events = backupEvents(h);
    expect(events.map((e) => [e.event_type, e.stream_type, e.stream_id, e.payload])).toEqual([
      ['BackupCompleted', 'hub', 'branch-1', { destination: 'local', file: `${stem}.sqlite.enc`, max_seq: live, bytes: readFileSync(join(backupDir, `${stem}.sqlite.enc`)).length }],
      ['BackupCompleted', 'hub', 'branch-1', { destination: 'usb', file: `${stem}.sqlite.enc`, max_seq: live, bytes: readFileSync(join(backupDir, `${stem}.sqlite.enc`)).length }],
    ]);
    expect(h.deps.host instanceof FakeHost && h.deps.host.calls).toContain(`flushVolume ${join(usbRoot, 'pos-backups')}`);
  });

  it('A19b: both files as .new, the DB file verified with the live max at start, then config renamed, then the DB file', async () => {
    const { h, backupDir } = await hubWithEvents({ usb: false });
    const live = h.deps.writer.lastSeq();
    const seen: string[] = [];
    const base = deps(h);
    await runBackup(
      deps(h, {
        verify: async (file, minSeq) => {
          seen.push(`verify ${file.slice(backupDir.length + 1)} ${minSeq} [${readdirSync(backupDir).sort().join(',')}]`);
          return base.verify(file, minSeq);
        },
        rename: (from, to) => {
          seen.push(`rename ${to.slice(backupDir.length + 1)}`);
          renameSync(from, to);
        },
      }),
      { local: true, usb: true },
    );
    const stem = 'pos-branch-1-20261218-2310';
    expect(seen).toEqual([
      `verify ${stem}.sqlite.enc.new ${live} [${stem}.config.enc.new,${stem}.sqlite.enc.new]`,
      `rename ${stem}.config.enc`,
      `rename ${stem}.sqlite.enc`,
    ]);
    // HA16-14 / A22: no stick → BackupFailed usb not_found; the local pair is made
    expect(backupEvents(h).map((e) => [e.event_type, e.payload])).toEqual([
      ['BackupCompleted', expect.objectContaining({ destination: 'local' })],
      ['BackupFailed', { destination: 'usb', reason: 'not_found' }],
    ]);
  });

  it('a second run on the same date whose verify fails → the first pair survives, the .new files are gone', async () => {
    const { h, backupDir } = await hubWithEvents({ usb: false });
    await runBackup(deps(h), { local: true, usb: false });
    const first = readdirSync(backupDir).sort();
    h.clock.advance(3 * 3_600_000);
    appendHubStarted(h);
    await runBackup(deps(h, { verify: async () => Promise.reject(new Error('integrity_check bad')) }), { local: true, usb: false });
    expect(readdirSync(backupDir).sort()).toEqual(first);
    expect(backupEvents(h).at(-1)!.payload).toEqual({ destination: 'local', reason: 'verify_failed: integrity_check bad' });
  });

  it('two runs in the same minute never overwrite each other (the name moves a minute on)', async () => {
    const { h, backupDir } = await hubWithEvents({ usb: false });
    await runBackup(deps(h), { local: true, usb: false });
    await runBackup(deps(h), { local: true, usb: false });
    expect(readdirSync(backupDir).filter((f) => f.endsWith('.sqlite.enc')).sort()).toEqual(['pos-branch-1-20261218-2310.sqlite.enc', 'pos-branch-1-20261218-2311.sqlite.enc']);
  });

  it('HA16-9: antivirus EBUSY on a rename is retried', async () => {
    const { h, backupDir } = await hubWithEvents({ usb: false });
    let busy = 3;
    const r = await runBackup(
      deps(h, {
        rename: (from, to) => {
          if (busy > 0) {
            busy -= 1;
            throw Object.assign(new Error('busy'), { code: 'EBUSY' });
          }
          renameSync(from, to);
        },
      }),
      { local: true, usb: false },
    );
    expect(r.local).toEqual({ ok: true, file: 'pos-branch-1-20261218-2310.sqlite.enc' });
    expect(busy).toBe(0);
    expect(readdirSync(backupDir)).toHaveLength(2);
  });

  it('local disk full → BackupFailed local with the reason; the USB step says why it has nothing to copy', async () => {
    const { h } = await hubWithEvents();
    const r = await runBackup(
      deps(h, { verify: async () => Promise.reject(Object.assign(new Error('no space'), { code: 'ENOSPC' })) }),
      { local: true, usb: true },
    );
    expect(r.local).toEqual({ ok: false, reason: 'disk_full' });
    expect(backupEvents(h).map((e) => e.payload)).toEqual([
      { destination: 'local', reason: 'disk_full' },
      { destination: 'usb', reason: 'local_failed' },
    ]);
  });

  it('A22a: USB only → the newest good local pair is byte-copied to the stick; no new DB copy', async () => {
    const { h, backupDir, usbRoot, host } = await hubWithEvents({ usb: false });
    await runBackup(deps(h), { local: true, usb: true });
    host.backupVolume = usbRoot;
    h.clock.advance(5 * 3_600_000);
    const before = readdirSync(backupDir).sort();
    const r = await runBackup(deps(h), { local: false, usb: true });
    expect(r.usb).toEqual({ ok: true, file: 'pos-branch-1-20261218-2310.sqlite.enc' });
    expect(readdirSync(backupDir).sort()).toEqual(before);
    expect(readdirSync(join(usbRoot, 'pos-backups')).sort()).toEqual(before);
    expect(backupEvents(h).at(-1)!.payload).toMatchObject({ destination: 'usb', file: 'pos-branch-1-20261218-2310.sqlite.enc' });
    // the stick already has the newest local pair → nothing to do, no event
    const count = backupEvents(h).length;
    expect(await runBackup(deps(h), { local: false, usb: true })).toEqual({ local: null, usb: null });
    expect(backupEvents(h)).toHaveLength(count);
  });

  it('v0.22 BR-24 (R1-21): a replaced, empty stick → the newest local pair is looked for on it and copied; then nothing again', async () => {
    const { h, backupDir, host } = await hubWithEvents();
    await runBackup(deps(h), { local: true, usb: true });
    const fresh = tmp('usb-new');
    host.backupVolume = fresh;
    h.clock.advance(2 * 3_600_000);
    const count = backupEvents(h).length;
    const r = await runBackup(deps(h), { local: false, usb: true });
    expect(r.usb).toEqual({ ok: true, file: 'pos-branch-1-20261218-2310.sqlite.enc' });
    expect(readdirSync(join(fresh, 'pos-backups')).sort()).toEqual(readdirSync(backupDir).sort());
    expect(backupEvents(h).slice(count).map((e) => e.payload)).toEqual([expect.objectContaining({ destination: 'usb', file: 'pos-branch-1-20261218-2310.sqlite.enc' })]);
    // both files there now → "already on USB": no copy, no event
    expect(await runBackup(deps(h), { local: false, usb: true })).toEqual({ local: null, usb: null });
    expect(backupEvents(h)).toHaveLength(count + 1);
    // the stick away → still nothing to do here (the not_found row is the catch-up's)
    host.backupVolume = null;
    expect(await runBackup(deps(h), { local: false, usb: true })).toEqual({ local: null, usb: null });
  });

  it('A20b: pruning keeps a file with no matching event (a restored hub\'s older file)', async () => {
    const { h, backupDir } = await hubWithEvents({ usb: false });
    mkdirSync(backupDir, { recursive: true });
    const foreign = `${pairStem('branch-1', new Date('2026-11-01T23:00:00').getTime())}.sqlite.enc`;
    writeFileSync(join(backupDir, foreign), 'old');
    for (let d = 0; d < 9; d += 1) {
      await runBackup(deps(h), { local: true, usb: false });
      h.clock.advance(24 * 3_600_000);
      appendHubStarted(h);
    }
    const kept = readdirSync(backupDir).filter((f) => f.endsWith('.sqlite.enc'));
    expect(kept).toContain(foreign);
    // no business day: per calendar day, the last 7 (today included)
    expect(kept).toHaveLength(8);
  });

  it('A20a: the boot sweep removes data_dir/nightly-* and *.enc.new / *.tmp in the local folder', async () => {
    const { h, backupDir } = await hubWithEvents({ usb: false });
    const dataDir = h.deps.config.data_dir;
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(join(dataDir, 'nightly-1.sqlite'), 'x');
    writeFileSync(join(dataDir, 'nightly-verify-2.sqlite'), 'x');
    writeFileSync(join(dataDir, 'nightly-1.config.json'), 'x');
    writeFileSync(join(backupDir, 'pos-branch-1-20261218-2310.sqlite.enc.new'), 'x');
    writeFileSync(join(backupDir, 'pos-branch-1-20261218-2310.sqlite.enc.new.tmp'), 'x');
    writeFileSync(join(backupDir, 'pos-branch-1-20261217-2310.sqlite.enc'), 'keep');
    sweepBackupLeftovers([dataDir], [backupDir]);
    expect(readdirSync(dataDir).filter((f) => f.startsWith('nightly-'))).toEqual([]);
    expect(readdirSync(backupDir)).toEqual(['pos-branch-1-20261217-2310.sqlite.enc']);
    expect(existsSync(join(dataDir, 'hub.sqlite'))).toBe(true);
  });
});
