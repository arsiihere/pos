import { DomainError } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type { CommandCtx } from '../../commands/registry.js';
import { hubTime } from '../../lib/hub-time.js';
import { requireLock } from '../../tables/lock.js';
import { seatingOf } from '../../tables/reads.js';
import { staffCoversTableFloor } from '../../tables/commands/open-table.js';
import { checkPickup, pickupBounds } from '../commands/submit-order.js';
import type { OrderType } from '../contracts.js';
import { deliveryRootChecks, requireDeliveryOn, type DeliveryRoot } from '../delivery-submit.js';
import type { ChangeBody } from './body.js';
import { groupOfKey, groupOfSeating, openRounds, type BillGroup } from './dishes.js';
import { orderMoved } from './moved.js';

// 21 R-19: where the dishes go. Every check of the target's own module that needs no write is made here; the others (a free
// table, the tender of a delivery) refuse while the change is carried out, in the preview as in the command.
export type Target = {
  type: OrderType;
  /** the bill that is there already; null = a new one */
  group: BillGroup | null;
  pickup_at_ms: number | null;
} & (
  | { kind: 'table'; table_id: string; seating_id: string | null; party_size: number | null }
  | { kind: 'takeaway'; customer_name: string | null; phone: string | null }
  | { kind: 'parking'; table_key: string; bill_key: string; car_number: string; car_type: 'sedan' | 'mini' | 'large'; phone: string | null }
  | { kind: 'delivery'; root: DeliveryRoot | null }
);

const invalid = (path: string, message: string) => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });
const sameTarget = () => new DomainError('ORDER_CHANGE_INVALID', { reason: 'same_target' });
const ROW = 'SELECT order_type, business_date, bill_key, cancelled_at FROM orders WHERE order_id = ?';

/** An open token or delivery of today that gets the dishes as an addition. A token lives as long as one of its rounds (R-20). */
function existing(ctx: CommandCtx, type: 'takeaway' | 'delivery', order_id: string, source: BillGroup, business_date: string): BillGroup {
  const db = ctx.tx.db;
  const row = db.prepare(ROW).get(order_id) as { order_type: string; business_date: string; bill_key: string | null; cancelled_at: number | null } | undefined;
  if (row === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  if (row.order_type !== type || row.business_date !== business_date || row.bill_key === null) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: `to.${type}.order_id` });
  if (row.bill_key === source.bill_key) throw sameTarget();
  const group = groupOfKey(db, type, row.bill_key);
  if (group.orders.length === 0) throw orderMoved(db, order_id) ?? new DomainError('CONFIG_REFERENCE_INVALID', { field: `to.${type}.order_id` });
  return group;
}

export function targetOf(ctx: CommandCtx, config: BranchConfig, to: ChangeBody['to'], source: BillGroup, deliveryReady: () => boolean): Target {
  const db = ctx.tx.db;
  const day = ctx.state.business_day!;
  const { now_ms: now, utc_offset_ms } = hubTime(ctx.clock);

  if (to.table !== undefined) {
    const { table_id, seating_id, party_size } = to.table;
    if (seating_id === undefined) {
      if (party_size === undefined) throw invalid('to.table.party_size', 'a free table asks for the guests');
      // as 02b's open_table: only who takes orders opens a table, and who takes them on their own floors only, none elsewhere
      const actor = ctx.actor.staffId;
      const grant = actor === null ? null : ctx.directory.resolve(actor, 'take-order');
      if (actor === null || grant?.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'take-order' });
      if (grant.scope === 'my_floors' && !staffCoversTableFloor(ctx, actor, table_id)) {
        throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', table_ids: [table_id] });
      }
      return { type: 'dine_in', kind: 'table', group: null, pickup_at_ms: null, table_id, seating_id: null, party_size };
    }
    const seating = seatingOf(db, table_id);
    if (seating === null || seating.seating_id !== seating_id) throw new DomainError('TABLE_SEATING_CHANGED', { table_id, seating_id });
    if (seating_id === source.seating_id) throw sameTarget();
    if (seating.state === 'NEEDS_CLEANING') throw new DomainError('TABLE_NEEDS_CLEANING', { table_id });
    requireLock(ctx.tx, { table_id, seating_id }, ctx); // refuses as for a new round; the lock itself is not taken: nobody types an order here
    const group = groupOfSeating(db, seating_id);
    return { type: 'dine_in', kind: 'table', group: group.orders.length === 0 ? null : group, pickup_at_ms: null, table_id: seating.primary_table_id, seating_id, party_size: null };
  }

  if (to.takeaway !== undefined) {
    if ('order_id' in to.takeaway) {
      const group = existing(ctx, 'takeaway', to.takeaway.order_id, source, day.business_date);
      return { type: 'takeaway', kind: 'takeaway', group, pickup_at_ms: group.orders[0]!.pickup_at_ms, customer_name: null, phone: null };
    }
    const pickup_at_ms = to.takeaway.pickup_at_ms ?? null;
    if (pickup_at_ms !== null) checkPickup(pickup_at_ms, day, pickupBounds(day, config, now, utc_offset_ms));
    return { type: 'takeaway', kind: 'takeaway', group: null, pickup_at_ms, customer_name: to.takeaway.customer_name ?? null, phone: to.takeaway.phone ?? null };
  }

  if (to.parking !== undefined) {
    const table_key = `parking:${to.parking.car_number.toUpperCase().replace(/[ -]/g, '')}`;
    const bill_key = `${table_key}:${day.business_date}`;
    if (bill_key === source.bill_key) throw sameTarget();
    const group = groupOfKey(db, 'parking', bill_key);
    // a car whose bill of today is paid starts a new one, as with a new order
    return { type: 'parking', kind: 'parking', group: openRounds(group).length > 0 ? group : null, pickup_at_ms: null, table_key, bill_key, car_number: to.parking.car_number, car_type: to.parking.car_type, phone: to.parking.phone ?? null };
  }

  const delivery = requireDeliveryOn(config, deliveryReady());
  const d = to.delivery!;
  if (!('phone' in d)) {
    const group = existing(ctx, 'delivery', d.order_id, source, day.business_date);
    // it came back and its bag is checked: nothing is added to it, as with a new round (12 §3.3). The other states are R-16's.
    const key = db.prepare('SELECT state, bag FROM delivery_keys WHERE bill_key = ?').get(group.bill_key) as { state: string; bag: string | null } | undefined;
    if (key?.state === 'came_back' && key.bag !== 'waiting') throw new DomainError('DELIVERY_NOT_EDITABLE', { order_id: d.order_id, state: key.state });
    return { type: 'delivery', kind: 'delivery', group, pickup_at_ms: group.orders[0]!.pickup_at_ms, root: null };
  }
  const root = deliveryRootChecks(ctx, delivery, d);
  if (root.pickup_at_ms !== null) checkPickup(root.pickup_at_ms, day, pickupBounds(day, config, now, utc_offset_ms));
  return { type: 'delivery', kind: 'delivery', group: null, pickup_at_ms: root.pickup_at_ms, root };
}
