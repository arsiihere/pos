// 10 A31, §6.6 (sync/config-client.ts): every config poll reports its clock evidence — the response's `Date` header
// with the OS time it arrived at, a TLS date error (`CERT_NOT_YET_VALID` / `CERT_HAS_EXPIRED`), or offline.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClockSample } from '../../src/lifecycle/clock-check';
import { httpConfigClient } from '../../src/sync/config-client';

const realFetch = globalThis.fetch;
const QUERY = { config_version: 1, directory_version: 1 };
const OS = 1_761_000_000_000;

describe('[10 A31] config poll clock samples', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('the Date header of any answer (304, 200, 5xx, 4xx) with the OS time; the poll result is unchanged', async () => {
    const samples: ClockSample[] = [];
    const client = httpConfigClient('https://cloud.example', 'k', 30_000, { onSample: (s) => samples.push(s), osNow: () => OS });
    const date = new Date(OS + 5_000).toUTCString();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304, headers: { date } }));
    expect(await client.fetchConfig(QUERY)).toEqual({ kind: 'not_modified' });
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 503, headers: { date } }));
    expect(await client.fetchConfig(QUERY)).toEqual({ kind: 'offline' });
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 304 }));
    await client.fetchConfig(QUERY);
    expect(samples).toEqual([
      { kind: 'date', cloud_at: Math.floor((OS + 5_000) / 1000) * 1000, os_at: OS },
      { kind: 'date', cloud_at: Math.floor((OS + 5_000) / 1000) * 1000, os_at: OS },
      { kind: 'offline' },
    ]);
  });

  it('a TLS date error → tls_date_error with its code; any other failure → offline', async () => {
    const samples: ClockSample[] = [];
    const client = httpConfigClient('https://cloud.example', 'k', 30_000, { onSample: (s) => samples.push(s), osNow: () => OS });
    fetchMock.mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('certificate is not yet valid'), { code: 'CERT_NOT_YET_VALID' }) }));
    expect(await client.fetchConfig(QUERY)).toEqual({ kind: 'offline' });
    fetchMock.mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('certificate has expired'), { code: 'CERT_HAS_EXPIRED' }) }));
    await client.fetchConfig(QUERY);
    fetchMock.mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) }));
    await client.fetchConfig(QUERY);
    expect(samples).toEqual([
      { kind: 'tls_date_error', code: 'CERT_NOT_YET_VALID' },
      { kind: 'tls_date_error', code: 'CERT_HAS_EXPIRED' },
      { kind: 'offline' },
    ]);
  });
});
