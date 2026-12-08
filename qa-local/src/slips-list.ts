/// <reference types="node" />
import { existsSync, readdirSync } from 'node:fs';
import { SLIPS } from './env';
import { hubSqlite } from './hubdb';

// QA-only (`qa.sh slips [n]`, QA17: the printer roll is out, every slip is checked as text): the newest n slip files
// (default 20) in qa-local/slips/, newest first, as `<number>  <time>  <file>`; then the hub's print jobs against the slip
// files, so a job that never became a text slip shows up. Reads only. DEMO DATA.

const n = Math.max(1, Number(process.argv[2] ?? 20) || 20);
const files = existsSync(SLIPS) ? readdirSync(SLIPS).filter((f) => /^\d{6}-\d{3,}-.*\.txt$/.test(f)) : [];
// the slip number is the file's own running number (<HHMMSS>-<n>-…); sort by it, newest first
const num = (f: string) => Number(f.split('-')[1]);
const newest = [...files].sort((a, b) => num(b) - num(a)).slice(0, n);
console.log(`newest ${newest.length} of ${files.length} slips in ${SLIPS}/ (newest first; full text: qa.sh dump-slips)`);
for (const f of newest) {
  const t = f.slice(0, 6);
  console.log(`  #${String(num(f)).padStart(3, '0')}  ${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}  ${f}`);
}

// every print job the hub made, against the slip files (each acknowledged or failed job of the fake printers is one file;
// the USB printer, when one is set up, writes its own -USB copies)
try {
  const db = hubSqlite();
  try {
    const rows = db
      .prepare(
        `SELECT kind, SUM(acked_at IS NOT NULL) AS printed, SUM(acked_at IS NULL AND cancelled_at IS NULL) AS waiting,
                SUM(cancelled_at IS NOT NULL) AS cancelled, COUNT(*) AS jobs
           FROM print_jobs GROUP BY kind ORDER BY kind`,
      )
      .all() as Array<{ kind: string; printed: number; waiting: number; cancelled: number; jobs: number }>;
    const total = rows.reduce((s, r) => s + r.jobs, 0);
    const printed = rows.reduce((s, r) => s + r.printed, 0);
    const waiting = rows.reduce((s, r) => s + r.waiting, 0);
    console.log(`hub print jobs: ${total} (${rows.map((r) => `${r.kind} ${r.jobs}`).join(' · ')})`);
    console.log(`  printed ${printed} · not printed yet ${waiting} · cancelled ${total - printed - waiting} · slip files ${files.length}`);
    // a printed job is one file; a job still waiting has a -not-printed file once the hub tried it
    const notPrintedFiles = files.filter((f) => f.endsWith('-not-printed.txt')).length;
    if (files.length !== printed + notPrintedFiles) {
      console.log(`  CHECK: ${printed + notPrintedFiles} jobs printed or tried, ${files.length} files: a slip may be missing (qa.sh logs → slips.log)`);
    } else {
      console.log('  ok: every printed or tried job is a slip file');
    }
  } finally {
    db.close();
  }
} catch (e) {
  console.log(`hub print jobs: not readable (${(e as Error).message})`);
}
