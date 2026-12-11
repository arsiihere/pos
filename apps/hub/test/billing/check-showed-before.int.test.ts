import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CHECK_SHOWED_BEFORE } from '../../src/billing/check-printed';
import { fileURLToPath } from 'node:url';
import { runMigrations } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { freshDb } from '../helpers/db';

// 07 v0.9.1 §4.3 row 8, §3.6 E6 (N-5): "the line was on a printed check before the void" — some ACKED check print of the
// bill was acked before the void (t) AND that print's job was created at or after the line was added (the paper shows it).

let h: ReturnType<typeof freshDb>;
beforeEach(async () => {
  h = freshDb();
  await runMigrations(h.db, { dir: fileURLToPath(new URL('../../src/db/migrations', import.meta.url)), clock: fixedClock(1_761_000_000_000) });
});
afterEach(() => h.cleanup());

function job(id: string, bill_id: string, created_at: number, acked_at: number | null): void {
  h.db.prepare(`INSERT INTO print_jobs (job_id, kind, printer_id, payload, created_at, sent_at, acked_at) VALUES (?, 'document', 'P1', '{}', ?, ?, ?)`).run(id, created_at, created_at, acked_at);
  h.db.prepare(`INSERT INTO bill_print_jobs (job_id, bill_id, doc_kind, ref_id, created_at) VALUES (?, ?, 'check', NULL, ?)`).run(id, bill_id, created_at);
}

function showed(bill_id: string, added: number, t: number): number {
  const sql = `SELECT ${CHECK_SHOWED_BEFORE('b', ':added', ':t')} AS v FROM (SELECT :bill_id AS bill_id) b`;
  return (h.db.prepare(sql).get({ bill_id, added, t }) as { v: number }).v;
}

describe('[07 T7] CHECK_SHOWED_BEFORE (05 patch, 07 §4.3)', () => {
  it('print → void → reprint: the voided line was on the first acked check', () => {
    job('J1', 'B1', 1_000, 1_100); // line added at 500, printed (created 1 000, acked 1 100)
    job('J2', 'B1', 3_000, 3_100); // the reprint after the void
    expect(showed('B1', 500, 2_000)).toBe(1);
  });

  it('print → line added → void: the paper never showed the line', () => {
    job('J1', 'B1', 1_000, 1_100);
    expect(showed('B1', 1_500, 2_000)).toBe(0);
  });

  it('a tap with no print ack does not count', () => {
    job('J1', 'B1', 1_000, null);
    expect(showed('B1', 500, 2_000)).toBe(0);
  });

  it('an ack after the void does not count, nor another bill', () => {
    job('J1', 'B1', 1_000, 2_500);
    job('J2', 'B2', 1_000, 1_100);
    expect(showed('B1', 500, 2_000)).toBe(0);
  });
});
