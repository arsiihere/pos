import { describe, expect, it } from 'vitest';
import { ownerDayFixture } from './owner-day.fixture.js';
import { OWNER_PUSH_MAX_DOCS, OwnerPushDoc, OwnerPushRequest, OwnerPushResponse } from './push.js';

// 07 v0.9.3 §6.2: the push contract shared by the hub push and the cloud route (POST /v1/sync/owner-days).
const doc = ownerDayFixture();
const entry = { business_day_id: doc.meta.business_day_id, schema_version: 1, doc_hash: 'h', built_seq: 100, as_of: 1, doc };
const request = { hub_time: 1, utc_offset_ms: 18_000_000, generation: 1, hub_seq: 40, open_business_day_id: null, open_as_of: null, docs: [entry] };

describe('[07 v0.9.3 §6.2] OwnerPushRequest / OwnerPushResponse', () => {
  it('a request with ≤ 7 docs passes; docs stay opaque to the envelope (each is checked on its own, R7)', () => {
    expect(OwnerPushRequest.safeParse(request).success).toBe(true);
    expect(OwnerPushRequest.safeParse({ ...request, docs: [{ junk: true }] }).success).toBe(true);
    expect(OwnerPushRequest.safeParse({ ...request, docs: Array.from({ length: OWNER_PUSH_MAX_DOCS + 1 }, () => entry) }).success).toBe(false);
    expect(OwnerPushRequest.safeParse({ ...request, extra: 1 }).success).toBe(false);
    expect(OwnerPushRequest.safeParse({ ...request, generation: -1 }).success).toBe(false);
    expect(OwnerPushRequest.safeParse({ ...request, hub_seq: undefined }).success).toBe(false); // v0.9.4 Q07-47: required
    expect(OwnerPushRequest.safeParse({ ...request, hub_seq: -1 }).success).toBe(false);
    expect(OwnerPushRequest.safeParse({ ...request, utc_offset_ms: undefined }).success).toBe(false); // v0.9.7 Q07-19 (owner 12-14): required
    expect(OwnerPushRequest.safeParse({ ...request, utc_offset_ms: -12_600_000 }).success).toBe(true); // −03:30
  });

  it('[07 v0.9.12 O-2, 10 A22b, AD-1] optional meta.last_backup_at { local, usb }: epoch ms or null each; strict', () => {
    const meta = { last_backup_at: { local: 1_766_000_000_000, usb: null } };
    expect(OwnerPushRequest.parse({ ...request, meta }).meta).toEqual(meta);
    expect(OwnerPushRequest.safeParse({ ...request, meta: { last_backup_at: { local: null, usb: null } } }).success).toBe(true);
    expect(OwnerPushRequest.safeParse(request).success).toBe(true); // an old hub sends no meta
    expect(OwnerPushRequest.safeParse({ ...request, meta: { last_backup_at: { local: 1 } } }).success).toBe(false);
    expect(OwnerPushRequest.safeParse({ ...request, meta: { last_backup_at: { local: 1.5, usb: null } } }).success).toBe(false);
    expect(OwnerPushRequest.safeParse({ ...request, meta: { last_backup_at: { local: 1, usb: 2, cloud: 3 } } }).success).toBe(false);
    expect(OwnerPushRequest.safeParse({ ...request, meta: { ...meta, extra: 1 } }).success).toBe(false);
  });

  it('a doc entry needs its envelope fields; the doc itself is not parsed here', () => {
    expect(OwnerPushDoc.safeParse(entry).success).toBe(true);
    expect(OwnerPushDoc.safeParse({ doc }).success).toBe(false);
    expect(OwnerPushDoc.safeParse({ ...entry, business_day_id: 'not an id' }).success).toBe(false);
  });

  it('the response: ok with per-doc results in order, or reset_required with none; codes are the 07 result enum', () => {
    const ok = {
      data: {
        status: 'ok',
        results: [
          { business_day_id: 'D1', result: 'stored' },
          { business_day_id: 'D2', result: 'unchanged' },
          { business_day_id: 'D3', result: 'stale' },
          { business_day_id: null, result: 'rejected', code: 'DOC_INVALID' },
          { business_day_id: 'D5', result: 'rejected', code: 'DOC_BRANCH_MISMATCH' },
          { business_day_id: 'D6', result: 'rejected', code: 'DOC_SCHEMA_UNSUPPORTED' },
        ],
      },
    };
    expect(OwnerPushResponse.parse(ok)).toEqual(ok);
    expect(OwnerPushResponse.safeParse({ data: { status: 'reset_required', results: [] } }).success).toBe(true);
    expect(OwnerPushResponse.safeParse({ data: { status: 'ok', results: [{ business_day_id: 'D', result: 'rejected', code: 'NOPE' }] } }).success).toBe(false);
    expect(OwnerPushResponse.safeParse({ data: { status: 'ok', results: [{ business_day_id: 'D', result: 'rejected' }] } }).success).toBe(false);
  });
});
