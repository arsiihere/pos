/// <reference types="node" />
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadHubConfig } from '../config/load.js';
import { decryptFile } from '../lib/crypto-file.js';
import { copyDbSet, hasEvent, newerEvents, readDbFacts, restoredJsonPrior } from './inspect.js';

// 10 v0.20 read-only questions the installer asks (I-3), each through copies, never opening the live files:
// - `newer-data <file>` (step f, A24a's rules): one JSON line { readable, reason?, held, newer?: { person, invoice,
//   other, last_at } }. `readable` false = no DB file, 0 bytes, damaged, or without the file's newest event.
// - `booted <dir> <restore_id>` (step 0): `true` when the DB in <dir> holds this restore's HubRestored, else `false`.

export async function runNewerData(o: { configPath: string; file: string; out: NodeJS.WritableStream }): Promise<void> {
  const config = loadHubConfig(o.configPath);
  if (config.backup_encryption_key === undefined) throw new Error('no backup_encryption_key in the config');
  const work = mkdtempSync(join(config.data_dir, '..', 'newer-data-'));
  try {
    const plain = join(work, 'file.sqlite');
    await decryptFile(o.file, plain, Buffer.from(config.backup_encryption_key, 'base64'));
    const file = readDbFacts(plain);
    if (file.integrity !== 'ok' || file.newest === null) throw new Error('the file is damaged or empty');
    const live = config.data_dir;
    const rj = restoredJsonPrior(live);
    const dbPath = join(live, 'hub.sqlite');
    const answer = (body: Record<string, unknown>): void => {
      o.out.write(`${JSON.stringify(body)}\n`);
    };
    if (!existsSync(dbPath) || statSync(dbPath).size === 0) {
      answer({ readable: false, reason: 'no_db', held: true });
      return;
    }
    const copy = copyDbSet(live, join(work, 'live'));
    let facts;
    try {
      facts = readDbFacts(copy);
    } catch {
      answer({ readable: false, reason: 'damaged', held: true });
      return;
    }
    if (facts.integrity !== 'ok') return answer({ readable: false, reason: 'damaged', held: true });
    if (!hasEvent(copy, file.newest.event_id)) return answer({ readable: false, reason: 'newest_event_missing', held: true });
    answer({ readable: true, held: facts.held || rj.hold || rj.bad, newer: newerEvents(copy, file.max_seq) });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function runBooted(o: { dir: string; restoreId: string; out: NodeJS.WritableStream }): void {
  const work = mkdtempSync(join(o.dir, '..', 'booted-'));
  let booted = false;
  try {
    if (existsSync(join(o.dir, 'hub.sqlite'))) booted = readDbFacts(copyDbSet(o.dir, join(work, 'db'))).restored_ids.includes(o.restoreId);
  } catch {
    booted = false;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  o.out.write(`${booted}\n`);
}
