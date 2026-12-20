/// <reference types="node" />
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { dbFileMissing, openDb } from '../db/connection.js';
import { EMPTY_PRIOR, mergePrior, readRestoredJson, type Prior } from './files.js';

// 10 v0.20 A24-S S3 / S4 / S7a, A24a: what the restore reads from a DB. A data set of this PC is read only through a
// **copy** of its DB files (`hub.sqlite`, `-wal`, `-shm`) in `staged_dir.tmp/check-<name>/`, one at a time, each copy
// deleted before the next (HA9-9): the live files are never opened, so not even `-shm` changes.

export const DB_FILES = ['hub.sqlite', 'hub.sqlite-wal', 'hub.sqlite-shm'] as const;

/** the invoice events (A24a "invoice events"): the two that take a number (05 B-1) */
export const INVOICE_EVENTS = ['InvoiceIssued', 'InvoiceCredited'] as const;

export interface DbFacts {
  user_version: number;
  integrity: string;
  /** the branches the events belong to */
  branches: string[];
  max_seq: number;
  newest: { event_id: string; recorded_at: number } | null;
  prior: Prior;
  /** A24d: the newest `HubRestored` (any restore id) and whether the set is held */
  held: boolean;
  restored_ids: string[];
}

/** `user_version` from the header only (S7a: the running build never opens a DB newer than itself) */
export function headerUserVersion(path: string): number | null {
  try {
    const fd = openSync(path, 'r');
    try {
      const buf = Buffer.alloc(100);
      if (readSync(fd, buf, 0, 100, 0) < 100) return null;
      if (buf.subarray(0, 16).toString('latin1') !== 'SQLite format 3\u0000') return null;
      return buf.readUInt32BE(60);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

const tableExists = (db: Database.Database, name: string): boolean =>
  db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) !== undefined;

/** reads a DB (a copy, or a staged / decrypted file this restore owns); throws when it cannot be read */
export function readDbFacts(path: string): DbFacts {
  if (dbFileMissing(path)) throw new Error('no_db');
  const db = openDb(path);
  try {
    const integrity = String(db.pragma('integrity_check', { simple: true }));
    const user_version = Number(db.pragma('user_version', { simple: true }));
    if (!tableExists(db, 'events')) {
      return { user_version, integrity, branches: [], max_seq: 0, newest: null, prior: EMPTY_PRIOR, held: false, restored_ids: [] };
    }
    const branches = (db.prepare('SELECT DISTINCT branch_id FROM events').pluck().all() as string[]).sort();
    const newestRow = db.prepare('SELECT event_id, recorded_at, seq FROM events ORDER BY seq DESC LIMIT 1').get() as
      | { event_id: string; recorded_at: number; seq: number }
      | undefined;
    return {
      user_version,
      integrity,
      branches,
      max_seq: newestRow?.seq ?? 0,
      newest: newestRow === undefined ? null : { event_id: newestRow.event_id, recorded_at: newestRow.recorded_at },
      prior: dbPrior(db),
      ...holdOf(db),
    };
  } finally {
    db.close();
  }
}

/** S4: per series the highest invoice number and stored floor (no table → null), plus the newest HubRestored's prior */
function dbPrior(db: Database.Database): Prior {
  let prior: Prior = { sale: { max: null, floor: null }, credit: { max: null, floor: null }, unread: [] };
  if (tableExists(db, 'invoices')) {
    for (const series of ['sale', 'credit'] as const) {
      const max = db.prepare('SELECT MAX(number) FROM invoices WHERE series = ?').pluck().get(series) as number | null;
      prior[series].max = max ?? null;
    }
  }
  if (tableExists(db, 'invoice_number_floors')) {
    for (const series of ['sale', 'credit'] as const) {
      const floor = db.prepare('SELECT MAX(floor) FROM invoice_number_floors WHERE series = ?').pluck().get(series) as number | null;
      prior[series].floor = floor ?? null;
    }
  }
  const restored = db
    .prepare(`SELECT payload FROM events WHERE stream_type = 'hub' AND event_type = 'HubRestored' ORDER BY seq DESC LIMIT 1`)
    .pluck()
    .get() as string | undefined;
  if (restored !== undefined) prior = mergePrior(prior, (JSON.parse(restored) as { prior: Prior }).prior);
  return prior;
}

/** A24d: held = the newest `HubRestored` says `hold: true` and no `RestoreConfirmed` came after it */
function holdOf(db: Database.Database): { held: boolean; restored_ids: string[] } {
  const rows = db
    .prepare(`SELECT seq, payload FROM events WHERE stream_type = 'hub' AND event_type = 'HubRestored' ORDER BY seq`)
    .all() as Array<{ seq: number; payload: string }>;
  const restored_ids = rows.map((r) => (JSON.parse(r.payload) as { restore_id: string }).restore_id);
  const last = rows.at(-1);
  if (last === undefined || !(JSON.parse(last.payload) as { hold: boolean }).hold) return { held: false, restored_ids };
  const confirmed = db
    .prepare(`SELECT 1 FROM events WHERE stream_type = 'hub' AND event_type = 'RestoreConfirmed' AND seq > ? LIMIT 1`)
    .get(last.seq);
  return { held: confirmed === undefined, restored_ids };
}

/** A24a: does the DB hold this event (the file's newest event)? */
export function hasEvent(path: string, eventId: string): boolean {
  const db = openDb(path);
  try {
    return db.prepare('SELECT 1 FROM events WHERE event_id = ?').get(eventId) !== undefined;
  } finally {
    db.close();
  }
}

/** A24a: person events (A15a) and invoice events above `seq` */
export function newerEvents(path: string, seq: number): { person: number; invoice: number; other: number; last_at: number | null } {
  const db = openDb(path);
  try {
    const row = db
      .prepare(
        `SELECT
           SUM(CASE WHEN event_type IN ('InvoiceIssued','InvoiceCredited') THEN 1 ELSE 0 END) AS invoice,
           SUM(CASE WHEN event_type NOT IN ('InvoiceIssued','InvoiceCredited') AND (device_id <> 'hub' OR actor_id IS NOT NULL) THEN 1 ELSE 0 END) AS person,
           COUNT(*) AS total,
           MAX(recorded_at) AS last_at
         FROM events WHERE seq > ?`,
      )
      .get(seq) as { invoice: number | null; person: number | null; total: number; last_at: number | null };
    const invoice = row.invoice ?? 0;
    const person = row.person ?? 0;
    return { person, invoice, other: row.total - invoice - person, last_at: row.last_at };
  } finally {
    db.close();
  }
}

/** the event ids of `path` missing from `backup` (S4's count of events the backup lacks), and its last time */
export function eventsNotIn(path: string, backup: string): { count: number; last_at: number | null } {
  const db = openDb(path);
  try {
    db.prepare('ATTACH DATABASE ? AS b').run(backup);
    const row = db
      .prepare('SELECT COUNT(*) AS n, MAX(recorded_at) AS last_at FROM main.events WHERE event_id NOT IN (SELECT event_id FROM b.events)')
      .get() as { n: number; last_at: number | null };
    return { count: row.n, last_at: row.last_at };
  } finally {
    db.close();
  }
}

/** copies a data set's DB files into `dst` (S4: never open the live files) */
export function copyDbSet(src: string, dst: string): string {
  rmSync(dst, { recursive: true, force: true });
  mkdirSync(dst, { recursive: true });
  for (const name of DB_FILES) if (existsSync(join(src, name))) copyFileSync(join(src, name), join(dst, name));
  return join(dst, 'hub.sqlite');
}

/** S4: every `data` / `data-*` folder under home except names ending in `.tmp` (HA12-7) */
export function dataSets(home: string): string[] {
  if (!existsSync(home)) return [];
  return readdirSync(home)
    .filter((n) => (n === 'data' || n.startsWith('data-')) && !n.endsWith('.tmp'))
    .filter((n) => {
      try {
        return statSync(join(home, n)).isDirectory();
      } catch {
        return false;
      }
    })
    .sort()
    .map((n) => join(home, n));
}

/** the size of a set's DB files (S3's disk check: "the largest data set on this PC") */
export function dbSetBytes(dir: string): number {
  let n = 0;
  for (const name of DB_FILES) {
    try {
      n += statSync(join(dir, name)).size;
    } catch {
      // absent
    }
  }
  return n;
}

/** S4 / A24a: a set's `restored.json` adds its prior (a restore not yet booted); unreadable → named in unread */
export function restoredJsonPrior(dir: string): { prior: Prior; hold: boolean; bad: boolean } {
  const r = readRestoredJson(dir);
  if (r === null) return { prior: EMPTY_PRIOR, hold: false, bad: false };
  if (r === 'bad') return { prior: { ...EMPTY_PRIOR, unread: [`${dir}/restored.json`] }, hold: true, bad: true };
  return { prior: r.prior, hold: r.hold, bad: false };
}
