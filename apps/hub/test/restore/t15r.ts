import type { RestorePrior } from '@pos/events';
import type { TestHub } from '../helpers/test-hub';

// 10 T15r: helpers of the hold / Confirm rows (one hub event through the writer, as the hub writes them).

export const PRIOR: RestorePrior = { sale: { max: null, floor: null }, credit: { max: null, floor: null }, unread: [] };

export function appendHub(h: TestHub, event_type: string, payload: Record<string, unknown>, actor_id: string | null = null): void {
  h.clock.advance(1_000);
  const at = h.clock.branchNow();
  h.deps.writer.run((tx) => {
    tx.append([{ stream_type: 'hub', stream_id: tx.branchId, event_type, schema_version: 1, payload, occurred_at: at, actor_id, device_id: 'hub' }]);
  });
}

export function hubRestored(h: TestHub, o: { restore_id?: string; hold?: boolean; backup_at?: number; prior?: RestorePrior } = {}): void {
  appendHub(h, 'HubRestored', {
    restore_id: o.restore_id ?? 'r-1',
    source: 'pair',
    hold: o.hold ?? true,
    restored_max_seq: 1,
    backup_at: o.backup_at ?? h.clock.branchNow() - 86_400_000,
    prior: o.prior ?? PRIOR,
  });
}
