import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../../src/db/connection';
import { encryptFile } from '../../src/lib/crypto-file';
import { bootOnce, cleanupPcs, journalOf, liveDir, newLedger, provisionedPc, restore, sell, snapshot, type Pc } from './pc';

vi.setConfig({ testTimeout: 180_000 });

// 10 v0.20 A24a (`--pre-migrate`, the go-back's restore), `newer-data <file>`, `booted <dir> <restore_id>`, T14 rows:
// `--pre-migrate` writes restored.json with hold false / true; newer data refused unless --force; a live set that cannot
// be read (missing, 0 bytes, without the file's newest event) → DAMAGED, held; a held live set stays held; cuts → the
// same command finishes; --no-start removes the journal at once.

const HUB = fileURLToPath(new URL('../..', import.meta.url));
afterEach(cleanupPcs);

/** the pre-migrate file the upgrade wrote (makePreMigrateBackup): the live DB, encrypted with the hub's key */
async function preMigrateFile(pc: Pc): Promise<string> {
  const plain = join(pc.root, 'pm.sqlite');
  const db = openDb(join(liveDir(pc), 'hub.sqlite'));
  try {
    await db.backup(plain);
  } finally {
    db.close();
  }
  const file = join(pc.home, 'backups', `pre-migrate-46-48-${randomBytes(2).toString('hex')}.sqlite.enc`);
  await encryptFile(plain, file, pc.key, randomBytes(12));
  rmSync(plain, { force: true });
  return file;
}

function cli(pc: Pc, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], {
    cwd: HUB,
    env: { ...process.env, POS_HUB_CONFIG: pc.configPath, POS_HUB_HOME: pc.home },
    encoding: 'utf8',
    timeout: 120_000,
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('A24a --pre-migrate', () => {
  it('an ordinary go-back: no newer data → restored.json hold false, no hold after boot, numbers go on without a repeat', async () => {
    const ledger = newLedger();
    const pc = await provisionedPc();
    await sell(pc, ledger, 3);
    const file = await preMigrateFile(pc);
    const r = restore(pc, ['--pre-migrate', file, '--no-start']);
    expect(r.status, r.out).toBe(0);
    expect(journalOf(pc)).toBeNull();
    const folder = liveDir(pc);
    expect(folder).toMatch(/data-[0-9a-z]+$/);
    expect(JSON.parse(readFileSync(join(folder, 'restored.json'), 'utf8'))).toMatchObject({ mode: 'pre_migrate', hold: false });
    const b = await bootOnce(pc);
    expect(b.held).toBe(false);
    expect(await sell(pc, ledger, 2)).toEqual([4, 5]);
    expect(ledger.repeats()).toEqual([]);
  });

  it('newer person events → RESTORE_NEWER_DATA { events, last_at }, an early end; with --force → held', async () => {
    const ledger = newLedger();
    const pc = await provisionedPc();
    await sell(pc, ledger, 2);
    const file = await preMigrateFile(pc);
    await sell(pc, ledger, 2); // after the file: these would be lost
    const before = snapshot(join(pc.home, 'data'));
    const r = restore(pc, ['--pre-migrate', file, '--no-start']);
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'RESTORE_NEWER_DATA']);
    expect(r.result?.details).toMatchObject({ events: 2 });
    expect(journalOf(pc)).toBeNull();
    void before;
    const forced = restore(pc, ['--pre-migrate', file, '--force', '--no-start']);
    expect(forced.status, forced.out).toBe(0);
    expect(JSON.parse(readFileSync(join(liveDir(pc), 'restored.json'), 'utf8')).hold).toBe(true);
    expect((await bootOnce(pc)).held).toBe(true);
    expect(await sell(pc, ledger, 1)).toBe('held');
    expect(ledger.repeats()).toEqual([]);
  });

  it.each(['missing', '0 bytes', 'without the file newest event'])('a live DB %s → DAMAGED (typed, or --damaged-confirmed) → held', async (how) => {
    const pc = await provisionedPc();
    await sell(pc, newLedger(), 2);
    const file = await preMigrateFile(pc);
    const live = join(liveDir(pc), 'hub.sqlite');
    for (const s of ['', '-wal', '-shm']) rmSync(`${live}${s}`, { force: true });
    if (how === '0 bytes') writeFileSync(live, '');
    if (how === 'without the file newest event') {
      const other = await provisionedPc('recreated');
      for (const s of ['', '-wal', '-shm']) {
        try {
          writeFileSync(`${live}${s}`, readFileSync(join(liveDir(other), `hub.sqlite${s}`)));
        } catch {
          // no side file
        }
      }
    }
    const refused = restore(pc, ['--pre-migrate', file, '--no-start'], { answers: ['no'] });
    expect([refused.status, refused.result?.msg], refused.out).toEqual([2, 'restore_refused']);
    const r = restore(pc, ['--pre-migrate', file, '--damaged-confirmed', '--no-start']);
    expect(r.status, r.out).toBe(0);
    expect(JSON.parse(readFileSync(join(liveDir(pc), 'restored.json'), 'utf8')).hold).toBe(true);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('a held live set (a restore not yet confirmed) stays held through an ordinary go-back (HA11-2)', async () => {
    const pc = await provisionedPc();
    await sell(pc, newLedger(), 1);
    const db = openDb(join(liveDir(pc), 'hub.sqlite'));
    db.prepare(
      `INSERT INTO events (event_id, tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq)
       VALUES ('held-1', 'tenant-a', 'branch-1', 'hub', 'branch-1', 'HubRestored', 1, ?, 1, 1, NULL, 'hub', (SELECT MAX(seq) + 1 FROM events))`,
    ).run(JSON.stringify({ restore_id: 'r0', source: 'pair', hold: true, restored_max_seq: 1, backup_at: 1, prior: { sale: { max: 9, floor: null }, credit: { max: null, floor: null }, unread: [] } }));
    db.close();
    const file = await preMigrateFile(pc);
    const r = restore(pc, ['--pre-migrate', file, '--no-start']);
    expect(r.status, r.out).toBe(0);
    const rj = JSON.parse(readFileSync(join(liveDir(pc), 'restored.json'), 'utf8'));
    expect(rj.hold).toBe(true);
    expect(rj.prior.sale.max).toBe(9);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it.each(['S1', 'S3', 'S4', 'S6.renamed', 'S6.done', 'S7.journal', 'S7.config', 'S8.finishing'])(
    'SIGKILL at %s, then the same command → finishes; an ordinary go-back stays without a hold',
    async (cut) => {
      const ledger = newLedger();
      const pc = await provisionedPc();
      await sell(pc, ledger, 2);
      const file = await preMigrateFile(pc);
      const live = snapshot(join(pc.home, 'data'));
      const first = restore(pc, ['--pre-migrate', file, '--no-start'], { cut });
      expect(first.signal, first.out).toBe('SIGKILL');
      expect(snapshot(join(pc.home, 'data'))).toEqual(live);
      const again = restore(pc, ['--pre-migrate', file, '--no-start']);
      expect(again.status, again.out).toBe(0);
      expect(journalOf(pc)).toBeNull();
      expect((await bootOnce(pc)).held).toBe(false);
      expect(await sell(pc, ledger, 1)).toEqual([3]);
      expect(ledger.repeats()).toEqual([]);
    },
  );

  it('HA11-2: a --force restore cut after S7 with the staged DB lost; again without --force → refused (other inputs); with --force → held', async () => {
    const pc = await provisionedPc();
    await sell(pc, newLedger(), 1);
    const file = await preMigrateFile(pc);
    await sell(pc, newLedger(), 1);
    restore(pc, ['--pre-migrate', file, '--force', '--no-start'], { cut: 'S8' });
    rmSync(join(liveDir(pc), 'hub.sqlite'));
    const r = restore(pc, ['--pre-migrate', file, '--no-start']);
    expect([r.status, r.result?.msg]).toEqual([2, 'RESTORE_UNFINISHED']);
    const ok = restore(pc, ['--pre-migrate', file, '--force', '--no-start']);
    expect(ok.status, ok.out).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
  });
});

describe('newer-data and booted (I-3 steps f and 0)', () => {
  it('newer-data <file>: read-only; the live set readable, newer person / invoice / other events and their last time', async () => {
    const pc = await provisionedPc();
    await sell(pc, newLedger(), 1);
    const file = await preMigrateFile(pc);
    await sell(pc, newLedger(), 2);
    const before = snapshot(pc.home);
    const r = cli(pc, 'newer-data', file);
    expect(r.status, r.out).toBe(0);
    const out = JSON.parse(r.out.trim().split('\n').pop()!);
    expect(out).toMatchObject({ readable: true, held: false, newer_events: 2, newer: { person: 2, invoice: 0 } });
    expect(typeof out.last_at).toBe('number');
    expect(snapshot(pc.home)).toEqual(before);
    rmSync(join(liveDir(pc), 'hub.sqlite'));
    const lost = JSON.parse(cli(pc, 'newer-data', file).out.trim().split('\n').pop()!);
    expect(lost).toMatchObject({ readable: false, reason: 'no_db' });
  });

  it('booted <dir> <restore_id>: true once the hub wrote this restore HubRestored there, else false', async () => {
    const pc = await provisionedPc();
    await sell(pc, newLedger(), 1);
    const file = await preMigrateFile(pc);
    expect(restore(pc, ['--pre-migrate', file, '--no-start']).status).toBe(0);
    const folder = liveDir(pc);
    const id = JSON.parse(readFileSync(join(folder, 'restored.json'), 'utf8')).restore_id as string;
    expect(cli(pc, 'booted', folder, id).out.trim()).toBe('{"booted":false}');
    await bootOnce(pc);
    expect(cli(pc, 'booted', folder, id).out.trim()).toBe('{"booted":true}');
    expect(cli(pc, 'booted', folder, 'other').out.trim()).toBe('{"booted":false}');
  });
});
