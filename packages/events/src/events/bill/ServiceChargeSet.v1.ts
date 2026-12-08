import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { NonNegativeMinor, RateBp } from './parts.js';

// ⚠️ 05 v1.0.41 DB-6 (owner 2026-11-29 DESK-BUILD, R4 / R2-2): the cashier's one-tap service charge on a dine-in bill
// (`SetServiceCharge`, never a request). `rate_bp` = `service_charge_bp.dine_in` at the tap; `amount_minor` = the open
// part's service charge the tap put on or took off, at the bill's current class (for the trail only). The billing fold
// sets `bills.sc_bp` / `sc_removed` as ChargeApplied (on) / ChargeRemoved (off) do.
export const ServiceChargeSetPayload = z
  .object({
    bill_id: z.string(),
    on: z.boolean(),
    rate_bp: RateBp,
    amount_minor: NonNegativeMinor,
    by_staff_id: z.string(),
    device_id: z.string(),
  })
  .strict();
export type ServiceChargeSetPayload = z.infer<typeof ServiceChargeSetPayload>;

export const ServiceChargeSet = defineEvent({ eventType: 'ServiceChargeSet', version: 1, payload: ServiceChargeSetPayload });
