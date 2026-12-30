import type Database from 'better-sqlite3';
import type { Writer } from '../engine-host/writer.js';

// 02q §5.1, §7.4: thirty days after a visit its names, carts and phones are gone. An order that a phone sent still says
// so: its member's row stays without a name, and with it the row of its visit, which names nobody.

export const GUESTS_KEPT_MS = 30 * 86_400_000;
const BATCH = 500;

const OLD = `SELECT visit_id FROM qr_visits WHERE state = 'ENDED' AND ended_at < @before`;
const STEPS = [
  { from: 'qr_carts', key: 'visit_id', where: `visit_id IN (${OLD})` },
  { from: 'qr_members', key: 'member_id', where: `visit_id IN (${OLD}) AND member_id NOT IN (SELECT guest_member_id FROM orders WHERE guest_member_id IS NOT NULL)` },
  { from: 'qr_visits', key: 'visit_id', where: `visit_id IN (${OLD}) AND NOT EXISTS (SELECT 1 FROM qr_members m WHERE m.visit_id = qr_visits.visit_id)` },
];
const NAMED = `visit_id IN (${OLD}) AND name IS NOT NULL`;

export function purgeGuests(deps: { db: Database.Database; writer: Writer }, now: number): number {
  const before = now - GUESTS_KEPT_MS;
  let done = 0;
  const batches = (probe: string, change: string): void => {
    while (deps.db.prepare(probe).get({ before }) !== undefined) done += deps.writer.run((tx) => tx.db.prepare(change).run({ before }).changes).result;
  };
  for (const s of STEPS) batches(`SELECT 1 FROM ${s.from} WHERE ${s.where} LIMIT 1`, `DELETE FROM ${s.from} WHERE ${s.key} IN (SELECT ${s.key} FROM ${s.from} WHERE ${s.where} LIMIT ${BATCH})`);
  batches(`SELECT 1 FROM qr_members WHERE ${NAMED} LIMIT 1`, `UPDATE qr_members SET name = NULL WHERE member_id IN (SELECT member_id FROM qr_members WHERE ${NAMED} LIMIT ${BATCH})`);
  return done;
}
