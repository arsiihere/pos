import type { BranchConfig } from '@pos/events';
import type { HubError } from '../../../../api/hub-admin';
import { RELOAD_FIRST_CODE } from '../../../../app/new-version';
import { t, type MessageKey } from '../../../../i18n';
import { errorKey, fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { TABLE_ERROR_CODES, tableErrorKey } from '../../tables/errors';
import type { Enqueue } from '../../tables/contracts';
import { storedReadyOf, type CarType, type CartSum, type Draft, type DraftStore, type EtaPreviewBody, type LineOption, type SubmitOrderPayload, type SubmitResult } from '../contracts';
import { markNotSent, plainOf, toSubmitLines, type Cart, type CartLine, type DraftTarget, type NotSent } from '../order-screen/cart';
import { takeawayContact } from '../order-screen/contact';
import { deliverySubmitOf } from '../delivery/shared/intake-model';
import { pickupError, pickupProblemText } from '../order-screen/pickup';
import { preselect } from '../sheets/preselect';

// 02b §8 Ordering screen (Send freezes the cart), Types, Queue; §3.1, §3.2, §3.11, §6.1; §10 #35 (no "sent" before a
// 2xx, frozen cart, own pending ORDER_ITEM_ID_IN_USE shown as sent — the queue answers `sent` without a result,
// 25b), #36 (zone-empty flip, day not started). Send: build the SubmitOrder payload once and freeze it (deep copy,
// Object.freeze), hand it to the one queue (`Enqueue`, 25b: stored before the first send), and read its answer.

/** 02b §8 Types: phone 10–13 digits (order-screen/contact.ts, as hub submit-order.ts), plate /^[A-Za-z0-9 -]{2,12}$/, car type. */
export { PHONE_RE } from '../order-screen/contact';
export const PLATE_RE = /^[A-Za-z0-9 -]{2,12}$/;

export interface OrderDetails {
  takeaway?: { customer_name?: string; phone?: string };
  parking?: { car_number: string; car_type: CarType; phone?: string };
}

function deepFreeze<T>(v: T): T {
  if (v !== null && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v as Record<string, unknown>)) deepFreeze(x);
  }
  return v;
}

/** #35 frozen cart: the payload Send sends, a frozen copy — a later cart change never reaches it. */
export function freezeSubmit(cart: Cart, target: DraftTarget, order_id: string, opts: { print_slip?: boolean; hold?: boolean; after_karahi?: boolean; bill_order_id?: string } = {}): SubmitOrderPayload {
  // ⚠️ 02b-TK L-CLIENT-3 item 2 (02b v1.0.25 §3.2 step 2b; 03c v1.0.16 §3.11, §8 Q-TK-4): Send · pay later asks for the
  // token slip (`takeaway.print_slip: true`, beside the contact); Send & pay leaves it out
  const contact = target.order_type === 'takeaway' ? takeawayContact(cart.takeaway) : undefined;
  const takeaway = target.order_type !== 'takeaway' ? undefined : opts.print_slip === true ? { ...contact, print_slip: true } : contact;
  const payload: SubmitOrderPayload = {
    order_id,
    order_type: target.order_type,
    ...(target.table_id === undefined ? {} : { table_id: target.table_id }),
    ...(target.seating_id === undefined ? {} : { seating_id: target.seating_id }),
    // ⚠️ 02b v1.0.42 DN-2: a FREE table's first round opens it (never with table_id / seating_id)
    ...(target.open_table === undefined ? {} : { open_table: { ...target.open_table } }),
    // 02b-TK C1-2: the name trimmed, the phone as the hub's digits; nothing typed → no takeaway part
    ...(takeaway === undefined ? {} : { takeaway }),
    ...(target.order_type === 'parking' && cart.parking !== undefined ? { parking: { ...cart.parking } } : {}),
    // ⚠️ 12 v1.4 §6.1 #1, §3.3: a delivery root carries its delivery part (the door time from the time row); an
    // addition carries none (it names its root below)
    ...(target.order_type === 'delivery' && cart.adds_to === undefined && cart.delivery !== undefined
      ? { delivery: deliverySubmitOf({ ...cart.delivery, ...(cart.pickup === undefined ? {} : { deliver_at_ms: cart.pickup.at_ms }) }) }
      : {}),
    ...(cart.order_note === undefined ? {} : { order_note: cart.order_note }),
    ...(cart.serve_mode === undefined ? {} : { serve_mode: cart.serve_mode }),
    // 02b-TK C2-3 (02b §3.2 step 2): a takeaway addition names its root; it keeps the root's token (step 9)
    ...((target.order_type === 'takeaway' || target.order_type === 'delivery') && cart.adds_to !== undefined ? { adds_to_order_id: cart.adds_to.order_id } : {}),
    // ⚠️ 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §6.1, §3.2 step 2b, §3.12; R4): the pickup, frozen with the payload; a
    // queued Send keeps it as typed and the hub checks it against the accepted queued_at
    ...(target.order_type === 'takeaway' && cart.pickup !== undefined ? { pickup_at_ms: cart.pickup.at_ms } : {}),
    // ⚠️ 02b v1.0.38 S6b: a held round on the table's / car's open bill
    // ⚠️ 12 v1.4 (02b Q-1 (c)): never for a delivery (the hub refuses hold and bill_order_id there) — ⚠️ 12 v1.6 (QA R3-07,
    // owner D-23): except a NEW pay-first delivery root, sent held until it is paid
    ...(opts.hold === true && (target.order_type === 'dine_in' || target.order_type === 'parking' || (target.order_type === 'delivery' && cart.adds_to === undefined && cart.delivery?.pay_plan === 'prepaid')) ? { hold: true as const } : {}),
    // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): a naan-after-karahi held round says so (the hub takes it with hold only)
    ...(opts.hold === true && opts.after_karahi === true && target.order_type === 'dine_in' ? { after_karahi: true as const } : {}),
    // ⚠️ 02b v1.0.39 S6b-5 (05 v1.0.54 R5-1): the bill the tablet saw — the hub refuses the round if it was paid meanwhile
    ...(opts.bill_order_id !== undefined && target.order_type !== 'takeaway' && target.order_type !== 'delivery' ? { bill_order_id: opts.bill_order_id } : {}),
    lines: toSubmitLines(cart),
  };
  return deepFreeze(structuredClone(payload));
}

export type SendOutcome =
  /** a 2xx; `result` undefined = the hub had it already (own pending ORDER_ITEM_ID_IN_USE, 25b) */
  | { kind: 'sent'; result: SubmitResult | undefined }
  | { kind: 'queued'; entry_id: string; logged?: true }
  | { kind: 'day_not_open' }
  | { kind: 'refused'; error: Extract<HubError, { kind: 'api' }> }
  /** the queue would not take it (no session / person on this page): sign in again */
  | { kind: 'needs_hub' };

/** Enqueue first (stored before the first send), then the queue submits; the outcome by its answer. `depends_on`
 *  (⚠️ 02b v1.0.44 DN-B34): the queued entry this one is sent after (the chained held round). `cart_sum` (20 P-12): what
 *  the cart said; the shell compares it with each answer, also one that comes later. */
export async function sendOrder(enqueue: Enqueue, payload: SubmitOrderPayload, label: string, depends_on?: string, cart_sum?: CartSum): Promise<SendOutcome> {
  const meta = {
    label,
    ...(payload.table_id === undefined ? {} : { table_id: payload.table_id }),
    ...(payload.seating_id === undefined ? {} : { seating_id: payload.seating_id }),
    ...(depends_on === undefined ? {} : { depends_on }),
    ...(cart_sum === undefined ? {} : { cart_sum }),
  };
  const answer = await enqueue<SubmitResult | undefined>('SubmitOrder', payload, meta);
  switch (answer.status) {
    case 'sent':
      return { kind: 'sent', result: answer.result };
    case 'queued':
      return answer.logged === true ? { kind: 'queued', entry_id: answer.entry_id, logged: true } : { kind: 'queued', entry_id: answer.entry_id };
    case 'refused':
      if (answer.error.code === 'BUSINESS_DAY_NOT_OPEN') return { kind: 'day_not_open' };
      return { kind: 'refused', error: answer.error };
    case 'needs_hub':
      // SubmitOrder is queueable (25b): the queue answers this only with no session or person on this page
      return { kind: 'needs_hub' };
  }
}

// ⚠️ 02b v1.0.42 DN-G7 (§3.12, §8; rulings C-5, C-6; hostile [H-3], [H-4], [H-5]): "After karahi" — Send sends the round,
// then, chained on the device once the round is accepted (a 2xx, our own ORDER_ITEM_ID_IN_USE = sent; or queued behind
// it), the After-karahi lines as a held round. The held round is never sent when the round was refused; refused itself,
// its lines come back "not sent · <reason>" (never the queue log, never resent by itself).

/** The held After-karahi round of `lines` on a seating's bill: SubmitOrder { dine_in, table_id, seating_id, bill_order_id, hold, after_karahi }.
 *  ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): every round built here is naan after karahi (the chained round, a Send of only
 *  After-karahi lines, Hold again of its not-sent lines); a plain Hold freezes the cart itself without the flag. */
export function heldPayload(lines: readonly CartLine[], at: { table_id?: string | undefined; seating_id?: string | undefined }, order_id: string, bill_order_id: string | undefined): SubmitOrderPayload {
  const target: DraftTarget = { order_type: 'dine_in', ...(at.table_id === undefined ? {} : { table_id: at.table_id }), ...(at.seating_id === undefined ? {} : { seating_id: at.seating_id }) };
  return freezeSubmit({ lines: lines.map(plainOf) }, target, order_id, { hold: true, after_karahi: true, ...(bill_order_id === undefined ? {} : { bill_order_id }) });
}

/** §3.12: the chained (2) after the accepted round `first`: (1)'s table, its seating, bill = (1)'s bill_order_id ?? (1)'s order_id. */
export function chainedHeldPayload(first: SubmitOrderPayload, seating_id: string | undefined, lines: readonly CartLine[], order_id: string): SubmitOrderPayload {
  return heldPayload(lines, { table_id: first.table_id ?? first.open_table?.table_id, seating_id }, order_id, first.bill_order_id ?? first.order_id);
}

/** Why a held round did not go: the hub's code and the item it named. */
export function notSentOf(outcome: SendOutcome | null): NotSent {
  if (outcome === null) return { code: 'other' };
  if (outcome.kind === 'day_not_open') return { code: 'BUSINESS_DAY_NOT_OPEN' };
  if (outcome.kind !== 'refused') return { code: outcome.kind };
  const item_id = (outcome.error.details as { item_id?: unknown } | undefined)?.item_id;
  return { code: outcome.error.code, ...(typeof item_id === 'string' ? { item_id } : {}) };
}

/** Sends a held round of `lines`: `sent` / `queued`, or those lines marked "not sent" (with the bill it was for). */
export async function sendHeldLines(enqueue: Enqueue, payload: SubmitOrderPayload, label: string, lines: readonly CartLine[], depends_on?: string, cart_sum?: CartSum): Promise<{ kind: 'sent' | 'queued' } | { kind: 'not_sent'; lines: CartLine[] }> {
  const outcome = await sendOrder(enqueue, payload, label, depends_on, cart_sum).catch(() => null);
  if (outcome !== null && (outcome.kind === 'sent' || outcome.kind === 'queued')) return { kind: outcome.kind };
  return { kind: 'not_sent', lines: markNotSent(lines, { ...notSentOf(outcome), ...(payload.bill_order_id === undefined ? {} : { bill_order_id: payload.bill_order_id }) }) };
}

const ORDER_CODES = new Set([
  'ITEM_SOLD_OUT',
  'ITEM_UNAVAILABLE',
  'ITEM_OUT_OF_HOURS',
  'STATION_PAUSED',
  'MENU_ITEM_NOT_FOUND',
  'DEAL_NOT_FOUND',
  'OPTION_CHOICE_INVALID',
  'ORDER_ITEM_ID_IN_USE',
  'TABLE_ALREADY_LOCKED',
  'PERMISSION_DENIED',
  'VALIDATION_FAILED',
]);

// QA 2026-12-20 bug 5 (12 v1.6 DR-10): the hub sends `details.issues[{ path, message: 'not_printable' }]`
function notPrintableRefusal(details: unknown): boolean {
  const d = details as { message?: unknown; issues?: unknown } | undefined;
  if (d?.message === 'not_printable') return true;
  return Array.isArray(d?.issues) && d.issues.some((i) => (i as { message?: unknown } | null)?.message === 'not_printable');
}

/**
 * The toast of a refused Send, by the hub's code (02b §9, 02a §9; plan Global constraints): TABLE_SEATING_CHANGED is
 * "This table changed — refreshed" (the screen reads the map once more); the 02a table codes use 02a's texts; an
 * order code says why in the queue log's words ("Not sent — {item} sold out"); no session on this page → sign in.
 */
export function refusalText(config: BranchConfig, outcome: Extract<SendOutcome, { kind: 'refused' } | { kind: 'needs_hub' }>, utcOffsetMs = 0): string {
  if (outcome.kind === 'needs_hub') return t('send.needs_sign_in');
  const { code, details } = outcome.error;
  // ⚠️ 12 v1.6 (QA, owner D-18; QA R3-22): the page is on an old build — refused on the device, never a silent no-op
  if (code === RELOAD_FIRST_CODE) return t(errorKey(code));
  if (code === 'TABLE_SEATING_CHANGED') return t('tables.changed');
  // ⚠️ 02b-TK L-CLIENT-5 item 1 (02b v1.0.25 §3.2 step 2b, §8): a refused pickup says why, with its bounds
  const pickup = code === 'PICKUP_TIME_INVALID' ? pickupError(details) : null;
  if (pickup !== null) return fill(t('send.refused_why'), { why: pickupProblemText(pickup, utcOffsetMs) });
  // 02b-TK C2-3 (02b §3.2 step 2): the token added to is gone (404) or not one to add to (cancelled, another day)
  if (code === 'ORDER_NOT_FOUND' || (code === 'CONFIG_REFERENCE_INVALID' && (details as { field?: unknown } | undefined)?.field === 'adds_to_order_id')) return t('c.add_gone');
  // ⚠️ 12 v1.5 §8 (DR-5, DR-7, DR-10): a delivery refusal in its own words — a paused area, delivery off, a pay plan
  // the hub won't take, an address paper can't print
  if (code.startsWith('DELIVERY_')) return t(errorKey(code));
  if (code === 'VALIDATION_FAILED' && notPrintableRefusal(details)) return t('dl.v15.english_only');
  if (ORDER_CODES.has(code)) {
    const d = (details ?? {}) as { item_id?: unknown; deal_id?: unknown };
    const item =
      (typeof d.item_id === 'string' ? config.items.find((i) => i.item_id === d.item_id)?.name : undefined) ??
      (typeof d.deal_id === 'string' ? config.deals.find((x) => x.deal_id === d.deal_id)?.name : undefined) ??
      t('send.an_item');
    return fill(t('send.refused_why'), { why: fill(t(`queue.why.${code}` as MessageKey), { item }) });
  }
  if ((TABLE_ERROR_CODES as readonly string[]).includes(code)) return t(tableErrorKey(outcome.error));
  return fill(t('send.refused_why'), { why: t('queue.why.other') });
}

/**
 * 02b-TK C1-3 (frame SentToast; 02b §6.1 result): the background Send's toast — "57 · Usman · sent · ready 1:42 PM"
 * (the token, the name if typed, the latest group promise); a 2xx without a result (the hub had it already) → "Sent".
 */
export function sentToastText(result: SubmitResult | undefined, customer_name: string | undefined, utcOffsetMs: number, readyNow = false): string {
  // ⚠️ 05 v1.0.81 QA21-11: a token of counter-station lines only (Chai: "ready at once") is ready now — as its kitchen
  // ticket (READY NOW), the cart ("Now") and the receipt ("Ready now"), never the stored padded time
  if (result !== undefined && readyNow) return [result.token === null ? null : String(result.token), customer_name ?? null, t('send.ready_now')].filter((x) => x !== null).join(' · ');
  // ⚠️ 05 v1.0.56 L1 (R5-54): the time the hub stored at accept — the same as the token slip and the receipt
  const ready = result === undefined ? null : storedReadyOf(result);
  if (result === undefined || ready === null) return t('send.sent');
  return [result.token === null ? null : String(result.token), customer_name ?? null, `${t('t.sent')} ${timeText(ready, utcOffsetMs)}`].filter((x) => x !== null).join(' · ');
}

const nameOf = (config: BranchConfig, line: CartLine): string =>
  line.deal_id !== undefined ? (config.deals.find((d) => d.deal_id === line.deal_id)?.name ?? '') : (config.items.find((i) => i.item_id === line.item_id)?.name ?? '');

/**
 * 02-B07 "Time updated: Karahi 8:29 PM": the first line whose final time moved ≥ 60 s from the last preview.
 * ⚠️ 03a v1.2.21 TU-1 (QA19-14): the line's customer time, as the cart's Ready by and the sent toast show it (land +
 * the padding the preview added, eta-preview `ready_ms` − `eta_ms`), the latest of its parts (02b §3.2 step 4a) — was
 * part 1's bare land (eta_ms), 3 min before the toast's time. A re-plan between the cart and the send shows only the
 * latest time.
 */
export function timeUpdated(config: BranchConfig, cart: Cart, preview: EtaPreviewBody | null, result: SubmitResult): { name: string; eta_ms: number } | null {
  if (preview === null) return null;
  const latest = (xs: Array<number | null | undefined>): number | null => {
    const ok = xs.filter((x): x is number => typeof x === 'number');
    return ok.length === 0 ? null : Math.max(...ok);
  };
  for (const line of cart.lines) {
    const shown = preview.lines.filter((l) => l.key === line.key);
    const before = latest(shown.map((l) => (l.ready_ms !== undefined ? l.ready_ms : l.eta_ms)));
    const withPad = shown.find((l) => typeof l.ready_ms === 'number' && typeof l.eta_ms === 'number');
    const padding = withPad === undefined ? 0 : withPad.ready_ms! - withPad.eta_ms!;
    const part = new RegExp(`^${line.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(-p[0-9]+)?$`);
    const land = latest(result.lines.filter((l) => part.test(l.order_item_id)).map((l) => l.eta_ms));
    const after = land === null ? null : land + padding;
    if (before !== null && after !== null && Math.abs(after - before) >= 60_000) return { name: nameOf(config, line), eta_ms: after };
  }
  return null;
}

/** #36 zone-empty flip: the from_zone lines the hub sent to the kitchen (zone_served false). */
export function zoneEmpty(config: BranchConfig, cart: Cart, result: SubmitResult): string[] {
  return cart.lines.filter((l) => l.from_zone === true && result.lines.find((r) => r.order_item_id === l.key)?.zone_served === false).map((l) => nameOf(config, l));
}

// ------------------------------------------------------------------------------------- E-7 CompItCart

/** A comp-it line that was sent: the order view's "Comp it?" prompt (27a2) takes it from here. */
export interface CompItSent {
  order_id: string;
  order_item_id: string;
  item_id: string;
  seating_id: string | null;
  /** true: the round is in the queue (offline); 27a2 waits for that line's ItemAdded frame before it asks */
  queued?: boolean;
}
const compItListeners = new Set<(sent: CompItSent) => void>();

/** 27a2 subscribes: called once per comp-it line when its SubmitOrder got its 2xx, or was queued (`queued: true`). */
export function onCompItSent(listener: (sent: CompItSent) => void): () => void {
  compItListeners.add(listener);
  return () => void compItListeners.delete(listener);
}

export function announceCompIt(payload: SubmitOrderPayload, cart: Cart, o: { queued?: boolean } = {}): void {
  for (const line of cart.lines) {
    if (line.comp_it !== true || line.item_id === undefined) continue;
    const sent: CompItSent = { order_id: payload.order_id, order_item_id: line.key, item_id: line.item_id, seating_id: payload.seating_id ?? null, ...(o.queued === true ? { queued: true } : {}) };
    for (const l of [...compItListeners]) l(sent);
  }
}

/**
 * 02b §8 Table view (E-7): "Send it as a new item" — the seating's order draft gets the item (its options ticked by
 * name, Q-7; H2 not there → the item's defaults) as a line marked `comp_it` (badge "Sent again · asks to comp"); the
 * caller then opens `#/order/dine_in/<seating_id>`. Appends to a draft already open for that seating.
 */
export async function startCompItCart(o: {
  drafts: DraftStore;
  config: BranchConfig;
  device_id: string;
  staff_id: string;
  table_id: string;
  seating_id: string;
  item_id: string;
  options?: LineOption[];
  newKey: () => string;
  nowMs: number;
}): Promise<void> {
  const item = o.config.items.find((i) => i.item_id === o.item_id);
  if (item === undefined) return;
  // Q-7: the stored options ticked by name (H2); without them nothing is ticked — never a priced default the guest
  // did not have. An item with choices opens its options sheet on arrival (`pick_options`).
  const options = preselect(o.config, item, o.options, o.newKey) ?? [];
  const choices = item.modifier_group_ids.length > 0 || item.requires_weighing || item.sale_unit !== 'piece';
  const line: CartLine = { key: o.newKey(), item_id: o.item_id, quantity: item.sale_unit === 'piece' ? 1 : null, options, comp_it: true, ...(choices ? { pick_options: true } : {}) };
  const list = await o.drafts.list(o.device_id, o.staff_id).catch(() => [] as Draft[]);
  const open = list.find((d) => !d.held && d.order_type === 'dine_in' && d.seating_id === o.seating_id);
  const cart = open !== undefined ? toCart(open.cart, o.newKey) : null;
  await o.drafts.put({
    draft_id: open?.draft_id ?? o.newKey(),
    device_id: o.device_id,
    staff_id: o.staff_id,
    order_type: 'dine_in',
    table_id: o.table_id,
    seating_id: o.seating_id,
    cart: { ...(cart ?? { lines: [] }), lines: [...(cart?.lines ?? []), line] },
    updated_at: o.nowMs,
    held: false,
  });
}

// ------------------------------------------------------------------------------------- IR-7 copy_of

function isCartShape(v: unknown): v is Cart {
  return typeof v === 'object' && v !== null && Array.isArray((v as { lines?: unknown }).lines);
}

/**
 * Integrator ruling IR-7 (25c "Copy to a new order"): a draft whose cart is `{ copy_of: SubmitOrderPayload }` becomes
 * this screen's cart with fresh ids for every line, linked option child and deal part (the copy is a new order);
 * quantities (a null weight stays "Weigh later"), options, deal choices, kitchen notes, the order note and the
 * takeaway / parking details are kept, and `from_entry_id` (IR-8: the queue log row shows "Copied"). A cart already in this shape is returned as it is; anything else → null.
 */
export function toCart(stored: unknown, newKey: () => string): Cart | null {
  if (isCartShape(stored)) return stored;
  const copyCart = stored as { copy_of?: SubmitOrderPayload; from_entry_id?: unknown } | null;
  const copy = copyCart?.copy_of;
  if (copy === undefined || copy === null || !Array.isArray(copy.lines)) return null;
  const fresh = (opts: SubmitOrderPayload['lines'][number]['options']) => (opts ?? []).map((o) => ({ option_id: o.option_id, quantity: o.quantity, ...(o.order_item_id === undefined ? {} : { order_item_id: newKey() }) }));
  const lines: CartLine[] = copy.lines.map((l) => ({
    key: newKey(),
    ...(l.item_id === undefined ? {} : { item_id: l.item_id }),
    ...(l.deal_id === undefined ? {} : { deal_id: l.deal_id }),
    quantity: l.quantity ?? null,
    options: fresh(l.options),
    ...(l.deal_choices === undefined
      ? {}
      : { deal_choices: l.deal_choices.map((c) => ({ deal_part_id: c.deal_part_id, item_id: c.item_id, order_item_id: newKey(), ...(c.options === undefined ? {} : { options: fresh(c.options) }) })) }),
    ...(l.kitchen_note === undefined ? {} : { kitchen_note: l.kitchen_note }),
    ...(l.from_zone === true ? { from_zone: true } : {}),
  }));
  return {
    lines,
    ...(copy.order_note === undefined ? {} : { order_note: copy.order_note }),
    ...(copy.takeaway === undefined ? {} : { takeaway: { ...copy.takeaway } }),
    ...(copy.parking === undefined ? {} : { parking: { ...copy.parking } }),
    // IR-8: the queue log row it was copied from keeps showing "Copied"
    ...(typeof copyCart?.from_entry_id === 'string' ? { from_entry_id: copyCart.from_entry_id } : {}),
  };
}
