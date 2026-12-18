import type { PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
