import { ID_KEY_PATTERN } from '@pos/domain';
import { z } from 'zod';

// 07 v0.9.2 §6.2: the push envelope of POST /v1/sync/owner-days. Each doc is validated on its own (R7: a bad doc never
// blocks the queue), so the envelope takes `docs` as opaque entries; only the envelope itself refuses the whole body.

export const OWNER_DAYS_CONTENT_TYPE = 'application/vnd.pos.owner-days.v1+gzip';
export const OWNER_DAYS_BODY_LIMIT = 1_048_576; // §7.3: compressed
export const OWNER_DAYS_DECODED_LIMIT = 8_388_608; // §7.3: gunzip maxOutputLength
export const OWNER_DAYS_MAX_DOCS = 7;

const IdKey = z.string().regex(ID_KEY_PATTERN);
const Int = z.number().int();

export const OwnerDaysPushBody = z
  .object({
    hub_time: Int,
    generation: Int.nonnegative(),
    open_business_day_id: IdKey.nullable(),
    open_as_of: Int.nullable(),
    docs: z.array(z.unknown()).max(OWNER_DAYS_MAX_DOCS),
  })
  .strict();
export type OwnerDaysPushBody = z.infer<typeof OwnerDaysPushBody>;

/** One doc's envelope fields; a failure here is that doc's DOC_INVALID, not the body's. */
export const OwnerDaysPushDoc = z
  .object({
    business_day_id: IdKey,
    schema_version: Int.positive(),
    doc_hash: z.string(),
    built_seq: Int.nonnegative(),
    as_of: Int,
    doc: z.unknown(),
  })
  .strict();

export const OWNER_DOC_REJECT_CODES = ['DOC_BRANCH_MISMATCH', 'DOC_INVALID', 'DOC_SCHEMA_UNSUPPORTED'] as const;
export type OwnerDocRejectCode = (typeof OWNER_DOC_REJECT_CODES)[number];

/** §6.2 per-doc results, in the order of `docs`. Not catalogue codes (§9): a 07 result enum. */
export type OwnerDocResult =
  | { business_day_id: string | null; result: 'stored' | 'unchanged' | 'stale' }
  | { business_day_id: string | null; result: 'rejected'; code: OwnerDocRejectCode };

export interface OwnerDaysPushResponse {
  data: { status: 'ok' | 'reset_required'; results: OwnerDocResult[] };
}
