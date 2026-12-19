// 05 v1.0.97 row B-1 (10 v0.19 A24e, §4.3 B-1): AdvanceInvoiceNumbers v1, hub stream (stream id = the branch id), strict.
import { expect, it } from 'vitest';
import { latestVersion, parseEvent } from '../../index.js';

const event = {
  event_id: 'E1', tenant_id: 'TN', branch_id: 'B1', stream_type: 'hub', stream_id: 'B1',
  event_type: 'AdvanceInvoiceNumbers', schema_version: 1, occurred_at: 1, recorded_at: 1,
  actor_id: 'S_ADMIN', device_id: 'hub', seq: 1,
  payload: { reason: 'restore', floors: { sale: 10_130, credit: 10_007 } },
};

it('[05 v1.0.97 B-1] AdvanceInvoiceNumbers v1 parses and replays unchanged', () => {
  expect(latestVersion('AdvanceInvoiceNumbers')).toBe(1);
  expect(parseEvent(event)).toEqual(event);
  expect(parseEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
});

it('[05 v1.0.97 B-1] strict: reason is restore; both floors are non-negative integers; nothing else', () => {
  expect(() => parseEvent({ ...event, payload: { ...event.payload, reason: 'manual' } })).toThrow();
  for (const [series, value] of [['sale', -1], ['sale', 1.5], ['credit', -1], ['credit', null]] as const) {
    expect(() => parseEvent({ ...event, payload: { ...event.payload, floors: { ...event.payload.floors, [series]: value } } }), `${series} ${value}`).toThrow();
  }
  expect(() => parseEvent({ ...event, payload: { ...event.payload, floors: { sale: 1 } } })).toThrow();
  expect(() => parseEvent({ ...event, payload: { ...event.payload, floors: { ...event.payload.floors, z: 1 } } })).toThrow();
  expect(() => parseEvent({ ...event, payload: { ...event.payload, jump: 10_000 } })).toThrow();
});
