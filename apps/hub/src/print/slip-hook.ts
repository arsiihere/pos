import { TAKEAWAY_SLIP_REPLAY_MS } from '@pos/domain';
import type { FastifyBaseLogger } from 'fastify';
import type { HubConfig } from '../config/schema.js';
import type { WriterTx } from '../engine-host/writer.js';
import { slipPrinterRow } from './bill-routes.js';
import { queueSlipJob, rootOf, slipDoc, slipDue, slipHeld, slipParts, slipSettingOn, TOKEN_SLIP_COLUMNS, type TokenOrder, type TokenOrderSlipPart } from './commands/print-takeaway-slip.js';
import type { EngineState } from '@pos/engine';
import { branchConfig } from '../sync/branch-config-holder.js';
import { counterOnlyLines, tokenReadyOf } from './render/ready-at.js';

// 03c v1.0.16 §3.11 trigger 1, §4.2 `queueTakeawaySlipOnSubmit` (task 32; 02b-TK R6; hostile run 1): the Send · pay
// later slip, called by 02b's SubmitOrder after its append, in the same writer transaction (rows Q-TK-1…Q-TK-3), so
// the job commits and rolls back with the order and D32 covers every retransmit. Never throws: the work runs in a
// SAVEPOINT (better-sqlite3's nested transaction); any error rolls back to it, is logged `print.slip.failed` with
// ids only, and gives `skipped: 'failed'`. Statements ≤ 3 for a root (printer 1 + job 2), ≤ 4 for an addition (+ the
// token read). ⚠️ 03c v1.0.17 SL-7 (02b v1.0.36 DO-5): the root reads its token too (customer first name, items,
// total for the slip), so ≤ 4 for a root as well. `deps` carries the hub config (branch name) and the logger, which the caller holds.

export interface SubmitSlipInput {
  order_id: string;
  adds_to_order_id: string | null;
  token: number;
  business_date: string;
  placed_at: number;
  pickup_at_ms: number | null;
  /** the submit's own plan (OrderPlaced.groups[]): the new order is not yet in this transaction's engine state */
  groups: ReadonlyArray<{ target_land_ms: number; promise_ms: number }>;
  /** ⚠️ 03c v1.0.35 PQ24-14: the new order's kitchen lines and their stations (the plan's); absent = not known (no "Ready now") */
  lines?: ReadonlyArray<{ order_item_id: string; station_id: string | null }>;
  /** ⚠️ 03c v1.0.35 PQ24-14: the engine state before this order (an addition's earlier orders) */
  state?: Readonly<EngineState>;
  device_id: string;
  /** the accepted, clamped `queued_at` (02b §3.12), null for a live submit */
  queued_at: number | null;
  now: number;
}

export type SubmitSlipSkipped = 'setting_off' | 'replay_late' | 'slip_held' | 'no_printer' | 'failed';

export interface SubmitSlipResult {
  printed: boolean;
  job_id: string | null;
  skipped: null | SubmitSlipSkipped;
}

export interface SubmitSlipDeps {
  config: HubConfig;
  log: FastifyBaseLogger;
}

/** Test seam (03c test 65: "a builder that throws (injected)"); never set in production. */
export const slipHookTestHooks: { beforeBuild?: () => void } = {};

// §6.14 step 3's token read (the new order is folded already: this runs after the append). 1 statement.
const TOKEN_SQL = `SELECT t.order_id, t.placed_at, t.billed_at, t.cancelled_at, t.pickup_at_ms, t.business_date, ${TOKEN_SLIP_COLUMNS}
  FROM orders n JOIN orders t ON t.order_type = 'takeaway' AND t.business_date = n.business_date AND t.token = n.token AND t.bill_key IS n.bill_key -- ⚠️ 02b v1.0.75 TR-1
 WHERE n.order_id = ?`;

function readyNowOf(input: SubmitSlipInput, earlier: readonly string[]): boolean {
  if (input.lines === undefined || input.state === undefined) return false;
  const state = input.state;
  if (earlier.some((o) => state.orders[o] === undefined)) return false; // an earlier order out of the engine: not known
  const ids = [...input.lines.map((l) => l.order_item_id), ...earlier.flatMap((o) => state.orders[o]!.line_ids)];
  const lines = { ...state.lines, ...Object.fromEntries(input.lines.map((l) => [l.order_item_id, { station_id: l.station_id, stage: 'added' as const }])) };
  return counterOnlyLines({ lines: lines as EngineState['lines'] }, branchConfig(), ids);
}

export function queueTakeawaySlipOnSubmit(tx: WriterTx, input: SubmitSlipInput, deps: SubmitSlipDeps): SubmitSlipResult {
  const ids = { order_id: input.order_id, device_id: input.device_id };
  const skip = (skipped: SubmitSlipSkipped): SubmitSlipResult => ({ printed: false, job_id: null, skipped });
  try {
    return tx.db.transaction((): SubmitSlipResult => {
      if (!slipSettingOn()) return skip('setting_off');
      // §3.11 Queued replay: two stored times, never the arrival timing (AD-32)
      if (input.queued_at !== null && input.now - input.queued_at > TAKEAWAY_SLIP_REPLAY_MS) return skip('replay_late');
      let root: TokenOrder = { order_id: input.order_id, placed_at: input.placed_at, billed_at: null, cancelled_at: null, pickup_at_ms: input.pickup_at_ms, business_date: input.business_date };
      let earlier: string[] = [];
      const tokenOrders = (): Array<TokenOrder & TokenOrderSlipPart> => tx.db.prepare(TOKEN_SQL).all(input.order_id) as Array<TokenOrder & TokenOrderSlipPart>;
      let orders: Array<TokenOrder & TokenOrderSlipPart> | null = null;
      if (input.adds_to_order_id !== null) {
        orders = tokenOrders();
        if (slipHeld(orders, input.order_id)) return skip('slip_held');
        root = rootOf(orders);
        earlier = orders.filter((o) => o.order_id !== input.order_id && o.cancelled_at === null).map((o) => o.order_id);
      }
      const printer = slipPrinterRow(tx.db, { device_id: input.device_id });
      if (printer === null) {
        deps.log.info({ ...ids, root_order_id: root.order_id }, 'print.slip.no_printer');
        return skip('no_printer');
      }
      // SL-7: a root reads its token here, after the printer (the slip's name, items and total)
      orders ??= tokenOrders();
      const parts = slipParts(
        orders.filter((o) => o.cancelled_at === null && (o.order_id === input.order_id || earlier.includes(o.order_id))),
        root.order_id,
      );
      slipHookTestHooks.beforeBuild?.();
      // ⚠️ 03c v1.0.18 RT-2 (05 v1.0.56 L1, R5-54): the token's stored time (the new order is folded already)
      const ready_at = tokenReadyOf(orders.filter((o) => o.order_id === input.order_id || earlier.includes(o.order_id)));
      // ⚠️ 03c v1.0.29 PQ17-3 (QA17-15): the amount to pay = the bill's totals (05 §6.2a keyBalances, +1 statement)
      const due = slipDue(tx.db, orders.find((o) => o.order_id === root.order_id)?.bill_key ?? null);
      // ⚠️ 03c v1.0.35 PQ24-14 (05 v1.0.88 QA24-14): counter items only → "Ready now" — 05's one rule over the token's lines
      // (the new order's planned lines with the engine's earlier ones; memory)
      const ready_now = readyNowOf(input, earlier);
      const doc = slipDoc(deps.config, tx.clock, { reprint: false, token: input.token, root, ...(input.state === undefined ? {} : { state: input.state }), ready_at, parts, due, ready_now }, printer.paper_width_mm, deps.log);
      const { job_id } = queueSlipJob(tx, printer.printer_id, doc, root.order_id);
      return { printed: true, job_id, skipped: null };
    })();
  } catch (e) {
    deps.log.warn({ ...ids, error: e instanceof Error ? e.name : 'unknown' }, 'print.slip.failed');
    return skip('failed');
  }
}
