/// <reference types="node" />
import { RelayHubResponse, type RelayHubAnswer, type RelayHubRequest } from '@pos/events';

// 12r v0.10 §6.12: the hub's one call to the cloud mailbox (branch key). Any answer but a valid 200 is `failed`.

export type RelayResult = { kind: 'ok'; data: RelayHubAnswer } | { kind: 'failed'; status: number | null };

export interface RelayClient {
  ask(request: RelayHubRequest): Promise<RelayResult>;
}

const TIMEOUT_MS = 20_000; // as the owner push

const rootOf = (baseUrl: string): string => baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');

/** What a phone gets at its sign-in as `relay.url`. */
export function relayPhoneUrl(baseUrl: string): string {
  return `${rootOf(baseUrl)}/v1/rider-relay/phone`;
}

export function httpRelayClient(baseUrl: string, branchApiKey: string): RelayClient {
  return {
    async ask(request) {
      try {
        const response = await fetch(`${rootOf(baseUrl)}/v1/rider-relay/hub`, {
          method: 'POST',
          headers: { authorization: `Bearer ${branchApiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const parsed = response.status === 200 ? RelayHubResponse.safeParse(await response.json()) : undefined;
        return parsed?.success === true ? { kind: 'ok', data: parsed.data.data } : { kind: 'failed', status: response.status };
      } catch {
        return { kind: 'failed', status: null };
      }
    },
  };
}
