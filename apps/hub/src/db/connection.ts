/// <reference types="node" />
import { statSync } from 'node:fs';
import Database from 'better-sqlite3';

/**
 * 10 v0.20 A3g (HA13-1, HA14-1): the live DB of a provisioned hub is missing or 0 bytes. Nothing was created; the
 * operator restores the last backup pair. Boot, `issue-admin-bootstrap` and `app-release` exit 1 with this.
 */
export class DbMissingError extends Error {
  readonly fix = 'pos-hub restore <backup pair>';
  constructor(readonly path: string) {
    super('db_missing');
    this.name = 'DbMissingError';
  }
}

/** A3g: a missing or 0-byte file is "no DB" (SQLite would turn a 0-byte file into a new, empty DB) */
export function dbFileMissing(path: string): boolean {
  try {
    return statSync(path).size === 0;
  } catch {
    return true;
  }
}

/**
 * A3g: `create` defaults to false — a missing or 0-byte file throws `DbMissingError` and nothing is created. Only the
 * setup phase (config not provisioned) and tests that make a new DB pass `create: true`.
 */
export function openDb(path: string, opts: { create?: boolean } = {}): Database.Database {
  if (opts.create !== true && dbFileMissing(path)) throw new DbMissingError(path);
  const db = new Database(path, { fileMustExist: opts.create !== true });
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

export function openReadOnly(path: string): Database.Database {
  const db = new Database(path, { readonly: true });
  db.pragma('busy_timeout = 5000');
  return db;
}

/**
 * A3g second guard (HA15-4), before the migrations: the DB holds this branch's `HubProvisioned` (setup writes it
 * before the config; a restored DB carries it). No `events` table counts as none.
 */
export function hasHubProvisioned(db: Database.Database, branchId: string): boolean {
  const table = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'events'`).get();
  if (table === undefined) return false;
  const row = db
    .prepare(`SELECT 1 FROM events WHERE branch_id = ? AND stream_type = 'hub' AND event_type = 'HubProvisioned' LIMIT 1`)
    .get(branchId);
  return row !== undefined;
}
