import { DomainError, GUEST_ACTOR_ID } from '@pos/domain';
import { openDayStartMs, type EngineState } from '@pos/engine';
import { tableQrOf, type ItemAddedPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { SessionDirectory } from '../auth/staff-directory.js';
import type { CommandCtx } from '../commands/registry.js';
import type { WriterTx } from '../engine-host/writer.js';
import { hubTime } from '../lib/hub-time.js';
import { submitRound, type RoundSeat } from '../orders/commands/submit-order.js';
import type { HubDeps } from '../server.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { openSeatingForGuest } from '../tables/claim.js';
import { seatingOf } from '../tables/reads.js';
import { closeNotSent, guestOrderDrafts } from './alerts.js';
import type { GuestCarts } from './cart.js';
import { submitLines, type CartLine } from './cart-lines.js';
import { quoteCart, type LineRefusal, type Quote } from './quote.js';
import { seatVisit, shownOf, visitById, type Shown } from './visits.js';

// 02q §6.3 `submitGuestRound`: the one writer transaction that makes a guest's order. Nothing of it stays when it does
// not go: the caller gives the lines back.

export type NotSentReason = 'off' | 'day_closed' | 'ended' | 'table_dirty' | 'ask_staff' | 'paused' | 'bill_paid' | 'items' | 'price_changed' | 'restart' | 'failed';

/** Rolls the transaction back. */
export class NotSent extends Error {
  constructor(
    readonly reason: NotSentReason,
    readonly refused: ReadonlyMap<string, LineRefusal> = new Map(),
  ) {
    super(reason);
  }
}

export interface GuestSend {
  send_id: string;
  visit_id: string;
  /** who pressed Send */
  member_id: string;
  serve: 'sync' | 'immediate';
  payload_hash: string;
  lines: readonly CartLine[];
  /** each line's name when Send was pressed: the dish may leave the menu meanwhile */
  names: ReadonlyMap<string, string>;
  /** the money the guests saw */
  agreed: Agreed;
}

export type SentResult = { state: 'sent'; order_id: string };

const COMMAND = 'GuestSend';

/** S-1: the round this `send_id` has made, if it has. The same id with other contents, or a staff command's → 400. */
export function sentBefore(db: Database.Database, send_id: string, payload_hash: string): SentResult | null {
  const row = db.prepare('SELECT device_id, command_type, payload_hash, response_json FROM processed_commands WHERE command_id = ?').get(send_id) as
    | { device_id: string; command_type: string; payload_hash: string; response_json: string }
    | undefined;
  if (row === undefined) return null;
  if (row.device_id !== GUEST_ACTOR_ID || row.command_type !== COMMAND || row.payload_hash !== payload_hash) throw sendIdUsed();
  return (JSON.parse(row.response_json) as { body: { data: SentResult } }).body.data;
}
export const sendIdUsed = (): DomainError => new DomainError('VALIDATION_FAILED', { issues: [{ path: 'send_id', message: 'send_id already used' }] });

/** §6.3 (5): the price of each line (of a weighed one: per kilo, with its extras) and the total per payment mode. */
export interface Agreed {
  prices: string;
  totals: ReadonlyMap<string, number | null>;
}
const pricesOf = (items: readonly ItemAddedPayload[]): string => JSON.stringify(items.map((a) => [a.order_item_id, a.price_minor, a.line_total_minor, a.options.map((o) => o.price_minor)]));
export const agreedOf = (q: Pick<Quote, 'items' | 'totals'>): Agreed => ({ prices: pricesOf(q.items), totals: new Map(q.totals.map((t) => [t.mode_id, t.total_minor])) });

/** Another line price, or a total that went up (a charge or a tax switched on in the five seconds). Less is no surprise. */
function isDearer(now: Agreed, agreed: Agreed): boolean {
  if (now.prices !== agreed.prices) return true;
  return [...now.totals].some(([mode_id, total]) => {
    const seen = agreed.totals.get(mode_id);
    return seen !== undefined && total !== null && (seen === null || total > seen);
  });
}

/** §3.2: only `open` may send. */
export const REFUSED_BY_STATE: Record<Exclude<Shown, 'open'>, NotSentReason> = {
  being_cleaned: 'table_dirty',
  ask_staff: 'ask_staff',
  paid: 'bill_paid',
  removed: 'ask_staff',
  paused: 'paused',
  ended: 'ended',
};

export interface SubmitDeps {
  deps: Pick<HubDeps, 'clock' | 'ids' | 'secrets' | 'config'>;
  directory: () => SessionDirectory;
  log: Parameters<typeof submitRound>[3];
}

/** The guests as the one who acts: no staff session, no permission. */
export function guestCtx({ deps, directory }: SubmitDeps, tx: WriterTx): CommandCtx {
  const provisioned = deps.config.provisioned!;
  return {
    tx,
    state: tx.state as EngineState,
    clock: deps.clock,
    ids: deps.ids,
    secrets: deps.secrets,
    actor: { kind: 'staff', staffId: GUEST_ACTOR_ID, stationId: null, sessionId: GUEST_ACTOR_ID, deviceId: GUEST_ACTOR_ID },
    permission: null,
    branch: { tenantId: provisioned.tenant_id, branchId: provisioned.branch_id },
    directory: directory(),
    config: deps.config,
    queuedAt: null,
  };
}

export function submitGuestRound({ deps, directory, log }: SubmitDeps, tx: WriterTx, carts: GuestCarts, send: GuestSend): SentResult {
  const { db } = tx;
  const before = sentBefore(db, send.send_id, send.payload_hash);
  if (before !== null) return before;
  const visit = visitById(db, send.visit_id);
  const shown = visit === undefined ? 'ended' : shownOf(db, visit);
  if (visit === undefined || shown !== 'open') throw new NotSent(REFUSED_BY_STATE[shown === 'open' ? 'ended' : shown]);
  // a fold that failed may have left the visit at a seating that is gone (V-9a): never an order there
  if (visit.seating_id !== null && seatingOf(db, visit.table_id)?.seating_id !== visit.seating_id) throw new NotSent('ask_staff');
  const state = tx.state as EngineState;
  const config = branchConfig();
  if (config === null || !tableQrOf(config).enabled) throw new NotSent('off');
  if (openDayStartMs(state) === null) throw new NotSent('day_closed');

  const time = hubTime(deps.clock);
  const check = quoteCart(
    { db, config, state, table_id: visit.table_id, now: time.now_ms, utc_offset_ms: time.utc_offset_ms },
    { lines: send.lines, seating_id: visit.seating_id, business_date: state.business_day!.business_date, config_hash: '' },
  );
  if (check.refused.size > 0) throw new NotSent('items', check.refused);
  if (isDearer(agreedOf(check), send.agreed)) throw new NotSent('price_changed');

  const ctx = guestCtx({ deps, directory, log }, tx);
  // H-1: at a free table the order opens the seating
  const seat: RoundSeat & { seating_id: string; primary_table_id: string } =
    visit.seating_id === null
      ? openSeatingForGuest(ctx, { table_id: visit.table_id, party_size: visit.party_size })
      : { drafts: [], seating_id: visit.seating_id, primary_table_id: seatingOf(db, visit.table_id)!.primary_table_id };
  const order_id = deps.ids.next();
  const payload = {
    order_id,
    order_type: 'dine_in' as const,
    table_id: seat.primary_table_id,
    seating_id: seat.seating_id,
    serve_mode: send.serve,
    lines: submitLines(config, send.lines),
  };
  const guest = { visit_id: visit.visit_id, member_id: send.member_id, lines: new Map(send.lines.map((l) => [l.line_id, { wanted_g: l.wanted_g, suggested_from: l.suggested_from, units: l.units }])) };
  const { events } = submitRound(ctx, { time, payload, input: payload, delivery: { root: null, charge: undefined }, guest }, seat, log);

  // before the folds of this transaction run, or they would take the visit for others who still choose (V-4)
  if (visit.seating_id === null) seatVisit(db, visit.visit_id, seat);
  tx.append(events);
  tx.append(closeNotSent(ctx, visit.visit_id));
  tx.append(guestOrderDrafts(ctx, config, { order_id, table_id: seat.primary_table_id, seating_id: seat.seating_id, lines: send.lines }));
  carts.writeSent(db, visit.visit_id, time.now_ms);
  const result: SentResult = { state: 'sent', order_id };
  db.prepare(
    'INSERT INTO processed_commands (command_id, branch_id, device_id, session_id, command_type, payload_hash, response_json, recorded_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)',
  ).run(send.send_id, ctx.branch.branchId, GUEST_ACTOR_ID, COMMAND, send.payload_hash, JSON.stringify({ status: 200, body: { data: result } }), time.now_ms);
  return result;
}
