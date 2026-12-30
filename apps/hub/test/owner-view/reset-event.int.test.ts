// 07 v0.9.1 §1.4 R1, §5.2, T11: OwnerSyncReset v1 (hub stream) and its audit action `owner_sync_reset`, registered at
// module import (owner-view/audit-map.ts) before the `audit` projection seals the registry. No new projection: the
// append costs what any single hub-stream append folded by `audit` costs.
import type { EventDraft } from '@pos/events';
import { AUDIT_ACTIONS } from '@pos/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { statementCounter } from '../helpers/statement-counter';

let hub: TestHub | undefined;
afterEach(async () => {
  await hub?.close();
  hub = undefined;
});

const draft = (h: TestHub, event_type: string, payload: Record<string, unknown>, actor_id: string | null): EventDraft => ({
  stream_type: 'hub',
  stream_id: h.deps.config.provisioned?.branch_id ?? 'branch-unset',
  event_type,
  schema_version: 1,
  payload,
  occurred_at: h.clock.branchNow(),
  actor_id,
  device_id: 'hub',
});

function appendCounted(h: TestHub, d: EventDraft): number {
  const counter = statementCounter(h.deps.db);
  h.deps.writer.run((tx) => tx.append([d]));
  return counter.count;
}

describe('[07 §5.2, T11] OwnerSyncReset → audit owner_sync_reset', () => {
  it('is an audit action', () => {
    expect(AUDIT_ACTIONS).toContain('owner_sync_reset');
  });

  it('an admin reset folds one audit_entries row: subject the hub device, the admin as actor, ids only', async () => {
    hub = await createTestHub();
    appendCounted(hub, draft(hub, 'OwnerSyncReset', { generation: 3, reason: 'admin' }, 'S_ADMIN'));
    const rows = hub.deps.db.prepare("SELECT action, subject_type, subject_id, actor_staff_id, approver_staff_id, order_id, reason, amount_minor, detail_json FROM audit_entries WHERE action = 'owner_sync_reset'").all();
    expect(rows).toEqual([
      { action: 'owner_sync_reset', subject_type: 'device', subject_id: 'hub', actor_staff_id: 'S_ADMIN', approver_staff_id: null, order_id: null, reason: null, amount_minor: null, detail_json: JSON.stringify({ generation: 3, reason: 'admin', envelope_actor_id: 'S_ADMIN' }) }, // 04 adds envelope_actor_id
    ]);
  });

  it('a first-start reset has no actor', async () => {
    hub = await createTestHub();
    appendCounted(hub, draft(hub, 'OwnerSyncReset', { generation: 1, reason: 'first_start' }, null));
    const row = hub.deps.db.prepare("SELECT actor_staff_id, subject_id FROM audit_entries WHERE action = 'owner_sync_reset'").get();
    expect(row).toEqual({ actor_staff_id: null, subject_id: 'hub' });
  });

  it('the payload is { generation: int, reason: first_start | admin }, nothing else', async () => {
    hub = await createTestHub();
    for (const bad of [{ generation: 1.5, reason: 'admin' }, { generation: 1, reason: 'restore' }, { generation: 1, reason: 'admin', note: 'x' }]) {
      expect(() => hub!.deps.writer.run((tx) => tx.append([draft(hub!, 'OwnerSyncReset', bad, null)])), JSON.stringify(bad)).toThrow();
    }
  });

  it('[R1, T11] statement pin: an OwnerSyncReset append = 25, a single hub-stream append (24, as HubStarted) + its one audit_entries row', async () => {
    hub = await createTestHub();
    const counter = statementCounter(hub.deps.db);
    hub.deps.writer.run((tx) => tx.append([draft(hub!, 'OwnerSyncReset', { generation: 2, reason: 'admin' }, 'S_ADMIN')]));
    const reset = counter.count;
    counter.reset();
    hub.deps.writer.run((tx) => tx.append([draft(hub!, 'HubStarted', { hub_down_at: null, hub_up_at: 1, events_replayed: 0, missed_fires: 0, boot_ms: 1 }, null)]));
    const plain = counter.count;
    expect(plain).toBe(28); // ⚠️ 15 v0.3 §5: + 1, the `purchase` checkpoint UPDATE; ⚠️ 14 v0.3 §5: + 1, the `suppliers` checkpoint UPDATE; ⚠️ 12 v1.3 §5: + 1, the `delivery` checkpoint UPDATE (00 M48, one per registered projection per append); ⚠️ 13 v1.1 §5: + 1, the `customers` checkpoint UPDATE (00 M48, one per registered projection per append); the 00 pipeline + one checkpoint upsert per registered projection; no 07 projection (R1)
    expect(reset).toBe(29); // ⚠️ 15 v0.3 §5: + 1, the `purchase` checkpoint UPDATE; ⚠️ 14 v0.3 §5: + 1, the `suppliers` checkpoint UPDATE; ⚠️ 12 v1.3 §5: + 1, the `delivery` checkpoint UPDATE; ⚠️ 13 v1.1 §5: + 1, the `customers` checkpoint UPDATE
    expect(reset - plain).toBe(1); // the audit fold's one INSERT; nothing else folds it
  });
});
