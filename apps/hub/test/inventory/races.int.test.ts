// 08 v1.4 Part D §10.3 races (08d-1 cases: #23, #25, #28), S7, S9, S14, S19, §6.1, §6.4, §6.5, with the v1.0.1 patch
// (Dp-2: reversal and replacement applied as two events, the replacement at the reversed event's order_seq; Dp-13: one
// projection). 08d plan t1, written by a session that wrote none of the hub code (lanes H h3 / h4 / h5). Real hub through
// the 08d sheet kit (fixtures/sheet.ts, P0.6): real commands over HTTP (POST /commands/*), the boot's projections; nothing
// mocked.
//
// How a race is run (as 08c's sale-cost-races.int.test.ts, test #30): better-sqlite3 is synchronous and the hub has one
// writer. Each case runs rounds of four modes. The two same-tick modes are the true race: both commands are issued in
// one tick (either first), both requests in flight together before either commits (asserted), the winner observed. The
// two forced-order modes are sequential, not a race: the second command is issued only once the first has committed
// its event, so each commit order is pinned and certainly covered. Each round starts on a fresh kit. No timing asserts.
import { foldItemCost, onHand, type ItemStep, type Unit } from '@pos/domain';
import type { CountRecordedPayload, GoodsReceivedPayload, InventoryEntryReversedPayload } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { startSheetKit, SX, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

// ------------------------------------------------------------------------------------------------ helpers

const db = () => kit!.hub.deps.db;
const ok = (r: Reply, what: string): Reply => {
  expect(r.status, `${what}: ${JSON.stringify(r.error)}`).toBe(200);
  return r;
};
const scalar = (sql: string, ...args: unknown[]): number => (db().prepare(sql).pluck().get(...args) as number | null) ?? 0;
const maxSeq = () => scalar('SELECT MAX(seq) FROM events');
const committed = (type: string, since: number) => scalar('SELECT COUNT(*) FROM events WHERE event_type = ? AND seq > ?', type, since) > 0;

let cmdSeq = 0;
const send = (who: Who, path: string, type: string, payload: Record<string, unknown>): Promise<Reply> => {
  cmdSeq += 1;
  return post(kit!.hub, who, path, type, payload, `race-${path}-${cmdSeq}`);
};
const kg = (stock_item_id: string, qty_num: number, price_total_minor?: string) => ({
  stock_item_id,
  unit_name: 'kg',
  qty_num,
  ...(price_total_minor === undefined ? {} : { price_total_minor }),
});
const receive = (who: Who, lines: unknown[]) => send(who, 'receive-goods', 'ReceiveGoods', { lines });
const count = (who: Who, kgs: number) =>
  send(who, 'record-count', 'RecordCount', { business_day_id: kit!.business_day_id, entries: [{ stock_item_id: SX.beef, qty: { unit_name: 'kg', qty_num: kgs } }] });
const lastEventId = (type: string) => db().prepare('SELECT event_id FROM events WHERE event_type = ? ORDER BY seq DESC LIMIT 1').pluck().get(type) as string;

const MODES = ['same_tick_a_first', 'same_tick_b_first', 'a_built_first', 'b_built_first'] as const;
type Mode = (typeof MODES)[number];
/** 8 rounds: every mode twice. */
const ROUNDS = MODES.length * 2;

/**
 * Runs `a` and `b` as `mode` says. Same-tick modes (the race): both issued in one tick, and no event committed by the
 * time both are issued, so both requests are in flight together. Forced-order modes (sequential, pin the commit order):
 * issue the first, wait (setImmediate turns, no clock) until it has committed `marker` after `since`, then issue the
 * second.
 */
async function race(mode: Mode, a: () => Promise<Reply>, aMarker: string, b: () => Promise<Reply>, bMarker: string): Promise<[Reply, Reply]> {
  if (mode === 'same_tick_a_first' || mode === 'same_tick_b_first') {
    const since = maxSeq();
    let pa: Promise<Reply>;
    let pb: Promise<Reply>;
    if (mode === 'same_tick_a_first') {
      pa = a();
      pb = b();
    } else {
      pb = b();
      pa = a();
    }
    expect(maxSeq(), `${mode}: nothing committed while both requests are issued`).toBe(since);
    return Promise.all([pa, pb]);
  }
  const built = async (first: () => Promise<Reply>, marker: string, second: () => Promise<Reply>): Promise<[Reply, Reply]> => {
    const since = maxSeq();
    const p1 = first();
    for (let i = 0; i < 10_000 && !committed(marker, since); i += 1) await new Promise((r) => setImmediate(r));
    expect(committed(marker, since), `${mode}: ${marker} committed before the second command`).toBe(true);
    const p2 = second();
    return [await p1, await p2];
  };
  if (mode === 'a_built_first') return built(a, aMarker, b);
  const [rb, ra] = await built(b, bMarker, a);
  return [ra, rb];
}

/** The applied config with a 0 h day gap (as 08c's closeBusinessDay), then every open shift counted at its expected cash. */
async function readyToCloseDay(): Promise<void> {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, config: { ...e.config, day_min_gap_hours: 0 } });
  const open = db().prepare(`SELECT shift_id, staff_id, expected_cash_minor FROM shifts WHERE state = 'open' ORDER BY opened_at`).all() as Array<{
    shift_id: string;
    staff_id: string;
    expected_cash_minor: number;
  }>;
  for (const s of open) {
    const who = s.staff_id === kit!.cashier.staffId ? kit!.cashier : kit!.manager;
    ok(await send(who, 'count-shift', 'CountShift', { shift_id: s.shift_id, counted_minor: s.expected_cash_minor }), 'CountShift');
  }
}

// ------------------------------------------------------------------------------------------------ the oracle (#28)

type EventRow = { event_id: string; event_type: string; seq: number; payload: string };

/**
 * S7 / S19 from the committed event log alone (not from the projection's tables): the item's steps — every move of a
 * non-reversed GoodsReceived, every raw CountRecorded — each move at its `order_seq` (its own `seq`, or for a replacement
 * the reversed event's `order_seq`, v0.4 N-1), `day_seq` = the seq of the day's BusinessDayOpened; folded by
 * `foldItemCost`, which sorts by `(order_seq, seq, line_no)`. The returned steps are in that order too.
 */
function oracle(stock_item_id: string): { steps: ItemStep[]; state: ReturnType<typeof foldItemCost> } {
  const rows = db()
    .prepare(`SELECT event_id, event_type, seq, payload FROM events WHERE event_type IN ('GoodsReceived', 'CountRecorded', 'InventoryEntryReversed', 'BusinessDayOpened') ORDER BY seq`)
    .all() as EventRow[];
  const byId = new Map(rows.map((r) => [r.event_id, r]));
  const reversed = new Set(rows.filter((r) => r.event_type === 'InventoryEntryReversed').map((r) => (JSON.parse(r.payload) as InventoryEntryReversedPayload).reversed_event_id));
  const daySeq = (business_day_id: string) => {
    const d = byId.get(business_day_id);
    expect(d?.event_type, `day ${business_day_id}`).toBe('BusinessDayOpened');
    return d!.seq;
  };
  const orderSeq = (r: EventRow): number => {
    const replaces = (JSON.parse(r.payload) as GoodsReceivedPayload).replaces_event_id;
    return replaces === undefined ? r.seq : orderSeq(byId.get(replaces)!);
  };
  const steps: ItemStep[] = [];
  for (const r of rows) {
    if (r.event_type === 'GoodsReceived' && !reversed.has(r.event_id)) {
      const p = JSON.parse(r.payload) as GoodsReceivedPayload;
      for (const l of p.lines)
        if (l.stock_item_id === stock_item_id)
          steps.push({
            kind: 'move',
            order_seq: orderSeq(r),
            seq: r.seq,
            line_no: l.line_no,
            day_seq: daySeq(p.business_day_id),
            stock_unit: l.stock_unit as Unit,
            qty_signed: l.qty_stock_units,
            price_total_minor: l.price_total_minor ?? null,
          });
    }
    if (r.event_type === 'CountRecorded') {
      const p = JSON.parse(r.payload) as CountRecordedPayload;
      if (p.stock_item_id === stock_item_id)
        steps.push({ kind: 'raw_count', order_seq: r.seq, seq: r.seq, line_no: 0, day_seq: daySeq(p.business_day_id), stock_unit: p.stock_unit as Unit, qty: p.qty_stock_units });
    }
  }
  steps.sort((x, y) => x.order_seq - y.order_seq || x.seq - y.seq || x.line_no - y.line_no);
  return { steps, state: foldItemCost(steps) };
}

type CostRow = { fold_state: string; avg_micro: string | null; on_hand_stock_units: number; max_seen: number | null };
const costRow = (id: string) => db().prepare('SELECT fold_state, avg_micro, on_hand_stock_units, max_seen FROM inventory_item_cost WHERE stock_item_id = ?').get(id) as CostRow | undefined;

// ================================================================================================================ #23

describe('[08d #23, D§10.3] RecordCount ∥ RecordCount (same item, same day, two devices)', () => {
  it('[08d #23] two devices count beef on the open day together, 8 rounds, both orders: both events land (single writer), the later seq wins, "counted by" shows the later counter', { timeout: 120_000 }, async () => {
    const log: string[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      kit = await startSheetKit();
      const mode = MODES[round % MODES.length]!;
      ok(await receive(kit.storeKeeper, [kg(SX.beef, 10, '1600000')]), 'ReceiveGoods');
      // a = the store keeper on his device counts 7 kg; b = the manager on hers counts 9 kg
      const [a, b] = await race(mode, () => count(kit!.storeKeeper, 7), 'CountRecorded', () => count(kit!.manager, 9), 'CountRecorded');
      ok(a, `round ${round} (${mode}): store keeper's count`);
      ok(b, `round ${round} (${mode}): manager's count`);

      // both events land, on the day's sheet stream, one per command
      const events = db().prepare(`SELECT event_id, actor_id, seq, payload FROM events WHERE event_type = 'CountRecorded' ORDER BY seq`).all() as Array<{ event_id: string; actor_id: string; seq: number; payload: string }>;
      expect(events, `round ${round}`).toHaveLength(2);
      expect(new Set(events.map((e) => e.actor_id))).toEqual(new Set([kit.storeKeeper.staffId, kit.manager.staffId]));
      const [first, later] = events as [(typeof events)[0], (typeof events)[0]];
      if (mode === 'a_built_first') expect(later.actor_id).toBe(kit.manager.staffId);
      if (mode === 'b_built_first') expect(later.actor_id).toBe(kit.storeKeeper.staffId);
      const laterQty = later.actor_id === kit.manager.staffId ? 9_000 : 7_000;
      const firstReply = first.actor_id === kit.manager.staffId ? b : a;
      const laterReply = later.actor_id === kit.manager.staffId ? b : a;
      expect((JSON.parse(later.payload) as CountRecordedPayload).qty_stock_units).toBe(laterQty);
      // S9: the later one is the same-day recount
      expect(firstReply.result).toMatchObject({ business_day_id: kit.business_day_id, counts: [{ stock_item_id: SX.beef, superseded: false }] });
      expect(laterReply.result).toMatchObject({ business_day_id: kit.business_day_id, counts: [{ stock_item_id: SX.beef, qty_stock_units: laterQty, superseded: true }] });

      // the later seq wins: the day's count row, "counted by", the history keeps both
      expect(db().prepare('SELECT qty_stock_units, counted_by, event_id FROM inventory_counts WHERE business_day_id = ? AND stock_item_id = ?').get(kit.business_day_id, SX.beef)).toEqual({
        qty_stock_units: laterQty,
        counted_by: later.actor_id,
        event_id: later.event_id,
      });
      expect(scalar('SELECT COUNT(*) FROM inventory_count_history WHERE stock_item_id = ?', SX.beef)).toBe(2);
      // the MWA anchors on the later count (S7): on_hand = the later count
      expect(costRow(SX.beef)!.on_hand_stock_units).toBe(laterQty);
      log.push(`${mode}:${later.actor_id === kit.manager.staffId ? 'manager' : 'store'}-later`);
      await kit.hub.close();
      kit = undefined;
    }
    // both commit orders were seen
    expect(log.some((l) => l.endsWith('manager-later'))).toBe(true);
    expect(log.some((l) => l.endsWith('store-later'))).toBe(true);
  });
});

// ================================================================================================================ #25

describe('[08d #25, D§10.3] ReceiveGoods ∥ CloseBusinessDay', () => {
  it('[08d #25] a receipt and the day close in flight together, 8 rounds, both orders: the receipt commits on the open day (before BusinessDayClosed) or is refused 409 BUSINESS_DAY_NOT_OPEN; never on a closed day', { timeout: 120_000 }, async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      kit = await startSheetKit();
      const mode = MODES[round % MODES.length]!;
      const day = { business_day_id: kit.business_day_id, business_date: kit.business_date };
      await readyToCloseDay();
      const since = maxSeq();
      const [rcv, close] = await race(
        mode,
        () => receive(kit!.storeKeeper, [kg(SX.beef, 5, '800000')]),
        'GoodsReceived',
        () => send(kit!.manager, 'close-business-day', 'CloseBusinessDay', {}),
        'BusinessDayClosed',
      );
      ok(close, `round ${round} (${mode}): CloseBusinessDay`);
      const closedSeq = scalar(`SELECT MAX(seq) FROM events WHERE event_type = 'BusinessDayClosed' AND seq > ?`, since);
      expect(closedSeq, `round ${round}: BusinessDayClosed`).toBeGreaterThan(since);
      const receipts = db().prepare(`SELECT seq, payload FROM events WHERE event_type = 'GoodsReceived' AND seq > ?`).all(since) as Array<{ seq: number; payload: string }>;

      if (rcv.status === 200) {
        // committed on the open day, before the close
        expect(receipts, `round ${round}`).toHaveLength(1);
        expect(receipts[0]!.seq).toBeLessThan(closedSeq);
        const p = JSON.parse(receipts[0]!.payload) as GoodsReceivedPayload;
        expect({ business_day_id: p.business_day_id, business_date: p.business_date }).toEqual(day);
        expect(db().prepare('SELECT business_day_id, qty_stock_units FROM inventory_moves').all()).toEqual([{ business_day_id: day.business_day_id, qty_stock_units: 5_000 }]);
        outcomes.push(`${mode}:committed`);
      } else {
        expect([rcv.status, rcv.error?.code], `round ${round} (${mode})`).toEqual([409, 'BUSINESS_DAY_NOT_OPEN']);
        expect(receipts).toEqual([]);
        expect(scalar('SELECT COUNT(*) FROM inventory_moves')).toBe(0);
        outcomes.push(`${mode}:refused`);
      }
      // never on a closed day: no GoodsReceived after the close at all
      expect(scalar(`SELECT COUNT(*) FROM events WHERE event_type = 'GoodsReceived' AND seq > ?`, closedSeq)).toBe(0);
      if (mode === 'a_built_first') expect(rcv.status).toBe(200);
      if (mode === 'b_built_first') expect(rcv.status).toBe(409);
      await kit.hub.close();
      kit = undefined;
    }
    expect(outcomes.some((o) => o.endsWith('committed'))).toBe(true);
    expect(outcomes.some((o) => o.endsWith('refused'))).toBe(true);
  });
});

// ================================================================================================================ #28

describe('[08d #28, D§10.3] ReverseInventoryEntry (with replacement) ∥ a new ReceiveGoods of the same item', () => {
  it('[08d #28] 8 rounds, both orders: serialised (both 200); the replacement keeps the reversed receipt\'s order_seq; final avg / on_hand / max_seen / fold state = foldItemCost of the committed history in (order_seq, seq, line_no) order, the same in every round', { timeout: 120_000 }, async () => {
    const finals = new Set<string>();
    const winners: string[] = [];
    let tailStepAvg: string | null = null;
    for (let round = 0; round < ROUNDS; round += 1) {
      kit = await startSheetKit();
      const mode = MODES[round % MODES.length]!;
      // the history on the open day: R1 10 kg @ 1 600/kg; R2 (the typo to fix) 5 kg @ 2 000/kg; the count 12 kg (the
      // anchor); then R2 is reversed with a replacement 6 kg @ 1 800/kg while R3 4 kg @ 2 500/kg is received
      ok(await receive(kit.storeKeeper, [kg(SX.beef, 10, '1600000')]), 'R1');
      ok(await receive(kit.storeKeeper, [kg(SX.beef, 5, '1000000')]), 'R2');
      const r2 = lastEventId('GoodsReceived');
      const r2Seq = scalar('SELECT seq FROM events WHERE event_id = ?', r2);
      ok(await count(kit.storeKeeper, 12), 'count');
      const since = maxSeq();

      const [rev, r3] = await race(
        mode,
        () => send(kit!.storeKeeper, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: r2, note: 'wrong qty', replacement: { lines: [{ ...kg(SX.beef, 6, '1080000'), from_line_no: 1 }] } }),
        'InventoryEntryReversed',
        () => receive(kit!.manager, [kg(SX.beef, 4, '1000000')]),
        'GoodsReceived',
      );
      ok(rev, `round ${round} (${mode}): ReverseInventoryEntry`);
      ok(r3, `round ${round} (${mode}): ReceiveGoods`);

      // serialised: the reversal's two events are adjacent, the new receipt wholly before or after them
      const after = db().prepare('SELECT event_id, event_type, seq, payload FROM events WHERE seq > ? AND stream_type = ? ORDER BY seq').all(since, 'inventory') as EventRow[];
      expect(after.map((e) => e.event_type), `round ${round}`).toHaveLength(3);
      const revAt = after.findIndex((e) => e.event_type === 'InventoryEntryReversed');
      const replacement = after[revAt + 1]!;
      expect(replacement.event_type).toBe('GoodsReceived');
      expect((JSON.parse(replacement.payload) as GoodsReceivedPayload).replaces_event_id).toBe(r2);
      const winner = revAt === 0 ? 'reversal' : 'receipt';
      winners.push(winner);
      if (mode === 'a_built_first') expect(winner).toBe('reversal');
      if (mode === 'b_built_first') expect(winner).toBe('receipt');

      // the replacement's move sits at R2's place (order_seq = R2's), before the count; R2's line is reversed
      expect(db().prepare('SELECT reversed, order_seq FROM inventory_moves WHERE event_id = ?').all(r2)).toEqual([{ reversed: 1, order_seq: r2Seq }]);
      expect(db().prepare('SELECT reversed, order_seq, qty_stock_units FROM inventory_moves WHERE event_id = ?').all(replacement.event_id)).toEqual([{ reversed: 0, order_seq: r2Seq, qty_stock_units: 6_000 }]);

      // final avg = foldItemCost of the committed history in (order_seq, seq) order (the oracle reads the event log only)
      const { steps, state } = oracle(SX.beef);
      expect(steps.map((s) => [s.kind, s.kind === 'move' ? s.qty_signed : s.qty])).toEqual([
        ['move', 10_000],
        ['move', 6_000],
        ['raw_count', 12_000],
        ['move', 4_000],
      ]);
      const row = costRow(SX.beef)!;
      expect({ avg_micro: row.avg_micro, on_hand: row.on_hand_stock_units, max_seen: row.max_seen }, `round ${round} (${mode}, ${winner} first)`).toEqual({
        avg_micro: state.avg_micro,
        on_hand: onHand(state),
        max_seen: state.max_seen,
      });
      expect(JSON.parse(row.fold_state)).toEqual(state);
      expect(onHand(state)).toBe(16_000); // the anchor 12 kg + R3 4 kg; the replacement is before the anchor
      finals.add(JSON.stringify({ avg: row.avg_micro, on_hand: row.on_hand_stock_units, max_seen: row.max_seen }));

      // the test tells a tail step apart: folding the replacement LAST (after R3) gives another avg
      if (tailStepAvg === null) {
        const rep = steps[1]!;
        const tail = foldItemCost([steps[0]!, steps[2]!, steps[3]!, { ...rep, order_seq: Number.MAX_SAFE_INTEGER, seq: Number.MAX_SAFE_INTEGER }]);
        tailStepAvg = tail.avg_micro;
        expect(tailStepAvg).not.toBe(state.avg_micro);
      }
      await kit.hub.close();
      kit = undefined;
    }
    // the same final state whichever committed first (the replacement always folds at R2's place)
    expect(finals.size, [...finals].join(' | ')).toBe(1);
    expect(winners).toContain('reversal');
    expect(winners).toContain('receipt');
  });
});
