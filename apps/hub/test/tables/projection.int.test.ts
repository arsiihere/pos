import { fileURLToPath } from 'node:url';
import { defineEvent, latestVersion, type EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runMigrations } from '../../src/db/migrate';
import { createAuthGeneration } from '../../src/engine-host/auth-generation';
import { createStateHolder } from '../../src/engine-host/state-holder';
import { createWriter, type Writer } from '../../src/engine-host/writer';
import { fixedClock, T } from '../../src/lib/clock';
import { testIdGen } from '../../src/lib/ids';
import { createProjectionRegistry, type ProjectionRegistry } from '../../src/projections/registry';
import { registerTablesProjection } from '../../src/tables/index';
import { bindTablesProjectionLog, foldState, TABLES_EVENT_TYPES } from '../../src/tables/projection';
import { freshDb } from '../helpers/db';
import { createTestHub } from '../helpers/test-hub';

// 05 §6.29 `BillClosedEmpty` is 05's own event (its schema file lands with 05's events, not in P0.11): until it is
// registered, this file registers the §6.29 payload so the writer can append it. 05's stream `bill` lands with P0.3b
// (F-1); the 02a fold reads only the payload, so these tests append it on stream `table`.
try {
  latestVersion('BillClosedEmpty');
} catch {
  defineEvent({
    eventType: 'BillClosedEmpty',
    version: 1,
    payload: z
      .object({ bill_id: z.string(), seating_id: z.string().nullable(), credit_invoice_ids: z.array(z.string()), alert_id: z.string().optional() })
      .strict(),
  });
}

// 02a §5 / T19: the one projection `tables`, over the real 0012 tables, fed real events through the hub writer.
const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const TENANT = 'tenant-1';
const BRANCH = 'branch-1';
const ALI = 'S_ALI';
const BILAL = 'S_BILAL';
const DEV = 'D_TAB1';

interface Harness {
  db: Database.Database;
  clock: ReturnType<typeof fixedClock>;
  writer: Writer;
  registry: ProjectionRegistry;
  logs: unknown[];
  /** appends each argument as its own writer transaction, clock +1 s before each */
  append(...drafts: EventDraft[]): void;
}

async function harness(cleanups: Array<() => void | Promise<void>>): Promise<Harness> {
  const fx = freshDb();
  cleanups.push(fx.cleanup);
  const clock = fixedClock(T);
  await runMigrations(fx.db, { dir: migrations, clock });
  const registry = createProjectionRegistry();
  registerTablesProjection(registry);
  const logs: unknown[] = [];
  bindTablesProjectionLog(registry, (line) => logs.push(line));
  const state = createStateHolder({});
  state.setReducer((current) => current);
  const writer = createWriter({
    db: fx.db,
    clock,
    ids: testIdGen(),
    tenantId: TENANT,
    branchId: BRANCH,
    projections: registry,
    state,
    authGeneration: createAuthGeneration(),
    publish: () => undefined,
  });
  return {
    db: fx.db,
    clock,
    writer,
    registry,
    logs,
    append(...drafts) {
      for (const d of drafts) {
        clock.advance(1_000);
        writer.run((tx) => tx.append([d]));
      }
    },
  };
}

function ev(stream_type: 'table' | 'order', stream_id: string, event_type: string, payload: Record<string, unknown>): EventDraft {
  return {
    stream_type,
    stream_id,
    event_type,
    schema_version: 1,
    payload,
    occurred_at: T,
    actor_id: ALI,
    device_id: DEV,
  } as EventDraft;
}

const opened = (table_id: string, seating_id: string, holder = ALI, party_size: number | null = 4) =>
  ev('table', table_id, 'TableOpened', { table_id, seating_id, holder_staff_id: holder, party_size });

function placed(order_id: string, o: { seating?: string; order_type?: string; table_key?: string; has_food?: boolean } = {}) {
  const order_type = o.order_type ?? 'dine_in';
  const payload: Record<string, unknown> = {
    order_id,
    order_type,
    table_id: null,
    table_key: o.table_key ?? `dine_in:${o.seating ?? 'S1'}`,
    follow_up: false,
    pickup_at_ms: null,
    order_item_ids: [`${order_id}-L1`],
    groups: [{ group_id: `${order_id}:0`, target_land_ms: T + 600_000, promise_ms: T + 900_000, order_item_ids: [`${order_id}-L1`] }],
    lines: [],
  };
  if (o.has_food !== undefined) payload.has_food = o.has_food;
  return ev('order', order_id, 'OrderPlaced', payload);
}

const linesAdded = (order_id: string) =>
  ev('order', order_id, 'OrderLinesAdded', {
    order_id,
    order_item_ids: [`${order_id}-L2`],
    groups: [{ group_id: `${order_id}:1`, target_land_ms: T + 600_000, promise_ms: T + 900_000, order_item_ids: [`${order_id}-L2`] }],
    lines: [],
  });
const cancelled = (order_id: string) => ev('order', order_id, 'OrderCancelled', { order_id });
const foodServed = (order_id: string) => ev('order', order_id, 'OrderFoodServed', { order_id });
const foodCleared = (order_id: string, food_served: boolean) => ev('order', order_id, 'OrderFoodCleared', { order_id, food_served });
const billRequested = (seating_id: string, table_id = 'T1') =>
  ev('table', table_id, 'BillRequested', { seating_id, table_id, by_staff_id: ALI });
const billClosed = (seating_id: string, table_id = 'T1') => ev('table', table_id, 'BillClosed', { seating_id });
// ⚠️ 02a v1.1.8 (05 row T-3): 05's full-edit reopen of a CLOSED bill; 05's empty close (05 §6.29, stream `bill`).
const reopened = (seating_id: string, table_id = 'T1', alert_id?: string) =>
  ev('table', table_id, 'SeatingReopened', { seating_id, bill_id: 'B1', ...(alert_id === undefined ? {} : { alert_id }) });
const closedEmpty = (seating_id: string | null) =>
  ev('table', 'B1', 'BillClosedEmpty', { bill_id: 'B1', seating_id, credit_invoice_ids: ['INV1'] });
const cleaned = (seating_id: string, table_ids: string[], reason: 'cleaned' | 'left_without_order' = 'cleaned') =>
  ev('table', table_ids[0]!, 'TableCleaned', { seating_id, table_ids, reason, by_staff_id: ALI });

function seating(db: Database.Database, id: string): Record<string, unknown> | undefined {
  return db.prepare('SELECT * FROM seatings WHERE seating_id = ?').get(id) as Record<string, unknown> | undefined;
}
function stateOf(db: Database.Database, id: string): unknown {
  return seating(db, id)?.state;
}
function tablesOf(db: Database.Database, id: string): Array<{ table_id: string; joined_at: number }> {
  return db.prepare('SELECT table_id, joined_at FROM seating_tables WHERE seating_id = ? ORDER BY table_id').all(id) as Array<{
    table_id: string;
    joined_at: number;
  }>;
}
function order(db: Database.Database, id: string): Record<string, unknown> | undefined {
  return db.prepare('SELECT * FROM seating_orders WHERE order_id = ?').get(id) as Record<string, unknown> | undefined;
}
function dump(db: Database.Database): Record<string, unknown[]> {
  return {
    seatings: db.prepare('SELECT * FROM seatings ORDER BY seating_id').all(),
    seating_tables: db.prepare('SELECT * FROM seating_tables ORDER BY table_id').all(),
    seating_orders: db.prepare('SELECT * FROM seating_orders ORDER BY order_id').all(),
    table_locks: db.prepare('SELECT * FROM table_locks ORDER BY table_id').all(),
  };
}

describe('02a tables projection', () => {
  const cleanups: Array<() => void | Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  it('[02a §5] eventTypes = the eleven §6.19 types + the twelve 02b / 05 folds; not ItemServed (AD-4) ⚠️ 05 row T-3', () => {
    expect([...TABLES_EVENT_TYPES].sort()).toEqual(
      [
        'TableOpened',
        'TableLocked',
        'TableLockTouched',
        'TableLockReleased',
        'TableHolderChanged',
        'TableMoved',
        'TablesMerged',
        'SeatingSplit',
        'BillRequested',
        'TableCleaned',
        'OrderPlaced',
        'OrderLinesAdded',
        'ItemRemoved',
        'OrderCancelled',
        'OrderFoodServed',
        'OrderFoodCleared',
        'LineWeightSet',
        'LinePriceSet', // ⚠️ 12 v1.4 (02b v1.0.69 row Q-1 (f)): mirrored as LineWeightSet
        'LineComped',
        'BillClosed',
        'SeatingReopened',
      'TableQrCodeSet' /* 02q §5.1 */,
        'BillClosedEmpty',
        'OrderLinesMoved', // 21 §4
        'OrderEmptied',
      ].sort(),
    );
    expect(TABLES_EVENT_TYPES).not.toContain('ItemServed');
  });

  it('[02a §3.1] foldState: NEEDS_CLEANING sticky, then SEATED (no live order) before the bill, then BILL_REQUESTED, then P-1d ORDERED / FOOD_ON_TABLE', () => {
    const base = { bill_closed: 0 as const, bill_requested_at: null, live_orders: 1, live_food_orders: 1, unserved_food_orders: 0 };
    expect(foldState({ ...base, bill_closed: 1, live_orders: 0, live_food_orders: 0 })).toBe('NEEDS_CLEANING');
    expect(foldState({ ...base, bill_closed: 1, bill_requested_at: T })).toBe('NEEDS_CLEANING');
    expect(foldState({ ...base, live_orders: 0, live_food_orders: 0, bill_requested_at: T })).toBe('SEATED');
    expect(foldState({ ...base, bill_requested_at: T })).toBe('BILL_REQUESTED');
    expect(foldState({ ...base, unserved_food_orders: 1 })).toBe('ORDERED');
    expect(foldState({ ...base, live_food_orders: 0 })).toBe('ORDERED');
    expect(foldState(base)).toBe('FOOD_ON_TABLE');
  });

  it('[02a §3.1] TableOpened → seating SEATED (times = recorded_at) and its seating_tables row; holder change folds', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'));
    const at = h.clock.branchNow();
    expect(seating(h.db, 'S1')).toEqual({
      seating_id: 'S1',
      primary_table_id: 'T1',
      state: 'SEATED',
      holder_staff_id: ALI,
      party_size: 4,
      opened_at: at,
      bill_requested_at: null,
      bill_closed: 0,
      closed_at: null,
      close_reason: null,
    });
    expect(tablesOf(h.db, 'S1')).toEqual([{ table_id: 'T1', joined_at: at }]);
    h.append(
      ev('table', 'T1', 'TableHolderChanged', {
        table_id: 'T1',
        seating_id: 'S1',
        from_staff_id: ALI,
        to_staff_id: BILAL,
        reason: 'take_over',
        by_staff_id: BILAL,
      }),
    );
    expect(seating(h.db, 'S1')?.holder_staff_id).toBe(BILAL);
  });

  it('[02a §3.1] lock-only events change no seating rows; they write only the lock row (task 5, lock-fold.int.test.ts)', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'));
    const before = dump(h.db);
    h.append(
      ev('table', 'T1', 'TableLocked', { table_id: 'T1', seating_id: 'S1', staff_id: ALI }),
      ev('table', 'T1', 'TableLockTouched', { table_id: 'T1', seating_id: 'S1' }),
    );
    expect(dump(h.db)).toEqual({ ...before, table_locks: [expect.objectContaining({ table_id: 'T1', seating_id: 'S1', staff_id: ALI })] });
    h.append(ev('table', 'T1', 'TableLockReleased', { table_id: 'T1', seating_id: 'S1', staff_id: ALI, reason: 'released' }));
    expect(dump(h.db)).toEqual(before);
  });

  it('[02a #31 fold] [02a v1.1.15 DN-5d] OrderPlaced and OrderLinesAdded after BillRequested keep the ask and its time (BILL_REQUESTED); OrderLinesAdded sets served_any = 0', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'));
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');
    h.append(billRequested('S1'));
    const askedAt = h.clock.branchNow();
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: askedAt });
    h.clock.advance(60_000);
    h.append(placed('O2'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: askedAt });

    h.append(foodServed('O1'), foodServed('O2'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: askedAt });
    h.append(linesAdded('O1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: askedAt });
    expect(order(h.db, 'O1')).toMatchObject({ served_any: 0 });
    expect(order(h.db, 'O2')).toMatchObject({ served_any: 1 });
  });

  it('[02a #32 fold] BillClosed { seating_id } → NEEDS_CLEANING, sticky against later order events and bill requests', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), foodServed('O1'), billRequested('S1'), billClosed('S1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    h.append(linesAdded('O1'), billRequested('S1'), cancelled('O1'));
    expect(stateOf(h.db, 'S1')).toBe('NEEDS_CLEANING');
  });

  it('[05 row T-3 (1)] [02a #64] [05 #37b 02a half] SeatingReopened → bill_closed = 0, bill_requested_at = NULL, state re-folded (ORDERED / FOOD_ON_TABLE / SEATED)', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), foodServed('O1'), billRequested('S1'), billClosed('S1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    h.append(reopened('S1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'FOOD_ON_TABLE', bill_closed: 0, bill_requested_at: null });
    // a round added after the reopen → ORDERED; the re-close writes BillClosed → NEEDS_CLEANING again
    h.append(linesAdded('O1'));
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');
    h.append(billClosed('S1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    // with an approval's alert_id; a reopened seating whose every order is cancelled folds to SEATED
    h.append(opened('T2', 'S2'), placed('O2', { seating: 'S2' }), cancelled('O2'), billClosed('S2', 'T2'), reopened('S2', 'T2', 'A1'));
    expect(seating(h.db, 'S2')).toMatchObject({ state: 'SEATED', bill_closed: 0 });
  });

  it('[05 row T-3 (1)] [02a #64] [05 #37c 02a half] SeatingReopened on a CLOSED (cleaned) seating changes nothing; the new seating on the table is unaffected', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), billRequested('S1'), billClosed('S1'), cleaned('S1', ['T1']));
    const closed = seating(h.db, 'S1');
    expect(closed).toMatchObject({ state: 'CLOSED', bill_closed: 1 });
    h.append(opened('T1', 'S9'), placed('O9', { seating: 'S9' }), billRequested('S9'));
    const fresh = seating(h.db, 'S9');
    h.append(reopened('S1'));
    expect(seating(h.db, 'S1')).toEqual(closed);
    expect(seating(h.db, 'S9')).toEqual(fresh);
    expect(stateOf(h.db, 'S9')).toBe('BILL_REQUESTED');
  });

  it('[05 row T-3 (2)] [05 #37e 02a half] OrderPlaced on a seating with bill_closed = 1 → bill_closed = 0, re-folded ORDERED; its close writes BillClosed → NEEDS_CLEANING again', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), foodServed('O1'), billClosed('S1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    h.append(placed('O2'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'ORDERED', bill_closed: 0, bill_requested_at: null });
    expect(order(h.db, 'O2')).toMatchObject({ seating_id: 'S1', cancelled: 0 });
    h.append(foodServed('O2'));
    expect(stateOf(h.db, 'S1')).toBe('FOOD_ON_TABLE');
    h.append(billClosed('S1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    // other order events keep NEEDS_CLEANING sticky (only OrderPlaced and SeatingReopened clear it)
    h.append(linesAdded('O2'), billRequested('S1'));
    expect(stateOf(h.db, 'S1')).toBe('NEEDS_CLEANING');
  });

  it('[05 row T-3 (7)] BillClosedEmpty with a non-null seating_id folds like BillClosed (NEEDS_CLEANING); with seating_id null the table state is unchanged', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), cancelled('O1'), reopened('S1'));
    const before = seating(h.db, 'S1');
    expect(before).toMatchObject({ state: 'SEATED', bill_closed: 0 });
    h.append(closedEmpty(null));
    expect(seating(h.db, 'S1')).toEqual(before);
    h.append(closedEmpty('S1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    // a CLOSED seating is never re-folded
    h.append(cleaned('S1', ['T1']));
    const closed = seating(h.db, 'S1');
    h.append(closedEmpty('S1'));
    expect(seating(h.db, 'S1')).toEqual(closed);
  });

  it('[05 row T-3] reset + replay over SeatingReopened, OrderPlaced on bill_closed, BillClosedEmpty → identical rows', async () => {
    const h = await harness(cleanups);
    h.append(
      opened('T1', 'S1'),
      placed('O1'),
      billClosed('S1'),
      reopened('S1'),
      billClosed('S1'),
      placed('O2'),
      opened('T2', 'S2'),
      placed('O3', { seating: 'S2' }),
      cancelled('O3'),
      closedEmpty('S2'),
    );
    const live = dump(h.db);
    h.db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'tables'`).run();
    const fresh = createProjectionRegistry();
    registerTablesProjection(fresh);
    expect(fresh.catchUp(h.db, BRANCH).replayed.tables).toBe(10);
    expect(dump(h.db)).toEqual(live);
  });

  it('[02a #33 fold] every order cancelled → SEATED; bill requested, then every order cancelled → SEATED with bill_requested_at cleared', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), placed('O2'), cancelled('O1'));
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');
    h.append(cancelled('O2'));
    expect(stateOf(h.db, 'S1')).toBe('SEATED');
    expect(order(h.db, 'O1')).toMatchObject({ cancelled: 1 });

    h.append(opened('T2', 'S2'), placed('O3', { seating: 'S2' }), billRequested('S2', 'T2'));
    expect(stateOf(h.db, 'S2')).toBe('BILL_REQUESTED');
    h.append(cancelled('O3'));
    expect(seating(h.db, 'S2')).toMatchObject({ state: 'SEATED', bill_requested_at: null });
  });

  it('[02a #57] P-1d: karahi order then OrderFoodServed → FOOD_ON_TABLE; water-only (has_food = 0) → ORDERED, never FOOD_ON_TABLE; ItemServed alone does not set served_any', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'));
    expect(order(h.db, 'O1')).toMatchObject({ seating_id: 'S1', has_food: 1, served_any: 0, cancelled: 0 });
    h.append(ev('order', 'O1', 'ItemServed', { order_item_ids: ['O1-L1'], source: 'tap' }));
    expect(order(h.db, 'O1')).toMatchObject({ served_any: 0 });
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');
    h.append(foodServed('O1'));
    expect(order(h.db, 'O1')).toMatchObject({ served_any: 1, has_food: 1 });
    expect(stateOf(h.db, 'S1')).toBe('FOOD_ON_TABLE');

    h.append(opened('T2', 'S2'), placed('W1', { seating: 'S2', has_food: false }));
    expect(order(h.db, 'W1')).toMatchObject({ has_food: 0 });
    expect(stateOf(h.db, 'S2')).toBe('ORDERED');
    h.append(ev('order', 'W1', 'ItemServed', { order_item_ids: ['W1-L1'], source: 'tap' }));
    expect(stateOf(h.db, 'S2')).toBe('ORDERED');
  });

  it('[02a #58] P-1d: OrderFoodCleared { food_served: true } → served_any = 1; { false } → has_food = 0 and the table leaves ORDERED when no other unserved food order; replay identical', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), foodCleared('O1', true));
    expect(order(h.db, 'O1')).toMatchObject({ served_any: 1, has_food: 1 });
    expect(stateOf(h.db, 'S1')).toBe('FOOD_ON_TABLE');
    h.append(placed('O2'));
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');
    h.append(foodCleared('O2', false));
    expect(order(h.db, 'O2')).toMatchObject({ served_any: 0, has_food: 0 });
    expect(stateOf(h.db, 'S1')).toBe('FOOD_ON_TABLE');
    const live = dump(h.db);
    h.db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'tables'`).run();
    const fresh = createProjectionRegistry();
    registerTablesProjection(fresh);
    fresh.catchUp(h.db, BRANCH);
    expect(dump(h.db)).toEqual(live);
  });

  it('[02a §3.1] FOOD_ON_TABLE looks only at live food orders: a cancelled unserved food order does not hold the table in ORDERED', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), placed('O2'), foodServed('O1'));
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');
    h.append(cancelled('O2'));
    expect(stateOf(h.db, 'S1')).toBe('FOOD_ON_TABLE');
    h.append(placed('W1', { has_food: false }));
    expect(stateOf(h.db, 'S1')).toBe('FOOD_ON_TABLE');
  });

  it('[02a #55] takeaway / delivery OrderPlaced leaves every row unchanged; dine_in with table_key dine_in:S joins S (T21); a key naming no open seating is ignored and logged once, live only', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'));
    const before = dump(h.db);
    h.append(placed('TA1', { order_type: 'takeaway', table_key: 'takeaway:TA1' }), placed('DL1', { order_type: 'delivery', table_key: 'delivery:DL1' }));
    expect(dump(h.db)).toEqual(before);
    expect(h.logs).toEqual([]);

    h.append(placed('O1', { table_key: 'dine_in:S1' }));
    expect(order(h.db, 'O1')).toMatchObject({ seating_id: 'S1' });

    h.append(cleaned('S1', ['T1'], 'left_without_order'));
    const afterClean = dump(h.db);
    h.append(placed('O2', { table_key: 'dine_in:S1' }), placed('O3', { table_key: 'dine_in:NOPE' }));
    expect(dump(h.db)).toEqual(afterClean);
    expect(h.logs).toEqual([
      { order_id: 'O2', table_key: 'dine_in:S1' },
      { order_id: 'O3', table_key: 'dine_in:NOPE' },
    ]);

    h.db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'tables'`).run();
    const fresh = createProjectionRegistry();
    registerTablesProjection(fresh);
    const replayLogs: unknown[] = [];
    bindTablesProjectionLog(fresh, (line) => replayLogs.push(line));
    fresh.catchUp(h.db, BRANCH);
    expect(replayLogs).toEqual([]);
    expect(h.logs).toHaveLength(2);
    expect(dump(h.db)).toEqual(afterClean);
  });

  it('[02a §3.1] TablesMerged join: a FREE table joins the into seating; absorb: orders and tables move to S, S2 CLOSED merged, ⚠️ 02a v1.1.15 DN-5d: the ask of S kept when S2 brings an order', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), foodServed('O1'), billRequested('S1'));
    h.append(
      ev('table', 'T1', 'TablesMerged', {
        into_seating_id: 'S1',
        into_table_id: 'T1',
        table_ids: ['T4'],
        absorbed_seating_id: null,
        order_ids: [],
        by_staff_id: ALI,
      }),
    );
    const joinedAt = h.clock.branchNow();
    expect(tablesOf(h.db, 'S1').map((r) => r.table_id)).toEqual(['T1', 'T4']);
    expect(tablesOf(h.db, 'S1').find((r) => r.table_id === 'T4')?.joined_at).toBe(joinedAt);
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED' });

    h.append(opened('T2', 'S2'), placed('O2', { seating: 'S2' }));
    h.append(
      ev('table', 'T1', 'TablesMerged', {
        into_seating_id: 'S1',
        into_table_id: 'T1',
        table_ids: ['T2'],
        absorbed_seating_id: 'S2',
        order_ids: ['O2'],
        by_staff_id: ALI,
      }),
    );
    const mergedAt = h.clock.branchNow();
    expect(tablesOf(h.db, 'S1').map((r) => r.table_id)).toEqual(['T1', 'T2', 'T4']);
    expect(tablesOf(h.db, 'S2')).toEqual([]);
    expect(order(h.db, 'O2')).toMatchObject({ seating_id: 'S1' });
    expect(seating(h.db, 'S2')).toMatchObject({ state: 'CLOSED', closed_at: mergedAt, close_reason: 'merged' });
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', primary_table_id: 'T1', holder_staff_id: ALI });
    expect(seating(h.db, 'S1')?.bill_requested_at).not.toBeNull();

    // CLOSED is never re-folded: a later event on the absorbed seating's old order id finds S1, not S2
    h.append(foodServed('O2'));
    expect(stateOf(h.db, 'S2')).toBe('CLOSED');
    expect(stateOf(h.db, 'S1')).toBe('BILL_REQUESTED');
  });

  it('[02a §3.1] TablesMerged absorbing a seating with no order keeps the bill request of S', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), billRequested('S1'), opened('T2', 'S2'));
    h.append(
      ev('table', 'T1', 'TablesMerged', {
        into_seating_id: 'S1',
        into_table_id: 'T1',
        table_ids: ['T2'],
        absorbed_seating_id: 'S2',
        order_ids: [],
        by_staff_id: ALI,
      }),
    );
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED' });
    expect(seating(h.db, 'S2')).toMatchObject({ state: 'CLOSED', close_reason: 'merged' });
  });

  it('[02a #84] [02a v1.1.15 DN-5d] a merge keeps the earliest ask of S and S2 (S2 only, both, S only, neither)', async () => {
    const h = await harness(cleanups);
    const merge = (into: string, intoTable: string, table: string, absorbed: string, orders: string[]) =>
      ev('table', intoTable, 'TablesMerged', { into_seating_id: into, into_table_id: intoTable, table_ids: [table], absorbed_seating_id: absorbed, order_ids: orders, by_staff_id: ALI });
    // S2 asked at t1 < S asked at t2 → t1
    h.append(opened('T2', 'S2'), placed('O2', { seating: 'S2' }), billRequested('S2', 'T2'));
    const t1 = h.clock.branchNow();
    h.clock.advance(60_000);
    h.append(opened('T1', 'S1'), placed('O1'), billRequested('S1'));
    h.append(merge('S1', 'T1', 'T2', 'S2', ['O2']));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: t1 });
    // S not asked, S2 asked → S2's time
    h.clock.advance(60_000);
    h.append(opened('T5', 'S5'), placed('O5', { seating: 'S5' }), billRequested('S5', 'T5'));
    const t5 = h.clock.branchNow();
    h.clock.advance(60_000);
    h.append(opened('T6', 'S6'), placed('O6', { seating: 'S6' }));
    h.append(merge('S6', 'T6', 'T5', 'S5', ['O5']));
    expect(seating(h.db, 'S6')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: t5 });
    // neither asked → null
    h.append(opened('T7', 'S7'), placed('O7', { seating: 'S7' }), opened('T8', 'S8'), placed('O8', { seating: 'S8' }));
    h.append(merge('S7', 'T7', 'T8', 'S8', ['O8']));
    expect(seating(h.db, 'S7')).toMatchObject({ state: 'ORDERED', bill_requested_at: null });
    // a reopen still clears the ask (05 T-3; D6 declined)
    h.append(billClosed('S7', 'T7'), reopened('S7', 'T7'));
    expect(seating(h.db, 'S7')?.bill_requested_at).toBeNull();
  });

  it('[02a v1.1.17 DN-37] (QA2 D2-22) an absorbing merge sums the guests of S and S2 (null only when both null); a join of a FREE table keeps S\'s', async () => {
    const h = await harness(cleanups);
    const merge = (into: string, intoTable: string, table: string, absorbed: string | null, orders: string[]) =>
      ev('table', intoTable, 'TablesMerged', { into_seating_id: into, into_table_id: intoTable, table_ids: [table], absorbed_seating_id: absorbed, order_ids: orders, by_staff_id: ALI });
    h.append(opened('T1', 'S1', ALI, 4), opened('T2', 'S2', ALI, 3), merge('S1', 'T1', 'T2', 'S2', []));
    expect(seating(h.db, 'S1')?.party_size).toBe(7);
    h.append(merge('S1', 'T1', 'T4', null, []));
    expect(seating(h.db, 'S1')?.party_size).toBe(7);
    h.append(opened('T5', 'S5', ALI, null), opened('T6', 'S6', ALI, 2), merge('S5', 'T5', 'T6', 'S6', []));
    expect(seating(h.db, 'S5')?.party_size).toBe(2);
    h.append(opened('T7', 'S7', ALI, null), opened('T8', 'S8', ALI, null), merge('S7', 'T7', 'T8', 'S8', []));
    expect(seating(h.db, 'S7')?.party_size).toBeNull();
  });

  it('[02a v1.1.17 DN-31] (QA2 D2-2 / D2-17 / D2-12) the ask lives on the bill: Paid clears it, a paid bill cannot be asked, "Start a new bill" is born un-asked; an unpaid ask survives a round and a merge', async () => {
    const h = await harness(cleanups);
    const merge = (into: string, intoTable: string, table: string, absorbed: string, orders: string[]) =>
      ev('table', intoTable, 'TablesMerged', { into_seating_id: into, into_table_id: intoTable, table_ids: [table], absorbed_seating_id: absorbed, order_ids: orders, by_staff_id: ALI });
    // paid: T7 asks, the counter takes the money → NEEDS_CLEANING with no ask
    h.append(opened('T7', 'S7'), placed('O7', { seating: 'S7' }), billRequested('S7', 'T7'));
    h.append(billClosed('S7', 'T7'));
    expect(seating(h.db, 'S7')).toMatchObject({ state: 'NEEDS_CLEANING', bill_closed: 1, bill_requested_at: null });
    // a late BillRequested on the paid bill folds nothing
    h.append(billRequested('S7', 'T7'));
    expect(seating(h.db, 'S7')).toMatchObject({ state: 'NEEDS_CLEANING', bill_requested_at: null });
    // "Start a new bill": a new round on the paid seating → ORDERED, never BILL_REQUESTED
    h.clock.advance(60_000);
    h.append(placed('O7b', { seating: 'S7' }));
    expect(seating(h.db, 'S7')).toMatchObject({ state: 'ORDERED', bill_closed: 0, bill_requested_at: null });
    // the new bill is asked by its own BillRequested
    h.append(billRequested('S7', 'T7'));
    const asked = h.clock.branchNow();
    expect(seating(h.db, 'S7')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: asked });
    // BillClosedEmpty with the seating clears it too
    h.append(closedEmpty('S7'));
    expect(seating(h.db, 'S7')).toMatchObject({ state: 'NEEDS_CLEANING', bill_requested_at: null });
    // unpaid (DN-5 stays): T1 asks, a new round and a merge keep the ask and its time
    h.append(opened('T1', 'S1'), placed('O1'), billRequested('S1'));
    const t1 = h.clock.branchNow();
    h.clock.advance(60_000);
    h.append(placed('O1b'), linesAdded('O1'));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: t1 });
    h.append(opened('T3', 'S3'), placed('O3', { seating: 'S3' }), merge('S1', 'T1', 'T3', 'S3', ['O3']));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: t1 });
  });

  it('[02a §3.11] merge of an all-cancelled seating keeps BILL_REQUESTED', async () => {
    const h = await harness(cleanups);
    const merge = (into: string, table: string, absorbed: string, orders: string[]) =>
      ev('table', 'T1', 'TablesMerged', {
        into_seating_id: into,
        into_table_id: 'T1',
        table_ids: [table],
        absorbed_seating_id: absorbed,
        order_ids: orders,
        by_staff_id: ALI,
      });
    h.append(opened('T1', 'S1'), placed('O1'), billRequested('S1'));
    // S2: its only order is cancelled before the merge
    h.append(opened('T2', 'S2'), placed('O2', { seating: 'S2' }), cancelled('O2'));
    h.append(merge('S1', 'T2', 'S2', ['O2']));
    expect(order(h.db, 'O2')).toMatchObject({ seating_id: 'S1', cancelled: 1 });
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED' });
    expect(seating(h.db, 'S1')?.bill_requested_at).not.toBeNull();

    // ⚠️ 02a v1.1.15 DN-5d (v1.1.14 DN-5b, test 84): a merge that brings a live order keeps the ask
    const askedAt = seating(h.db, 'S1')?.bill_requested_at;
    h.append(opened('T3', 'S3'), placed('O3', { seating: 'S3' }));
    h.append(merge('S1', 'T3', 'S3', ['O3']));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: askedAt });

    // a mix (one cancelled, one live) keeps it too
    h.append(opened('T4', 'S4'), placed('O4', { seating: 'S4' }), placed('O5', { seating: 'S4' }), cancelled('O4'));
    h.append(merge('S1', 'T4', 'S4', ['O4', 'O5']));
    expect(seating(h.db, 'S1')).toMatchObject({ bill_requested_at: askedAt });

    // replay identity for the all-cancelled case
    const h2 = await harness(cleanups);
    h2.append(opened('T1', 'S1'), placed('O1'), billRequested('S1'));
    h2.append(opened('T2', 'S2'), placed('O2', { seating: 'S2' }), cancelled('O2'));
    h2.append(merge('S1', 'T2', 'S2', ['O2']));
    const before = dump(h2.db);
    h2.db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'tables'`).run();
    const fresh = createProjectionRegistry();
    registerTablesProjection(fresh);
    fresh.catchUp(h2.db, BRANCH);
    expect(dump(h2.db)).toEqual(before);
    expect(seating(h2.db, 'S1')).toMatchObject({ state: 'BILL_REQUESTED' });
  });

  it('[02a §3.1] SeatingSplit with new_seating_id: new seating on to_table_id, same holder, orders re-pointed, both folded; detach frees a joined table', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1', BILAL), placed('O1'), placed('O2'), foodServed('O1'));
    h.append(
      ev('table', 'T1', 'TablesMerged', {
        into_seating_id: 'S1',
        into_table_id: 'T1',
        table_ids: ['T4', 'T5'],
        absorbed_seating_id: null,
        order_ids: [],
        by_staff_id: ALI,
      }),
    );
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');
    // split O2 (unserved) to the joined T4
    h.append(
      ev('table', 'T1', 'SeatingSplit', { from_seating_id: 'S1', new_seating_id: 'S3', to_table_id: 'T4', order_ids: ['O2'], by_staff_id: ALI }),
    );
    const splitAt = h.clock.branchNow();
    expect(seating(h.db, 'S3')).toEqual({
      seating_id: 'S3',
      primary_table_id: 'T4',
      state: 'ORDERED',
      holder_staff_id: BILAL,
      party_size: null,
      opened_at: splitAt,
      bill_requested_at: null,
      bill_closed: 0,
      closed_at: null,
      close_reason: null,
    });
    expect(tablesOf(h.db, 'S3').map((r) => r.table_id)).toEqual(['T4']);
    expect(tablesOf(h.db, 'S1').map((r) => r.table_id)).toEqual(['T1', 'T5']);
    expect(order(h.db, 'O2')).toMatchObject({ seating_id: 'S3' });
    expect(stateOf(h.db, 'S1')).toBe('FOOD_ON_TABLE');

    // split O1 to a FREE table T9
    h.append(placed('O4'));
    h.append(
      ev('table', 'T1', 'SeatingSplit', { from_seating_id: 'S1', new_seating_id: 'S4', to_table_id: 'T9', order_ids: ['O1'], by_staff_id: ALI }),
    );
    expect(tablesOf(h.db, 'S4').map((r) => r.table_id)).toEqual(['T9']);
    expect(seating(h.db, 'S4')).toMatchObject({ primary_table_id: 'T9', state: 'FOOD_ON_TABLE', holder_staff_id: BILAL });
    expect(stateOf(h.db, 'S1')).toBe('ORDERED');

    // detach T5
    h.append(
      ev('table', 'T1', 'SeatingSplit', { from_seating_id: 'S1', new_seating_id: null, to_table_id: 'T5', order_ids: [], by_staff_id: ALI }),
    );
    expect(tablesOf(h.db, 'S1').map((r) => r.table_id)).toEqual(['T1']);
    expect(h.db.prepare(`SELECT COUNT(*) AS n FROM seating_tables WHERE table_id = 'T5'`).get()).toEqual({ n: 0 });
    expect(h.db.prepare('SELECT COUNT(*) AS n FROM seatings').get()).toEqual({ n: 3 });
  });

  it('[02a §3.12] SeatingSplit from a seating that is not open writes nothing; split and absorb re-point only the from / absorbed seating\'s orders', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), billClosed('S1'), cleaned('S1', ['T1']));
    h.append(opened('T2', 'S2'), placed('O2', { seating: 'S2' }));
    const before = dump(h.db);
    h.append(
      ev('table', 'T1', 'SeatingSplit', { from_seating_id: 'S1', new_seating_id: 'S5', to_table_id: 'T6', order_ids: ['O1'], by_staff_id: ALI }),
      ev('table', 'T1', 'SeatingSplit', { from_seating_id: 'NOPE', new_seating_id: 'S6', to_table_id: 'T7', order_ids: ['O2'], by_staff_id: ALI }),
      ev('table', 'T1', 'SeatingSplit', { from_seating_id: 'S1', new_seating_id: null, to_table_id: 'T1', order_ids: [], by_staff_id: ALI }),
    );
    expect(dump(h.db)).toEqual(before);

    // a split of S2 naming S3's order O3 does not take it
    h.append(opened('T3', 'S3'), placed('O3', { seating: 'S3' }), placed('O4', { seating: 'S2' }));
    h.append(
      ev('table', 'T2', 'SeatingSplit', { from_seating_id: 'S2', new_seating_id: 'S7', to_table_id: 'T8', order_ids: ['O4', 'O3'], by_staff_id: ALI }),
    );
    expect(order(h.db, 'O4')).toMatchObject({ seating_id: 'S7' });
    expect(order(h.db, 'O3')).toMatchObject({ seating_id: 'S3' });

    // an absorb of S7 into S2 naming S3's order O3 does not take it
    h.append(
      ev('table', 'T2', 'TablesMerged', {
        into_seating_id: 'S2',
        into_table_id: 'T2',
        table_ids: ['T8'],
        absorbed_seating_id: 'S7',
        order_ids: ['O4', 'O3'],
        by_staff_id: ALI,
      }),
    );
    expect(order(h.db, 'O4')).toMatchObject({ seating_id: 'S2' });
    expect(order(h.db, 'O3')).toMatchObject({ seating_id: 'S3' });
    expect(stateOf(h.db, 'S3')).toBe('ORDERED');
  });

  it('[02a §3.1] TableMoved re-keys primary_table_id and the seating_tables row (joined_at kept); orders follow', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'));
    const joinedAt = h.clock.branchNow() - 1_000;
    h.append(ev('table', 'T1', 'TableMoved', { seating_id: 'S1', from_table_id: 'T1', to_table_id: 'T7', by_staff_id: ALI }));
    expect(seating(h.db, 'S1')).toMatchObject({ primary_table_id: 'T7', state: 'ORDERED' });
    expect(tablesOf(h.db, 'S1')).toEqual([{ table_id: 'T7', joined_at: joinedAt }]);
    expect(order(h.db, 'O1')).toMatchObject({ seating_id: 'S1' });
  });

  it('[02a §3.1] TableCleaned → CLOSED (closed_at, reason), tables freed, seating_orders kept; the table opens again as a new seating', async () => {
    const h = await harness(cleanups);
    h.append(opened('T1', 'S1'), placed('O1'), billClosed('S1'));
    h.append(
      ev('table', 'T1', 'TablesMerged', {
        into_seating_id: 'S1',
        into_table_id: 'T1',
        table_ids: ['T4'],
        absorbed_seating_id: null,
        order_ids: [],
        by_staff_id: ALI,
      }),
    );
    h.append(cleaned('S1', ['T1', 'T4']));
    expect(seating(h.db, 'S1')).toMatchObject({ state: 'CLOSED', closed_at: h.clock.branchNow(), close_reason: 'cleaned' });
    expect(tablesOf(h.db, 'S1')).toEqual([]);
    expect(order(h.db, 'O1')).toMatchObject({ seating_id: 'S1' });
    h.append(opened('T1', 'S9'));
    expect(stateOf(h.db, 'S9')).toBe('SEATED');
    expect(stateOf(h.db, 'S1')).toBe('CLOSED');
  });

  it('[02a #38] reset + replay → identical seatings, seating_tables, seating_orders and table_locks', async () => {
    const h = await harness(cleanups);
    h.append(
      opened('T1', 'S1'),
      ev('table', 'T1', 'TableLocked', { table_id: 'T1', seating_id: 'S1', staff_id: ALI }),
      placed('O1'),
      placed('O2'),
      foodServed('O1'),
      ev('table', 'T1', 'TableLockTouched', { table_id: 'T1', seating_id: 'S1' }),
      opened('T2', 'S2', BILAL, 2),
      placed('O3', { seating: 'S2', has_food: false }),
      ev('table', 'T1', 'TablesMerged', {
        into_seating_id: 'S1',
        into_table_id: 'T1',
        table_ids: ['T2'],
        absorbed_seating_id: 'S2',
        order_ids: ['O3'],
        by_staff_id: ALI,
      }),
      ev('table', 'T1', 'SeatingSplit', { from_seating_id: 'S1', new_seating_id: 'S3', to_table_id: 'T2', order_ids: ['O2'], by_staff_id: ALI }),
      ev('table', 'T2', 'TableLocked', { table_id: 'T2', seating_id: 'S3', staff_id: ALI }),
      ev('table', 'T2', 'TableMoved', { seating_id: 'S3', from_table_id: 'T2', to_table_id: 'T8', by_staff_id: ALI }),
      billRequested('S1'),
      linesAdded('O1'),
      foodCleared('O1', true),
      billRequested('S1'),
      ev('table', 'T1', 'TableLockReleased', { table_id: 'T1', seating_id: 'S1', staff_id: ALI, reason: 'released' }),
      billClosed('S1'),
      cleaned('S1', ['T1']),
      opened('T1', 'S4'),
      ev('table', 'T1', 'TableLocked', { table_id: 'T1', seating_id: 'S4', staff_id: ALI }),
      placed('O4', { seating: 'S4' }),
      cancelled('O4'),
    );
    const live = dump(h.db);
    expect(live.seatings).toHaveLength(4);
    // the lock of S3 re-keyed to T8; S4's lock refreshed by O4; S1's released
    expect(live.table_locks).toEqual([
      expect.objectContaining({ table_id: 'T1', seating_id: 'S4', last_activity_at: h.clock.branchNow() - 1_000 }),
      expect.objectContaining({ table_id: 'T8', seating_id: 'S3' }),
    ]);
    // reset must clear rows it does not rebuild from scratch
    h.db.prepare(`INSERT INTO seatings (seating_id, primary_table_id, state, holder_staff_id, opened_at) VALUES ('JUNK', 'TX', 'SEATED', 'X', 0)`).run();
    h.db
      .prepare(`INSERT INTO table_locks (table_id, seating_id, staff_id, device_id, locked_at, last_activity_at) VALUES ('TX', 'JUNK', 'X', 'D', 0, 0)`)
      .run();
    h.db.prepare(`DELETE FROM projection_checkpoints WHERE projection = 'tables'`).run();
    const fresh = createProjectionRegistry();
    registerTablesProjection(fresh);
    const replayed = fresh.catchUp(h.db, BRANCH).replayed.tables;
    expect(replayed).toBe(23);
    expect(dump(h.db)).toEqual(live);
  });

  it('[02a #55] on a test hub the unknown-seating line reaches the server log once (live)', async () => {
    const hub = await createTestHub();
    cleanups.push(() => hub.close());
    hub.deps.writer.run((tx) => tx.append([placed('O9', { table_key: 'dine_in:NOPE' })]));
    const lines = hub
      .logs()
      .split('\n')
      .filter((l) => l.includes('dine_in:NOPE'));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: 40, order_id: 'O9', table_key: 'dine_in:NOPE' });
  });

  it('[02a §5 SG-5] wiring: the test hub (as boot createDeps) registers the tables projection', async () => {
    const hub = await createTestHub();
    cleanups.push(() => hub.close());
    hub.deps.writer.run((tx) => tx.append([opened('T1', 'S1')]));
    expect(stateOf(hub.deps.db, 'S1')).toBe('SEATED');
  });
});
