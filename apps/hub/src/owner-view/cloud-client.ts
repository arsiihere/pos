/// <reference types="node" />
// 07 v0.9.3 §6.2: the hub's calls to the cloud owner sync routes (branch key). The reset is sent with no body and no
// content-type (C-14); any answer but 200 { data: { generation } } is "unavailable" (the route's 503, nothing changes).

export type OwnerResetResult = { kind: 'ok'; generation: number } | { kind: 'unavailable' };

export interface OwnerSyncClient {
  reset(): Promise<OwnerResetResult>;
}

/** §6.2: the cloud wait bound of the reset (`AbortSignal.timeout(20 s)`). */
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
  };
}
