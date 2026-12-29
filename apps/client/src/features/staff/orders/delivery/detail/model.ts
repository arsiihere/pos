import { deliveryCharge, type DeliveryChargeRule } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';

// 12 v1.4 §8, §11 task 11 (design round, owner 2026-12-20; docs/design/handoff/12/GAPS-board.md exists rows and
// client-only G-B22, G-B23, G-B24): the pure part of one opened delivery — its state, what it offers and why not, the
// manager's charge presets and the change-address preview. The hub's refusals stay the guard (§3, §6.1); this only
// greys what the hub would refuse.

// 12 v1.5 §6.3 Q1: the one client copy of the board contract lives in delivery/shared/board-types (task 11b merge).
import type { BoardDelivery, DeliveryBoardData } from '../shared/board-types';
export type { BoardDelivery } from '../shared/board-types';
/** Q1 `data`, as the drawer reads it. */
export type DeliveryBoardBody = DeliveryBoardData;

export type ShownState = { key: 'kitchen'; ready: { n: number; m: number } | null } | { key: 'ready' | 'out' | 'came_back' | 'delivered'; ready: null };

/** A waiting delivery is Ready once every point of its live lines is ready (03b K-1); else still in the kitchen. */
export function stateOf(r: BoardDelivery): ShownState {
  if (r.state !== 'waiting') return { key: r.state, ready: null };
  const { points_ready, points } = r.ready;
  if (points > 0 && points_ready >= points) return { key: 'ready', ready: null };
  return { key: 'kitchen', ready: points > 1 && points_ready > 0 ? { n: points_ready, m: points } : null };
}

/** Why an offered action is greyed: the state (G-B22), a paid key (test 59), or a manager's permission. */
export type WhyNot = 'out' | 'delivered' | 'came_back' | 'paid' | 'manager' | null;
export interface Offer {
  show: boolean;
  why: WhyNot;
}

export interface Actions {
  add: Offer;
  address: Offer;
  charge: Offer;
  cancel: Offer;
  delivered: Offer;
  cameBack: Offer;
  /** ⚠️ 12r v0.10 RC-9: "It was delivered after all" */
  afterAll: Offer;
  /** ⚠️ 12 v1.5 DR-6 #13 Print slip again (⚠️ 12-Q49: `take-order` or `dispatch-delivery`, the Delivery screen's) */
  reprint: Offer;
  /** ⚠️ 12 v1.5 DR-7 #14 Collect at the door instead */
  payPlan: Offer;
}

const hidden: Offer = { show: false, why: null };

/**
 * 12 §3 state table, §6.1: additions only to an unpaid WAITING key (02b `adds_to_order_id`, test 59); #5 address on
 * WAITING / CAME_BACK; #6 charge `remove-service-charge` allowed only, never once OUT / DELIVERED (`DELIVERY_BILL_FROZEN`);
 * cancel (D-5 / D-6) not while OUT or DELIVERED; #3 / #4 only on OUT, `dispatch-delivery`.
 */
export function actionsOf(r: BoardDelivery, may: (permission: string) => boolean): Actions {
  const settledOut = r.state === 'out' ? 'out' : r.state === 'delivered' ? 'delivered' : null;
  const takes = may('take-order');
  const add: Offer = !takes ? hidden : { show: true, why: settledOut ?? (r.state === 'came_back' ? 'came_back' : r.paid ? 'paid' : null) };
  const address: Offer = !takes ? hidden : { show: true, why: settledOut };
  const cancel: Offer = !takes ? hidden : { show: true, why: settledOut };
  const charge: Offer = { show: true, why: settledOut ?? (may('remove-service-charge') ? null : 'manager') };
  const road: Offer = r.state === 'out' && r.trip_id !== undefined && may('dispatch-delivery') ? { show: true, why: null } : hidden;
  const afterAll: Offer = r.state === 'came_back' && r.trip_id !== undefined && may('dispatch-delivery') ? { show: true, why: null } : hidden;
  // ⚠️ 12 v1.5 DR-6: #13 on any delivery the board shows (the hub refuses CANCELLED only); ⚠️ owner 12-Q49
  // (2026-12-20, 00 v1.25 H-B2, replaces 12-Q46): whoever has the Delivery screen — take-order or dispatch-delivery
  const reprint: Offer = may('take-order') || may('dispatch-delivery') ? { show: true, why: null } : hidden;
  // ⚠️ 12 v1.5 DR-7: #14 an unpaid PREPAID delivery, WAITING / CAME_BACK (else DELIVERY_PAY_PLAN_INVALID `state`)
  const payPlan: Offer = !takes || r.pay_plan !== 'prepaid' || r.paid ? hidden : { show: true, why: settledOut };
  return { add, address, charge, cancel, delivered: road, cameBack: road, afterAll, reprint, payPlan };
}

/** ⚠️ 12 v1.5 DR-1: the customer's name, phone, address and landmark — Q1 gives them on a Delivery-screen device only. */
export function contactOf(r: BoardDelivery): { name: string | null; phone: string | null; address_text: string | null; landmark: string | null } | null {
  if (r.phone === undefined && r.address_text === undefined && r.customer_name === undefined) return null;
  return { name: r.customer_name ?? null, phone: r.phone ?? null, address_text: r.address_text ?? null, landmark: r.landmark ?? null };
}

/** ⚠️ 12 v1.6 (owner D-6, R3-04): the rider note shown in the drawer (the slip keeps printing it); null = none. */
export function riderNoteOf(r: BoardDelivery): string | null {
  const n = r.rider_note?.trim() ?? '';
  return n === '' ? null : n;
}

/** ⚠️ 12 v1.5 DR-3: "Pays with Rs X · bring Rs Y" — an unpaid COD delivery with a tender (the hub's `change_minor`). */
export function changeOf(r: BoardDelivery): { pays_with_minor: number; change_minor: number } | null {
  if (r.paid || r.pays_with_minor === undefined || r.pays_with_minor === null || r.change_minor === undefined || r.change_minor === null) return null;
  return { pays_with_minor: r.pays_with_minor, change_minor: r.change_minor };
}

/** Owner 12-Q40 (14): the presets are Free and each distinct charge the branch's rules and default can give. */
export function chargePresets(rules: readonly Pick<DeliveryChargeRule, 'charge_minor'>[], default_minor: number): number[] {
  return [...new Set([0, default_minor, ...rules.map((r) => r.charge_minor)])].sort((a, b) => a - b);
}

export interface AddressPreviewInput {
  delivery: SnapshotDelivery;
  /** the delivery's area now (Q1 carries its name) */
  from_area_name: string;
  to_area_id: string;
  /** the root's live amount without the charge (CR-3), for the rules' bands */
  amount_minor: number;
  promised_at: number;
  came_back: boolean;
  now: number;
  /** billed, paid or comped: the hub keeps the charge (CH-2) */
  charge_locked: boolean;
}

/**
 * G-B23 (12 #5 D-7): the charge and the door time to expect before Save — the promise from now (came back) or the old
 * promise less the old ride, never before now, plus the new ride. The #5 result is the truth.
 */
export function addressPreview(p: AddressPreviewInput): { charge_minor: number | null; door_at: number } | null {
  const to = p.delivery.areas.find((a) => a.area_id === p.to_area_id);
  if (to === undefined) return null;
  const from = p.delivery.areas.find((a) => a.name === p.from_area_name);
  const base = p.came_back ? p.now : Math.max(p.now, p.promised_at - (from?.travel_ms ?? 0));
  const charge_minor = p.charge_locked ? null : deliveryCharge(p.delivery.charge_rules, p.delivery.default_charge_minor, to.area_id, p.amount_minor);
  return { charge_minor, door_at: base + to.travel_ms };
}

/** 12 #4 D-4: the came-back reasons, in the sheet's order. */
export const CAME_BACK_REASONS = ['customer_not_found', 'refused', 'wrong_address', 'customer_cancelled', 'other'] as const;
export type CameBackReason = (typeof CAME_BACK_REASONS)[number];
