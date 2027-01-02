import { billCodeOf, currencyExponent, currencyText, DomainError, formatMoney, type Doc } from '@pos/domain';
import { HUB_ENGINE_SETTING_DEFAULTS } from '@pos/events';
import type { EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { HubConfig } from '../../config/schema.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import type { WriterTx } from '../../engine-host/writer.js';
import { hubTime } from '../../lib/hub-time.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { printDocument } from '../api.js';
import { slipPrinterRow } from '../bill-routes.js';
import { tokenDate } from '../../kds/token-date.js';
import { orderMoved } from '../../orders/change/moved.js';
import { clock12, shortDay } from '../render/jobs.js';
import { counterOnlyOrders, tokenReadyOf } from '../render/ready-at.js';
import { slipDue, type SlipDue } from '../slip-due.js';
export { slipDue };
import { buildTakeawaySlipDoc, customerFirstName, printableBranchName } from '../render/takeaway-slip.js';

// 03c v1.0.16 §3.11 (Takeaway token slip, P15), §6.14 `PrintTakeawaySlip`, §3.10 (task 31; 02b-TK R6; hostile runs 1–2).
// The token's orders, its root (first by placed_at, order_id; cancelled included), the addition rule, the duplicate
// check, the printer (`slipPrinterRow`) and the slip job (`printDocument` with `kind_label 'Token slip'` and the root's
// `order_id`). No event (owner decision D-4). The submit hook (§3.11 trigger 1, `print/slip-hook.ts`) shares the
// token rules and the build below.

export const TOKEN_SLIP_KIND_LABEL = 'Token slip';

export type SlipSkipped = 'setting_off' | 'slip_held' | 'already_printed' | 'no_printer';

/** One order of the token (`orders`, §5 of 02b), read only. */
export interface TokenOrder {
  order_id: string;
  placed_at: number;
  billed_at: number | null;
  cancelled_at: number | null;
  pickup_at_ms: number | null;
  /** 03c v1.0.45 CD-1: the token's business date (every order of a token has its root's) */
  business_date: string;
}

/**
 * ⚠️ 03c v1.0.17 SL-7, 02b v1.0.36 DO-5: per token order, what the slip prints of it — the customer name (its first word
 * only reaches paper), the live item lines and their amount. Read with the token's orders, +0 statements.
 */
export interface TokenOrderSlipPart {
  customer_name: string | null;
  item_count: number;
  total_minor: number;
  /** ⚠️ 03c v1.0.18 RT-2 (05 v1.0.56 L1): the order's ready time stored at accept */
  ready_at_ms: number | null;
  /** ⚠️ 03c v1.0.29 PQ17-3: the order's bill key (the token's bill: its amount to pay) */
  bill_key?: string | null;
}

/** SL-7: SQL columns over an `orders t` row (embedded in the token reads, 0 extra statements). */
export const TOKEN_SLIP_COLUMNS = `t.customer_name, t.ready_at_ms, t.bill_key,
       (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = t.order_id AND l.line_kind IN ('item', 'deal')
           AND l.units - l.removed_units - l.voided_units > 0) AS item_count,
       (SELECT COALESCE(SUM(CASE WHEN l.units = 0 THEN 0
                                 ELSE (COALESCE(l.line_total_minor, 0) * (l.units - l.removed_units - l.voided_units)) / l.units END), 0)
          FROM order_lines l WHERE l.order_id = t.order_id AND l.line_kind <> 'deal_part') AS total_minor`;

/** §3.11 Which orders: the root = the first by `(placed_at, order_id)`, cancelled included. */
export function rootOf<T extends Pick<TokenOrder, 'order_id' | 'placed_at'>>(orders: readonly T[]): T {
  return [...orders].sort((a, b) => a.placed_at - b.placed_at || (a.order_id < b.order_id ? -1 : a.order_id > b.order_id ? 1 : 0))[0]!;
}

/** §3.11 Addition rule: an order that is not the root prints only when every other non-cancelled order is billed. */
export function slipHeld(orders: readonly TokenOrder[], order_id: string): boolean {
  if (rootOf(orders).order_id === order_id) return false;
  return orders.some((o) => o.order_id !== order_id && o.cancelled_at === null && o.billed_at === null);
}

/** §3.11 Setting: `takeaway_slip_on_send`, the one default source of 01a v2.11 TS-3. */
export function slipSettingOn(): boolean {
  return branchConfig()?.engine_settings.takeaway_slip_on_send ?? HUB_ENGINE_SETTING_DEFAULTS.takeaway_slip_on_send;
}

// §6.14 step 7 (hostile run 2 R2-m-3): a non-cancelled `document` job of the root that is a Token slip. 1 statement.
const DUPLICATE_SQL = `SELECT 1 FROM print_jobs WHERE kind = 'document' AND order_id = ? AND cancelled_at IS NULL
   AND json_extract(payload, '$.kind_label') = '${TOKEN_SLIP_KIND_LABEL}' LIMIT 1`;

export function slipAlreadyPrinted(db: Database.Database, root_order_id: string): boolean {
  return db.prepare(DUPLICATE_SQL).pluck().get(root_order_id) !== undefined;
}

/**
 * §3.11 QR: 00 HPA v1.13 `statusLink(order_id) → { path, url } | null`. Tier 1 injects a statusLink that always
 * returns null (no QR block, no scan lines; the slip still prints).
 */
export const statusLink = (order_id: string): { path: string; url: string } | null => {
  void order_id;
  return null;
};

/** §3.11 Layout inputs the caller knows: the token, its root and the Ready time (null → no Ready line). */
export interface SlipBuild {
  reprint: boolean;
  token: number;
  root: TokenOrder;
  /** ⚠️ 03c v1.0.45 CD-1: the engine's open day, which says whether the token is a carried one (`tokenDate`); absent = no day line */
  state?: Pick<EngineState, 'business_day'>;
  ready_at: number | null;
  /** ⚠️ 03c v1.0.35 PQ24-14: every live line of the token is at a counter station (05 `counterOnlyLines`); absent = false */
  ready_now?: boolean;
  /** SL-7: the token's live (non-cancelled) orders' slip parts, root first */
  parts: readonly TokenOrderSlipPart[];
  /** ⚠️ 03c v1.0.29 PQ17-3 (QA17-15): the token's bill totals by method (`slipDue`); absent = the items' sum */
  due?: SlipDue;
}

/**
 * §3.11: the slip `Doc` (memory: hub config, hub time; `statusLink` null in Tier 1). A branch name that cannot print
 * (empty, or more than half its letters PC437 '?') is left out by the builder and logged `print.slip.name_unprintable`
 * with ids only.
 */
export function slipDoc(config: HubConfig, clock: CommandCtx['clock'], b: SlipBuild, paper_width_mm: number, log?: Pick<FastifyInstance['log'], 'info'>): Doc {
  const { utc_offset_ms } = hubTime(clock);
  if (printableBranchName(config.provisioned?.branch_name ?? '') === null) log?.info({ root_order_id: b.root.order_id, token: b.token }, 'print.slip.name_unprintable');
  void statusLink(b.root.order_id); // Tier 1: always null, so the builder gets no status_url
  const branch = branchConfig();
  const exponent = branch === null ? 0 : currencyExponent(branch.currency_code);
  // ⚠️ 03c v1.0.29 PQ17-3 (QA17-15): the amount to pay (the bill's cash total), and each other total when it differs
  const cash = b.due?.find((m) => m.class === 'cash' && m.total_minor !== null)?.total_minor ?? null;
  const total = cash ?? b.parts.reduce((n, p) => n + p.total_minor, 0);
  const money = (minor: number) => `${currencyText(branch?.currency_code ?? '')} ${formatMoney(minor, exponent)}`.trim();
  const others = cash === null ? [] : [...new Set((b.due ?? []).filter((m) => m.class !== 'cash' && m.total_minor !== null && m.total_minor !== cash).map((m) => m.total_minor!))];
  const day = b.state?.business_day === undefined ? null : tokenDate(b.state, { business_date: b.root.business_date, root_placed_at: b.root.placed_at });
  return buildTakeawaySlipDoc(
    {
      reprint: b.reprint,
      branch_name: config.provisioned?.branch_name ?? '',
      // DO-5: the restaurant's phone (receipt settings), never the customer's
      restaurant_phone: branch?.billing?.receipt.phone ?? null,
      customer_first_name: customerFirstName(b.parts.find((p) => p.customer_name !== null)?.customer_name ?? null),
      token: b.token,
      day_text: day === null ? null : shortDay(day),
      ready_at_text: b.ready_at === null ? null : clock12(b.ready_at, utc_offset_ms),
      ...(b.ready_now === true ? { ready_now: true } : {}), // ⚠️ 03c v1.0.35 PQ24-14
      item_count: b.parts.reduce((n, p) => n + p.item_count, 0),
      total_text: money(total),
      other_totals: others.map((minor) => `Card / digital ${money(minor)}`),
      placed_at_text: clock12(b.root.placed_at, utc_offset_ms),
      bill_code: billCodeOf({ order_id: b.root.order_id }), // 05 DB-14: K + the bill key's root order
      paid: null, // §6.14: a billed token is refused, so a printed slip is always pay at the counter
    },
    paper_width_mm <= 58 ? 32 : 48,
  );
}

/** SL-7: the live orders' slip parts, the root first. */
export function slipParts(orders: ReadonlyArray<TokenOrder & TokenOrderSlipPart>, root_order_id: string): TokenOrderSlipPart[] {
  return [...orders]
    .sort((a, b) => (a.order_id === root_order_id ? -1 : b.order_id === root_order_id ? 1 : 0))
    .map((o) => ({ customer_name: o.customer_name, item_count: o.item_count, total_minor: o.total_minor, ready_at_ms: o.ready_at_ms, bill_key: o.bill_key ?? null }));
}

/** §3.11 Job: `printDocument(tx, printer_id, doc, { kind_label: 'Token slip', order_id: root })` (2 statements). */
export function queueSlipJob(tx: WriterTx, printer_id: string, doc: Doc, root_order_id: string): { job_id: string } {
  return printDocument(tx, printer_id, doc, { kind_label: TOKEN_SLIP_KIND_LABEL, order_id: root_order_id });
}

// §6.14 step 3: the named order LEFT JOIN the takeaway orders of its (business_date, token) (index orders_token_day).
// A non-takeaway order has no token, so only its own row returns. 1 statement.
const TOKEN_SQL = `SELECT n.order_type, n.cancelled_at AS n_cancelled_at, n.billed_at AS n_billed_at, n.token,
       t.order_id, t.placed_at, t.billed_at, t.cancelled_at, t.pickup_at_ms, t.business_date, ${TOKEN_SLIP_COLUMNS}
  FROM orders n
  LEFT JOIN orders t ON n.order_type = 'takeaway' AND t.order_type = 'takeaway'
                    AND t.business_date = n.business_date AND t.token = n.token AND t.bill_key IS n.bill_key -- ⚠️ 02b v1.0.75 TR-1
 WHERE n.order_id = ?`;

interface TokenRow extends Partial<TokenOrder>, Partial<TokenOrderSlipPart> {
  order_type: string;
  n_cancelled_at: number | null;
  n_billed_at: number | null;
  token: number | null;
}

const Payload = z
  .object({
    order_id: z.string().min(1).max(64),
    reason: z.enum(['pay_later', 'reprint']),
    printer_id: z.string().min(1).max(64).optional(),
  })
  .strict();

export interface SlipResult {
  printed: boolean;
  job_id: string | null;
  skipped: null | SlipSkipped;
}

function handle(ctx: CommandCtx, payload: z.infer<typeof Payload>, log: FastifyInstance['log']): SlipResult {
  const db = ctx.tx.db;
  // Step 3: the token (1).
  const rows = db.prepare(TOKEN_SQL).all(payload.order_id) as TokenRow[];
  // Step 4: refusals, in this order.
  const named = rows[0];
  if (named === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id: payload.order_id });
  const refuse = (reason: 'not_takeaway' | 'cancelled' | 'billed'): never => {
    throw new DomainError('TAKEAWAY_SLIP_NOT_ALLOWED', { order_id: payload.order_id, reason });
  };
  if (named.order_type !== 'takeaway') refuse('not_takeaway');
  if (named.n_cancelled_at !== null) {
    // 21 R-20, §4: its dishes went elsewhere. The token lives on with another round, or the staff is told where they are
    const moved = orderMoved(db, payload.order_id);
    if (moved === null) refuse('cancelled');
    else if (!rows.some((o) => o.order_id !== payload.order_id && o.cancelled_at === null)) throw moved;
  }
  if (named.n_billed_at !== null) refuse('billed');
  const orders = rows as TokenOrder[];
  // Step 5: the root.
  const root = rootOf(orders);
  const pay_later = payload.reason === 'pay_later';
  const skip = (skipped: SlipSkipped): SlipResult => ({ printed: false, job_id: null, skipped });
  // Step 6 (0 statements).
  if (pay_later && !slipSettingOn()) return skip('setting_off');
  if (pay_later && slipHeld(orders, payload.order_id)) return skip('slip_held');
  // Step 7 (1).
  if (pay_later && slipAlreadyPrinted(db, root.order_id)) return skip('already_printed');
  // Step 8 (1): a given printer not active → 404; no route → no_printer (logged with ids).
  const printer = slipPrinterRow(db, { ...(payload.printer_id === undefined ? {} : { printer_id: payload.printer_id }), device_id: ctx.actor.deviceId });
  if (printer === null) {
    if (payload.printer_id !== undefined) throw new DomainError('PRINTER_NOT_FOUND', { printer_id: payload.printer_id });
    log.info({ order_id: payload.order_id, root_order_id: root.order_id, device_id: ctx.actor.deviceId }, 'print.slip.no_printer');
    return skip('no_printer');
  }
  // Step 9: build (memory) and queue (2).
  const liveRows = (rows as Array<TokenOrder & TokenOrderSlipPart>).filter((o) => o.cancelled_at === null);
  // ⚠️ 03c v1.0.18 RT-2 (05 v1.0.56 L1, R5-54): the token's stored time, the same as at send — never re-read from the
  // engine (a reprint after a kitchen delay prints the time the customer was given)
  const ready_at = tokenReadyOf(liveRows);
  const parts = slipParts(liveRows, root.order_id);
  const due = slipDue(db, liveRows.find((o) => o.order_id === root.order_id)?.bill_key ?? liveRows[0]?.bill_key); // ⚠️ PQ17-3
  // ⚠️ 03c v1.0.35 PQ24-14 (05 v1.0.88 QA24-14): a token of counter items only is "Ready now" — the receipt's rule (memory)
  const ready_now = counterOnlyOrders(ctx.state, branchConfig(), liveRows.map((o) => o.order_id));
  const doc = slipDoc(ctx.config, ctx.clock, { reprint: !pay_later, token: named.token!, root, state: ctx.state, ready_at, parts, due, ready_now }, printer.paper_width_mm, log);
  const { job_id } = queueSlipJob(ctx.tx, printer.printer_id, doc, root.order_id);
  return { printed: true, job_id, skipped: null };
}

export function printTakeawaySlipCommand(log: FastifyInstance['log']) {
  return defineCommand({
    commandType: 'PrintTakeawaySlip',
    payloadSchema: Payload,
    sessionKind: 'device',
    // §3.10 (owner decision D-3): `take-order`, any scope, scope not applied; a `requires_approval` grant reads as
    // allowed (the command has no approval flow: `approvable` only lets that grant through to this handler).
    permission: 'take-order',
    approvable: true,
    handle: (ctx, payload) => ({ events: [], result: handle(ctx, payload, log) }),
  });
}

export function registerPrintTakeawaySlip(app: FastifyInstance): void {
  commandRegistry(app).register(printTakeawaySlipCommand(app.log));
}
