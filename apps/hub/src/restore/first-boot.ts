/// <reference types="node" />
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import type { EventDraft, HubRestoredPayload, RestorePrior } from '@pos/events';
import type { Writer } from '../engine-host/writer.js';
import { readRestoredJson, type RestoredJson } from './files.js';
import { rmSync } from 'node:fs';

// 10 v0.20 A24c, A24d: the hub's side of a restore.
// - Before the migrations: `<data_dir>/restored.json` present but not parseable → do not start
//   (`restored_json_unreadable`); present → the DB's MAX(seq) (no events table = 0) below its `backup_max_seq` → do not
//   start (`restored_db_short`). Both exit 1 with a `fix`.
// - After boot step 4: `HubRestored { restore_id, source: mode, hold, restored_max_seq, backup_at, prior }` unless an
//   event with this restore_id exists (HA7-14), then the file is deleted.
// - A24d: the hold, read once at boot from stream `hub`: held = the newest `HubRestored` says `hold: true` and no
//   `RestoreConfirmed` came after it.

export class RestoreBootRefusal extends Error {
  constructor(
    msg: 'restored_json_unreadable' | 'restored_db_short',
    readonly fix: string,
  ) {
    super(msg);
    this.name = 'RestoreBootRefusal';
  }
}

/** boot step 1, before the migrations: null = no restore to finish */
export function checkRestoredJson(dataDir: string): RestoredJson | null {
  const r = readRestoredJson(dataDir);
  if (r === 'bad') throw new RestoreBootRefusal('restored_json_unreadable', 'pos-hub restore <the same files>');
  return r;
}

/** boot step 1, before the migrations, once the DB is open: the restored DB is not shorter than the backup */
export function checkRestoredLength(db: Database.Database, restored: RestoredJson): void {
  const hasEvents = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'events'`).get() !== undefined;
  const max = hasEvents ? ((db.prepare('SELECT COALESCE(MAX(seq), 0) FROM events').pluck().get() as number) ?? 0) : 0;
  if (max < restored.backup_max_seq) {
    throw new RestoreBootRefusal('restored_db_short', 'pos-hub restore <the same files> (or the installer again after a go-back)');
  }
}

/** after boot step 4: HubRestored once per restore_id, then restored.json is deleted */
export function writeHubRestored(o: {
  db: Database.Database;
  writer: Writer;
  branchId: string;
  dataDir: string;
  restored: RestoredJson;
  now: () => number;
  fsyncDir: (dir: string) => void;
}): void {
  const r = o.restored;
  const exists = o.db
    .prepare(
      `SELECT 1 FROM events WHERE stream_type = 'hub' AND stream_id = ? AND event_type = 'HubRestored' AND json_extract(payload, '$.restore_id') = ? LIMIT 1`,
    )
    .get(o.branchId, r.restore_id);
  if (exists === undefined) {
    o.writer.run((tx) => {
      const draft: EventDraft = {
        stream_type: 'hub',
        stream_id: o.branchId,
        event_type: 'HubRestored',
        schema_version: 1,
        payload: { restore_id: r.restore_id, source: r.mode, hold: r.hold, restored_max_seq: r.backup_max_seq, backup_at: r.backup_at, prior: r.prior },
        occurred_at: o.now(),
        actor_id: null,
        device_id: 'hub',
      };
      tx.append([draft]);
    });
  }
  rmSync(join(o.dataDir, 'restored.json'), { force: true });
  o.fsyncDir(o.dataDir);
}

/** A24d (HA16-8): the newest `HubRestored` of this branch's stream `hub` — `events_stream` (stream_type, stream_id, seq), newest first */
export const HOLD_RESTORED_SQL = `SELECT seq, payload FROM events WHERE stream_type = 'hub' AND stream_id = ? AND event_type = 'HubRestored' ORDER BY seq DESC LIMIT 1`;
/** A24d: a `RestoreConfirmed` after it — `events_stream` (stream_type, stream_id, seq > ?) */
export const HOLD_CONFIRMED_SQL = `SELECT 1 FROM events WHERE stream_type = 'hub' AND stream_id = ? AND event_type = 'RestoreConfirmed' AND seq > ? LIMIT 1`;

export interface HeldRestore {
  seq: number;
  restore_id: string;
  backup_at: number;
  prior: RestorePrior;
}

/** A24d: read once at boot (stream `hub` of this branch, newest first, two index lookups); null = not held */
export function readRestoreHold(db: Database.Database, branchId: string): HeldRestore | null {
  const last = db.prepare(HOLD_RESTORED_SQL).get(branchId) as { seq: number; payload: string } | undefined;
  if (last === undefined) return null;
  const p = JSON.parse(last.payload) as HubRestoredPayload;
  if (!p.hold) return null;
  if (db.prepare(HOLD_CONFIRMED_SQL).get(branchId, last.seq) !== undefined) return null;
  return { seq: last.seq, restore_id: p.restore_id, backup_at: p.backup_at, prior: p.prior };
}
