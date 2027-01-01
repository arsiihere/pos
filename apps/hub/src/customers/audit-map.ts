import { registerAuditAction, type AuditEvent, type AuditMapped } from '@pos/domain';
import type {
  CustomerAddressRemovedPayload,
  CustomerAddressSavedPayload,
  CustomerArchivedPayload,
  CustomerBlacklistedPayload,
  CustomerBlacklistLiftedPayload,
  CustomerNameSetPayload,
} from '@pos/events';

// ⚠️ 13 v1.1 §3.8, row AU-1 (04 v1.0.12), §11 task 4: the customer audit maps, registered at this module's load
// (lib/boot.ts imports it statically, before the `audit` projection seals the registry — as billing/audit-map.ts).
// Subject: the customer. Detail: ids only — never a phone, name, address or note. Auto-create, auto name fill, adds and
// phone adds are routine and not audited.
const subject = (e: AuditEvent) => ({ subject_type: 'customer', subject_id: e.stream_id });

const MAPS: Record<string, (e: AuditEvent) => AuditMapped | null> = {
  CustomerBlacklisted: (e) => {
    const p = e.payload as CustomerBlacklistedPayload;
    return { action: 'customer_blacklisted', ...subject(e), reason: p.reason, order_id: p.order_id, detail: { entry_id: p.entry_id, order_id: p.order_id } };
  },
  CustomerBlacklistLifted: (e) => {
    const p = e.payload as CustomerBlacklistLiftedPayload;
    return { action: 'customer_blacklist_lifted', ...subject(e), detail: { entry_ids: p.entry_ids } };
  },
  CustomerPhoneRemoved: (e) => ({ action: 'customer_phone_removed', ...subject(e), detail: {} }),
  CustomerNameSet: (e) => ((e.payload as CustomerNameSetPayload).source === 'manual' ? { action: 'customer_name_changed', ...subject(e), detail: {} } : null),
  CustomerAddressSaved: (e) => {
    const p = e.payload as CustomerAddressSavedPayload;
    return p.mode === 'replace' ? { action: 'customer_address_changed', ...subject(e), detail: { address_id: p.address_id } } : null; // C2-M3
  },
  CustomerAddressRemoved: (e) => {
    const p = e.payload as CustomerAddressRemovedPayload;
    return { action: 'customer_address_removed', ...subject(e), reason: p.reason, detail: { address_id: p.address_id } };
  },
  CustomerArchived: (e) => ({ action: 'customer_archived', ...subject(e), reason: (e.payload as CustomerArchivedPayload).reason, detail: {} }), // 12r v0.10 §6.8, row U-1
};

for (const [event_type, map] of Object.entries(MAPS)) registerAuditAction(event_type, map);
