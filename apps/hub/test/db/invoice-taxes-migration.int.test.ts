import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { fixedClock, T } from '../../src/lib/clock';
import { freshDb } from '../helpers/db';
import { INVOICE_TAXES_MIGRATION } from './invoice-taxes-0030';

// ⚠️ 05 v1.0.41 DB-26, DB-27 (lead answers 2 and 3): hub migration 0030_invoice_taxes_by_mode (0033 at merge) — the
// schema half. invoice_taxes re-keyed (invoice, profile, tax, mode group, rate), the old rows copied with their class as
// the group; bill_payments.tax_rate_bp added; the billing checkpoint deleted (the refold is in
// test/billing/desk-build-tax.int.test.ts, a real boot()).

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
type Col = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number };
const columns = (db: Database.Database, table: string) => db.pragma(`table_info(${table})`) as Col[];
const TAX_ROW = { invoice_id: 'I1', tax_profile_id: 'TP', tax_code: 'GST', payment_class: 'digital', seq: 1, compound: 0, label: 'GST', rate_bp: 500, base_minor: 100, tax_minor: 5, rate_ref: null };

function copyUpTo(parent: string, last: string): string {
  const target = join(parent, `migrations-${last}`);
  mkdirSync(target);
  for (const name of readdirSync(migrations)) {
    if (name.endsWith('.sql') && name.slice(0, 4) <= last.slice(0, 4)) copyFileSync(join(migrations, name), join(target, name));
  }
  return target;
}

describe('[05 v1.0.41 DB-26, DB-27] hub migration 0030_invoice_taxes_by_mode', () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    for (const c of cleanups.splice(0).reverse()) c();
  });

  it('[05 #65ap, #65aq] a 0029 database migrates to 0030: invoice_taxes keyed by mode group and rate, old rows kept (group = class); bill_payments.tax_rate_bp; only the billing checkpoint deleted; re-run is a no-op', async () => {
    const { db, dir, cleanup } = freshDb();
    cleanups.push(cleanup);
    await runMigrations(db, { dir: copyUpTo(dir, '0029'), clock: fixedClock(T) });
    const insert = (table: string, row: Record<string, unknown>) => {
      const cols = Object.keys(row);
      db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row);
    };
    insert('invoice_taxes', TAX_ROW);
    insert('invoice_taxes', { ...TAX_ROW, payment_class: 'cash', rate_bp: 1_600, tax_minor: 16 });
    insert('bill_payments', { payment_id: 'P1', bill_id: 'B1', split_no: 1, mode_id: 'card', payment_class: 'digital', direction: 'in', amount_minor: 100, tendered_minor: null, taken_by_staff_id: 'S', shift_id: 'SH1', added_at: 1 });
    const cp = db.prepare('INSERT INTO projection_checkpoints (branch_id, projection, last_seq) VALUES (?, ?, ?)');
    for (const projection of ['billing', 'orders', 'shifts', 'audit']) cp.run('branch-1', projection, 42);
    const others = db.prepare("SELECT * FROM projection_checkpoints WHERE projection <> 'billing' ORDER BY projection").all();

    expect(await runMigrations(db, { dir: copyUpTo(dir, '0030'), clock: fixedClock(T) })).toEqual({ from: 29, to: 30, applied: [INVOICE_TAXES_MIGRATION] });
    const pk = columns(db, 'invoice_taxes').filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    expect(pk).toEqual(['invoice_id', 'tax_profile_id', 'tax_code', 'mode_group', 'rate_bp']);
    expect(columns(db, 'invoice_taxes').find((c) => c.name === 'mode_group')).toMatchObject({ type: 'TEXT', notnull: 1 });
    expect(db.prepare('SELECT payment_class, mode_group, rate_bp, tax_minor FROM invoice_taxes ORDER BY payment_class').all()).toEqual([
      { payment_class: 'cash', mode_group: 'cash', rate_bp: 1_600, tax_minor: 16 },
      { payment_class: 'digital', mode_group: 'digital', rate_bp: 500, tax_minor: 5 },
    ]);
    // two modes of one class, and one mode at two rates: separate rows (never summed)
    insert('invoice_taxes', { ...TAX_ROW, mode_group: 'card', rate_bp: 500 });
    insert('invoice_taxes', { ...TAX_ROW, mode_group: 'jazzcash', rate_bp: 400 });
    insert('invoice_taxes', { ...TAX_ROW, mode_group: 'card', rate_bp: 400 });
    expect(() => insert('invoice_taxes', { ...TAX_ROW, mode_group: 'card', rate_bp: 400 })).toThrow(/UNIQUE constraint failed/);
    expect(() => insert('invoice_taxes', { ...TAX_ROW, invoice_id: 'I2', mode_group: 'card', rate_bp: 10_001 })).toThrow(/CHECK constraint failed/);

    expect(columns(db, 'bill_payments').find((c) => c.name === 'tax_rate_bp')).toMatchObject({ type: 'INTEGER', notnull: 0, dflt_value: null });
    expect(db.prepare("SELECT tax_rate_bp FROM bill_payments WHERE payment_id = 'P1'").pluck().get(), 'an older payment has none').toBeNull();
    const pay = db.prepare('UPDATE bill_payments SET tax_rate_bp = ? WHERE payment_id = ?');
    pay.run(0, 'P1');
    pay.run(10_000, 'P1');
    expect(() => pay.run(10_001, 'P1')).toThrow(/CHECK constraint failed/);
    expect(() => pay.run(-1, 'P1')).toThrow(/CHECK constraint failed/);

    expect(db.prepare("SELECT last_seq FROM projection_checkpoints WHERE projection = 'billing'").get()).toBeUndefined();
    expect(db.prepare("SELECT * FROM projection_checkpoints WHERE projection <> 'billing' ORDER BY projection").all()).toEqual(others);
    expect(await runMigrations(db, { dir: copyUpTo(dir, '0030b'), clock: fixedClock(T + 1) })).toEqual({ from: 30, to: 30, applied: [] });
  });
});
