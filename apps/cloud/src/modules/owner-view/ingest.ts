import { gunzipSync } from 'node:zlib';
import { DomainError } from '@pos/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import sjson from 'secure-json-parse';
import type pg from 'pg';
import { z } from 'zod';
import { OWNER_DAY_SCHEMA_VERSION, type OwnerDay } from '@pos/domain';
import { ownerDayHash } from '@pos/domain/hash';
import {
  OWNER_PUSH_BODY_LIMIT,
  OWNER_PUSH_CONTENT_TYPE,
  OWNER_PUSH_DECODED_LIMIT,
  OwnerDaySchemaV1,
  OwnerPushDoc,
  OwnerPushRequest,
  type OwnerDocRejectCode,
  type OwnerDocResult,
  type OwnerPushResponse,
} from '@pos/events';
import { TenantScopedRepository, type TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { CloudTestHooks } from '../../server.js';


// 07 v0.9.3 §6.2, §7.3 (Y-1): POST /v1/sync/owner-days (contract: OwnerPushRequest / OwnerPushResponse, @pos/events)
// in its own plugin scope. The key guard runs in onRequest (a bad key is 401 before the body is buffered), the only
// parser is the gzip one, and it is async (it never throws synchronously). Bad gzip / bad JSON / __proto__ → VALIDATION_FAILED { field: 'body' }; decoded > 8 MiB → 413.

/**
 * 07 v0.9.12 row O-2: the heartbeat's optional `meta.last_backup_at { local, usb }` (hub-clock ms of the newest
 * BackupCompleted per destination, by the pair's own time; null = that destination never had one). Optional, so an old
 * hub that sends no `meta` keeps working. Added here on the shared envelope because this lane leaves @pos/events as it
 * is; the hub's sending side (10 task 8) moves it into OwnerPushRequest.
 */
export const OwnerHeartbeatMeta = z
  .object({ last_backup_at: z.object({ local: z.number().int().nullable(), usb: z.number().int().nullable() }).strict() })
  .strict();
export type OwnerHeartbeatMeta = z.infer<typeof OwnerHeartbeatMeta>;
export const OwnerPushRequestO2 = OwnerPushRequest.extend({ meta: OwnerHeartbeatMeta.optional() });
export type OwnerPushRequestO2 = z.infer<typeof OwnerPushRequestO2>;

export function registerOwnerDaysIngest(app: FastifyInstance, deps: { pool: pg.Pool; clock: Clock; testHooks?: CloudTestHooks }): void {
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(OWNER_PUSH_CONTENT_TYPE, { parseAs: 'buffer', bodyLimit: OWNER_PUSH_BODY_LIMIT }, async (_request: FastifyRequest, raw: Buffer) =>
      decodeOwnerDays(raw),
    );
    scope.post(
      '/v1/sync/owner-days',
      { config: { tenantScope: 'branch-key', tenantGuardHook: 'onRequest' }, bodyLimit: OWNER_PUSH_BODY_LIMIT },
      async (request): Promise<OwnerPushResponse> => {
        deps.testHooks?.handlerStart?.('POST /v1/sync/owner-days');
        if (request.tenant === undefined) throw new DomainError('BRANCH_API_KEY_INVALID');
        const parsed = OwnerPushRequestO2.safeParse(request.body);
        if (!parsed.success) throw new DomainError('VALIDATION_FAILED', { field: 'body' });
        return { data: await ingestOwnerDays(deps.pool, deps.clock, request.tenant, parsed.data) };
      },
    );
  });
}

export function decodeOwnerDays(raw: Buffer): unknown {
  let text: Buffer;
  try {
    text = gunzipSync(raw, { maxOutputLength: OWNER_PUSH_DECODED_LIMIT });
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ERR_BUFFER_TOO_LARGE') {
      throw new DomainError('PAYLOAD_TOO_LARGE', { limit_bytes: OWNER_PUSH_DECODED_LIMIT });
    }
    throw new DomainError('VALIDATION_FAILED', { field: 'body' });
  }
  try {
    return sjson.parse(text, null, { protoAction: 'error', constructorAction: 'error' }) as unknown;
  } catch {
    throw new DomainError('VALIDATION_FAILED', { field: 'body' });
  }
}

interface AcceptedRow {
  business_day_id: string;
  business_date: string;
  open_seq: number;
  schema_version: number;
  doc: OwnerDay;
  doc_hash: string;
  built_seq: number;
  as_of: number;
}
interface Accepted {
  index: number;
  row: AcceptedRow;
}

/** §6.2: each doc on its own. A doc that fails gets its rejected result; the others still store (R7). */
export function checkOwnerDoc(entry: unknown, branchId: string): { ok: true; doc: AcceptedRow } | { ok: false; result: OwnerDocResult } {
  const wrapper = OwnerPushDoc.safeParse(entry);
  const id = wrapper.success ? wrapper.data.business_day_id : null;
  const reject = (code: OwnerDocRejectCode) =>
    ({ ok: false, result: { business_day_id: id, result: 'rejected', code } }) as const;
  if (!wrapper.success) return reject('DOC_INVALID');
  if (wrapper.data.schema_version > OWNER_DAY_SCHEMA_VERSION) return reject('DOC_SCHEMA_UNSUPPORTED');
  const parsed = OwnerDaySchemaV1.safeParse(wrapper.data.doc);
  if (!parsed.success) return reject('DOC_INVALID');
  const doc = parsed.data as OwnerDay;
  if (doc.meta.branch_id !== branchId) return reject('DOC_BRANCH_MISMATCH');
  if (doc.meta.business_day_id !== wrapper.data.business_day_id || doc.schema_version !== wrapper.data.schema_version) {
    return reject('DOC_INVALID');
  }
  return {
    ok: true,
    doc: {
      business_day_id: doc.meta.business_day_id,
      business_date: doc.meta.business_date,
      open_seq: doc.meta.open_seq,
      schema_version: doc.schema_version,
      doc,
      doc_hash: ownerDayHash(doc), // §6.2: the cloud computes its own hash for the store rule
      built_seq: wrapper.data.built_seq,
      as_of: wrapper.data.as_of,
    },
  };
}

// §6.2 processing, one transaction, 3 statements (lock/create, upsert, sync update); a reset_required answer is 1, the
// v0.9.4 restore check (2a) 2 (lock, needs_reset).
export async function ingestOwnerDays(
  pool: pg.Pool,
  clock: Clock,
  tenant: TenantContext,
  push: OwnerPushRequestO2,
): Promise<OwnerPushResponse['data']> {
  const branchId = tenant.branchIds[0]!;
  const results: Array<OwnerDocResult | undefined> = [];
  const accepted: Accepted[] = [];
  const seen = new Set<string>();
  push.docs.forEach((entry, index) => {
    const checked = checkOwnerDoc(entry, branchId);
    if (!checked.ok) {
      results[index] = checked.result;
    } else if (seen.has(checked.doc.business_day_id)) {
      // one row can't be upserted twice in one statement: the first entry wins, a repeat is invalid
      results[index] = { business_day_id: checked.doc.business_day_id, result: 'rejected', code: 'DOC_INVALID' };
    } else {
      seen.add(checked.doc.business_day_id);
      accepted.push({ index, row: checked.doc });
    }
  });
  const now = clock.branchNow();
  return inTransaction(pool, async (client) => {
    const repo = new TenantScopedRepository(tenant, client);
    // 1. lock or create the branch's sync row (ON CONFLICT DO UPDATE takes the row lock: ingests of one branch serialise)
    const [locked] = await repo.query<{ generation: number; max_hub_seq: string | null; needs_reset: boolean }>(
      `INSERT INTO branch_owner_sync (tenant_id, branch_id) SELECT $1, $3 WHERE $3 = ANY($2)
       ON CONFLICT (tenant_id, branch_id) DO UPDATE SET stale_hub_seen_at =
         CASE WHEN $4 < branch_owner_sync.generation THEN $5 ELSE branch_owner_sync.stale_hub_seen_at END
       RETURNING generation, max_hub_seq, needs_reset`,
      [branchId, push.generation, now],
    );
    if (locked === undefined) throw new DomainError('BRANCH_API_KEY_INVALID');
    // 2. a hub behind the cloud's generation must reset first; nothing is stored but stale_hub_seen_at (v0.9.6 Q-2,
    //    set by statement 1 under the lock: E15′ "hub_replaced" when the current generation has gone quiet)
    if (push.generation < locked.generation) return { status: 'reset_required', results: [] };
    // 2a. v0.9.4 Q07-47: a hub stream never goes backwards, so a lower head in the same generation is a restored (or
    //     swapped-back) hub. needs_reset is sticky until a Reset gives a new generation; nothing else is stored.
    if (push.generation === locked.generation && (locked.needs_reset || (locked.max_hub_seq !== null && push.hub_seq < Number(locked.max_hub_seq)))) {
      await repo.query(`UPDATE branch_owner_sync SET needs_reset = true WHERE tenant_id = $1 AND branch_id = ANY($2) AND branch_id = $3`, [branchId]);
      return { status: 'reset_required', results: [] };
    }
    // 3. one upsert with the store rule; `prior` reads the rows as they were before it (same snapshot)
    const rows = await repo.query<{ business_day_id: string; stored: boolean; prior_hash: string | null }>(
      `WITH input AS (
         SELECT * FROM jsonb_to_recordset($4::jsonb) AS x(
           business_day_id TEXT, business_date TEXT, open_seq BIGINT, schema_version INT, doc JSONB, doc_hash TEXT,
           built_seq BIGINT, as_of BIGINT)
       ), prior AS (
         SELECT o.business_day_id, o.doc_hash FROM owner_days o JOIN input i USING (business_day_id)
          WHERE o.tenant_id = $1 AND o.branch_id = ANY($2) AND o.branch_id = $3
       ), up AS (
         INSERT INTO owner_days (tenant_id, branch_id, business_day_id, business_date, open_seq, generation, schema_version,
                                 doc, doc_hash, built_seq, as_of, received_at)
         SELECT $1, $3, i.business_day_id, i.business_date, i.open_seq, $5, i.schema_version, i.doc, i.doc_hash, i.built_seq,
                i.as_of, $6
           FROM input i WHERE $3 = ANY($2)
         ON CONFLICT (tenant_id, branch_id, business_day_id) DO UPDATE SET
           business_date = excluded.business_date, open_seq = excluded.open_seq, generation = excluded.generation,
           schema_version = excluded.schema_version, doc = excluded.doc, doc_hash = excluded.doc_hash,
           built_seq = excluded.built_seq, as_of = excluded.as_of, received_at = excluded.received_at
         WHERE excluded.generation > owner_days.generation
            OR (excluded.generation = owner_days.generation AND excluded.built_seq > owner_days.built_seq)
            OR (excluded.generation = owner_days.generation AND excluded.built_seq = owner_days.built_seq
                AND excluded.doc_hash <> owner_days.doc_hash)
         RETURNING business_day_id
       )
       SELECT i.business_day_id, (u.business_day_id IS NOT NULL) AS stored, p.doc_hash AS prior_hash
         FROM input i LEFT JOIN up u USING (business_day_id) LEFT JOIN prior p USING (business_day_id)`,
      [branchId, JSON.stringify(accepted.map((a) => a.row)), push.generation, now],
    );
    const byId = new Map(rows.map((r) => [r.business_day_id, r]));
    for (const { index, row } of accepted) {
      const r = byId.get(row.business_day_id)!;
      const result = r.stored ? 'stored' : r.prior_hash === row.doc_hash ? 'unchanged' : 'stale';
      results[index] = { business_day_id: row.business_day_id, result };
    }
    // v0.9.7 Q07-66: this push stored or confirmed the open doc → the cloud holds the hub's data as of hub_time; else
    //    the hub's sent value (the held version's time) stands
    const openHeld = results.some((r) => r !== undefined && r.business_day_id === push.open_business_day_id && (r.result === 'stored' || r.result === 'unchanged'));
    const openAsOf = openHeld ? push.hub_time : push.open_as_of;
    // 4. freshness for heartbeats too; GREATEST so a restored cloud never hands out a generation twice (C-12); max_hub_seq
    //    starts again (and needs_reset clears) when the generation rose. v0.9.12 O-2: the latest meta.last_backup_at; a
    //    push without it (an old hub) keeps the stored value
    await repo.query(
      `UPDATE branch_owner_sync SET last_push_at = $4, last_hub_time = $5, open_business_day_id = $6, open_as_of = $7, utc_offset_ms = $10,
              last_backup_at = COALESCE($11::jsonb, last_backup_at),
              generation = GREATEST(generation, $8),
              max_hub_seq = CASE WHEN $8 > generation THEN $9 ELSE GREATEST(max_hub_seq, $9) END,
              needs_reset = CASE WHEN $8 > generation THEN false ELSE needs_reset END
        WHERE tenant_id = $1 AND branch_id = ANY($2) AND branch_id = $3`,
      [
        branchId, now, push.hub_time, push.open_business_day_id, openAsOf, push.generation, push.hub_seq, push.utc_offset_ms,
        push.meta === undefined ? null : JSON.stringify(push.meta.last_backup_at),
      ],
    );
    return { status: 'ok', results: results as OwnerDocResult[] };
  });
}
