import { ID_KEY_PATTERN } from '@pos/domain';
import { z } from 'zod';
import { SupplierAck, SupplierPushPart } from '../suppliers/push.js';

// 07 v0.9.3 §6.2, §7.3: the push contract of POST /v1/sync/owner-days, shared by the hub push and the cloud route.
// Each doc is validated on its own (R7: a bad doc never blocks the queue), so the request takes `docs` as opaque entries;
// only the envelope itself refuses the whole body.

export const OWNER_PUSH_CONTENT_TYPE = 'application/vnd.pos.owner-days.v1+gzip';
export const OWNER_PUSH_BODY_LIMIT = 1_048_576; // §7.3: compressed
export const OWNER_PUSH_DECODED_LIMIT = 8_388_608; // §7.3: gunzip maxOutputLength
export const OWNER_PUSH_MAX_DOCS = 7;

const IdKey = z.string().regex(ID_KEY_PATTERN);
const Int = z.number().int();

export const OwnerPushRequest = z
  .object({
    hub_time: Int,
    utc_offset_ms: Int, // v0.9.7 Q07-19 (owner 12-14): the hub clock's UTC offset, so the cloud knows the branch zone before any day
    generation: Int.nonnegative(),
    hub_seq: Int.nonnegative(), // v0.9.4 Q07-47: the hub-stream head at push
    open_business_day_id: IdKey.nullable(),
    open_as_of: Int.nullable(),
    docs: z.array(z.unknown()).max(OWNER_PUSH_MAX_DOCS),
    // v0.9.12 O-2 (10 A22b, AD-1): hub-clock ms of the newest BackupCompleted per destination, by the pair's own time
    // (its file name); null = that destination never had one. Optional: an old hub sends no meta.
    meta: z
      .object({ last_backup_at: z.object({ local: Int.nullable(), usb: Int.nullable() }).strict() })
      .strict()
      .optional(),
    // ⚠️ 14 v0.3 P-32 (row O-1): the suppliers' new entries. Optional: an old hub sends none
    suppliers: SupplierPushPart.optional(),
  })
  .strict();
export type OwnerPushRequest = z.infer<typeof OwnerPushRequest>;

/** One doc's envelope fields; a failure here is that doc's DOC_INVALID, not the body's. `doc` is OwnerDaySchemaV1's. */
export const OwnerPushDoc = z
  .object({
    business_day_id: IdKey,
    schema_version: Int.positive(),
    doc_hash: z.string(),
    built_seq: Int.nonnegative(),
    as_of: Int,
    doc: z.unknown(),
  })
  .strict();
export type OwnerPushDoc = z.infer<typeof OwnerPushDoc>;

/** §9: a 07 result enum, not catalogue codes. */
export const OWNER_DOC_REJECT_CODES = ['DOC_BRANCH_MISMATCH', 'DOC_INVALID', 'DOC_SCHEMA_UNSUPPORTED'] as const;
export const OwnerDocRejectCode = z.enum(OWNER_DOC_REJECT_CODES);
export type OwnerDocRejectCode = z.infer<typeof OwnerDocRejectCode>;

/** §6.2: per-doc results in the order of `docs`. */
export const OwnerDocResult = z.union([
  z.object({ business_day_id: IdKey.nullable(), result: z.enum(['stored', 'unchanged', 'stale']) }).strict(),
  z.object({ business_day_id: IdKey.nullable(), result: z.literal('rejected'), code: OwnerDocRejectCode }).strict(),
]);
export type OwnerDocResult = z.infer<typeof OwnerDocResult>;

/** ⚠️ 14 v0.3 P-32: `supplier_ack` only in the answer to a push that had `suppliers`. `reset_required` returns `results: []`, stores nothing and leaves the sync row unchanged. */
export const OwnerPushResponse = z
  .object({ data: z.object({ status: z.enum(['ok', 'reset_required']), results: z.array(OwnerDocResult), supplier_ack: SupplierAck.optional() }).strict() })
  .strict();
export type OwnerPushResponse = z.infer<typeof OwnerPushResponse>;
