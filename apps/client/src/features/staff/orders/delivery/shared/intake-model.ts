import { deliveryCharge } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';
import type { DeliverySubmit } from '../../contracts';
import { PHONE_RE, phoneDigits } from '../../order-screen/contact';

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
  };
}

/** 05a S-1 + 12 §8: New delivery is offered where the branch's delivery is on, the device shows the Delivery screen
 *  (its profile), and the person may take orders. */
export function deliveryOffered(cfg: SnapshotDelivery | undefined, screens: readonly string[] | undefined, takeOrder: boolean): boolean {
  return cfg?.enabled === true && cfg.charge_item !== null && (screens ?? []).includes('delivery') && takeOrder;
}
