import { z } from 'zod';

// ⚠️ 12 v1.3 row A-1 (01a v2.21), §11 task 2a: the owner routes' bodies and answers, and the snapshot key `delivery`.
// Money in minor units (the owner app converts major × 10^exponent). Shared by the cloud, the hub and the owner app.

const Minor = z.number().int().min(0).max(1_000_000_000);
const Id = z.string().min(1).max(64);
const Name = z.string().trim().min(1).max(60);

export const DeliverySettingsBody = z
  .object({
    enabled: z.boolean(),
    default_charge_minor: Minor,
    float_max_minor: Minor,
    // ⚠️ 12 v1.5 DR-14 (01a v2.22): "longer than usual" past this kitchen time (default 25 min) and the delivery rush
    // threshold in open keys (default 10). Absent in a body = keep the stored value (or the default); always sent out.
    slow_kitchen_ms: z.number().int().min(0).max(7_200_000).optional(),
    rush_open_orders: z.number().int().min(1).max(300).optional(),
    // ⚠️ 12r v0.12 §3.1a SW-1 (12-Q71): the rider app itself. Absent in a body = keep; in the snapshot only while it is on, and
    // card at the door, positions, online and the point only with it.
    rider_app_enabled: z.boolean().optional(),
    // ⚠️ 12r v0.10 DP-1 (01a v2.28 S-1): card at the door. Absent in a body = keep; in the snapshot only while it is on.
    door_card_enabled: z.boolean().optional(),
    // ⚠️ 12r v0.10 GT-8, RL-8, MP-3 (01a v2.29 S-1): where the riders are, riders online, the restaurant's own point (both
    // numbers or none; null clears it). Absent in a body = keep; in the snapshot only when on, or set.
    rider_tracking_enabled: z.boolean().optional(),
    rider_online_enabled: z.boolean().optional(),
    branch_lat: z.number().min(-90).max(90).nullable().optional(),
    branch_lng: z.number().min(-180).max(180).nullable().optional(),
  })
  .strict();
export type DeliverySettingsBody = z.infer<typeof DeliverySettingsBody>;
export const DeliverySettingsWire = DeliverySettingsBody.extend({ branch_id: Id, saved: z.boolean() });
export type DeliverySettingsWire = z.infer<typeof DeliverySettingsWire>;
export const DeliverySettingsResponse = z.object({ data: z.object({ settings: DeliverySettingsWire }) });

export const DeliveryAreaBody = z
  .object({
    area_id: Id.optional(), // absent = a new area (the cloud mints its id)
    name: Name,
    travel_ms: z.number().int().min(0).max(7_200_000),
    min_order_minor: Minor.nullable(),
    is_active: z.boolean(),
    // ⚠️ 12 v1.5 DR-4 (01a v2.22): other names the area is called by (≤ 5, 1 – 40 chars, unique per area, any case)
    aliases: z
      .array(z.string().trim().min(1).max(40))
      .max(5)
      .refine((xs) => new Set(xs.map((x) => x.toLowerCase())).size === xs.length, { message: 'an alias repeated' })
      .optional(),
  })
  .strict();
export const DeliveryAreasBody = z.object({ areas: z.array(DeliveryAreaBody).max(100) }).strict();
export type DeliveryAreasBody = z.infer<typeof DeliveryAreasBody>;
export const DeliveryAreaWire = DeliveryAreaBody.extend({ area_id: Id, sort: z.number().int() });
export type DeliveryAreaWire = z.infer<typeof DeliveryAreaWire>;
export const DeliveryAreasResponse = z.object({ data: z.object({ branch_id: Id, areas: z.array(DeliveryAreaWire) }) });

/** CR-1: `min` inclusive, `max` exclusive; both set → min < max (400 at the path). */
export const DeliveryChargeRuleBody = z
  .object({
    area_id: Id.nullable(),
    min_amount_minor: Minor.nullable(),
    max_amount_minor: Minor.min(1).nullable(),
    charge_minor: Minor,
  })
  .strict()
  .refine((r) => r.min_amount_minor === null || r.max_amount_minor === null || r.min_amount_minor < r.max_amount_minor, {
    path: ['max_amount_minor'],
    message: 'max_amount_minor must be above min_amount_minor',
  });
export const DeliveryChargeRulesBody = z.object({ rules: z.array(DeliveryChargeRuleBody).max(50) }).strict();
export type DeliveryChargeRulesBody = z.infer<typeof DeliveryChargeRulesBody>;
export const DeliveryChargeRuleWire = z.object({
  rule_id: Id,
  area_id: Id.nullable(),
  min_amount_minor: Minor.nullable(),
  max_amount_minor: Minor.nullable(),
  charge_minor: Minor,
});
export type DeliveryChargeRuleWire = z.infer<typeof DeliveryChargeRuleWire>;
export const DeliveryChargeRulesResponse = z.object({ data: z.object({ branch_id: Id, rules: z.array(DeliveryChargeRuleWire) }) });

export const DeliveryChargeItemBody = z.object({ name: Name, tax_class_id: Id }).strict();
export type DeliveryChargeItemBody = z.infer<typeof DeliveryChargeItemBody>;
export const DeliveryChargeItemWire = z.object({ item_id: Id, name: z.string(), tax_class_id: Id, category_id: Id });
export type DeliveryChargeItemWire = z.infer<typeof DeliveryChargeItemWire>;
export const DeliveryChargeItemResponse = z.object({ data: z.object({ charge_item: DeliveryChargeItemWire.nullable() }) });

/** ⚠️ 12 v1.5 DR-14: the defaults of the two settings. */
export const DELIVERY_SLOW_KITCHEN_MS_DEFAULT = 25 * 60_000;
export const DELIVERY_RUSH_OPEN_ORDERS_DEFAULT = 10;

/** The snapshot key: absent = delivery off on this branch (no settings row and no charge item). */
export const SnapshotDeliverySchema = DeliverySettingsBody.extend({
  areas: z.array(DeliveryAreaWire),
  charge_rules: z.array(DeliveryChargeRuleWire),
  charge_item: DeliveryChargeItemWire.nullable(),
}).passthrough();
export type SnapshotDelivery = z.infer<typeof SnapshotDeliverySchema>;
