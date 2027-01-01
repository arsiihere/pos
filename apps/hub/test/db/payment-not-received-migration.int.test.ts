/// <reference types="node" />
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { fixedClock, T } from '../../src/lib/clock';
import { freshDb } from '../helpers/db';

// ⚠️ 05 v1.0.50 S5 (owner 2026-11-30 DESK simplify): "Not received" marks the wallet payment (PaymentVerified v2
// { outcome: 'not_received' }); the payment_verifications rebuild lets the outcome in, every row kept.
const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const MIGRATION = readdirSync(migrations).find((n) => n.endsWith('_payment_not_received.sql'))!;

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function copyBefore(parent: string): string {
  const target = join(parent, 'migrations-before');
  mkdirSync(target);
  for (const name of readdirSync(migrations)) if (name.endsWith('.sql') && name < MIGRATION) copyFileSync(join(migrations, name), join(target, name));
  return target;
}

const insert = (db: Database.Database, payment_id: string, outcome: string) =>
  db.prepare('INSERT INTO payment_verifications (payment_id, outcome, by_staff_id, at, note_id) VALUES (?, ?, ?, ?, ?)').run(payment_id, outcome, 'S1', 5, null);

describe('[05 v1.0.50 S5] hub migration _payment_not_received', () => {
  it('a database before it keeps every answer as it was; not_received is accepted after; other outcomes still refused; re-run is a no-op', async () => {
    const fx = freshDb();
    cleanups.push(fx.cleanup);
    const { db, dir } = fx;
    await runMigrations(db, { dir: copyBefore(dir), clock: fixedClock(T) });
    expect(() => insert(db, 'X', 'not_received')).toThrow(/CHECK constraint failed/);
    insert(db, 'P1', 'verified');
    insert(db, 'P2', 'flagged');
    // ⚠️ 12r v0.10 §5: 0061 adds three columns, 0066 two, empty on these answers
    const before = db.prepare('SELECT *, NULL AS charge, NULL AS cashier_from, NULL AS cashier_until, NULL AS given_back_minor, NULL AS cashier_minor FROM payment_verifications ORDER BY payment_id').all();

    const result = await runMigrations(db, { dir: migrations, clock: fixedClock(T) });
    expect(result.applied).toContain(MIGRATION);
    expect(db.prepare('SELECT * FROM payment_verifications ORDER BY payment_id').all()).toEqual(before);
    insert(db, 'P3', 'not_received');
    expect(db.prepare(`SELECT outcome FROM payment_verifications WHERE payment_id = 'P3'`).pluck().get()).toBe('not_received');
    expect(() => insert(db, 'P4', 'lost')).toThrow(/CHECK constraint failed/);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name LIKE 'payment_verifications%' AND type = 'table' ORDER BY name`).pluck().all()).toEqual(['payment_verifications']);
    const to = result.to;
    expect(await runMigrations(db, { dir: migrations, clock: fixedClock(T + 1) })).toEqual({ from: to, to, applied: [] });
  });
});
