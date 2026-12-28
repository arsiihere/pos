/// <reference types="node" />
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { fixedClock, T } from '../../src/lib/clock';
import { freshDb } from '../helpers/db';

// ⚠️ 05 v1.0.41 DB-9 (owner R7), test #65t (migration half): the petty_cash rebuild that lets kind 'drop' in and adds
// `bag_no`. Lane C numbers it 0030; it is 0032 in the merged build (after 0030_billing_desk / 0031_billing_returns).
const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const MIGRATION = readdirSync(migrations).find((n) => n.endsWith('_petty_drop.sql'))!;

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

const insertPetty = (db: Database.Database, row: Record<string, unknown>) => {
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO petty_cash (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row);
};

describe('[05 v1.0.41 DB-9, #65t] hub migration _petty_drop', () => {
  it('a database before it keeps every petty row as it was; kind drop and bag_no are accepted after; other kinds still refused; the two indexes are back; re-run is a no-op', async () => {
    const fx = freshDb();
    cleanups.push(fx.cleanup);
    const { db, dir } = fx;
    await runMigrations(db, { dir: copyBefore(dir), clock: fixedClock(T) });
    expect(() => insertPetty(db, { entry_id: 'X', shift_id: 'SH1', kind: 'drop', amount_minor: 1, at: 1 })).toThrow(/CHECK constraint failed/);
    insertPetty(db, { entry_id: 'E1', shift_id: 'SH1', kind: 'advance', amount_minor: 300, category_id: 'staff_advance', advance_staff_id: 'S2', at: 5, settled_at: 9, settled_shift_id: 'SH2', spent_minor: 200, returned_minor: 100 });
    insertPetty(db, { entry_id: 'E2', shift_id: 'SH1', kind: 'out', amount_minor: 50, category_id: 'supplies', at: 6 });
    const before = db.prepare('SELECT * FROM petty_cash ORDER BY entry_id').all();

    const from = Number(db.pragma('user_version', { simple: true }));
    const result = await runMigrations(db, { dir: migrations, clock: fixedClock(T) });
    expect(result.applied).toContain(MIGRATION);
    expect(result.from).toBe(from);

    expect(db.prepare('SELECT * FROM petty_cash ORDER BY entry_id').all()).toEqual(before.map((r) => ({ ...(r as object), bag_no: null, supplier_id: null, reverses_entry_id: null /* ⚠️ 14 v0.3 §5: 0053 */ })));
    insertPetty(db, { entry_id: 'E3', shift_id: 'SH1', kind: 'drop', amount_minor: 5_000_000, bag_no: 'B-07', at: 7 });
    expect(db.prepare(`SELECT kind, bag_no, category_id FROM petty_cash WHERE entry_id = 'E3'`).get()).toEqual({ kind: 'drop', bag_no: 'B-07', category_id: null });
    expect(() => insertPetty(db, { entry_id: 'E4', shift_id: 'SH1', kind: 'refund', amount_minor: 1, at: 1 })).toThrow(/CHECK constraint failed/);
    expect(() => insertPetty(db, { entry_id: 'E5', shift_id: 'SH1', kind: 'drop', amount_minor: 0, at: 1 })).toThrow(/CHECK constraint failed/);

    const ix = (db.pragma('index_list(petty_cash)') as Array<{ name: string; unique: number; partial: number }>).filter((i) => !i.name.startsWith('sqlite_')).map((i) => [i.name, i.partial]).sort();
    expect(ix).toEqual([['petty_cash_open', 1], ['petty_cash_shift', 0]]);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name LIKE 'petty_cash%' ORDER BY name`).pluck().all()).toEqual(['petty_cash', 'petty_cash_open', 'petty_cash_shift']);
    const to = result.to;
    expect(await runMigrations(db, { dir: migrations, clock: fixedClock(T + 1) })).toEqual({ from: to, to, applied: [] });
  });
});
