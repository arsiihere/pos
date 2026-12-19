/// <reference types="node" />
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadHubConfig } from '../config/load.js';
import { decryptFile } from '../lib/crypto-file.js';
import { copyDbSet, hasEvent, newerEvents, readDbFacts, restoredJsonPrior } from './inspect.js';

// 10 v0.20 read-only questions the installer asks (I-3), each through copies, never opening the live files:
// The JSON is the last stdout line; exit 0 (status AD-8, the launcher's contract):
// - `newer-data <file>` (step f, A24a's rules): `{ readable: false, reason, held: true }` (the live set has no DB file,
//   0 bytes, is damaged, or lacks the file's newest event) or `{ readable: true, held, newer_events, last_at, newer }`:
//   `newer_events` = person + invoice events above the file's MAX(seq) (what A24a refuses without --force), `last_at` =
//   the newest of the events above it (ms | null, as RESTORE_NEWER_DATA's), `newer` = { person, invoice, other } detail.
//   A file that cannot be decrypted or read exits 1 (step e verified it; the launcher says "call support").
// - `booted <dir> <restore_id>` (step 0): `{ booted: true }` when the DB in <dir> holds this restore's HubRestored.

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
    const newer = newerEvents(copy, file.max_seq);
    answer({
      readable: true,
      held: facts.held || rj.hold || rj.bad,
      newer_events: newer.person + newer.invoice,
      last_at: newer.last_at,
      newer: { person: newer.person, invoice: newer.invoice, other: newer.other },
    });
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
  o.out.write(`${JSON.stringify({ booted })}\n`);
}
