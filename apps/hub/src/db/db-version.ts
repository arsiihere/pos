/// <reference types="node" />
import { join } from 'node:path';
import { loadHubConfig } from '../config/load.js';
import { dbFileMissing, openReadOnly } from './connection.js';

// 10 v0.20 I-3 step d, A10, A3g (HA13-1, HA14-1, HA15-1): `hub.mjs db-version` — read-only, through SQLite (a WAL newer
// than the header counts). Prints `missing` (exit 0) for a missing / 0-byte DB or one without any event; else one JSON
// line `{ user_version, schema_versions: { <event_type>: <newest schema_version> } }`. Never creates or migrates.

export type DbVersion = 'missing' | { user_version: number; schema_versions: Record<string, number> };

export function readDbVersion(path: string): DbVersion {
  if (dbFileMissing(path)) return 'missing';
  const db = openReadOnly(path);
  try {
    const userVersion = Number(db.pragma('user_version', { simple: true }));
    const table = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'events'`).get();
    if (table === undefined) return 'missing';
    const rows = db.prepare('SELECT event_type, MAX(schema_version) AS v FROM events GROUP BY event_type ORDER BY event_type').all() as Array<{
      event_type: string;
      v: number;
    }>;
    if (rows.length === 0) return 'missing';
    return { user_version: userVersion, schema_versions: Object.fromEntries(rows.map((r) => [r.event_type, r.v])) };
  } finally {
    db.close();
  }
}

/** The `db-version` subcommand (src/cli.ts). */
export function runDbVersion(o: { configPath: string; out: NodeJS.WritableStream }): void {
  const config = loadHubConfig(o.configPath);
  const result = readDbVersion(join(config.data_dir, 'hub.sqlite'));
  o.out.write(`${result === 'missing' ? 'missing' : JSON.stringify(result)}\n`);
}
