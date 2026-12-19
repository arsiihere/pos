/* global process */
// 10 §11 spike S3, A7: copied beside hub.mjs in a copy of the packaged win32 folder and run with its pos-hub.exe;
// loads both natives from that folder's node_modules and uses each once. Prints one JSON line.
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const result = { node: process.version, execPath: process.execPath };
try {
  const Database = require('better-sqlite3');
  const dir = mkdtempSync(join(process.env.POS_SPIKE_TMP ?? tmpdir(), 'natives-'));
  const db = new Database(join(dir, 't.sqlite'));
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL');
  db.exec('create table t (x)');
  db.prepare('insert into t values (?)').run(1);
  result.sqlite = `ok ${db.prepare('select sqlite_version() v').get().v} from ${require.resolve('better-sqlite3')}`;
  db.close();
  rmSync(dir, { recursive: true, force: true });
} catch (error) {
  result.sqlite = `error: ${error.message}`;
}
try {
  const argon2 = require('@node-rs/argon2');
  const hash = await argon2.hash('1234');
  const good = await argon2.verify(hash, '1234');
  result.argon2 = good ? 'ok hash + verify' : 'error: verify false';
} catch (error) {
  result.argon2 = `error: ${error.message}`;
}
process.stdout.write(`${JSON.stringify(result)}\n`);
