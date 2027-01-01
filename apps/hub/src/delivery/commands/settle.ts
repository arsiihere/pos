// ⚠️ 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 `SettleRider` (05 v1.0.100 BL-4; §11 task 10): the rider hands in what he
// collected. One writer transaction, staged appends (H4-m2):
//   (1) reads and pre-checks — nothing written on a refusal (the id, the caller, the keys, their dues and close
//       blockers, the trips' floats, the money shift, an open rider_short request, the approval);
//   a short with no approval raises `rider_short` (S-6: every short asks a manager, owner 12-Q37) and returns
//       `{ pending }`, the reason note in `delivery_texts (attempt_id, short_reason)`;
//   (2) `DeliveryDelivered` for every OUT key, appended first so each key folds DELIVERED before its close;
//   (3) per key with something unbilled: the inner 05 `AddPayment` (its cash due, cash mode, collected by the rider;
//       or its door-paid wallet due, S-12) → appended → the inner 05 `CloseSplit { print_receipt: false }` with the
//       same compute's total (a zero-due key closes with no payment line); both `{ settle: true }`: no desk hold, no
//       delivery freeze (D5-m12 b, CH-5);
//   (4) `RiderSettled` (+ `RiderShortBooked` when the manager booked the short as owed), which folds the keys SETTLED
//       `via 'rider'` and the trips' floats returned.
// Invoice numbers: no site of their own — the inner close's one site (close-split.ts step 5), which lane-10's 05 v1.0.97
// B-1 `nextInvoiceNumber` replaces, numbers every settle invoice.
// ⚠️ Changed by 12r v0.9 RC-8: refused (`bag_not_checked`) while a bag this rider brought back is not checked (#18).
// ⚠️ Changed by 12r v0.10 §3.7, §6.4 (DP-5, DP-7, DP-9 – DP-11, DP-14, DP-16, RC-7): the door payments. The cashier ticks a recorded
// one, or types one by hand (which creates it), with the number and the amount she saw; every open one of these orders must
// have been shown to her (`door_payments_seen`), and one she did not tick is `not_counted`; an order she wants to check later
// is simply not in the settle. A ticked mode is priced and taken even when it was switched off since. Extra cash is named for
// an order (`extra_for`) and counts once, when that order is settled with this rider: should = Σ cash due + Σ float − extra
// used, and the drawer moves by exactly what he gives. `RiderSettled` carries how each order was booked, with its prices.
// ⚠️ Changed by 12r v0.12 §3.1a SW-2, SW-4: with the rider app off it is 12 v1.7's settle (`plain`), unless a door payment of these
// orders is still open or this rider has named extra cash for one: then that is finished first, as above.
// Statements (handler): id 1, keys 1, came back and free extra 1, open door payments 1, the used numbers 0–1 (a tick), dues 1, blockers 1, orders of the keys 1, trips 1, money shift 1, open alerts 1,
// the approval 0–1 — then per key AddPayment ≤ 7 + CloseSplit ≤ 18, + 2 per ticked number; pinned in test/delivery/settle.int.test.ts.
import { currencyExponent, currencyText, DomainError, formatMoney, ULID_RE } from '@pos/domain';
import {
  DeliveryDelivered,
  DeliveryDeliveredPayload,
  draftOf,
  RiderSettled,
  RiderSettledPayload,
  RiderShortBooked,
  RiderShortBookedPayload,
  type AlertDetails,
  type AlertDisplay,
  type EventDraft,
  type SettledDoorPayment as SettledDoorPaymentSchema,
  type SettledOrder as SettledOrderSchema,
} from '@pos/events';
import type { EngineState } from '@pos/engine';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/raise.js';
import { closeSplitInTx, fiscalChoice } from '../../billing/commands/close-split.js';
import { raiseSystemOnly, useSystemOnlyPermit } from '../../billing/system-only-permit.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from '../../billing/commands/money-shift.js';
import { addPaymentInTx } from '../../billing/commands/payments.js';
import { hubBilling } from '../../billing/defaults.js';
import { closeBlockers, keyCashDue } from '../../billing/delivery-reads.js';
import { effectivePattern, normalizedReference } from '../../billing/commands/payment-desk.js';
import { numberCountsAt, numbersThatCount, referenceKey } from '../../billing/number-counts.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { hubTime } from '../../lib/hub-time.js';
import { printDocument } from '../../print/api.js';
import { billPrinterFor } from '../../print/bill-routes.js';
import { clock12, dayText } from '../../print/render/jobs.js';
import { buildSettlementSlipDoc } from '../../print/render/settlement-slip.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import type { RiderShortDetails, RiderShortValues } from '../kinds.js';
import { requireRiderApp, riderAppOn } from '../rider-app.js';

type SettledOrder = z.infer<typeof SettledOrderSchema>;
type SettledDoorPayment = z.infer<typeof SettledDoorPaymentSchema>;

const Id = z.string().min(1).max(64);
const Ulid = z.string().regex(ULID_RE);
const SHORT_REASONS = ['counted_wrong', 'change_given', 'lost', 'other'] as const;

export const SettleRiderPayload = z
  .object({
    settlement_id: Ulid,
    attempt_id: Ulid,
    rider_staff_id: Id,
    order_ids: z.array(Id).max(30),
    trip_ids: z.array(Id).max(30),
    given_minor: z.number().int().min(0),
    mode_id: Id,
    short_reason_code: z.enum(SHORT_REASONS).optional(),
    short_reason_note: z.string().trim().min(1).max(200).optional(),
    short_approval_alert_id: Id.optional(),
    // the inner CloseSplit.buyer's shape (S-5); passed per key, never stored by 12 (D4-M1)
    buyers: z
      .array(
        z
          .object({
            order_id: Id,
            name: z.string().min(1).max(60),
            tax_id: z.object({ type: z.string().min(1).max(20), value: z.string().min(1).max(40) }).strict(),
          })
          .strict(),
      )
      .max(30)
      .optional(),
    // S-12: an unpaid COD key the customer paid at the door by wallet
    // ⚠️ Changed by 12r v0.10 DP-5, DP-9: `door_payment_id` = the recorded one it ticks, or a new id for one typed by hand (absent:
    // the hub gives one); `seen_minor` = what she saw in the account (absent = the due); `rider_took_cash: false` = she asked
    // this trip's rider about an earlier trip's payment, and he took no cash
    door_paid: z
      .array(z.object({ order_id: Id, mode_id: Id, reference: z.string().trim().min(1).max(40), door_payment_id: Id.optional(), seen_minor: z.number().int().min(1).optional(), rider_took_cash: z.boolean().optional() }).strict())
      .max(30)
      .optional(),
    // ⚠️ 12r v0.10 DP-11: the open door payments the cashier was shown
    door_payments_seen: z.array(Id).max(60).optional(),
    // ⚠️ 12r v0.10 DP-16: which orders the extra cash is for
    extra_for: z.array(z.object({ order_id: Id, amount_minor: z.number().int().min(1) }).strict()).max(30).optional(),
    // ⚠️ Changed by 12 v1.6 (row FB-D1, owner 2026-12-20): one choice per settle — "Final with PRA" (true) / "Final bill"
    // (false), passed to every key's inner close under 05 FB-1's rules; absent → each key's order-type default
    fiscalize: z.boolean().optional(),
    // ⚠️ Changed by 05 v1.0.103 (row FB-13 (1)): the approved `close_system_only` request that allows this settle's "Final bill"
    approval_alert_id: Id.optional(),
  })
  .strict()
  .superRefine((p, c) => {
    if (new Set(p.order_ids).size !== p.order_ids.length) c.addIssue({ code: 'custom', path: ['order_ids'], message: 'repeated order_id' });
    if (new Set(p.trip_ids).size !== p.trip_ids.length) c.addIssue({ code: 'custom', path: ['trip_ids'], message: 'repeated trip_id' });
    for (const list of ['door_paid', 'extra_for'] as const) {
      const ids = (p[list] ?? []).map((x) => x.order_id);
      if (new Set(ids).size !== ids.length) c.addIssue({ code: 'custom', path: [list], message: 'repeated order_id' });
    }
    if (p.short_reason_code === 'other' && p.short_reason_note === undefined) c.addIssue({ code: 'custom', path: ['short_reason_note'], message: 'required for other' });
  });
export type SettleRiderPayload = z.infer<typeof SettleRiderPayload>;

type Result =
  | { settlement_id: string; short_minor: number; extra_minor: number; receivable_id?: string; /** ⚠️ 12r v0.10 DP-10: an older payment has the same card code (short codes repeat): a warning */ card_code_used_before?: string[] }
  | { pending: { alert_id: string } };

interface KeyRow {
  bill_key: string;
  root_order_id: string;
  state: string;
  rider_staff_id: string | null;
  trip_id: string | null;
  dispatched_at: number | null;
  rider_said: 'cash' | 'already_paid' | null;
  token: number | null;
}

// 1: the settlement id already used
const SETTLED_ID = `SELECT 1 FROM rider_settlements WHERE settlement_id = ?`;
// 1: the asked keys (by root order)
const KEYS = `SELECT k.bill_key, k.root_order_id, k.state, k.rider_staff_id, k.trip_id, k.dispatched_at, k.rider_said, o.token FROM delivery_keys k
  LEFT JOIN orders o ON o.order_id = k.root_order_id
  WHERE k.root_order_id IN (SELECT value FROM json_each(?))`;
// 1: this rider's came-back orders with their bag (12r v0.9 RC-8, index delivery_keys_rider), and the free extra cash named for the
// asked orders when he handed it in (12r v0.10 DP-16)
const BACK_AND_EXTRA = `
SELECT root_order_id, bag, NULL AS settlement_id, 0 AS free_minor, dispatched_at AS n FROM delivery_keys WHERE rider_staff_id = @rider AND state = 'came_back'
UNION ALL
SELECT root_order_id, NULL, settlement_id, amount_minor - used_minor, rowid FROM delivery_extra_cash
 WHERE root_order_id IN (SELECT value FROM json_each(@orders)) AND rider_staff_id = @rider AND used_minor < amount_minor
ORDER BY n, root_order_id`;
// 1: the door payments of the asked orders, and any row a ticked id already names (12r v0.10 DP-5, DP-9, DP-11)
const DOORS = `SELECT door_payment_id, root_order_id, trip_id, mode_id, state, source FROM delivery_door_payments
  WHERE bill_key IN (SELECT value FROM json_each(@keys)) OR door_payment_id IN (SELECT value FROM json_each(@ids)) ORDER BY recorded_at, door_payment_id`;
/** The cashier's number replaces the rider's (12r v0.10 §5). */
const PROOF = `INSERT INTO door_payment_proofs (door_payment_id, reference, reference_key) VALUES (?, ?, ?)
  ON CONFLICT (door_payment_id) DO UPDATE SET reference = excluded.reference, reference_key = excluded.reference_key`;
interface DoorRow {
  door_payment_id: string;
  root_order_id: string;
  trip_id: string;
  mode_id: string;
  state: 'live' | 'unmatched' | 'settled' | 'not_counted' | 'closed';
  source: 'rider' | 'cashier';
}
interface Tick {
  k: KeyRow;
  /** the recorded one, null = typed by hand */
  row: DoorRow | null;
  door_payment_id: string;
  mode_id: string;
  reference: string;
  due_minor: number;
  seen_minor: number;
}
// 1: every order of the asked keys (comp_pending, S-5)
const ORDERS_OF_KEYS = `SELECT order_id, bill_key FROM delivery_orders WHERE bill_key IN (SELECT value FROM json_each(?))`;
// 1: the asked trips
const TRIPS = `SELECT trip_id, rider_staff_id, float_minor, float_settlement_id FROM delivery_trips WHERE trip_id IN (SELECT value FROM json_each(?))`;
// 0–1: the rider_short approval
const PERMIT = `SELECT kind, subject_id, requester_id, business_date, values_json, used_by FROM delivery_permits WHERE alert_id = ?`;

const envelopeOf = (ctx: CommandCtx) => ({ occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });
const notSettleable = (order_id: string, state: string, blocker?: string) =>
  new DomainError('DELIVERY_NOT_SETTLEABLE', { order_id, state, ...(blocker === undefined ? {} : { blocker }) });
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function openDate(ctx: CommandCtx): string {
  const date = (ctx.state as EngineState).business_day?.business_date ?? null;
  if (date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  return date;
}

type Log = Pick<FastifyInstance['log'], 'info' | 'error'>;

function settleRiderCommand(log: Log) {
  return defineCommand({
    commandType: 'SettleRider',
    payloadSchema: SettleRiderPayload,
    sessionKind: 'device',
    permission: 'settle-rider-cash',
    hashOmit: ['short_reason_note', 'buyers', 'door_paid'],
    handle(ctx, p): { events: EventDraft[]; result: Result } {
      const staff_id = ctx.actor.staffId;
      if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'settle-rider-cash', grant: 'not_granted' });
      // #8: `take-payment` too (the inner AddPayment / CloseSplit)
      if (ctx.directory.resolve(staff_id, 'take-payment').grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
      // S-1: caller ≠ rider
      if (p.rider_staff_id === staff_id) throw new DomainError('PERMISSION_DENIED', { reason: 'own_request' });
      const db = ctx.tx.db;
      const business_date = openDate(ctx);
      if (db.prepare(SETTLED_ID).get(p.settlement_id) !== undefined) throw new DomainError('SETTLEMENT_ALREADY_EXISTS', { settlement_id: p.settlement_id }); // 1

      // S-2: the rider's deliveries OUT or DELIVERED
      const rows = db.prepare(KEYS).all(JSON.stringify(p.order_ids)) as KeyRow[]; // 1
      const byRoot = new Map(rows.map((r) => [r.root_order_id, r]));
      for (const order_id of p.order_ids) {
        const k = byRoot.get(order_id);
        if (k === undefined) throw notSettleable(order_id, 'unknown');
        if ((k.state !== 'out' && k.state !== 'delivered') || k.rider_staff_id !== p.rider_staff_id) throw notSettleable(order_id, k.state);
      }
      const backAndExtra = db.prepare(BACK_AND_EXTRA).all({ rider: p.rider_staff_id, orders: JSON.stringify(p.order_ids) }) as Array<{ root_order_id: string; bag: string | null; settlement_id: string | null; free_minor: number }>; // 1
      const waiting = backAndExtra.find((x) => x.bag === 'waiting');
      if (waiting !== undefined) throw notSettleable(waiting.root_order_id, 'came_back', 'bag_not_checked');
      const keys = p.order_ids.map((id) => byRoot.get(id)!);

      // ⚠️ 12r v0.10 DP-11: an open door payment the cashier was not shown → she reads the page again
      const doorIds = (p.door_paid ?? []).flatMap((d) => (d.door_payment_id === undefined ? [] : [d.door_payment_id]));
      const doorRows = db.prepare(DOORS).all({ keys: JSON.stringify(keys.map((k) => k.bill_key)), ids: JSON.stringify(doorIds) }) as DoorRow[]; // 1
      const openDoors = doorRows.filter((r) => byRoot.has(r.root_order_id) && (r.state === 'live' || r.state === 'unmatched'));
      const plain = !riderAppOn() && openDoors.length === 0 && !backAndExtra.some((x) => x.settlement_id !== null);
      if (plain && p.extra_for !== undefined) requireRiderApp();
      const shown = new Set(p.door_payments_seen ?? []);
      for (const r of openDoors) if (!shown.has(r.door_payment_id)) throw notSettleable(r.root_order_id, byRoot.get(r.root_order_id)!.state, 'door_payment_changed');

      const config = branchConfig();
      if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
      const billing = hubBilling(config);
      const modes = new Map(billing.settings.payment_modes.map((m) => [m.mode_id, m]));
      // every mode of the branch is priced, also a switched-off one (B-3): a tick may name it, and the settle keeps the prices
      const digital = billing.settings.payment_modes.filter((m) => m.payment_class !== 'cash').map((m) => m.mode_id);
      const dues = keyCashDue(db, keys.map((k) => k.bill_key), { extra_mode_ids: digital }); // 1
      const toClose = keys.filter((k) => dues.get(k.bill_key)?.open === true);

      // S-12, ⚠️ Changed by 12r v0.10 DP-5, DP-7, DP-9, DP-10: each tick, before anything is written
      const ticks = new Map<string, Tick>();
      const numbers = numbersThatCount(db, { mode_ids: plain ? [] : [...new Set((p.door_paid ?? []).map((d) => d.mode_id))], business_date, opened_at: (ctx.state as EngineState).business_day!.opened_at, scope: 'door' }); // 0–1
      const usedNow = new Set<string>();
      const cardCodeUsedBefore: string[] = [];
      for (const d of p.door_paid ?? []) {
        const k = byRoot.get(d.order_id);
        const invalid = (reason?: string) => new DomainError('DELIVERY_NOT_SETTLEABLE', { order_id: d.order_id, state: k?.state ?? 'unknown', blocker: 'door_payment_invalid', ...(reason === undefined ? {} : { reason }) });
        if (k === undefined || !toClose.includes(k)) throw invalid();
        const named = d.door_payment_id === undefined ? undefined : doorRows.find((r) => r.door_payment_id === d.door_payment_id);
        const row = named !== undefined && openDoors.includes(named) && named.root_order_id === d.order_id ? named : null;
        const m = modes.get(d.mode_id);
        // DP-7: what was switched off after the rider's tap does not stop its tick; typed by hand, the mode must be on, and a card needs the branch's `door_card_enabled` (DP-1)
        if (m === undefined || (!m.is_active && row === null)) throw invalid('mode_inactive');
        if (m.payment_class === 'cash') throw invalid('cash_mode');
        if (m.kind === 'card' && row === null && (!riderAppOn() || config.delivery?.door_card_enabled !== true)) throw invalid('card_mode');
        if (m.tax_rate_bp === undefined) throw invalid('mode_tax_not_set');
        if (plain) {
          // S-12 of 12 v1.7: her number and the due; the payment itself refuses a number (05 DB-3, R-Q3)
          const due_minor = dues.get(k.bill_key)!.dues_by_mode.find((x) => x.mode_id === d.mode_id)?.due_minor ?? 0;
          ticks.set(d.order_id, { k, row: null, door_payment_id: '', mode_id: d.mode_id, reference: d.reference, due_minor, seen_minor: due_minor });
          continue;
        }
        // DP-9: a named id is an open one of this order, or new; typed by hand never beside a payment of this trip or an open one
        if (row === null && (named !== undefined || openDoors.some((r) => r.root_order_id === d.order_id) || doorRows.some((r) => r.root_order_id === d.order_id && r.trip_id === k.trip_id))) throw notSettleable(d.order_id, k.state, 'door_payment_changed');
        // DP-5: an earlier trip's payment: not when this trip's rider said cash; when he said nothing, only after she asked him
        if (row !== null && row.trip_id !== k.trip_id && (k.rider_said === 'cash' || (k.rider_said === null && d.rider_took_cash !== false))) throw invalid('rider_said_cash');
        const due_minor = dues.get(k.bill_key)!.dues_by_mode.find((x) => x.mode_id === d.mode_id)?.due_minor ?? 0;
        const seen_minor = d.seen_minor ?? due_minor;
        if (seen_minor < Math.max(due_minor, 1)) throw notSettleable(d.order_id, k.state, 'door_payment_low');
        // ⚠️ 12r QA R-19 (05 DB-3): the mode's own rule for the number, here and not only in the payment, so that the refusal names the order
        const pattern = effectivePattern(m);
        if (pattern !== null && !new RegExp(pattern).test(normalizedReference(m, d.reference) ?? '')) throw new DomainError('PAYMENT_REFERENCE_INVALID', { pattern, order_id: d.order_id });
        // DP-10: a number counts once in 30 days, and once in this settle; an older card code is only a warning
        const number = `${d.mode_id} ${referenceKey(d.reference)}`;
        const hit = numberCountsAt(numbers, d.mode_id, d.reference, { door_payment_id: row?.door_payment_id ?? null });
        if (usedNow.has(number) || (hit !== null && (m.kind !== 'card' || hit.today))) throw invalid('duplicate_reference');
        if (hit !== null) cardCodeUsedBefore.push(d.order_id);
        usedNow.add(number);
        ticks.set(d.order_id, { k, row, door_payment_id: d.door_payment_id ?? ctx.ids.next(), mode_id: d.mode_id, reference: d.reference, due_minor, seen_minor });
      }
      // S-4: the settle's cash mode
      const cash = modes.get(p.mode_id);
      if (cash === undefined || !cash.is_active || cash.payment_class !== 'cash') throw new DomainError('PAYMENT_MODE_INVALID', { mode_id: p.mode_id });

      // S-5: every key with something unbilled against CloseSplit's refusals (buyers' keys bring their buyer), then 12's own comp_pending
      const now = ctx.clock.branchNow();
      const buyers = new Map((p.buyers ?? []).map((b) => [b.order_id, b]));
      const blockers = closeBlockers(db, toClose.map((k) => k.bill_key), { device_id: ctx.actor.deviceId, now, buyer_keys: toClose.filter((k) => buyers.has(k.root_order_id)).map((k) => k.bill_key) }); // 1
      for (const k of toClose) {
        const b = blockers.get(k.bill_key) ?? null;
        if (b !== null) throw notSettleable(k.root_order_id, k.state, b);
      }
      // ⚠️ 12 v1.6 FB-D1: 05 FB-1's choice checked here, before anything is written (403 / 422; every key is a delivery key)
      const fiscal = p.fiscalize !== undefined && toClose.length > 0 ? fiscalChoice(ctx, billing, 'delivery', p.fiscalize) : null; // 0
      // ⚠️ 05 v1.0.103 FB-13 (1): a requires_approval "Final bill" for the whole settle — the permit (used once, same
      // person, same settle), else ONE request for the settle and nothing written (dedupe close_system_only:settle:<id>)
      let systemOnlyApproved = false;
      if (fiscal?.ask === true) {
        const values = { settlement_id: p.settlement_id, rider_staff_id: p.rider_staff_id, order_ids: p.order_ids };
        if (p.approval_alert_id === undefined) {
          const rider = ctx.directory.get(p.rider_staff_id)?.display_name;
          const total_minor = toClose.reduce((a, k) => a + (dues.get(k.bill_key)?.total_minor ?? 0), 0);
          const raised = raiseSystemOnly(ctx, {
            subject: { stream_type: 'delivery', stream_id: p.settlement_id },
            dedupe_key: `close_system_only:settle:${p.settlement_id}`,
            values,
            details: { ...(rider === undefined ? {} : { identifier: rider.slice(0, 40) }), quantity: toClose.length, amount: total_minor },
            table_code: null,
          });
          return { events: raised.events, result: { pending: { alert_id: raised.alert_id } } };
        }
        useSystemOnlyPermit(db, p.approval_alert_id, staff_id, values); // 2
        systemOnlyApproved = true;
      }
      const orderKey = new Map((db.prepare(ORDERS_OF_KEYS).all(JSON.stringify(keys.map((k) => k.bill_key))) as Array<{ order_id: string; bill_key: string }>).map((o) => [o.order_id, o.bill_key])); // 1
      const open = alerts.listOpen(db, {}); // 1
      for (const a of open) {
        if ((a.kind === 'comp' || a.kind === 'remove_comp') && a.subject.stream_type === 'order' && orderKey.has(a.subject.stream_id)) {
          const k = keys.find((x) => x.bill_key === orderKey.get(a.subject.stream_id))!;
          throw notSettleable(k.root_order_id, k.state, 'comp_pending');
        }
      }

      // S-2: his trips with a float not yet returned
      const trips = db.prepare(TRIPS).all(JSON.stringify(p.trip_ids)) as Array<{ trip_id: string; rider_staff_id: string; float_minor: number; float_settlement_id: string | null }>; // 1
      for (const trip_id of p.trip_ids) {
        const t = trips.find((x) => x.trip_id === trip_id);
        if (t === undefined || t.rider_staff_id !== p.rider_staff_id || t.float_minor <= 0 || t.float_settlement_id !== null) {
          throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'trip_ids', message: `trip ${trip_id} has no float of this rider to return` }] });
        }
      }
      const float_minor = trips.reduce((a, t) => a + t.float_minor, 0);

      // S-1: the caller's own open drawer shift (cash)
      const cols = db.prepare(`SELECT ${MONEY_SHIFT_COLUMNS}`).get({ device_id: ctx.actor.deviceId, staff_id }) as MoneyShiftColumns; // 1
      const shift_id = moneyShiftOf(ctx, cols, true);

      // S-3: should = Σ cash due of the keys not paid at the door + Σ float
      // ⚠️ Changed by 12r v0.10 DP-16: − the free extra he had handed in for an order booked as cash here, at most its cash due
      const cashOf = (k: KeyRow) => (toClose.includes(k) && !ticks.has(k.root_order_id) ? dues.get(k.bill_key)!.cash_due_minor : 0);
      const extraUsed: Array<{ settlement_id: string; order_id: string; amount_minor: number }> = [];
      for (const k of keys) {
        let need = cashOf(k);
        for (const x of backAndExtra) {
          const amount_minor = x.settlement_id === null || x.root_order_id !== k.root_order_id ? 0 : Math.min(need, x.free_minor);
          if (amount_minor === 0) continue;
          extraUsed.push({ settlement_id: x.settlement_id!, order_id: k.root_order_id, amount_minor });
          need -= amount_minor;
        }
      }
      const extraUsedMinor = extraUsed.reduce((a, x) => a + x.amount_minor, 0);
      const should_minor = keys.reduce((a, k) => a + cashOf(k), 0) + float_minor - extraUsedMinor;
      const short_minor = Math.max(0, should_minor - p.given_minor);
      const extra_minor = Math.max(0, p.given_minor - should_minor);
      if (short_minor > 0 && p.short_reason_code === undefined) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'short_reason_code', message: 'required for a short' }] });

      // ⚠️ 12r v0.10 DP-16: named extra: at most the extra, for a came-back order of his or one ticked here
      const extraFor = p.extra_for ?? [];
      const mayName = (id: string) => ticks.has(id) || backAndExtra.some((x) => x.settlement_id === null && x.root_order_id === id);
      if (extraFor.reduce((a, x) => a + x.amount_minor, 0) > extra_minor || extraFor.some((x) => !mayName(x.order_id))) {
        throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'extra_for', message: 'at most the extra cash, for a came-back order of this rider or one ticked here' }] });
      }

      // S-6: any open rider_short for the rider → pending (dedupe `rider_short:<rider>`)
      const pendingShort = open.find((a) => a.kind === 'rider_short' && (a.values as Partial<RiderShortValues>).rider_staff_id === p.rider_staff_id);
      // S-7: the approval of this short
      let approval: { alert_id: string; book_as_owed: boolean } | null = null;
      if (p.short_approval_alert_id !== undefined) {
        const row = db.prepare(PERMIT).get(p.short_approval_alert_id) as { kind: string; subject_id: string; requester_id: string; business_date: string; values_json: string; used_by: string | null } | undefined; // 0–1
        const invalid = (reason: string) => new DomainError('DELIVERY_PERMIT_INVALID', { alert_id: p.short_approval_alert_id, reason });
        if (row === undefined || row.kind !== 'rider_short') throw invalid('not_approved');
        if (row.used_by !== null) throw invalid('used');
        if (row.subject_id !== p.rider_staff_id || row.requester_id !== staff_id) throw invalid('other_requester');
        if (row.business_date !== business_date) throw invalid('expired');
        const v = JSON.parse(row.values_json) as { order_ids: string[]; trip_ids: string[]; given_minor: number; should_minor: number; short_minor: number; book_as_owed: boolean };
        if (!sameSet(v.order_ids, p.order_ids) || !sameSet(v.trip_ids, p.trip_ids) || v.given_minor !== p.given_minor) throw invalid('changed');
        if (v.should_minor !== should_minor || v.short_minor !== short_minor) throw new DomainError('RIDER_SHORT_APPROVAL_STALE', { should_minor, short_minor });
        approval = { alert_id: p.short_approval_alert_id, book_as_owed: v.book_as_owed };
      } else if (pendingShort !== undefined) {
        throw new DomainError('DELIVERY_SETTLE_PENDING', { alert_id: pendingShort.alert_id });
      }

      if (short_minor > 0 && approval === null) {
        // S-6: the rider keeps the cash; a manager decides (book_as_owed, S-7)
        if (p.short_reason_note !== undefined) db.prepare("INSERT OR REPLACE INTO delivery_texts (subject_id, field, text) VALUES (?, 'short_reason', ?)").run(p.attempt_id, p.short_reason_note); // 0–1
        const values: RiderShortValues = {
          rider_staff_id: p.rider_staff_id,
          requester_id: staff_id,
          shift_id,
          attempt_id: p.attempt_id,
          order_ids: p.order_ids,
          trip_ids: p.trip_ids,
          given_minor: p.given_minor,
          should_minor,
          short_minor,
          short_reason_code: p.short_reason_code!,
        };
        const details: RiderShortDetails = {
          ...(ctx.directory.get(p.rider_staff_id)?.display_name === undefined ? {} : { identifier: ctx.directory.get(p.rider_staff_id)!.display_name }),
          amount: short_minor,
          counted_minor: p.given_minor,
          expected_minor: should_minor,
          reason: p.short_reason_code!,
        };
        const display: AlertDisplay = { kind_label_key: 'alert.rider_short.lock', table_code: null, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
        const raised = alerts.raise(ctx, {
          kind: 'rider_short',
          subject: { stream_type: 'shift', stream_id: shift_id },
          target: { kind: 'answerers' },
          values,
          details: details as AlertDetails,
          display,
          dedupe_key: `rider_short:${p.rider_staff_id}`,
          requester_staff_id: staff_id,
          request: {},
        });
        if (raised.deduped) throw new DomainError('DELIVERY_SETTLE_PENDING', { alert_id: raised.alert_id });
        return { events: raised.events, result: { pending: { alert_id: raised.alert_id } } };
      }

      // (2) every OUT key is delivered first
      const env = envelopeOf(ctx);
      const delivered = keys
        .filter((k) => k.state === 'out')
        .map((k) =>
          draftOf(DeliveryDelivered, {
            stream_type: 'delivery',
            stream_id: k.root_order_id,
            payload: DeliveryDeliveredPayload.parse({ order_id: k.root_order_id, trip_id: k.trip_id, delivered_at: Math.max(now, k.dispatched_at ?? now) }),
            ...env,
          }),
        );
      if (delivered.length > 0) ctx.tx.append(delivered);

      // (3) per key with something unbilled: its payment, then its close (no receipt)
      const paymentOf = new Map<string, string>();
      for (const k of toClose) {
        const d = dues.get(k.bill_key)!;
        const bill_ref = { order_id: k.root_order_id };
        const door = ticks.get(k.root_order_id);
        const payMode = door?.mode_id ?? cash.mode_id;
        const amount = door === undefined ? d.cash_due_minor : door.due_minor;
        let expected_total_minor = d.total_minor;
        if (amount > 0) {
          const paid = addPaymentInTx(
            ctx,
            { bill_ref, split_no: 1, mode_id: payMode, direction: 'in', amount_minor: amount, expected_due_minor: amount, ...(door === undefined ? {} : { reference: door.reference }) },
            { settle: true, collected_by_staff_id: p.rider_staff_id, ...(door === undefined || plain ? {} : { door: true }) },
          );
          ctx.tx.append(paid.events);
          paymentOf.set(k.root_order_id, paid.result.payment_id);
          // ⚠️ 12r v0.10 (found building DP-5): the total as this method pays it; a wallet's tax rate can differ from cash, and
          // the read above priced the bill before any payment
          expected_total_minor = paid.result.totals.as_paid.total_minor;
        }
        const buyer = buyers.get(k.root_order_id);
        closeSplitInTx(
          ctx,
          log,
          {
            bill_ref,
            split_no: 1,
            expected_total_minor,
            print_receipt: false,
            ...(buyer === undefined ? {} : { buyer: { name: buyer.name, tax_id: buyer.tax_id } }),
            ...(p.fiscalize === undefined ? {} : { fiscalize: p.fiscalize }),
          },
          { settle: true, ...(systemOnlyApproved ? { system_only_approved: true } : {}) },
        );
      }

      // the cashier's number of each ticked one (hub state, never in an event)
      if (!plain) for (const t of ticks.values()) db.prepare(PROOF).run(t.door_payment_id, t.reference, referenceKey(t.reference));

      // (4) the settlement
      const drawer_delta_minor = float_minor - short_minor + extra_minor - extraUsedMinor;
      // ⚠️ 12r v0.10 §6.3: how each order was booked, with its price per mode then (what a payment that proves real later is held to)
      const orders = keys.map((k): SettledOrder => {
        const d = dues.get(k.bill_key);
        const order = { order_id: k.root_order_id, trip_id: k.trip_id! };
        if (d === undefined || !toClose.includes(k)) return { ...order, booked: 'none', cash_minor: 0, dues: {} };
        const payment_id = paymentOf.get(k.root_order_id);
        const cash_minor = cashOf(k);
        return {
          ...order,
          booked: ticks.has(k.root_order_id) ? 'door' : cash_minor > 0 ? 'cash' : 'none',
          cash_minor,
          dues: { ...Object.fromEntries(d.dues_by_mode.filter((x) => digital.includes(x.mode_id)).map((x) => [x.mode_id, x.due_minor])), cash: d.cash_due_minor },
          ...(payment_id === undefined ? {} : { payment_id }),
        };
      });
      const ticked = [...ticks.values()];
      const doorPayments: SettledDoorPayment[] = [
        ...ticked.map((t) => {
          const payment_id = paymentOf.get(t.k.root_order_id);
          return {
            door_payment_id: t.door_payment_id,
            order_id: t.k.root_order_id,
            trip_id: t.row?.trip_id ?? t.k.trip_id!,
            ...(payment_id === undefined ? {} : { payment_id }),
            source: t.row === null ? ('cashier' as const) : t.row.source,
            mode_id: t.mode_id,
            outcome: 'settled' as const,
            seen_minor: t.seen_minor,
            owed_minor: t.seen_minor - t.due_minor,
          };
        }),
        ...openDoors
          .filter((r) => !ticked.some((t) => t.row === r))
          .map((r) => ({ door_payment_id: r.door_payment_id, order_id: r.root_order_id, trip_id: r.trip_id, source: r.source, mode_id: r.mode_id, outcome: 'not_counted' as const, owed_minor: 0 })),
      ];
      // RC-7: he said cash and it was booked as paid at the door, or he said "already paid" and it was booked as his cash
      const bookedOf = new Map(orders.map((o) => [o.order_id, o.booked]));
      const saidOtherwise = keys.filter((k) => (k.rider_said === 'cash' && bookedOf.get(k.root_order_id) === 'door') || (k.rider_said === 'already_paid' && bookedOf.get(k.root_order_id) === 'cash')).map((k) => k.root_order_id);
      const settled = RiderSettledPayload.parse({
        settlement_id: p.settlement_id,
        rider_staff_id: p.rider_staff_id,
        shift_id,
        order_ids: p.order_ids,
        trip_ids: p.trip_ids,
        should_minor,
        given_minor: p.given_minor,
        float_minor,
        drawer_delta_minor,
        short_minor,
        extra_minor,
        short_reason_code: short_minor > 0 ? (p.short_reason_code ?? null) : null,
        has_note: short_minor > 0 && p.short_reason_note !== undefined,
        approval_alert_id: approval?.alert_id ?? null,
        business_date,
        ...(plain ? {} : { orders }),
        ...(plain || doorPayments.length === 0 ? {} : { door_payments: doorPayments }),
        ...(plain || saidOtherwise.length === 0 ? {} : { said_order_ids: saidOtherwise }),
        ...(extraFor.length === 0 ? {} : { extra_for: extraFor }),
        ...(extraUsed.length === 0 ? {} : { extra_used: extraUsed }),
      });
      if (settled.has_note) db.prepare("INSERT OR REPLACE INTO delivery_texts (subject_id, field, text) VALUES (?, 'short_reason', ?)").run(p.attempt_id, p.short_reason_note!); // 0–1
      const events: EventDraft[] = [draftOf(RiderSettled, { stream_type: 'delivery', stream_id: p.settlement_id, payload: settled, ...env })];
      let receivable_id: string | undefined;
      if (approval !== null && approval.book_as_owed && short_minor > 0) {
        receivable_id = ctx.ids.next();
        const booked = RiderShortBookedPayload.parse({ receivable_id, settlement_id: p.settlement_id, rider_staff_id: p.rider_staff_id, shift_id, amount_minor: short_minor, alert_id: approval.alert_id, business_date });
        events.push(draftOf(RiderShortBooked, { stream_type: 'delivery', stream_id: receivable_id, payload: booked, ...env }));
      }
      // S-4: one settlement slip (the device's bill printer; none → skipped)
      printSettlementSlip(ctx, {
        rider_staff_id: p.rider_staff_id,
        rows: keys.map((k) => {
          // ⚠️ 12r v0.10 DP-16: what he brings for it now, so the rows add up to "should"
          const brought = cashOf(k) - extraUsed.filter((x) => x.order_id === k.root_order_id).reduce((a, x) => a + x.amount_minor, 0);
          return { token_label: `D${k.token ?? 0}`, amount_minor: brought, paid: brought === 0 };
        }),
        float_minor,
        should_minor,
        given_minor: p.given_minor,
        short_minor,
        extra_minor,
        owed: approval?.book_as_owed === true,
        approver_staff_id: approval === null ? null : approverOf(db, approval.alert_id),
      });
      return { events, result: { settlement_id: p.settlement_id, short_minor, extra_minor, ...(receivable_id === undefined ? {} : { receivable_id }), ...(cardCodeUsedBefore.length === 0 ? {} : { card_code_used_before: cardCodeUsedBefore }) } };
    },
  });
}

export const SETTLEMENT_SLIP_KIND_LABEL = 'Settlement slip';

/** The manager who answered the rider_short request (1 statement). */
function approverOf(db: CommandCtx['tx']['db'], alert_id: string): string | null {
  return (db.prepare('SELECT closed_by_staff_id FROM alerts WHERE alert_id = ?').pluck().get(alert_id) as string | null | undefined) ?? null;
}

/** S-4 / 03c P-1: the settlement slip on the device's bill printer (billPrinterFor 1 + the paper 1 + printDocument 2). */
function printSettlementSlip(
  ctx: CommandCtx,
  o: {
    rider_staff_id: string;
    rows: ReadonlyArray<{ token_label: string; amount_minor: number; paid: boolean }>;
    float_minor: number;
    should_minor: number;
    given_minor: number;
    short_minor: number;
    extra_minor: number;
    owed: boolean;
    approver_staff_id: string | null;
  },
): void {
  const db = ctx.tx.db;
  const printer_id = billPrinterFor(db, { device_id: ctx.actor.deviceId ?? undefined }); // 1
  const printer = printer_id === null ? undefined : (db.prepare('SELECT paper_width_mm FROM printers WHERE printer_id = ? AND archived_at IS NULL').get(printer_id) as { paper_width_mm: number } | undefined); // 0–1
  if (printer_id === null || printer === undefined) return;
  const config = branchConfig()!;
  const exponent = currencyExponent(config.currency_code);
  const money = (minor: number) => `${currencyText(config.currency_code)} ${formatMoney(minor, exponent)}`.trim();
  const { utc_offset_ms } = hubTime(ctx.clock);
  const now = ctx.clock.branchNow();
  const day = dayText(now, utc_offset_ms).split(' ').slice(0, 2).join(' '); // "10 Dec"
  const name = (id: string | null) => (id === null ? null : (ctx.directory.get(id)?.display_name ?? id));
  const device = (db.prepare('SELECT device_name FROM devices WHERE device_id = ?').pluck().get(ctx.actor.deviceId) as string | undefined) ?? null; // 1
  const doc = buildSettlementSlipDoc(
    {
      rider_name: name(o.rider_staff_id)!,
      time_text: `${day} ${clock12(now, utc_offset_ms)}`,
      rows: o.rows.map((r) => ({ token_label: r.token_label, amount: money(r.amount_minor), paid: r.paid })),
      float_text: o.float_minor > 0 ? money(o.float_minor) : null,
      should_text: money(o.should_minor),
      given_text: money(o.given_minor),
      outcome:
        o.short_minor > 0
          ? { kind: o.owed ? 'short_owed' : 'short_loss', amount: money(o.short_minor) }
          : o.extra_minor > 0
            ? { kind: 'extra', amount: money(o.extra_minor) }
            : { kind: 'exact' },
      counted_by: [name(ctx.actor.staffId), device].filter((x) => x !== null).join(', '),
      approved_by: name(o.approver_staff_id),
    },
    printer.paper_width_mm <= 58 ? 32 : 48,
  );
  printDocument(ctx.tx, printer_id, doc, { kind_label: SETTLEMENT_SLIP_KIND_LABEL }); // 2
}

export function registerSettleRider(app: FastifyInstance): void {
  commandRegistry(app).register(settleRiderCommand(app.log));
}
