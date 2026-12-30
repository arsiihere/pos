import { COMP_CATEGORIES, PERMISSIONS } from "@pos/domain";
import { z } from "zod";
import { ScopeSchema } from "../directory.js";

// 01b §5.3, §6 (01a D5): the owner staff, roles, responsibilities and branch shapes, shared by the cloud
// routes and apps/client (browser-safe: zod and @pos/domain only).

const PermissionSchema = z.enum(PERMISSIONS);
// §3.2, B12: staff and role names 1–40 characters after trimming; branch names 1–60 (m9).
const StaffName = z.string().trim().min(1).max(40);
const RoleName = z.string().trim().min(1).max(40);
const BranchName = z.string().trim().min(1).max(60);
const Id = z.string().min(1);
// B23: a version is sha256 hex; the client sends back the one it read.
const Version = z.string().min(1);
const GrantType = z.enum(["allowed", "requires_approval"]);
const ReportsTo = z.array(z.object({ branch_id: Id, lead_staff_id: Id }));
const Floors = z.array(z.object({ branch_id: Id, floor_ids: z.array(Id) }));
// 01b v1.6 B-2, §3.2 rule 7 (AD-21, AD-23): one entry per branch (sets, C1); a branch sent twice → 400.
const Assignments = z
  .array(z.object({ branch_id: Id, zone_ids: z.array(Id), table_ids: z.array(Id) }))
  .refine((entries) => new Set(entries.map((entry) => entry.branch_id)).size === entries.length, {
    message: "one entry per branch",
  });

export const StaffWire = z.object({
  staff_id: z.string(),
  display_name: z.string(),
  role_ids: z.array(z.string()),
  branch_ids: z.array(z.string()),
  denied_permissions: z.array(PermissionSchema),
  has_pin: z.boolean(),
  pin_set_at: z.number().nullable(),
  is_active: z.boolean(),
  left_at: z.number().nullable(),
  reports_to: z.array(
    z.object({ branch_id: z.string(), lead_staff_id: z.string() }),
  ),
  floors: z.array(
    z.object({ branch_id: z.string(), floor_ids: z.array(z.string()) }),
  ),
  // 01b v1.6 B-2 (AD-21): the stored order-taker assignments, per branch with any (archived ones included).
  assignments: z.array(
    z.object({
      branch_id: z.string(),
      zone_ids: z.array(z.string()),
      table_ids: z.array(z.string()),
    }),
  ),
  version: z.string(),
});
export type StaffWire = z.infer<typeof StaffWire>;

export const GrantWire = z.object({
  permission: PermissionSchema,
  grant_type: GrantType,
  approver_role_ids: z.array(z.string()),
  scope: ScopeSchema,
});
export type GrantWire = z.infer<typeof GrantWire>;

export const RoleWire = z.object({
  role_id: z.string(),
  name: z.string(),
  is_default: z.boolean(),
  archived_at: z.number().nullable(),
  idle_minutes: z.number().int(),
  staff_count: z.number().int(),
  grants: z.array(GrantWire),
  version: z.string(),
});
export type RoleWire = z.infer<typeof RoleWire>;

export const ResponsibilityWire = z.object({
  responsibility: z.enum(["count_stock", "run_station"]), // 01b v1.5 B-4
  station_id: z.string(),
  staff_ids: z.array(z.string()),
  role_ids: z.array(z.string()),
});
export type ResponsibilityWire = z.infer<typeof ResponsibilityWire>;

// §6.8: a branch's responsibility set (active stations only) and its version.
export const ResponsibilitySetWire = z.object({
  responsibilities: z.array(ResponsibilityWire),
  version: z.string(),
});
export type ResponsibilitySetWire = z.infer<typeof ResponsibilitySetWire>;

// 01a v2.1 §5.2a A-12 (01b v1.5 B-6): ranges equal the CHECKs of cloud 0007; the names are engine_settings of
// BranchConfigSnapshotSchemaV4. 01a v2.3 §5.2a (02b A-1, 01b v1.7): three more times and the comp chips (CHECKs of
// 0009). 03b v1.0.2 §4.5 A-1 / B-2 (01b v1.8, owner ruling (a) 2026-11-11): served_estimate_ms is writable (was
// read-only, AD-20; null = Off), plus ready_window_ms and kds_offline_ms; ranges = the CHECKs of cloud 0012.
const WeightPct = z.number().int().min(10).max(1000);
const PromisePaddingMs = z.number().int().min(0).max(1_800_000);
export const BranchEngineSettings = z.object({
  weight_dine_in_pct: WeightPct,
  weight_takeaway_pct: WeightPct,
  weight_delivery_pct: WeightPct,
  weight_parking_pct: WeightPct,
  weight_follow_up_pct: WeightPct,
  promise_padding_dine_in_ms: PromisePaddingMs,
  promise_padding_takeaway_ms: PromisePaddingMs,
  promise_padding_delivery_ms: PromisePaddingMs,
  promise_padding_parking_ms: PromisePaddingMs,
  slip_threshold_ms: z.number().int().min(60_000).max(1_800_000),
  slip_escalate_ms: z.number().int().min(30_000).max(1_800_000),
  cascade_step_ms: z.number().int().min(15_000).max(300_000),
  min_gain_ms: z.number().int().min(0).max(600_000),
  table_lock_ttl_ms: z.number().int().min(60_000).max(3_600_000),
  returns_boost: z.boolean(),
  order_abandon_ms: z.number().int().min(3_600_000).max(86_400_000),
  queue_auto_send_max_ms: z.number().int().min(3_600_000).max(86_400_000),
  zone_undo_ms: z.number().int().min(0).max(1_800_000),
  slow_item_threshold_ms: z.number().int().min(60_000).max(7_200_000),
  // 1–10 labels of 1–30 characters, no two equal ignoring case (owner ruling AD-19); replaced as a whole.
  comp_reason_chips: z
    .array(z.string().min(1).max(30))
    .min(1)
    .max(10)
    .refine((chips) => new Set(chips.map((chip) => chip.toLowerCase())).size === chips.length, { message: "labels must be unique ignoring case" }),
  // 03b §4.5 A-1 / B-2: the 02b served estimate (null = Off), the Pass Ready window, the KDS offline threshold.
  served_estimate_ms: z.number().int().min(60_000).max(1_800_000).nullable(),
  ready_window_ms: z.number().int().min(15_000).max(300_000),
  kds_offline_ms: z.number().int().min(10_000).max(300_000),
  // 01a v2.7.3 §5.2a row PT-2 (STAB-5): the takeaway receipt prints a split line's per-part ready times (05 v1.0.33 §3.16)
  show_part_times_to_customers: z.boolean(),
  takeaway_slip_on_send: z.boolean(), // 01b v1.12 B-1, 01a v2.11 TS-2
  // 01a v2.7.5 §5.2a row MD-2, 01b v1.10.3 §6.10 (STAB-7; re-review F-1): the branch default max delay, 1–30 min in
  // ms, or null = "No limit" (the engine prioritises at 30 min late, 03a v1.2.10 §3.5.7 PR-1). Default 300 000.
  max_delay_default_ms: z.number().int().min(60_000).max(1_800_000).nullable(),
  // ⚠️ Changed by 08c (01b row B-1; 08 C9): one category per chip, index-aligned with comp_reason_chips (UI "Kind").
  // The settings PATCH takes three shapes (chips + kinds, chips alone, kinds alone; cloud staff-roles service); the
  // PATCH body is BranchEngineSettings.partial(), so the key is required only on the branch wire (B-1 as written).
  comp_reason_chip_kinds: z.array(z.enum(COMP_CATEGORIES)),
  // ⚠️ Changed by 08d v1.0 (01b row B-2; 08 Part D S16): the daily sheet's variance thresholds, ranges = the CHECKs of
  // 01a A-1's branch_engine_settings columns (as 01b v1.10.2 added max_delay_default_ms). Hub defaults 300 / 50 000
  // (the cloud column defaults); the engine never reads them. Integers on the wire (01a A-1).
  inventory_variance_pct_bp: z.number().int().min(1).max(10_000),
  inventory_variance_value_minor: z.number().int().min(0).max(100_000_000),
  // ⚠️ Changed by 03b v1.0.46 (01b row B-3; 01a A-4): the Pass's dish late factor (percent of the cooking time, the
  // 0030 CHECK 110–400), its buzz and its sound when something becomes late (KR3-18, KR3-20).
  dish_late_pct: z.number().int().min(110).max(400),
  pass_vibrate: z.boolean(),
  pass_sound: z.boolean(),
  // ⚠️ Changed by 08 v1.4.7 E4-1 (01b row B-4; 01a A-5): closing the day reminds that items are not counted, or not.
  inventory_count_at_close: z.enum(['off', 'warn']),
  // ⚠️ Changed by 08 v1.4.9 E6-6 (A-3): a delivery's rate this far from the set price asks the owner (bp, 0 = never).
  // Cloud only: it is not in the hub's snapshot.
  receipt_price_alert_bp: z.number().int().min(0).max(5_000),
  // 15 v0.3 O-10 (01a row C-1): an order above this (minor units) waits for approval; null = off, and then absent in the snapshot.
  order_approval_over_minor: z.number().int().min(1).max(1_000_000_000).nullable(),
  // 15 v0.3 O-18a (01a row C-1): Receive fills the ordered weight in; false = absent in the snapshot, the receiver writes it.
  receive_prefilled: z.boolean(),
});
export type BranchEngineSettings = z.infer<typeof BranchEngineSettings>;
// The columns the generic settings PATCH writes and the branch wire reads (08c B-1: comp_reason_chip_kinds included,
// written with the chips in one UPDATE, so the 0028 equal-length CHECK always sees a consistent pair).
export const BRANCH_ENGINE_SETTING_KEYS = Object.keys(BranchEngineSettings.shape) as (keyof BranchEngineSettings)[];

// 01a v2.11 BD-2: milliseconds after local midnight, aligned to a whole minute.
const BusinessDayEndLocalMs = z.number().int().min(0).max(86_340_000).multipleOf(60_000);

export const BranchWire = z.object({
  branch_id: z.string(),
  name: z.string(),
  status: z.enum(["pending_hub", "active"]),
  hub_last_seen_at: z.number().nullable(),
  hub_synced_at: z.number().nullable(),
  tax_enabled: z.boolean(),
  day_stale_after_hours: z.number().int(),
  day_min_gap_hours: z.number().int(),
  business_day_end_local_ms: BusinessDayEndLocalMs,
  ...BranchEngineSettings.shape,
  version: Version,
});
export type BranchWire = z.infer<typeof BranchWire>;

export interface TeamNode {
  staff_id: string;
  display_name: string;
  has_pin: boolean;
  role_ids: string[];
  members: TeamNode[];
}
export const TeamNode: z.ZodType<TeamNode> = z.lazy(() =>
  z.object({
    staff_id: z.string(),
    display_name: z.string(),
    has_pin: z.boolean(),
    role_ids: z.array(z.string()),
    members: z.array(TeamNode),
  }),
);

// §6, J-5: every directory write answers with the other entities whose version it changed.
export const ChangedVersions = z.object({
  staff: z.array(z.object({ staff_id: z.string(), version: z.string() })),
  roles: z.array(z.object({ role_id: z.string(), version: z.string() })),
  responsibilities: z.array(
    z.object({ branch_id: z.string(), version: z.string() }),
  ),
});
export type ChangedVersions = z.infer<typeof ChangedVersions>;

// §6.2
export const StaffCreateBody = z.object({
  display_name: StaffName,
  role_ids: z.array(Id).min(1),
  branch_ids: z.array(Id).min(1),
  denied_permissions: z.array(PermissionSchema).optional(),
  reports_to: ReportsTo.optional(),
  floors: Floors.optional(),
  assignments: Assignments.optional(),
});

// §6.4: expected_version is required; each list is sent whole, except `assignments`, whose sent entries each replace
// that branch (AD-23). A version-only body is a no-op (200, or 409 when stale).
export const StaffPatchBody = z.object({
  expected_version: Version,
  display_name: StaffName.optional(),
  role_ids: z.array(Id).min(1).optional(),
  branch_ids: z.array(Id).min(1).optional(),
  denied_permissions: z.array(PermissionSchema).optional(),
  reports_to: ReportsTo.optional(),
  floors: Floors.optional(),
  assignments: Assignments.optional(),
  is_active: z.boolean().optional(),
});

// §6.3, 00 M27: ASCII digits only (an Urdu keyboard's digits are refused), duplicates allowed.
export const PinBody = z.object({ pin: z.string().regex(/^[0-9]{4,6}$/) });

// §6.6: scope defaults to 'branch'.
const GrantBody = z.object({
  permission: PermissionSchema,
  grant_type: GrantType,
  approver_role_ids: z.array(Id),
  scope: ScopeSchema.default("branch"),
});
const IdleMinutes = z.number().int().min(1).max(240);

export const RoleCreateBody = z.object({
  name: RoleName,
  idle_minutes: IdleMinutes,
  grants: z.array(GrantBody),
});

// §6.7: grants replace the whole list. A version-only body is a no-op (200, or 409 when stale).
export const RolePatchBody = z.object({
  expected_version: Version,
  name: RoleName.optional(),
  idle_minutes: IdleMinutes.optional(),
  grants: z.array(GrantBody).optional(),
  archived: z.boolean().optional(),
});

// §6.8: the whole set of the branch.
export const ResponsibilitiesPutBody = z.object({
  expected_version: Version,
  responsibilities: z.array(ResponsibilityWire),
});

// §6.9
export const BranchRenameBody = z.object({ name: BranchName });

// §6.10, B16: ranges 1–48 and 0–12; stale > gap is checked on the merged row by the route. v1.5 B-6: the A-12
// fields, each optional; expected_version as B23. At least one field besides the version.
export const BranchSettingsPatchBody = z
  .object({
    expected_version: Version,
    tax_enabled: z.boolean().optional(),
    day_stale_after_hours: z.number().int().min(1).max(48).optional(),
    day_min_gap_hours: z.number().int().min(0).max(12).optional(),
    business_day_end_local_ms: BusinessDayEndLocalMs.optional(),
    ...BranchEngineSettings.partial().shape,
  })
  .refine((body) => Object.keys(body).length > 1, {
    message: "at least one field is required",
  });

// §6.11
export const ChangePasswordBody = z.object({
  current_password: z.string().min(1).max(200),
  new_password: z.string().min(10).max(200),
});

// D5: request types for the owner app (01b §8).
export type StaffCreateRequest = z.input<typeof StaffCreateBody>;
export type StaffPatchRequest = z.input<typeof StaffPatchBody>;
export type RoleCreateRequest = z.input<typeof RoleCreateBody>;
export type RolePatchRequest = z.input<typeof RolePatchBody>;
export type ResponsibilitiesPutRequest = z.input<typeof ResponsibilitiesPutBody>;
export type BranchRenameRequest = z.input<typeof BranchRenameBody>;
export type BranchSettingsPatchRequest = z.input<typeof BranchSettingsPatchBody>;
export type ChangePasswordRequest = z.input<typeof ChangePasswordBody>;
