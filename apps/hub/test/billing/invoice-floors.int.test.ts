import type { PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DomainError } from '@pos/domain';
import { nextInvoiceNumber } from '../../src/billing/invoice-number';
import { isRestoreHeld, setRestoreHeld } from '../../src/billing/restore-hold';
import { BILLING_EVENT_TYPES, billingProjection } from '../../src/billing/projections/billing';
import { createProjectionRegistry } from '../../src/projections/registry';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 05 v1.0.97 row B-1 (10 v0.19 A24e, §4.3 B-1): `AdvanceInvoiceNumbers { reason: 'restore', floors: { sale, credit } }`
// folded by `billing` into `invoice_number_floors (branch_id, series, floor)` (migration 0046), its only writer.
// Pins: the event adds 1 projection statement on its own append only.

let hub: TestHub;
let db: Database.Database;

beforeEach(async () => {
  hub = await createTestHub();
  db = hub.deps.db;
});

afterEach(async () => {
  setRestoreHeld(false);
  await hub.close();
});

const branch = () => hub.deps.config.provisioned!.branch_id;
const floors = () => db.prepare('SELECT branch_id, series, floor FROM invoice_number_floors ORDER BY series').all();

/** One writer transaction appending AdvanceInvoiceNumbers; every statement run inside the append, by its SQL. */
function advance(sale: number, credit: number): string[] {
  const runs: string[] = [];
  let recording = false;
  const prepare = db.prepare.bind(db);
  db.prepare = ((sql: string) => {
    const st = prepare(sql);
    for (const m of ['get', 'all', 'run'] as const) {
      const orig = st[m].bind(st) as (...a: unknown[]) => unknown;
      (st as unknown as Record<string, unknown>)[m] = (...a: unknown[]) => {
        if (recording) runs.push(sql.replace(/\s+/g, ' ').trim());
        return orig(...a);
      };
    }
    return st;
  }) as typeof db.prepare;
  try {
    hub.clock.advance(1_000);
    const now = hub.clock.branchNow();
    hub.deps.writer.run((tx) => {
      recording = true;
      tx.append([
        {
          stream_type: 'hub',
          stream_id: tx.branchId,
          event_type: 'AdvanceInvoiceNumbers',
          schema_version: 1,
          payload: { reason: 'restore', floors: { sale, credit } },
          occurred_at: now,
          actor_id: 'S_ADMIN',
          device_id: 'hub',
        },
      ]);
      recording = false;
    });
  } finally {
    db.prepare = prepare as typeof db.prepare;
  }
  return runs;
}

describe('[05 v1.0.97 B-1] invoice_number_floors projection', () => {
  it('[05 v1.0.97 B-1] AdvanceInvoiceNumbers is folded by billing: one row per series of the branch; a later one replaces the floors', () => {
    expect(BILLING_EVENT_TYPES).toContain('AdvanceInvoiceNumbers');
    expect(floors()).toEqual([]);
    advance(10_130, 10_007);
    expect(floors()).toEqual([
      { branch_id: branch(), series: 'credit', floor: 10_007 },
      { branch_id: branch(), series: 'sale', floor: 10_130 },
    ]);
    advance(30_500, 20_010);
    expect(floors()).toEqual([
      { branch_id: branch(), series: 'credit', floor: 20_010 },
      { branch_id: branch(), series: 'sale', floor: 30_500 },
    ]);
  });

  it('[05 v1.0.97 B-1 pins] its own append = 1 seq read + 1 event row + 1 projection statement (the floors upsert) + the checkpoint UPDATEs', () => {
    const runs = advance(10_130, 10_007);
    const others = runs.filter((sql) => !sql.startsWith('UPDATE projection_checkpoints'));
    expect(others).toHaveLength(3);
    expect(others[0]).toMatch(/^SELECT COALESCE\(MAX\(seq\), 0\) AS seq FROM events/);
    expect(others[1]).toMatch(/^INSERT INTO events/);
    expect(others[2]).toMatch(/^INSERT INTO invoice_number_floors/);
    // the fold alone: exactly 1 statement
    const event = db.prepare(`SELECT * FROM events WHERE event_type = 'AdvanceInvoiceNumbers'`).get() as Record<string, unknown>;
    const parsed = { ...event, payload: JSON.parse(event['payload'] as string) } as unknown as PosEvent;
    const counter = statementCounter(db);
    db.transaction(() => billingProjection().apply(db, parsed, 'live'))();
    expect(counter.count).toBe(1);
  });

  it('[05 v1.0.97 B-1] reset clears the floors; a rebuild of billing from seq 0 equals live', () => {
    advance(10_130, 10_007);
    advance(30_500, 20_010);
    const live = floors();
    billingProjection().reset!(db);
    expect(floors()).toEqual([]);
    db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'billing'`).run();
    const registry = createProjectionRegistry();
    registry.register(billingProjection());
    registry.catchUp(db, branch());
    expect(floors()).toEqual(live);
  });
});

/** A raw invoices row of `series` numbered `number` (only the NOT NULL columns; the numbering reads number and series). */
function invoiceRow(series: 'sale' | 'credit', number: number): void {
  db.prepare(
    `INSERT INTO invoices (invoice_id, series, number, invoice_ref, bill_id, split_no, business_date, issued_at, order_type, jurisdiction_id,
       adapter_key, currency_code, prices_include_tax, subtotal_minor, discount_minor, service_charge_minor, tax_minor, rounding_minor,
       total_minor, change_minor, payment_class, has_buyer_id, buyer_id_refused, closed_by, doc_json)
     VALUES (?, ?, ?, ?, 'B1', 1, '2025-10-20', 1, 'dine_in', 'PK', 'none', 'PKR', 1, 0, 0, 0, 0, 0, 0, 0, 'cash', 0, 0, 'S_CASH', '{}')`,
  ).run(`${series}-${number}`, series, number, `X${series}${number}`);
}

const next = (series: 'sale' | 'credit') => hub.deps.writer.run((tx) => nextInvoiceNumber(tx, series)).result;

describe('[05 v1.0.97 B-1] nextInvoiceNumber(tx, series): max(MAX(number), floor) + 1', () => {
  it('no floor: MAX + 1 per series (1 on an empty series), as before', () => {
    expect(next('sale')).toBe(1);
    expect(next('credit')).toBe(1);
    invoiceRow('sale', 1);
    invoiceRow('sale', 2);
    invoiceRow('credit', 1);
    expect(next('sale')).toBe(3);
    expect(next('credit')).toBe(2);
  });

  it('a floor above MAX: floor + 1, each series its own floor; a floor below MAX: MAX + 1', () => {
    invoiceRow('sale', 7);
    advance(10_130, 3);
    invoiceRow('credit', 5);
    expect(next('sale')).toBe(10_131);
    expect(next('credit')).toBe(6);
    invoiceRow('sale', 10_131);
    expect(next('sale')).toBe(10_132);
  });

  it('[pins] 2 statements: the MAX read and the floor read', () => {
    const counter = statementCounter(db);
    hub.deps.writer.run((tx) => {
      counter.reset();
      nextInvoiceNumber(tx, 'sale');
      expect(counter.count).toBe(2);
    });
  });
});

describe('[05 v1.0.97 B-1; 10 A24d] the restore hold: an in-memory flag billing reads (the boot-time read of stream hub is 10\'s restore task)', () => {
  it('default: not held', () => {
    expect(isRestoreHeld()).toBe(false);
    expect(next('sale')).toBe(1);
  });

  it('held: nextInvoiceNumber throws 409 RESTORE_HOLD for both series, before any statement; released: numbering as before', () => {
    advance(10_130, 10_007);
    setRestoreHeld(true);
    expect(isRestoreHeld()).toBe(true);
    for (const series of ['sale', 'credit'] as const) {
      const counter = statementCounter(db);
      let thrown: unknown = null;
      hub.deps.writer.run((tx) => {
        counter.reset();
        try {
          nextInvoiceNumber(tx, series);
        } catch (e) {
          thrown = e;
        }
        expect(counter.count, series).toBe(0);
      });
      expect(thrown, series).toBeInstanceOf(DomainError);
      expect((thrown as DomainError).code, series).toBe('RESTORE_HOLD');
    }
    setRestoreHeld(false);
    expect(next('sale')).toBe(10_131);
    expect(next('credit')).toBe(10_008);
  });
});
