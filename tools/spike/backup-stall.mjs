/* global process, setImmediate */
// 10 §11 spike S2 (A22a "S2 measures it"): a ~1 GB SQLite DB (WAL, synchronous=FULL, as the hub) and the hub's online
// backup (A19a: `db.backup()` through the writer connection) while a writer loop on that same connection writes one
// small transaction after another. Records the longest gap between two writes during the backup (the stall) and
// before it (the baseline). Run with the packaged pos-hub.exe, copied beside hub.mjs (its node_modules).
//   pos-hub.exe backup-stall.mjs <dir> [sizeMB]
import { createRequire } from 'node:module';
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ms, report } from './spike-lib.mjs';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const [dir, sizeArg = '1024'] = process.argv.slice(2);
const sizeMb = Number(sizeArg);
mkdirSync(dir, { recursive: true });
const file = join(dir, 'big.sqlite');
const dest = join(dir, 'big-backup.sqlite');
for (const f of [file, `${file}-wal`, `${file}-shm`, dest]) rmSync(f, { force: true });

try {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = OFF'); // fill fast, then FULL as the hub
  db.exec('create table blobs (id integer primary key, b blob); create table w (id integer primary key, at text, v blob)');
  let t = ms();
  const fill = db.prepare('insert into blobs (b) values (randomblob(65536))');
  const rows = sizeMb * 16;
  const batch = db.transaction((n) => {
    for (let i = 0; i < n; i++) fill.run();
  });
  for (let done = 0; done < rows; done += 512) batch(Math.min(512, rows - done));
  db.pragma('wal_checkpoint(TRUNCATE)');
  const fillMs = ms() - t;
  db.pragma('synchronous = FULL');
  const dbBytes = statSync(file).size;

  const write = db.prepare("insert into w (at, v) values (?, randomblob(200))");
  // one small transaction after another; every gap between two finished writes is kept
  const gaps = (durationMs, stopWhen) =>
    new Promise((resolve) => {
      let last = ms();
      const all = [];
      const end = ms() + durationMs;
      const tick = () => {
        write.run(new Date().toISOString());
        const now = ms();
        all.push(now - last);
        last = now;
        if (stopWhen ? stopWhen() : now > end) resolve(stats(all));
        else setImmediate(tick);
      };
      setImmediate(tick);
    });
  const stats = (all) => {
    const sorted = [...all].sort((a, b) => a - b);
    const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
    return { max: sorted.at(-1), p50: q(0.5), p99: q(0.99), over100: all.filter((g) => g > 100).length, count: all.length, top: sorted.slice(-5) };
  };

  await gaps(2000); // warm-up after the fill (first FULL commits, WAL growth)
  const baseline = await gaps(10_000);
  let done = false;
  t = ms();
  const backup = db.backup(dest).then(() => {
    done = true;
  });
  const during = await gaps(0, () => done);
  await backup;
  const backupMs = ms() - t;
  const destBytes = statSync(dest).size;
  db.close();
  const verify = new Database(dest, { readonly: true });
  const integrity = verify.pragma('quick_check', { simple: true });
  verify.close();
  report(
    'S2-backup-stall',
    integrity === 'ok' ? 'PASS' : 'FAIL',
    `${(dbBytes / 2 ** 20).toFixed(0)} MB DB: db.backup() ${backupMs} ms, writes during it: max gap ${during.max} ms, p99 ${during.p99}, p50 ${during.p50}, ${during.over100} gaps > 100 ms of ${during.count}; writes alone (10 s): max ${baseline.max}, p99 ${baseline.p99}, p50 ${baseline.p50}, ${baseline.over100} > 100 ms of ${baseline.count}; copy quick_check ${integrity}; fill ${fillMs} ms`,
    { db_bytes: dbBytes, dest_bytes: destBytes, fill_ms: fillMs, backup_ms: backupMs, during, baseline, integrity },
  );
} catch (error) {
  report('S2-backup-stall', 'FAIL', `error: ${error.message}`, { stack: error.stack });
}
for (const f of [file, `${file}-wal`, `${file}-shm`, dest]) rmSync(f, { force: true });
