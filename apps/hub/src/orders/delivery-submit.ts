// ⚠️ 12 v1.4 §3.3 Intake, §6.1 #1 (02b v1.0.69 row Q-1 (c) – (e), (l); §11 task 7b): the delivery steps SubmitOrder runs,
// in the §3.3 order — gate, area, pay plan, pickup, customer, blacklist / permit, saved address — then the drafts that
// follow 02b's batch (13's address save, `DeliveryDetailsSet`, `BlacklistedCodUsed`) and the hub-state texts. The gate
// is `deps.deliveryBillingReady` (⚠️ 12 v1.6 task 10: flipped, absent = on) ∧ the branch's `delivery.enabled`.
import { deliveryCharge, DomainError, isPrintableText } from '@pos/domain';
import { BlacklistedCodUsed, BlacklistedCodUsedPayload, DeliveryDetailsSet, DeliveryDetailsSetPayload, draftOf, type BranchConfig, type EventDraft, type SnapshotDelivery } from '@pos/events';
import { z } from 'zod';
import { branchCanCredit, deliveryChargeLocked, refuseWhileBagWaits } from '../billing/delivery-locks.js';
import type { CommandCtx } from '../commands/registry.js';
import { addressDrafts, blacklistState, customerOfPhone, savedAddress, writeCustomerTexts, type KnownCustomer } from '../customers/exports.js';
import { requireAreaNotPaused } from '../delivery/pauses.js';
import type { SubmitInput } from './contracts.js';

/**
 * ⚠️ 12 v1.5 DR-10: texts the receipt printer can print, else 400 VALIDATION_FAILED `{ path, message: 'not_printable' }`
 * (checked in the handler: the fields are hashOmit, so a Zod issue there would carry only its code). 0 statements.
 */
export function requirePrintable(fields: ReadonlyArray<[path: string, text: string | null | undefined]>): void {
  for (const [path, text] of fields) {
    if (text !== null && text !== undefined && !isPrintableText(text)) throw new DomainError('VALIDATION_FAILED', { issues: [{ path, message: 'not_printable' }] });
  }
}

/** §6.1 #1 `delivery` (D3-B2: no buyer_id). `address_id` xor `address_text` is checked with the order's shape. */
export const DeliveryPayload = (Phone: z.ZodType<string, string>) =>
  z
    .object({
      phone: Phone,
      customer_name: z.string().trim().min(1).max(40).optional(),
      pay_plan: z.enum(['cod', 'prepaid']),
      area_id: z.string().min(1),
      address_id: z.string().min(1).optional(),
      address_text: z.string().trim().min(1).max(200).optional(),
      landmark: z.string().trim().max(100).optional(),
      label: z.enum(['home', 'office', 'other']).optional(),
      save_address: z.boolean().optional(),
      note: z.string().trim().max(200).optional(),
      deliver_at_ms: z.number().int().optional(),
      cod_override_alert_id: z.string().min(1).optional(),
      // ⚠️ 12 v1.5 DR-3: COD tender ("they give Rs X"), ≥ the key's cash due at submit
      pays_with_minor: z.number().int().min(0).optional(),
    })
    .strict();
export type DeliveryInput = {
  phone: string;
  customer_name?: string;
  pay_plan: 'cod' | 'prepaid';
  area_id: string;
  address_id?: string;
  address_text?: string;
  landmark?: string;
  label?: 'home' | 'office' | 'other';
  save_address?: boolean;
  note?: string;
  deliver_at_ms?: number;
  cod_override_alert_id?: string;
  pays_with_minor?: number;
};

/** §3.3 row 1: the billing gate and the branch setting; either off → `409 DELIVERY_DISABLED`. 0 statements. */
export function requireDeliveryOn(config: BranchConfig, ready: boolean): SnapshotDelivery {
  const d = config.delivery;
  if (!ready || d === undefined || !d.enabled || d.charge_item === null) throw new DomainError('DELIVERY_DISABLED', {});
  return d;
}

/** What the root's checks found, for the build and the drafts. */
export interface DeliveryRoot {
  d: DeliveryInput;
  area: SnapshotDelivery['areas'][number];
  known: KnownCustomer | null;
  permit_alert_id: string | null;
  saved: { address_id: string; address_text: string; landmark: string | null } | null;
  pickup_at_ms: number | null;
}

// 1: an unused blacklisted-COD permit for this customer (BlacklistedCodApproved folded, not yet used)
const PERMIT = "SELECT subject_id, requester_id, business_date, used_by FROM delivery_permits WHERE alert_id = ? AND kind = 'blacklisted_cod'";

type PermitRow = { subject_id: string; requester_id: string; business_date: string; used_by: string | null };

/**
 * §6.2 permit misuse → `reason`: no approved permit for this customer (unknown, rejected, open, another customer's) →
 * `not_approved`; used → `used`; another requester's → `other_requester`; another business day's → `expired`.
 */
function permitRefusal(p: PermitRow | undefined, customer_id: string, staff_id: string | null, business_date: string | null): string | null {
  if (p === undefined || p.subject_id !== customer_id) return 'not_approved';
  if (p.used_by !== null) return 'used';
  if (p.requester_id !== staff_id) return 'other_requester';
  if (p.business_date !== business_date) return 'expired';
  return null;
}

/** §3.3 blacklist: the cash-once permit must be this customer's, unused, the caller's, today's (1). Shared with 12 v1.5 #14. */
export function requireCodPermit(ctx: CommandCtx, alert_id: string, customer_id: string): void {
  const p = ctx.tx.db.prepare(PERMIT).get(alert_id) as PermitRow | undefined;
  const reason = permitRefusal(p, customer_id, ctx.actor.staffId, ctx.state.business_day?.business_date ?? null);
  if (reason !== null) throw new DomainError('DELIVERY_PERMIT_INVALID', { alert_id, reason });
}

/**
 * §3.3 rows 3 – 8 for a root order (after the gate and the payload): area (0), pay plan (0–1: `branchCanCredit` for a
 * prepaid order), pickup (0), customer (1), blacklist (0–1) + permit (0–1), saved address (0–1). Throws the first refusal.
 */
export function deliveryRootChecks(ctx: CommandCtx, delivery: SnapshotDelivery, d: DeliveryInput): DeliveryRoot {
  const area = delivery.areas.find((a) => a.area_id === d.area_id && a.is_active);
  if (area === undefined) throw new DomainError('DELIVERY_AREA_INVALID', { area_id: d.area_id });
  // ⚠️ 12 v1.5 DR-10: printable address, landmark, the note and the typed name (step-8 review F-m7: the rider slip
  // prints the note, DR-9, and the order's typed name whether or not the customer is known)
  requirePrintable([['delivery.address_text', d.address_text], ['delivery.landmark', d.landmark], ['delivery.note', d.note], ['delivery.customer_name', d.customer_name]]);
  // ⚠️ 12 v1.5 DR-5: a paused area refuses (1)
  requireAreaNotPaused(ctx.tx.db, area.area_id, ctx.clock.branchNow());
  // ⚠️ 12 v1.5 DR-3: a tender on COD only
  if (d.pays_with_minor !== undefined && d.pay_plan !== 'cod') throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'delivery.pays_with_minor', message: 'cod_only' }] });
  if (d.pay_plan === 'prepaid' && !branchCanCredit(ctx.tx.db)) throw new DomainError('DELIVERY_PREPAID_UNAVAILABLE', {});
  const pickup_at_ms = d.deliver_at_ms === undefined ? null : d.deliver_at_ms - area.travel_ms;
  const known = customerOfPhone(ctx, d.phone); // 1
  let permit_alert_id: string | null = null;
  if (known !== null && d.pay_plan === 'cod') {
    const bl = blacklistState(ctx, known.customer_id); // 1
    if (bl.blacklisted) {
      if (d.cod_override_alert_id === undefined) throw new DomainError('DELIVERY_PREPAID_ONLY', { open_entries: bl.open_entries, last_at: bl.last_at });
      requireCodPermit(ctx, d.cod_override_alert_id, known.customer_id); // 1
      permit_alert_id = d.cod_override_alert_id;
    }
  }
  let saved: DeliveryRoot['saved'] = null;
  if (d.address_id !== undefined) {
    const a = known === null ? null : savedAddress(ctx, known.customer_id, d.address_id); // 1
    if (a === null) throw new DomainError('CUSTOMER_ADDRESS_NOT_FOUND', { address_id: d.address_id });
    saved = { address_id: a.address_id, address_text: a.address_text, landmark: a.landmark };
  }
  return { d, area, known, permit_alert_id, saved, pickup_at_ms };
}

/** CH-1, CR-6: the build's charge line input (the id minted here; the charge over the other lines, in the build). */
export function chargeLineInput(ctx: CommandCtx, delivery: SnapshotDelivery, area_id: string): NonNullable<SubmitInput['delivery_charge']> {
  const item = delivery.charge_item!;
  const rules = delivery.charge_rules.map((r) => ({ area_id: r.area_id, min_amount_minor: r.min_amount_minor, max_amount_minor: r.max_amount_minor, charge_minor: r.charge_minor }));
  return {
    order_item_id: ctx.ids.next(),
    item: { item_id: item.item_id, name: item.name, tax_class_id: item.tax_class_id, category_id: item.category_id },
    charge_of: (amount) => deliveryCharge(rules, delivery.default_charge_minor, area_id, amount),
  };
}

// 1: the root of a delivery addition — its row, the key's state; billed / paid comes from deliveryChargeLocked (1)
const ADDITION_ROOT = `SELECT o.order_type, o.business_date, o.cancelled_at, o.token, o.table_key, k.state, k.bag
  FROM orders o LEFT JOIN delivery_keys k ON k.root_order_id = o.order_id WHERE o.order_id = ?`;

/**
 * §3.3 Additions: the target is a delivery root of this business day, WAITING and not paid (no order of the key billed,
 * no live payment) → its token; unknown → 404 ORDER_NOT_FOUND; not a root of today → 422 CONFIG_REFERENCE_INVALID; any
 * other state, or paid → 409 DELIVERY_NOT_EDITABLE. 2 statements.
 */
export function deliveryAdditionTarget(ctx: CommandCtx, order_id: string, business_date: string): { token: number | null } {
  const row = ctx.tx.db.prepare(ADDITION_ROOT).get(order_id) as
    | { order_type: string; business_date: string; cancelled_at: number | null; token: number | null; table_key: string; state: string | null; bag: string | null }
    | undefined;
  if (row === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  if (row.order_type !== 'delivery' || row.table_key !== `delivery:${order_id}` || row.business_date !== business_date) {
    throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'adds_to_order_id' });
  }
  refuseWhileBagWaits(order_id, row);
  const state = row.state ?? 'waiting';
  if (state !== 'waiting' || row.cancelled_at !== null || deliveryChargeLocked(ctx.tx.db, row.table_key)) {
    throw new DomainError('DELIVERY_NOT_EDITABLE', { order_id, state: row.cancelled_at !== null ? 'cancelled' : state === 'waiting' ? 'paid' : state });
  }
  return { token: row.token };
}

/**
 * §3.3 "events" (after 02b's batch and 13's link): 13 `addressDrafts` for a typed address with "Save" (`address_id`
 * minted here; at the limit for a masked caller the save is skipped), `DeliveryDetailsSet`, `BlacklistedCodUsed` with
 * a permit. 0–2 statements (addressDrafts).
 */
export function deliveryDrafts(
  ctx: CommandCtx,
  o: { root: DeliveryRoot; order_id: string; customer_id: string; charge_line_id: string; charge_minor: number; promised_at: number; business_date: string; due_minor: number },
): { drafts: EventDraft[]; address_id: string | null; address_saved: boolean; texts: ReturnType<typeof addressDrafts>['texts'] } {
  const { d, area, saved } = o.root;
  // ⚠️ 12 v1.5 DR-3: the tender covers the cash due at submit (nothing is paid yet: the order's own total)
  if (d.pays_with_minor !== undefined && d.pays_with_minor < o.due_minor) {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'delivery.pays_with_minor', message: 'below_due' }] });
  }
  const envelope = { occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const drafts: EventDraft[] = [];
  let address_id = saved?.address_id ?? null;
  let address_saved = false;
  let texts: ReturnType<typeof addressDrafts>['texts'] = [];
  if (saved === null && d.save_address === true && d.address_text !== undefined) {
    const minted = ctx.ids.next();
    const r = addressDrafts(ctx, {
      customer_id: o.customer_id,
      address_id: minted,
      label: d.label ?? 'home',
      area_id: area.area_id,
      area_name: area.name,
      address_text: d.address_text,
      landmark: d.landmark ?? null,
    }); // 2
    if (r.skipped === null) {
      drafts.push(...r.drafts);
      texts = r.texts;
      address_id = minted;
      address_saved = true;
    }
  }
  const details = DeliveryDetailsSetPayload.parse({
    order_id: o.order_id,
    customer_id: o.customer_id,
    address_id,
    area_id: area.area_id,
    area_name: area.name,
    pay_plan: d.pay_plan,
    charge_line_id: o.charge_line_id,
    charge_minor: o.charge_minor,
    promised_at: o.promised_at,
    has_landmark: (d.landmark ?? saved?.landmark ?? '') !== '',
    has_note: (d.note ?? '') !== '',
    cod_override_alert_id: o.root.permit_alert_id,
    business_date: o.business_date,
    ...(d.pays_with_minor === undefined ? {} : { pays_with_minor: d.pays_with_minor }),
  });
  drafts.push(draftOf(DeliveryDetailsSet, { stream_type: 'delivery', stream_id: o.order_id, payload: details, ...envelope }));
  if (o.root.permit_alert_id !== null) {
    const used = BlacklistedCodUsedPayload.parse({ alert_id: o.root.permit_alert_id, order_id: o.order_id });
    drafts.push(draftOf(BlacklistedCodUsed, { stream_type: 'delivery', stream_id: o.order_id, payload: used, ...envelope }));
  }
  return { drafts, address_id, address_saved, texts };
}

/**
 * §3.3 "append": the order's own copy of its address (typed, or the saved address's text copied — a later 13 edit
 * leaves it), landmark and note in `delivery_texts` (hub state, ≤ 3 statements), then 13's `customer_texts` (≤ 2).
 */
export function writeDeliveryTexts(ctx: CommandCtx, root: DeliveryRoot, order_id: string, customerTexts: ReturnType<typeof addressDrafts>['texts']): void {
  const { d, saved } = root;
  const put = ctx.tx.db.prepare('INSERT INTO delivery_texts (subject_id, field, text) VALUES (?, ?, ?)');
  const address = saved?.address_text ?? d.address_text;
  const landmark = d.landmark ?? saved?.landmark ?? null;
  if (address !== undefined && address !== '') put.run(order_id, 'address_text', address);
  if (landmark !== null && landmark !== '') put.run(order_id, 'landmark', landmark);
  if (d.note !== undefined && d.note !== '') put.run(order_id, 'note', d.note);
  writeCustomerTexts(ctx, customerTexts);
}
