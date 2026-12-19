/// <reference types="node" />
import { join } from 'node:path';
import { registered } from '@pos/events';
import { loadHubConfig } from '../config/load.js';
import { dbFileMissing, openReadOnly } from './connection.js';

// 10 v0.20 I-3 step d, A10, A3g (HA9-11, HA13-1, HA14-1, HA15-1): `hub.mjs db-version` — read-only, through SQLite (a
// WAL newer than the header counts). Never creates or migrates. Always exits 0 with one JSON line (status AD-8):
//   { "missing": true }  — a missing / 0-byte DB or one without any event (A3g: not version 0)
//   { "missing": false, "user_version": N, "unknown_event_versions": [{ "type", "schema_version" }], "schema_versions" }
// `unknown_event_versions` = the newest `schema_version` per event type that **this build's** registry does not know
// (the go-back runs it on the old build: any entry → "call support", HA9-11); `schema_versions` is detail only.

export interface UnknownEventVersion {
  type: string;
  schema_version: number;
}

export type DbVersion =
  | { missing: true }
  | { missing: false; user_version: number; unknown_event_versions: UnknownEventVersion[]; schema_versions: Record<string, number> };

const known = (type: string, version: number): boolean => {
  try {
    registered(type, version);
    return true;
  } catch {
    return false;
  }
};

export function readDbVersion(path: string, isKnown: (type: string, version: number) => boolean = known): DbVersion {
  if (dbFileMissing(path)) return { missing: true };
  const db = openReadOnly(path);
  try {
    const userVersion = Number(db.pragma('user_version', { simple: true }));
    const table = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'events'`).get();
    if (table === undefined) return { missing: true };
    const rows = db.prepare('SELECT event_type, MAX(schema_version) AS v FROM events GROUP BY event_type ORDER BY event_type').all() as Array<{
      event_type: string;
      v: number;
    }>;
    if (rows.length === 0) return { missing: true };
    return {
      missing: false,
      user_version: userVersion,
      unknown_event_versions: rows.filter((r) => !isKnown(r.event_type, r.v)).map((r) => ({ type: r.event_type, schema_version: r.v })),
      schema_versions: Object.fromEntries(rows.map((r) => [r.event_type, r.v])),
    };
  } finally {
    db.close();
  }
}

/** The `db-version` subcommand (src/cli.ts). */
export function runDbVersion(o: { configPath: string; out: NodeJS.WritableStream }): void {
  const config = loadHubConfig(o.configPath);
  o.out.write(`${JSON.stringify(readDbVersion(join(config.data_dir, 'hub.sqlite')))}\n`);
}
