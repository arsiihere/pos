import { z } from 'zod';

// ⚠️ 12 v1.3 §6.1 (P events), row F-1: shared parts of the delivery events. Time and staff come from the envelope.
export const DeliveryId = z.string().min(1).max(64);
export const BusinessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const Minor = z.number().int().min(0);
/** §5 `delivery_keys.came_back_reason` (D-3, D-4) */
export const CameBackReason = z.enum(['customer_not_found', 'refused', 'wrong_address', 'customer_cancelled', 'other']);
/** 12r v0.10 §5 `delivery_door_payments.state`, `.reason`, `.owed_to`, `.source` (§3.7a) */
export const DoorPaymentState = z.enum(['live', 'unmatched', 'settled', 'not_counted', 'closed']);
export const DoorPaymentReason = z.enum(['came_back', 'cancelled', 'other_trip', 'settled', 'paid', 'removed']);
export const DoorOwedTo = z.enum(['customer', 'rider']);
export const DoorPaymentSource = z.enum(['rider', 'cashier']);
/** 12r v0.10 DP-16: a part of the extra cash one settle took for an order */
export const ExtraPart = z.object({ settlement_id: DeliveryId, amount_minor: Minor.min(1) }).strict();
/** §5 `rider_settlements.short_reason_code` (S-6) */
export const ShortReasonCode = z.enum(['counted_wrong', 'change_given', 'lost', 'other']);
