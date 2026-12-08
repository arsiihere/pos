// 08 v1.4 Part C C2a, C§7 (Concurrency, Failure isolation), C3, C4, C4a, §6.1, §6.2; C§11 task t1 (08c plan lane T):
// races and transaction safety of the two costing appenders, written by a session that wrote neither (b1 / b2).
// A real hub through the 08c kit (fixtures/bills.ts): real CloseSplit / CloseBusinessDay over HTTP, the boot's
// registrations, the sale_cost projection; no appender is mocked.
//
//  - #30: better-sqlite3 is synchronous and the writer serialises, so "parallel" = both commands in flight at once
//    (Promise.all over app.inject), many rounds, both issue orders, a one-split bill and a two-split bill whose LAST
//    split races the day close. Whichever commits first costs the order; the other finds it costed: per order exactly
//    one OrderCosted and one set of sale_line_costs rows, no line in two events, the same totals whoever won.
//  - #28 (N-1 half): the bill-close read throws after a ROLLBACK (the transaction ended, as after SQLITE_FULL:
//    `inTransaction` false) → rethrown: CloseSplit answers an error, no invoice, no command row, nothing appended; the
//    retry with the SAME command id issues exactly one invoice and one OrderCosted, and a replay adds nothing. The
//    rule is keyed on `inTransaction`, not on the error code: a code-less error after the ROLLBACK is rethrown too, an
//    SQLITE_FULL-coded error with the transaction alive is swallowed (C2a: the close goes through).
import { OrderCostedPayload, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import { BILL_CLOSE_READ } from '../../src/inventory/sale-cost/bill-close';
import { DAY_CLOSE_READ } from '../../src/inventory/sale-cost/day-close';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, post, STAFF, type Reply } from '../billing/fixtures';
import { openDay } from '../voids/fixtures';
import { closeBill, KIT_STOCK, kitMenu, startKit, type Kit } from './fixtures/bills';

let kit: Kit | undefined;
let restorePrepare: (() => void) | null = null;

afterEach(async () => {
  restorePrepare?.();
  restorePrepare = null;
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

// ------------------------------------------------------------------------------------------------ the recipes

/** beef 150 minor / g; the karahi (FX.piece) 200 g beef → 30 000 minor a piece. */
const KARAHI_MINOR = 30_000;
function inventory() {
  return {
    items: [{ stock_item_id: 'beef', kind: 'ingredient', name: 'beef', code: null, stock_unit: 'g', cost_category: 'food', is_a_item: false }],
    units: [],
    prices: [{ price_id: 'P_BEEF', stock_item_id: 'beef', branch_id: null, kind: 'manual', unit_name: 'kg', stock_unit: 'g', price_minor: '150000', stock_qty_num: '1000', stock_qty_den: '1', created_at: 1_700_000_000_000, valid_until_at: null }],
    yields: [],
    recipes: [
      {
        recipe_version_id: 'V-KAR', status: 'published', owner_type: 'menu_item', owner_id: FX.piece, basis: 'per_unit', base_qty: null, measure_unit: null, recipe_archived: false,
        batch_yield_qty: null, batch_stock_unit: null, misc_allowance_bp: 0, published_at: 1_700_000_000_000,
        lines: [{ stock_item_id: 'beef', stock_qty_num: '200', stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' }],
      },
    ],
  };
}

/** The applied config gains the `inventory` key and a 0 h day gap (a new config object: the memo builds for it, C8). */
function applyInventory(): void {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, config: { ...e.config, day_min_gap_hours: 0, inventory: inventory() } as BranchConfig });
}

// ------------------------------------------------------------------------------------------------ helpers

const db = (): Database.Database => kit!.hub.deps.db;
const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};
const count = (sql: string, ...args: unknown[]): number => db().prepare(sql).pluck().get(...args) as number;

async function billView(ref: { order_id: string }): Promise<BillView> {
  const res = await kit!.hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${ref.order_id}`, headers: { authorization: `Bearer ${kit!.cashier.token}`, 'x-session-token': kit!.cashier.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

/** A takeaway of `n` karahis (FX.piece), one line each, not closed. */
function takeaway(prefix: string, n: number): { order_id: string; lines: string[] } {
  const lines = Array.from({ length: n }, (_, i) => `${prefix}_K${i + 1}`);
  const { order_id } = appendOrder(kit!.hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: lines.map((order_item_id) => ({ order_item_id, item_id: FX.piece })) });
  return { order_id, lines };
}

/** OrderCosted payloads on an order's stream, in seq order. */
const costedOn = (order_id: string): OrderCostedPayload[] =>
  (db().prepare(`SELECT payload FROM events WHERE event_type = 'OrderCosted' AND stream_id = ? ORDER BY seq`).pluck().all(order_id) as string[]).map((p) => JSON.parse(p) as OrderCostedPayload);
const costRows = (ids: string[]) =>
  db().prepare(`SELECT order_item_id, line_cost_minor, cost_status, trigger FROM sale_line_costs WHERE order_item_id IN (SELECT value FROM json_each(?)) ORDER BY order_item_id`).all(JSON.stringify(ids)) as Array<{ order_item_id: string; line_cost_minor: number | null; cost_status: string; trigger: string }>;

/** Every open shift counted at its exact expected cash (the day-close fixture's way), so CloseBusinessDay's guard passes. */
async function countShifts(): Promise<void> {
  const open = db().prepare(`SELECT shift_id, staff_id, expected_cash_minor FROM shifts WHERE state = 'open' ORDER BY opened_at`).all() as Array<{ shift_id: string; staff_id: string; expected_cash_minor: number }>;
  for (const s of open) {
    const who = s.staff_id === kit!.cashier.staffId ? kit!.cashier : kit!.manager;
    ok(await post(kit!.hub, who, 'count-shift', 'CountShift', { shift_id: s.shift_id, counted_minor: s.expected_cash_minor }), 'CountShift');
  }
}

/**
 * The next day on the SAME kiosk and tablet sessions (the kit's openNextDay pairs a new kiosk and tablet each day, and
 * the test hub's deterministic tokens repeat after a few pairings; a session also expires across a night): a day
 * opened again on the same date (01a restart; the kit's 0 h day gap), both shifts opened again.
 */
async function reopenDay(): Promise<void> {
  kit!.hub.clock.set(kit!.hub.clock.branchNow() + 60_000);
  openDay(kit!.hub, { menu: kitMenu(), stock: KIT_STOCK });
  ok(await post(kit!.hub, kit!.cashier, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }), 'OpenShift cashier');
  ok(await post(kit!.hub, kit!.manager, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }), 'OpenShift manager');
}

/** The whole event log: no order_item_id in two OrderCosted events of trigger bill_close / day_close (C4). */
function linesCostedTwice(): string[] {
  const payloads = (db().prepare(`SELECT payload FROM events WHERE event_type = 'OrderCosted'`).pluck().all() as string[]).map((p) => JSON.parse(p) as OrderCostedPayload);
  const seen = new Map<string, number>();
  for (const p of payloads) if (p.trigger !== 'weight_change') for (const l of p.lines) seen.set(l.order_item_id, (seen.get(l.order_item_id) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([id]) => id);
}

// ================================================================================================================ #30

describe('[08c #30, C§7 Concurrency] CloseSplit ∥ CloseBusinessDay', () => {
  it('[08c #30] the last split close and the day close in flight together, many rounds, both issue orders, 1 and 2 splits: whichever commits first costs the order, the other finds it costed — one OrderCosted and one row per line, no duplicate cost, equal totals', { timeout: 120_000 }, async () => {
    kit = await startKit();
    const ROUNDS = 12;
    const winners: Array<'split' | 'day'> = [];
    const totals: number[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      applyInventory();
      const splits = round % 2 === 0 ? 1 : 2; // 2: split 1 closed before, the LAST split races the day close
      const dayFirst = Math.floor(round / 2) % 2 === 1; // issue order alternates every 2 rounds
      const tick = Math.floor(round / 4) % 3; // 0: same tick; 1 / 2: the second issued one setImmediate later

      // an order billed earlier today (costed by its bill close): the day close must not cost it again
      const early = takeaway(`E${round}`, 1);
      await closeBill(kit, { order_id: early.order_id });
      // the racing order: 2 karahis, every split paid, the earlier splits closed, carried (so the day close may pass)
      const race = takeaway(`R${round}`, 2);
      const bill_ref = { order_id: race.order_id };
      if (splits > 1) ok(await post(kit.hub, kit.cashier, 'set-splits', 'SetSplits', { bill_ref, mode: 'equal', n: splits }), 'SetSplits');
      const view = await billView(bill_ref);
      for (const s of view.splits) ok(await post(kit.hub, kit.cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: s.split_no, mode_id: 'cash', direction: 'in', amount_minor: s.totals.as_paid.total_minor }), 'AddPayment');
      for (const s of view.splits.slice(0, -1)) {
        const r = ok(await post(kit.hub, kit.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: s.split_no, expected_total_minor: s.totals.as_paid.total_minor }), 'CloseSplit (earlier split)');
        expect(r.events.filter((e) => e.event_type === 'OrderCosted')).toEqual([]); // C2: an earlier split costs nothing
      }
      ok(await post(kit.hub, kit.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [race.order_id], reason_code: 'customer_will_pay_later' }), 'CarryOverOrders');
      await countShifts();
      const last = view.splits[view.splits.length - 1]!;

      const closeSplit = () => post(kit!.hub, kit!.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: last.split_no, expected_total_minor: last.totals.as_paid.total_minor }, `race-split-${round}`);
      const closeDay = () => post(kit!.hub, kit!.manager, 'close-business-day', 'CloseBusinessDay', {}, `race-day-${round}`);
      const later = <T>(f: () => Promise<T>): Promise<T> => (tick === 0 ? f() : new Promise((res) => setImmediate(() => res(tick === 1 ? f() : Promise.resolve().then(f)))));
      const [split, day] = dayFirst
        ? await Promise.all([later(closeSplit), closeDay()]).then(([s, d]) => [s, d] as const)
        : await Promise.all([closeSplit(), later(closeDay)]).then(([s, d]) => [s, d] as const);
      ok(split, `round ${round}: CloseSplit`);
      ok(day, `round ${round}: CloseBusinessDay`);

      // who committed first: the last split's invoice (the newest InvoiceIssued) before or after this BusinessDayClosed
      const seqOf = (type: string) => count('SELECT MAX(seq) FROM events WHERE event_type = ?', type);
      const winner: 'split' | 'day' = seqOf('InvoiceIssued') < seqOf('BusinessDayClosed') ? 'split' : 'day';
      winners.push(winner);
      const winnerReply = winner === 'split' ? split : day;
      const loserReply = winner === 'split' ? day : split;

      // the racing order: exactly one OrderCosted, in the winner's append, none in the loser's
      const events = costedOn(race.order_id);
      expect(events, `round ${round} (${winner} first)`).toHaveLength(1);
      expect(events[0]!.trigger).toBe(winner === 'split' ? 'bill_close' : 'day_close');
      expect(winnerReply.events.filter((e) => e.event_type === 'OrderCosted' && e.stream_id === race.order_id)).toHaveLength(1);
      expect(loserReply.events.filter((e) => e.event_type === 'OrderCosted' && e.stream_id === race.order_id)).toEqual([]);
      expect(events[0]!.lines.map((l) => l.order_item_id).sort()).toEqual([...race.lines].sort());
      // one set of rows, from that event, at the karahi's cost
      const rows = costRows(race.lines);
      expect(rows.map((r) => r.order_item_id)).toEqual([...race.lines].sort());
      expect(rows.every((r) => r.trigger === events[0]!.trigger && r.cost_status === 'costed' && r.line_cost_minor === KARAHI_MINOR)).toBe(true);
      const total = rows.reduce((a, r) => a + (r.line_cost_minor ?? 0), 0);
      expect(events[0]!.lines.reduce((a, l) => a + (l.line_cost_minor ?? 0), 0)).toBe(total);
      totals.push(total);

      // the early order: still its one bill_close event and row; the day close did not touch it
      expect(costedOn(early.order_id).map((p) => p.trigger)).toEqual(['bill_close']);
      expect(costRows(early.lines).map((r) => r.trigger)).toEqual(['bill_close']);
      // the day close costed nothing of this round's orders besides (at most) the racing one
      const dayCosted = day.events.filter((e) => e.event_type === 'OrderCosted').map((e) => e.stream_id);
      expect(dayCosted).toEqual(winner === 'day' ? [race.order_id] : []);

      // a command retry is idempotent by command_id (C§7): both replays add nothing
      const before = count('SELECT MAX(seq) FROM events');
      ok(await closeSplit(), 'CloseSplit replay');
      ok(await closeDay(), 'CloseBusinessDay replay');
      expect(count('SELECT MAX(seq) FROM events')).toBe(before);

      await reopenDay();
    }

    // whole log: no line costed twice; one row per costed line; rows = lines of every event
    expect(linesCostedTwice()).toEqual([]);
    const costedLines = count(`SELECT COUNT(*) FROM events e, json_each(e.payload, '$.lines') WHERE e.event_type = 'OrderCosted'`);
    expect(count('SELECT COUNT(*) FROM sale_line_costs')).toBe(costedLines);
    expect(costedLines).toBe(ROUNDS * 3);
    expect(count(`SELECT COUNT(*) FROM events WHERE event_type = 'InvoiceIssued'`)).toBeGreaterThanOrEqual(ROUNDS * 2);
    // equal totals whoever won
    expect(new Set(totals)).toEqual(new Set([2 * KARAHI_MINOR]));
    // the race is real: both commit orders happened (else the rounds proved one order only)
    expect(new Set(winners)).toEqual(new Set(['split', 'day']));
  });
});

// ======================================================================================================= #28 (N-1)

/** The real prepare, with `BILL_CLOSE_READ` / `DAY_CLOSE_READ`'s first `.all` replaced by `fault`. */
function faultRead(sqlOf: string, fault: (hubDb: Database.Database) => never): { calls: () => number } {
  const hubDb = db();
  const real = hubDb.prepare.bind(hubDb);
  let injected = 0;
  hubDb.prepare = ((sql: string) => {
    const stmt = real(sql);
    if (sql !== sqlOf || injected > 0) return stmt;
    const run = stmt.all.bind(stmt);
    stmt.all = ((...args: unknown[]) => {
      if (injected > 0) return run(...(args as []));
      injected += 1;
      return fault(hubDb);
    }) as typeof stmt.all;
    return stmt;
  }) as typeof hubDb.prepare;
  restorePrepare = () => {
    hubDb.prepare = real as typeof hubDb.prepare;
  };
  return { calls: () => injected };
}

/**
 * The close failed on the injected error itself (rethrown by the appender), not later: neither swallowed
 * (`sale_cost.failed`) nor followed by a write outside the transaction ("appendEvents requires a transaction").
 */
function failedOnTheInjectedError(message: string): void {
  const logs = kit!.hub.logs();
  expect(logs).not.toContain('requires a transaction');
  expect(logs).not.toContain('"sale_cost.failed"');
  expect(logs).toContain(message);
}

const SQLITE_FULL = () => Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' });

/** A takeaway of 2 karahis with its one split paid; returns what CloseSplit needs. */
async function paidTakeaway(prefix: string) {
  applyInventory();
  const t = takeaway(prefix, 2);
  const bill_ref = { order_id: t.order_id };
  const s = (await billView(bill_ref)).splits[0]!;
  ok(await post(kit!.hub, kit!.cashier, 'add-payment', 'AddPayment', { bill_ref, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: s.totals.as_paid.total_minor }), 'AddPayment');
  const close = (command_id: string) => post(kit!.hub, kit!.cashier, 'close-split', 'CloseSplit', { bill_ref, split_no: 1, expected_total_minor: s.totals.as_paid.total_minor }, command_id);
  return { ...t, close };
}

const written = (order_id: string) => ({
  seq: count('SELECT COALESCE(MAX(seq), 0) FROM events'),
  invoices: count('SELECT COUNT(*) FROM invoices'),
  invoiceEvents: count(`SELECT COUNT(*) FROM events WHERE event_type = 'InvoiceIssued'`),
  closeCommands: count(`SELECT COUNT(*) FROM processed_commands WHERE command_type = 'CloseSplit'`),
  costed: count(`SELECT COUNT(*) FROM events WHERE event_type = 'OrderCosted' AND stream_id = ?`, order_id),
  rows: count(`SELECT COUNT(*) FROM sale_line_costs l JOIN order_lines o USING (order_item_id) WHERE o.order_id = ?`, order_id),
  billed: count(`SELECT COUNT(*) FROM orders WHERE order_id = ? AND billed_at IS NOT NULL`, order_id),
});

describe('[08c #28, C2a run 2 N-1] a transaction-ended error in the bill-close appender', () => {
  it('[08c #28] SQLITE_FULL after a ROLLBACK (inTransaction false) → CloseSplit fails, no invoice, no command row, nothing appended; the retry with the same command id issues exactly one invoice and one OrderCosted; a replay adds nothing', async () => {
    kit = await startKit();
    const t = await paidTakeaway('NF');
    const before = written(t.order_id);
    const f = faultRead(BILL_CLOSE_READ, (hubDb) => {
      hubDb.exec('ROLLBACK');
      expect(hubDb.inTransaction).toBe(false);
      throw SQLITE_FULL();
    });
    const failed = await t.close('cmd-n1-full');
    expect(f.calls()).toBe(1);
    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(failed.events).toEqual([]);
    failedOnTheInjectedError('database or disk is full');
    expect(written(t.order_id)).toEqual(before);
    expect(count('SELECT COUNT(*) FROM processed_commands WHERE command_id = ?', 'cmd-n1-full')).toBe(0);

    const retry = ok(await t.close('cmd-n1-full'), 'CloseSplit retry (same command id)');
    expect(retry.events.filter((e) => e.event_type === 'InvoiceIssued')).toHaveLength(1);
    expect(retry.events.filter((e) => e.event_type === 'OrderCosted')).toHaveLength(1);
    const after = written(t.order_id);
    expect(after).toEqual({
      seq: after.seq,
      invoices: before.invoices + 1,
      invoiceEvents: before.invoiceEvents + 1,
      closeCommands: before.closeCommands + 1,
      costed: 1,
      rows: 2,
      billed: 1,
    });
    expect(costRows(t.lines).map((r) => [r.trigger, r.line_cost_minor])).toEqual([['bill_close', KARAHI_MINOR], ['bill_close', KARAHI_MINOR]]);

    const replay = ok(await t.close('cmd-n1-full'), 'CloseSplit replay');
    expect(replay.events.map((e) => e.event_type)).toEqual(retry.events.map((e) => e.event_type));
    expect(written(t.order_id)).toEqual(after);
  });

  it('[08c #28] keyed on inTransaction, not on the code: a code-less error after the ROLLBACK is rethrown (no invoice); an SQLITE_FULL-coded error with the transaction alive is swallowed (the close goes through, no OrderCosted, the day close costs it)', async () => {
    kit = await startKit();
    // (a) no code, transaction ended → rethrown
    const a = await paidTakeaway('NA');
    const beforeA = written(a.order_id);
    faultRead(BILL_CLOSE_READ, (hubDb) => {
      hubDb.exec('ROLLBACK');
      throw new Error('disk I/O error');
    });
    const failedA = await a.close('cmd-n1-plain');
    expect(failedA.status).toBeGreaterThanOrEqual(500);
    failedOnTheInjectedError('disk I/O error');
    expect(written(a.order_id)).toEqual(beforeA);
    restorePrepare!();
    ok(await a.close('cmd-n1-plain'), 'retry a');
    expect(written(a.order_id)).toMatchObject({ invoices: beforeA.invoices + 1, costed: 1, rows: 2 });

    // (b) SQLITE_FULL code, transaction alive → C2a swallows: the close is answered 200, one invoice, no OrderCosted
    const b = await paidTakeaway('NB');
    const beforeB = written(b.order_id);
    faultRead(BILL_CLOSE_READ, () => {
      throw SQLITE_FULL();
    });
    const closedB = ok(await b.close('cmd-n1-alive'), 'CloseSplit b');
    restorePrepare!();
    expect(closedB.events.filter((e) => e.event_type === 'InvoiceIssued')).toHaveLength(1);
    expect(written(b.order_id)).toMatchObject({ invoices: beforeB.invoices + 1, closeCommands: beforeB.closeCommands + 1, costed: 0, rows: 0 });
    expect(kit.hub.logs()).toContain('"sale_cost.failed"');
    // the day close then costs b's lines (C3), and only b's
    await countShifts();
    const day = ok(await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {}, 'cmd-n1-day'), 'CloseBusinessDay');
    expect(day.events.filter((e) => e.event_type === 'OrderCosted').map((e) => e.stream_id)).toEqual([b.order_id]);
    expect(costRows(b.lines).map((r) => r.trigger)).toEqual(['day_close', 'day_close']);
    expect(linesCostedTwice()).toEqual([]);
  });

  it('[08c #28] (day half) SQLITE_FULL after a ROLLBACK in the day-close read → CloseBusinessDay fails, no Z, no OrderCosted, no command row; the retry with the same command id closes once and costs the carried order once', async () => {
    kit = await startKit();
    applyInventory();
    const t = takeaway('ND', 2);
    ok(await post(kit.hub, kit.manager, 'carry-over-orders', 'CarryOverOrders', { order_ids: [t.order_id], reason_code: 'customer_will_pay_later' }), 'CarryOverOrders');
    await countShifts();
    const seq = count('SELECT MAX(seq) FROM events');
    faultRead(DAY_CLOSE_READ, (hubDb) => {
      hubDb.exec('ROLLBACK');
      throw SQLITE_FULL();
    });
    const failed = await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {}, 'cmd-n1-dayfull');
    expect(failed.status).toBeGreaterThanOrEqual(500);
    failedOnTheInjectedError('database or disk is full');
    expect(count('SELECT MAX(seq) FROM events')).toBe(seq);
    expect(count(`SELECT COUNT(*) FROM events WHERE event_type IN ('ZReportIssued', 'BusinessDayClosed', 'OrderCosted')`)).toBe(0);
    expect(count('SELECT COUNT(*) FROM processed_commands WHERE command_id = ?', 'cmd-n1-dayfull')).toBe(0);
    expect((kit.hub.deps.state.get() as { business_day: { closed_at: number | null } }).business_day.closed_at).toBeNull();
    const retry = ok(await post(kit.hub, kit.manager, 'close-business-day', 'CloseBusinessDay', {}, 'cmd-n1-dayfull'), 'retry');
    expect(retry.events.filter((e) => e.event_type === 'BusinessDayClosed')).toHaveLength(1);
    expect(count(`SELECT COUNT(*) FROM events WHERE event_type = 'ZReportIssued'`)).toBe(1);
    expect(costedOn(t.order_id).map((p) => p.trigger)).toEqual(['day_close']);
    expect(costRows(t.lines).map((r) => [r.trigger, r.line_cost_minor])).toEqual([['day_close', KARAHI_MINOR], ['day_close', KARAHI_MINOR]]);
  });
});
