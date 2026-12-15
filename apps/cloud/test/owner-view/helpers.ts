import { gzipSync } from 'node:zlib';
import type { OwnerDay } from '@pos/domain';
import { OWNER_PUSH_CONTENT_TYPE } from '@pos/events';
import { ownerDayHash } from '@pos/domain/hash';
import { ownerDayFixture } from '../../../../packages/events/src/owner-view/owner-day.fixture';
import type { TestCloud } from '../helpers/test-cloud';

// 07 v0.9.2 §6.2: test helpers for POST /v1/sync/owner-days (gzip body) and its reset.

export const OWNER_DAYS_TYPE = OWNER_PUSH_CONTENT_TYPE;

export function ownerDoc(branchId: string, businessDayId: string, patch?: (doc: OwnerDay) => void): OwnerDay {
  const doc = ownerDayFixture();
  doc.meta.branch_id = branchId;
  doc.meta.business_day_id = businessDayId;
  patch?.(doc);
  return doc;
}

export interface PushDoc {
  business_day_id: string;
  schema_version: number;
  doc_hash: string;
  built_seq: number;
  as_of: number;
  doc: unknown;
}

export function pushDoc(doc: OwnerDay, built_seq = 100, as_of = 1_765_430_000_000): PushDoc {
  return { business_day_id: doc.meta.business_day_id, schema_version: doc.schema_version, doc_hash: ownerDayHash(doc), built_seq, as_of, doc };
}

export interface PushBody {
  hub_time: number;
  generation: number;
  hub_seq: number;
  utc_offset_ms: number;
  open_business_day_id: string | null;
  open_as_of: number | null;
  docs: unknown[];
}

export function body(generation: number, docs: unknown[], o?: Partial<PushBody>): PushBody {
  return { hub_time: 1_765_430_100_000, utc_offset_ms: 18_000_000, generation, hub_seq: 1_000, open_business_day_id: null, open_as_of: null, docs, ...o };
}

export function pushRaw(cloud: TestCloud, key: string, payload: Buffer | string, contentType: string | null = OWNER_DAYS_TYPE) {
  return cloud.app.inject({
    method: 'POST',
    url: '/v1/sync/owner-days',
    headers: { authorization: `Bearer ${key}`, ...(contentType !== null ? { 'content-type': contentType } : {}) },
    payload,
  });
}

export function push(cloud: TestCloud, key: string, value: unknown) {
  return pushRaw(cloud, key, gzipSync(JSON.stringify(value)));
}

export function reset(cloud: TestCloud, key: string) {
  return cloud.app.inject({ method: 'POST', url: '/v1/sync/owner-days/reset', headers: { authorization: `Bearer ${key}` } });
}
