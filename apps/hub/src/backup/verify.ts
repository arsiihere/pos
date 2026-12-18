/// <reference types="node" />
import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadHubConfig } from '../config/load.js';
import { openReadOnly } from '../db/connection.js';
import { appPath, BUNDLED } from '../lib/app-path.js';
import { decryptFile } from '../lib/crypto-file.js';

// 10 v0.20 A20 (HA5-12): `hub.mjs verify-backup <file> [--min-seq <n>]` decrypts the backup's DB file into
// data_dir/nightly-verify-<ts>.sqlite, checks PRAGMA integrity_check = ok and, with --min-seq, MAX(seq) ≥ n, deletes the
// temp file and exits 0 with `{"max_seq":n}` on stdout. A3g: it checks a backup file and never opens the live DB.
// The nightly job runs it in a child process (verifyInChild) with the live max at its start.

const VERIFY_TIMEOUT_MS = 15 * 60_000;

export async function verifyBackup(o: { file: string; key: Buffer; dataDir: string; minSeq?: number; now: number }): Promise<{ max_seq: number }> {
  const temp = join(o.dataDir, `nightly-verify-${o.now}.sqlite`);
  try {
    try {
      await decryptFile(o.file, temp, o.key);
    } catch {
      throw new Error('decrypt_failed');
    }
    let maxSeq: number;
    const db = openReadOnly(temp);
    try {
      const integrity = db.pragma('integrity_check', { simple: true });
      if (integrity !== 'ok') throw new Error(`integrity_check ${String(integrity)}`);
      maxSeq = (db.prepare('SELECT COALESCE(MAX(seq), 0) FROM events').pluck().get() as number) ?? 0;
    } finally {
      db.close();
    }
    if (o.minSeq !== undefined && maxSeq < o.minSeq) throw new Error(`max_seq ${maxSeq} < ${o.minSeq}`);
    return { max_seq: maxSeq };
  } finally {
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${temp}${suffix}`, { force: true });
  }
}

/** The `verify-backup` subcommand (src/cli.ts). */
export async function runVerifyBackup(o: { configPath: string; args: string[]; now: () => number; out: NodeJS.WritableStream }): Promise<void> {
  const [file, flag, value] = o.args;
  if (file === undefined || (flag !== undefined && (flag !== '--min-seq' || value === undefined || !/^\d+$/.test(value)))) {
    throw new Error('usage: hub verify-backup <file> [--min-seq n]');
  }
  const config = loadHubConfig(o.configPath);
  if (config.backup_encryption_key === undefined) throw new Error('no backup_encryption_key in the config');
  const result = await verifyBackup({
    file,
    key: Buffer.from(config.backup_encryption_key, 'base64'),
    dataDir: config.data_dir,
    minSeq: value === undefined ? undefined : Number(value),
    now: o.now(),
  });
  o.out.write(`${JSON.stringify(result)}\n`);
}

/** A20: the hub's own entry (bundled hub.mjs, dev src/cli.ts under tsx) run as a child; rejects with its reason. */
export function verifyInChild(o: { file: string; minSeq?: number; configPath: string }): Promise<{ max_seq: number }> {
  const execArgv = BUNDLED ? [] : ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href];
  const args = [...execArgv, appPath('hub.mjs'), 'verify-backup', o.file, ...(o.minSeq === undefined ? [] : ['--min-seq', String(o.minSeq)])];
  return new Promise((resolve, reject) => {
    execFile(process.execPath, args, { env: { ...process.env, POS_HUB_CONFIG: o.configPath }, timeout: VERIFY_TIMEOUT_MS, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error !== null) {
        reject(new Error(stderr.trim().split('\n').pop() || error.message));
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim().split('\n').pop() ?? '') as { max_seq: unknown };
        if (typeof parsed.max_seq !== 'number') throw new Error('bad output');
        resolve({ max_seq: parsed.max_seq });
      } catch {
        reject(new Error('verify_output'));
      }
    });
  });
}
