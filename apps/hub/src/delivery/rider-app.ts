import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import { branchConfig } from '../sync/branch-config-holder.js';

// ⚠️ 12r v0.12 §3.1a (12-Q71): the rider app's own switch. Off, delivery is 12 v1.7's.

/** SW-1: `delivery.rider_app_enabled` of the branch snapshot; absent, or no config yet = off. */
export const riderAppOn = (): boolean => branchConfig()?.delivery?.rider_app_enabled === true;

/** SW-2 */
export function requireRiderApp(): void {
  if (!riderAppOn()) throw new DomainError('RIDER_APP_OFF');
}

/**
 * SW-2, SW-4 (QA R-89): this trip left while the rider app was off: the settings the hub had applied last before its
 * TripDispatched (`config_applied`, 0040, as billing/pricing.ts) have the switch off or do not know it. In event order, so a
 * rebuild says the same. No history, or a snapshot that is not here any more: not known, so false (a tap is never lost for it).
 * `trip` is a SQL expression. Asked only while the switch is off: on, every trip is on the phone.
 */
export const LEFT_WHILE_OFF = (trip: string): string => `EXISTS (
  SELECT 1 FROM config_snapshots lo WHERE lo.snapshot_hash = (
      SELECT ca.snapshot_hash FROM config_applied ca
       WHERE ca.seq < (SELECT MIN(te.seq) FROM events te WHERE te.stream_type = 'delivery' AND te.stream_id = ${trip})
       ORDER BY ca.seq DESC LIMIT 1)
    AND COALESCE(json_extract(lo.body, '$.delivery.rider_app_enabled'), 0) = 0)`;

const TRIP_LEFT_WHILE_OFF = `SELECT ${LEFT_WHILE_OFF('?')}`;
const HAS_ORDER_FROM_ON = `SELECT EXISTS (SELECT 1 FROM delivery_keys k WHERE k.rider_staff_id = ?
  AND (k.state IN ('out', 'delivered') OR (k.state = 'came_back' AND k.bag = 'waiting')) AND NOT ${LEFT_WHILE_OFF('k.trip_id')})`;

/** SW-2: a tap for a trip that is on no phone. 0 statements while the switch is on, else 1. */
export function requireOnPhone(db: Database.Database, trip_id: string): void {
  if (!riderAppOn() && db.prepare(TRIP_LEFT_WHILE_OFF).pluck().get(trip_id) === 1) throw new DomainError('RIDER_APP_OFF');
}

/** SW-2, SW-4: off, only a rider signs in who still has an order that left while it was on. 0 statements while it is on, else 1. */
export function requireRiderMaySignIn(db: Database.Database, staff_id: string): void {
  if (!riderAppOn() && db.prepare(HAS_ORDER_FROM_ON).pluck().get(staff_id) !== 1) throw new DomainError('RIDER_APP_OFF');
}
