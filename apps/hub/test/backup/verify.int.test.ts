/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { verifyBackup, verifyInChild } from '../../src/backup/verify';
import { openDb } from '../../src/db/connection';
import { encryptFile } from '../../src/lib/crypto-file';

// 10 v0.20 A20, A3g: `verify-backup <file> [--min-seq n]` decrypts into data_dir/nightly-verify-<ts>.sqlite,
// PRAGMA integrity_check = ok, MAX(seq) ≥ n, deletes the temp file, exits 0. It never opens the live DB.
const HUB = fileURLToPath(new URL('../../', import.meta.url));
const KEY = Buffer.alloc(32, 7);
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function scratch(seqs = 5): Promise<{ dir: string; dataDir: string; file: string; configPath: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'pos-verify-'));
  dirs.push(dir);
  const dataDir = join(dir, 'data');
  const plain = join(dir, 'copy.sqlite');
  const db = openDb(plain);
  db.exec('CREATE TABLE events (seq INTEGER PRIMARY KEY, x TEXT)');
  for (let i = 1; i <= seqs; i += 1) db.prepare('INSERT INTO events (seq, x) VALUES (?, ?)').run(i, 'e');
  db.close();
  const file = join(dir, 'pos-b-20261218-2310.sqlite.enc');
  await encryptFile(plain, file, KEY, Buffer.alloc(12, 3));
  rmSync(plain);
  const { mkdirSync } = await import('node:fs');
  mkdirSync(dataDir);
  const configPath = join(dir, 'config.json');
  writeFileSync(
    configPath,
    JSON.stringify({
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: dataDir,
      backup_dir: dir,
      min_client_version: '1.0.0',
      backup_encryption_key: KEY.toString('base64'),
      provisioned: { tenant_id: 't', branch_id: 'b', branch_name: 'B', branch_api_key: 'k' },
    }),
  );
  return { dir, dataDir, file, configPath };
}

describe('[10 A20] verifyBackup', () => {
  it('a good file → { max_seq }; the decrypted temp lives in data_dir and is deleted; the live DB is never created', async () => {
    const s = await scratch(5);
    expect(await verifyBackup({ file: s.file, key: KEY, dataDir: s.dataDir, now: 1 })).toEqual({ max_seq: 5 });
    expect(await verifyBackup({ file: s.file, key: KEY, dataDir: s.dataDir, minSeq: 5, now: 2 })).toEqual({ max_seq: 5 });
    expect(readdirSync(s.dataDir)).toEqual([]);
  });

  it('MAX(seq) below --min-seq, a wrong key, a damaged file → refused with a reason; nothing left in data_dir', async () => {
    const s = await scratch(5);
    await expect(verifyBackup({ file: s.file, key: KEY, dataDir: s.dataDir, minSeq: 6, now: 1 })).rejects.toThrow('max_seq 5 < 6');
    await expect(verifyBackup({ file: s.file, key: Buffer.alloc(32, 1), dataDir: s.dataDir, now: 2 })).rejects.toThrow('decrypt_failed');
    const bytes = readFileSync(s.file);
    bytes[bytes.length - 40] ^= 0xff;
    writeFileSync(s.file, bytes);
    await expect(verifyBackup({ file: s.file, key: KEY, dataDir: s.dataDir, now: 3 })).rejects.toThrow('decrypt_failed');
    expect(readdirSync(s.dataDir)).toEqual([]);
  });
});

describe('[10 A20, A3e] verify-backup in a child process', () => {
  it('the CLI: exit 0 with {"max_seq"} on stdout; exit 1 below --min-seq; the parent helper reads the same', async () => {
    const s = await scratch(4);
    const env = { ...process.env, POS_HUB_CONFIG: s.configPath };
    const ok = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'verify-backup', s.file, '--min-seq', '4'], { cwd: HUB, env, encoding: 'utf8', timeout: 60_000 });
    expect({ status: ok.status, stdout: ok.stdout.trim() }).toEqual({ status: 0, stdout: '{"max_seq":4}' });
    const low = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'verify-backup', s.file, '--min-seq', '9'], { cwd: HUB, env, encoding: 'utf8', timeout: 60_000 });
    expect(low.status).toBe(1);
    expect(low.stderr).toContain('max_seq 4 < 9');
    expect(existsSync(join(s.dataDir, 'hub.sqlite'))).toBe(false);
    expect(readdirSync(s.dataDir)).toEqual([]);
    await expect(verifyInChild({ file: s.file, minSeq: 3, configPath: s.configPath })).resolves.toEqual({ max_seq: 4 });
    await expect(verifyInChild({ file: s.file, minSeq: 5, configPath: s.configPath })).rejects.toThrow('max_seq 4 < 5');
  });
});
