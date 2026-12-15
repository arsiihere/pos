import { registerAuditAction, type AuditEvent } from '@pos/domain';

// 07 v0.9.1 §1.4 R1, §5.2 (C-17): OwnerSyncReset → owner_sync_reset. Registered at this module's load (lib/boot.ts
// imports it statically), before the `audit` projection seals the registry, as billing/audit-map.ts. Subject: the hub
// device ('hub', the device id of every hub-originated event). Actor: the envelope actor (the admin; null at first start).
// Ids and numbers only.
registerAuditAction('OwnerSyncReset', (e: AuditEvent) => {
  const p = e.payload as { generation: number; reason: 'first_start' | 'admin' };
  return {
    action: 'owner_sync_reset',
    subject_type: 'device',
    subject_id: 'hub',
    detail: { generation: p.generation, reason: p.reason },
  };
});
