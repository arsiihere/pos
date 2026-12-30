import { registerAuditAction, type AuditEvent, type AuditMapped } from '@pos/domain';
import type { DeliverySupplierChangedPayload, PettyCashJoinedPayload, PettyCashUnjoinedPayload, SupplierBalanceAgreedPayload, SupplierEntryUndonePayload, SupplierOpeningEnteredPayload } from '@pos/events';

// 14 v0.3 row A-1: the audit actions of the supplier events, registered at this module's load (lib/boot.ts imports it
// statically, before the `audit` projection seals the registry). Subject: the supplier. Ids and amounts only: no name,
// note, words or reference. A delivery and its amount stay 08's.
type Fact = Omit<AuditMapped, 'action' | 'subject_type' | 'subject_id'>;
const register = (event_type: string, action: AuditMapped['action'], fact: (e: AuditEvent) => Fact): void =>
  registerAuditAction(event_type, (e) => ({ action, subject_type: 'supplier', subject_id: e.stream_id, ...fact(e) }));

const pick = (e: AuditEvent, keys: readonly string[]): Record<string, unknown> => Object.fromEntries(keys.map((k) => [k, (e.payload as Record<string, unknown>)[k] ?? null]));
const amountOf = (e: AuditEvent): number => (e.payload as { amount_minor: number }).amount_minor;
/** Money that moved: who did it, and who approved it. */
const money = (e: AuditEvent): Fact => {
  const p = e.payload as { requester_staff_id: string; approver_staff_id: string | null };
  return { actor_staff_id: p.requester_staff_id, approver_staff_id: p.approver_staff_id, amount_minor: amountOf(e), detail: pick(e, ['entry_id', 'source', 'date', 'shift_id', 'alert_id', 'corrects_entry_id']) };
};

register('SupplierAdded', 'supplier_added', () => ({ detail: {} }));
register('SupplierOpeningEntered', 'supplier_opening_entered', (e) => {
  const p = e.payload as SupplierOpeningEnteredPayload;
  return { amount_minor: p.bills.reduce((sum, b) => sum + b.amount_minor, 0), detail: { entry_id: p.entry_id, bills: p.bills.length, advance_minor: p.advance_minor } };
});
register('SupplierBillAdded', 'supplier_bill_added', (e) => ({ amount_minor: amountOf(e), detail: pick(e, ['entry_id', 'date']) }));
register('SupplierBillReduced', 'supplier_bill_reduced', (e) => ({ amount_minor: amountOf(e), reason: (e.payload as { reason: string }).reason, detail: pick(e, ['entry_id', 'bill_id', 'date']) }));
register('SupplierBillMarked', 'supplier_bill_marked', (e) => ({ detail: pick(e, ['bill_id', 'to_pay']) }));
register('SupplierBalanceAgreed', 'supplier_balance_agreed', (e) => ({ amount_minor: (e.payload as SupplierBalanceAgreedPayload).claimed_minor, detail: pick(e, ['entry_id', 'up_to']) }));
register('SupplierPaid', 'supplier_paid', money);
register('SupplierMoneyBack', 'supplier_money_back', money);
register('SupplierEntryUndone', 'supplier_entry_undone', (e) => ({ detail: { ...pick(e, ['entry_id', 'shift_id']), undone_entry_id: (e.payload as SupplierEntryUndonePayload).undone_entry_id } }));
register('DeliverySupplierChanged', 'delivery_supplier_changed', (e) => {
  const p = e.payload as DeliverySupplierChangedPayload;
  return { detail: { entry_id: p.entry_id, bill_id: p.bill_id, from_supplier_id: p.from_supplier_id, settle: p.settle } };
});
// 15 v0.3 O-31, O-33: petty cash joined to deliveries. Subject: the join; ids and amounts only.
registerAuditAction('PettyCashJoined', (e) => {
  const { join_id, entry_id, parts, rest_other_minor } = e.payload as PettyCashJoinedPayload;
  return { action: 'petty_cash_joined', subject_type: 'petty_join', subject_id: join_id, amount_minor: parts.reduce((sum, p) => sum + p.amount_minor, 0), detail: { entry_id, bill_ids: parts.map((p) => p.bill_id), rest_other_minor } };
});
registerAuditAction('PettyCashUnjoined', (e) => {
  const { join_id } = e.payload as PettyCashUnjoinedPayload;
  return { action: 'petty_cash_unjoined', subject_type: 'petty_join', subject_id: join_id, detail: {} };
});
