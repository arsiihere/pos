import type { OwnerSyncClient } from '../../src/owner-view/cloud-client';

/** 07 §6.2, §7.2 (AD-29): an owner cloud that is never reachable; no hub test reaches the network. */
export function unreachableOwnerCloud(): OwnerSyncClient {
  return { reset: async () => ({ kind: 'unavailable' }), push: async () => ({ kind: 'offline' }) };
}
