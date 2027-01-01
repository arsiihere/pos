// 12r v0.10 §3.7 DP-3 – DP-9, §3.7a, §6.2 #16 `RecordDoorPayment`: the rider recorded a payment to the wallet or the card at the
// door. Money that was paid is always recorded (DP-7): refused only for an unknown order, a trip this rider did not ride with
// that order, a cash mode, or a mode id the branch does not have; a mode switched off since is taken. `checked-in-handler`:
// a rider device and `deliver-orders` (allowed). One payment per order per trip (DP-6): the same again, or a tap after the
// counter typed it by hand (DP-9) → `{ changed: false }` with the id of the row that stands; another mode or amount → 409
// DELIVERY_STATE_CHANGED. The number goes to `door_payment_proofs` only (kept when the row has none yet); it is held to the
// mode's pattern at the settle, not here. Statements 2: one read, the number and "a picture follows" 0–1.
import { DomainError, ULID_RE } from '@pos/domain';
import { DoorPaymentRecorded, DoorPaymentRecordedPayload, draftOf, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hubBilling } from '../../billing/defaults.js';
import { referenceKey } from '../../billing/number-counts.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { requireOnPhone } from '../rider-app.js';

export const RecordDoorPaymentPayload = z
  .object({
    door_payment_id: z.string().regex(ULID_RE),
    order_id: z.string().min(1).max(64),
    trip_id: z.string().min(1).max(64),
    mode_id: z.string().min(1).max(64),
    /** the price the phone showed */
    shown_minor: z.number().int().min(1),
    reference: z.string().trim().min(1).max(40).optional(),
    /** ⚠️ v0.12 second round (PH-2, QA R-58): a picture follows; absent = an app that does not say */
    with_photo: z.boolean().optional(),
  })
  .strict();

// 1: the key; the asked trip with this order in it; the row of this order and trip (his own, else the first: a second payment
// the customer made has a row of its own, §6.4 #17); what the id already names; how the
// order was booked at its last rider settle
const READ = `
SELECT k.state, k.trip_id,
  (SELECT CASE WHEN COUNT(*) > 0 AND SUM(d.billed) = COUNT(*) THEN 1 ELSE 0 END FROM delivery_orders d WHERE d.bill_key = k.bill_key AND d.cancelled = 0) AS paid,
  t.rider_staff_id AS trip_rider, t.dispatched_at AS trip_dispatched_at,
  r.door_payment_id AS row_id, r.mode_id AS row_mode, r.shown_minor AS row_shown, r.source AS row_source, r.state AS row_state, r.reason AS row_reason,
  EXISTS (SELECT 1 FROM delivery_door_payments x WHERE x.door_payment_id = @id AND (x.root_order_id <> @order_id OR x.trip_id <> @trip_id)) AS id_taken,
  (SELECT s.booked FROM delivery_settled_orders s WHERE s.root_order_id = k.root_order_id ORDER BY s.rowid DESC LIMIT 1) AS booked
  FROM delivery_keys k
  LEFT JOIN delivery_trip_orders o ON o.root_order_id = k.root_order_id AND o.trip_id = @trip_id
  LEFT JOIN delivery_trips t ON t.trip_id = o.trip_id
  LEFT JOIN delivery_door_payments r ON r.door_payment_id = (SELECT y.door_payment_id FROM delivery_door_payments y WHERE y.bill_key = k.bill_key AND y.trip_id = @trip_id ORDER BY y.source = 'rider' DESC, y.recorded_at, y.door_payment_id LIMIT 1)
 WHERE k.root_order_id = @order_id`;

interface Row {
  state: string;
  trip_id: string | null;
  paid: 0 | 1;
  trip_rider: string | null;
  trip_dispatched_at: number | null;
  row_id: string | null;
  row_mode: string | null;
  row_shown: number | null;
  row_source: 'rider' | 'cashier' | null;
  row_state: string | null;
  row_reason: string | null;
  id_taken: 0 | 1;
  booked: 'cash' | 'door' | 'none' | null;
}

/** §3.7a rows 4, 5, 7, 8: where a tap lands that arrives now. An order settled before this module has no `booked`: row 4. */
function landing(k: Row, trip_id: string): Pick<DoorPaymentRecordedPayload, 'state' | 'reason' | 'owed_to'> {
  if (k.state === 'cancelled') return { state: 'unmatched', reason: 'cancelled', owed_to: 'customer' };
  if (k.state === 'came_back') return { state: 'unmatched', reason: 'came_back', owed_to: 'customer' };
  // booked as a rider's cash: rows 6 and 8 say whose it is when the money is found (#17)
  if (k.state === 'settled' && k.booked === 'cash') return { state: 'unmatched', reason: 'settled' };
  if (k.state === 'settled' || k.paid === 1) return { state: 'unmatched', reason: 'paid', owed_to: 'customer' };
  if (k.trip_id !== trip_id) return { state: 'unmatched', reason: 'other_trip' };
  return { state: 'live' };
}

// the first number stands; a picture is awaited until it is here (door-photos.ts)
const KEEP_PROOF = `INSERT INTO door_payment_proofs (door_payment_id, reference, reference_key, photo_due) VALUES (?, ?, ?, ?)
  ON CONFLICT (door_payment_id) DO UPDATE SET
    reference_key = CASE WHEN reference IS NULL THEN excluded.reference_key ELSE reference_key END,
    reference = COALESCE(reference, excluded.reference),
    photo_due = CASE WHEN photo_at IS NULL THEN COALESCE(excluded.photo_due, photo_due) END`;

type Result = { changed: boolean; door_payment_id: string; state: string; reason?: string };

export const RecordDoorPayment = defineCommand({
  commandType: 'RecordDoorPayment',
  payloadSchema: RecordDoorPaymentPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  hashOmit: ['reference'],
  queueable: true, // RC-2, H-1: the tap keeps its own time
  queuedFloor: 'handler',
  handle(ctx, p): { events: EventDraft[]; result: Result } {
    const staff = requireRiderPhone(ctx);
    const db = ctx.tx.db;
    const k = db.prepare(READ).get({ id: p.door_payment_id, order_id: p.order_id, trip_id: p.trip_id }) as Row | undefined; // 1
    if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id: p.order_id });
    if (k.trip_rider !== staff) throw new DomainError('PERMISSION_DENIED', { permission: 'deliver-orders', reason: 'not_your_trip' });
    requireOnPhone(db, p.trip_id); // ⚠️ 12r v0.12 SW-2 (QA R-89)
    if (k.id_taken === 1) throw new DomainError('DELIVERY_ID_ALREADY_EXISTS', { field: 'door_payment_id', id: p.door_payment_id });
    const keepProof = (id: string) => {
      if (p.reference === undefined && p.with_photo !== true) return;
      db.prepare(KEEP_PROOF).run(id, p.reference ?? null, p.reference === undefined ? null : referenceKey(p.reference), p.with_photo === true ? 1 : null); // 0–1
    };
    if (k.row_id !== null) {
      // DP-6, DP-9
      if (k.row_source !== 'cashier' && (k.row_mode !== p.mode_id || k.row_shown !== p.shown_minor)) throw new DomainError('DELIVERY_STATE_CHANGED', { state: k.state });
      keepProof(k.row_id);
      return { events: [], result: { changed: false, door_payment_id: k.row_id, state: k.row_state!, ...(k.row_reason === null ? {} : { reason: k.row_reason }) } };
    }
    const config = branchConfig();
    const mode = config === null ? undefined : hubBilling(config).settings.payment_modes.find((m) => m.mode_id === p.mode_id); // active or not (DP-7)
    if (mode === undefined || mode.payment_class === 'cash') throw new DomainError('PAYMENT_MODE_INVALID', { mode_id: p.mode_id });

    const lands = landing(k, p.trip_id);
    keepProof(p.door_payment_id);
    const now = ctx.clock.branchNow();
    const payload = DoorPaymentRecordedPayload.parse({
      door_payment_id: p.door_payment_id,
      order_id: p.order_id,
      trip_id: p.trip_id,
      rider_staff_id: staff,
      mode_id: p.mode_id,
      shown_minor: p.shown_minor,
      ...lands,
      source: 'rider',
      has_reference: p.reference !== undefined,
      ...(p.with_photo === undefined ? {} : { with_photo: p.with_photo }),
      recorded_at: Math.max(ctx.queuedAt ?? now, k.trip_dispatched_at ?? now), // RC-2
    });
    const event = draftOf(DoorPaymentRecorded, { stream_type: 'delivery', stream_id: p.order_id, payload, occurred_at: now, actor_id: staff, device_id: ctx.actor.deviceId });
    return { events: [event], result: { changed: true, door_payment_id: p.door_payment_id, state: lands.state, ...(lands.reason === undefined ? {} : { reason: lands.reason }) } };
  },
});

/** Rider devices only, `deliver-orders` allowed. 0 statements. */
function requireRiderPhone(ctx: CommandCtx): string {
  const staff = ctx.actor.staffId;
  const r = staff === null ? null : ctx.directory.resolve(staff, 'deliver-orders');
  if (staff === null || r?.grant !== 'allowed' || ctx.actor.deviceType !== 'rider') throw new DomainError('PERMISSION_DENIED', { permission: 'deliver-orders', grant: r?.grant ?? 'not_granted' });
  return staff;
}

export function registerRecordDoorPayment(app: FastifyInstance): void {
  commandRegistry(app).register(RecordDoorPayment);
}
