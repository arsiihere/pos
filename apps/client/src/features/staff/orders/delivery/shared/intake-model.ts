import { deliveryCharge, type Unit } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';
import type { DeliverySubmit } from '../../contracts';
import { PHONE_RE, phoneDigits } from '../../order-screen/contact';
import { isWeighed, itemText } from '../../../../../i18n/line-qty';

// ⚠️ 12 v1.4 §8 "Delivery — New order" (task 11; owner design sign-off 2026-12-20, docs/design/handoff/12/GAPS-call.md
// rows marked exists / client-only): the cart's delivery part and the pure rules the order screen reads. The cart keeps
// what was typed (the draft brings it back); Send carries the hub's form (§6.1 #1). Shared by the delivery lanes.

/** The address the cashier chose: a saved one (13 card) or one typed now (English only, 12 v1.3). */
export type CartAddress = { kind: 'saved'; address_id: string } | { kind: 'new'; text: string; landmark?: string; label?: 'home' | 'office' | 'other'; save: boolean };

/** §6.2 `blacklisted_cod` permit as this device knows it (my-requests). */
export interface CartPermit {
  alert_id: string;
  state: 'pending' | 'approved' | 'rejected' | 'gone';
  waiting_for: string[];
}

/** The cart's delivery part, as typed. COD is pre-selected (§8). */
export interface CartDelivery {
  phone?: string;
  customer_name?: string;
  pay_plan: 'cod' | 'prepaid';
  area_id?: string;
  address?: CartAddress;
  note?: string;
  deliver_at_ms?: number;
  permit?: CartPermit;
  /** ⚠️ 12 v1.5 DR-3: "they'll give Rs X" (COD only), in minor units */
  pays_with_minor?: number;
}

export const DELIVERY_START: CartDelivery = { pay_plan: 'cod' };
export const ADDRESS_MAX = 200;
export const LANDMARK_MAX = 100;
export const NOTE_MAX = 200;

export type DeliveryMissing = 'phone' | 'area' | 'address';

/** The first thing Send still needs, in the order it is filled (phone → area → address); null = complete. */
export function deliveryMissing(d: CartDelivery): DeliveryMissing | null {
  const digits = d.phone === undefined ? null : phoneDigits(d.phone);
  if (digits === null || !PHONE_RE.test(digits)) return 'phone';
  if (d.area_id === undefined) return 'area';
  if (d.address === undefined || (d.address.kind === 'new' && d.address.text.trim() === '')) return 'address';
  return null;
}

/** CR rules (12 §3.3 CR-5) over the items total; null until an area is chosen (the hub charges at Send). */
export function chargeOf(cfg: SnapshotDelivery, area_id: string | undefined, items_minor: number): number | null {
  if (area_id === undefined) return null;
  return deliveryCharge(cfg.charge_rules, cfg.default_charge_minor, area_id, items_minor);
}

/** The area's minimum order: how much is missing, or null (a warning, never a block — §8). */
export function minOrderShortOf(cfg: SnapshotDelivery, area_id: string | undefined, items_minor: number): number | null {
  const min = cfg.areas.find((a) => a.area_id === area_id)?.min_order_minor ?? null;
  return min === null || items_minor >= min ? null : min - items_minor;
}

/** 13 V-3 / 12 §3.3: a blacklisted customer pays first unless a manager allowed cash once (an approved permit). */
export function payFirstOf(d: CartDelivery, blacklisted: boolean): boolean {
  return blacklisted && d.permit?.state !== 'approved';
}

const trimmed = (v: string | undefined) => {
  const x = v?.trim() ?? '';
  return x === '' ? undefined : x;
};

/** §6.1 #1: the hub's form. Call only once `deliveryMissing` is null. */
export function deliverySubmitOf(d: CartDelivery): DeliverySubmit {
  const name = trimmed(d.customer_name);
  const note = trimmed(d.note);
  const a = d.address!;
  const landmark = a.kind === 'new' ? trimmed(a.landmark) : undefined;
  return {
    phone: phoneDigits(d.phone!)!,
    ...(name === undefined ? {} : { customer_name: name }),
    pay_plan: d.pay_plan,
    area_id: d.area_id!,
    ...(a.kind === 'saved' ? { address_id: a.address_id } : { address_text: a.text.trim(), ...(landmark === undefined ? {} : { landmark }), ...(a.label === undefined ? {} : { label: a.label }), save_address: a.save }),
    ...(note === undefined ? {} : { note }),
    ...(d.deliver_at_ms === undefined ? {} : { deliver_at_ms: d.deliver_at_ms }),
    ...(d.pay_plan === 'cod' && d.permit?.state === 'approved' ? { cod_override_alert_id: d.permit.alert_id } : {}),
    ...(d.pay_plan === 'cod' && d.pays_with_minor !== undefined ? { pays_with_minor: d.pays_with_minor } : {}),
  };
}

/** 05a S-1 + 12 §8: New delivery is offered where the branch's delivery is on, the device shows the Delivery screen
 *  (its profile), and the person may take orders. */
export function deliveryOffered(cfg: SnapshotDelivery | undefined, screens: readonly string[] | undefined, takeOrder: boolean): boolean {
  return cfg?.enabled === true && cfg.charge_item !== null && (screens ?? []).includes('delivery') && takeOrder;
}

// ⚠️ 12 v1.5 §8 order screen (task 11b): the pure rules of DR-3, DR-4, DR-10, DR-11, DR-14 and the read-back line.

/** DR-3: the hub's refusals of a tender, checked first (`cod_only`, `below_due`); none = fine. */
export function tenderProblem(d: CartDelivery, due_minor: number): 'cod_only' | 'below_due' | null {
  if (d.pays_with_minor === undefined) return null;
  if (d.pay_plan !== 'cod') return 'cod_only';
  return d.pays_with_minor < due_minor ? 'below_due' : null;
}

/** DR-3: the change the rider takes ("Bring change Rs 2,790"); null when no tender was typed. */
export function changeToBring(pays_with_minor: number | undefined, due_minor: number): number | null {
  return pays_with_minor === undefined ? null : Math.max(0, pays_with_minor - due_minor);
}

const NOTE = 100; // Rs 1 in minor units (PKR, exponent 2)
const above = (due: number, step: number) => (Math.floor(due / step) + 1) * step;

/** DR-3 keypad: the notes a customer most likely hands over, strictly above the amount due (at most 3). */
export function tenderPresets(due_minor: number): number[] {
  if (due_minor <= 0) return [];
  const xs = [above(due_minor, 500 * NOTE), above(due_minor, 1_000 * NOTE), above(due_minor, 5_000 * NOTE)];
  xs.push(xs[2]! + 5_000 * NOTE);
  return [...new Set(xs)].sort((a, b) => a - b).slice(0, 3);
}

interface AreaLike {
  area_id: string;
  name: string;
  aliases?: string[] | undefined;
  is_active: boolean;
  sort: number;
}

/** DR-4: active areas whose name or nickname starts with the typed text, or has a word that does; sort order. */
export function areaMatches<A extends AreaLike>(areas: readonly A[], q: string): A[] {
  const needle = q.trim().toLowerCase();
  const hit = (s: string) => {
    const x = s.toLowerCase();
    return x.startsWith(needle) || x.split(/[^a-z0-9]+/).some((w) => w.startsWith(needle));
  };
  return areas
    .filter((a) => a.is_active && (needle === '' || hit(a.name) || (a.aliases ?? []).some(hit)))
    .sort((a, b) => a.sort - b.sort);
}

/** DR-10 (03c printable set): printable ASCII letters, digits, space and . , - / # & ( ) ' " : ; */
const PRINTABLE = /^[A-Za-z0-9 .,\-/#&()'":;]*$/;
export function printableText(s: string): boolean {
  return PRINTABLE.test(s);
}

/** DR-10: the first typed text paper cannot print (Send waits on it), or null. */
export function notPrintable(d: CartDelivery): 'address' | 'landmark' | 'customer_name' | 'note' | null {
  const a = d.address;
  if (a?.kind === 'new' && !printableText(a.text)) return 'address';
  if (a?.kind === 'new' && a.landmark !== undefined && !printableText(a.landmark)) return 'landmark';
  if (d.customer_name !== undefined && !printableText(d.customer_name)) return 'customer_name';
  // QA 2026-12-20 bug 5 (12 v1.6 DR-10, DR-9): the rider note prints on the rider slip; the hub refuses it too
  if (d.note !== undefined && !printableText(d.note)) return 'note';
  return null;
}

/** DR-11, 12-Q40 (1): an open delivery of the caller takes more items only while it waits; else a new order. */
export function openDeliveryAction(od: { state: string }): 'add' | 'new' {
  return od.state === 'waiting' ? 'add' : 'new';
}

/** DR-14: "Longer than usual" when the kitchen part of the promise is over the setting, or rush is on. */
export function longerThanUsual(kitchen_ms: number | null, slow_kitchen_ms: number, rush: boolean): boolean {
  return rush || (kitchen_ms !== null && kitchen_ms > slow_kitchen_ms);
}

/** a cart line as it is read back; `qty` = pieces, or g / ml (null = weighed later) */
export interface ReadBackLine {
  qty: number | null;
  name: string;
  sale_unit?: Unit;
}

/** §8 read-back line: "Sara, Garden Block, 41-B, Street 6. Rs 2,210 cash, at the door by 2:07 PM."
 *  ⚠️ 12 v1.6 §8 (QA items 2, 6; owner 2026-12-20: "read the whole order"): + every line with its quantity
 *  ("1× Grilled Chicken Half, 4× Garlic Bread"), the delivery charge (0 = free) and the change to bring. */
export function readBackOf(o: {
  name: string | null;
  area: string;
  address: string | null;
  landmark: string | null;
  pay_plan: 'cod' | 'prepaid';
  total_minor: number;
  door_ms: number | null;
  lines?: readonly ReadBackLine[] | undefined;
  charge_minor?: number | null | undefined;
  change_minor?: number | null | undefined;
  /** ⚠️ 12 v1.6 (owner D-6): the rider note, read back too */
  note?: string | undefined;
}) {
  return {
    who: o.name,
    where: [o.area, o.address, o.landmark].filter((x): x is string => x !== null && x.trim() !== '').join(', '),
    total_minor: o.total_minor,
    how: o.pay_plan === 'cod' ? ('cash' as const) : ('paid_first' as const),
    door_ms: o.door_ms,
    items: o.lines === undefined ? undefined : o.lines.map((l) => (isWeighed(l) ? itemText(l.name, { units: 1, sale_unit: l.sale_unit, quantity: l.qty }) : `${l.qty ?? 1}× ${l.name}`)).join(', '),
    charge_minor: o.charge_minor ?? undefined,
    change_minor: o.pay_plan === 'cod' && o.change_minor != null && o.change_minor > 0 ? o.change_minor : undefined,
    note: o.note?.trim() === '' ? undefined : o.note?.trim(),
  };
}
