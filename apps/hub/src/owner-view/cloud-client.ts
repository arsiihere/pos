/// <reference types="node" />
// 07 v0.9.3 §6.2: the hub's calls to the cloud owner sync routes (branch key). The reset is sent with no body and no
// content-type (C-14); any answer but 200 { data: { generation } } is "unavailable" (the route's 503, nothing changes).
// §7.2 step 3: the push posts the gzipped batch; its answer is sorted by the §7.2 response table.
import { OWNER_PUSH_CONTENT_TYPE, OwnerPushResponse } from '@pos/events';

export type OwnerResetResult = { kind: 'ok'; generation: number } | { kind: 'unavailable' };

/** §7.2 response table: ok (a valid body) / unauthorized (401, 403) / http (other 4xx) / offline (404, 5xx, network, timeout, a bad reply). */
export type OwnerPushResult =
  | { kind: 'ok'; data: OwnerPushResponse['data'] }
  | { kind: 'unauthorized' }
  | { kind: 'http'; status: number }
  | { kind: 'offline' };

export interface OwnerSyncClient {
  reset(): Promise<OwnerResetResult>;
  /** `gz`: the gzipped OwnerPushRequest JSON. */
  push(gz: Buffer): Promise<OwnerPushResult>;
}

/** §6.2, §7.2: the cloud wait bound of the reset and the push (`AbortSignal.timeout(20 s)`). */
export const OWNER_CLOUD_TIMEOUT_MS = 20_000;

export function httpOwnerSyncClient(baseUrl: string, branchApiKey: string, timeoutMs = OWNER_CLOUD_TIMEOUT_MS): OwnerSyncClient {
  const root = baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
  return {
    async reset() {
      try {
        const response = await fetch(`${root}/v1/sync/owner-days/reset`, {
          method: 'POST',
          headers: { authorization: `Bearer ${branchApiKey}` },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status !== 200) return { kind: 'unavailable' };
        const json = (await response.json().catch(() => undefined)) as { data?: { generation?: unknown } } | undefined;
        const generation = json?.data?.generation;
        return typeof generation === 'number' && Number.isSafeInteger(generation) ? { kind: 'ok', generation } : { kind: 'unavailable' };
      } catch {
        return { kind: 'unavailable' };
      }
    },
    async push(gz) {
      try {
        const response = await fetch(`${root}/v1/sync/owner-days`, {
          method: 'POST',
          headers: { authorization: `Bearer ${branchApiKey}`, 'content-type': OWNER_PUSH_CONTENT_TYPE },
          body: new Uint8Array(gz), // a plain Uint8Array: the DOM BodyInit (client typecheck) refuses Buffer<ArrayBufferLike>
          signal: AbortSignal.timeout(timeoutMs),
        });
        const status = response.status;
        if (status === 401 || status === 403) return { kind: 'unauthorized' };
        if (status === 404 || status >= 500) return { kind: 'offline' };
        if (status >= 400) return { kind: 'http', status };
        if (status !== 200) return { kind: 'offline' };
        const parsed = OwnerPushResponse.safeParse(await response.json().catch(() => undefined));
        return parsed.success ? { kind: 'ok', data: parsed.data.data } : { kind: 'offline' };
      } catch {
        return { kind: 'offline' };
      }
    },
  };
}
