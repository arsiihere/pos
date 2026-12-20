import { deliveryCharge, type DeliveryChargeRule } from '@pos/domain';
import type { SnapshotDelivery } from '@pos/events';

// 12 v1.4 §8, §11 task 11 (design round, owner 2026-12-20; docs/design/handoff/12/GAPS-board.md exists rows and
// client-only G-B22, G-B23, G-B24): the pure part of one opened delivery — its state, what it offers and why not, the
// manager's charge presets and the change-address preview. The hub's refusals stay the guard (§3, §6.1); this only
// greys what the hub would refuse.

/** One row of 12 Q1 `GET /queries/delivery-board` (hub `delivery/queries/board.ts` BoardDelivery). */
export interface BoardDelivery {
  order_id: string;
  bill_key: string;
  token_label: string;
  state: 'waiting' | 'out' | 'delivered' | 'came_back';
  area_name: string;
  pay_plan: 'cod' | 'prepaid';
  paid: boolean;
  cash_due_minor: number;
  promised_at: number;
  late: boolean;
  ready: { points_ready: number; points: number };
  rider?: { staff_id: string; name: string };
  trip_id?: string;
  came_back_reason?: string;
}

export interface DeliveryBoardBody {
  deliveries: BoardDelivery[];
  riders: Array<{ staff_id: string; name: string; out_deliveries: number; out_since: number }>;
}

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
  return { add, address, charge, cancel, delivered: road, cameBack: road };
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
