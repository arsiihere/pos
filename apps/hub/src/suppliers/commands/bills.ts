// 14 v0.3 §3.1, §3.4, §3.5, P-21, P-26: the supplier commands that move no drawer. Order in each one: Zod, the grant
// (pipeline), the supplier or bill (404), what stands against it (409), the dates and amounts (400), then the events.
import { agreedOf, balanceOf, DomainError, supplierNameKey } from '@pos/domain';
import {
  AddSupplierBillPayload,
  AddSupplierPayload,
  AgreeSupplierBalancePayload,
  ChangeDeliverySupplierPayload,
  EnterOpeningBalancePayload,
  MarkSupplierBillPayload,
  RecordSupplierPaymentPayload,
  ReduceSupplierBillPayload,
} from '@pos/events';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { moneyBackDraft, paidDraft, supplierDraft } from '../drafts.js';
import { supplierList } from '../list.js';
import { linesOf } from '../reads.js';
import {
  billNow,
  closeWaitingFor,
  guardOpening,
  guardSameBill,
  invalid,
  notAfterToday,
  openingStands,
  pageState,
  pickedBills,
  requireAdvance,
  requireNoneWaiting,
  requireNotOver,
  requireSeen,
  requireSupplier,
  todayOf,
  writeSupplierTexts,
  type BillNow,
} from '../page.js';

const manage = { sessionKind: 'device', permission: 'manage-suppliers' } as const;

function requireBill(ctx: CommandCtx, by: 'bill_id' | 'receipt_event_id', id: string): BillNow {
  const b = billNow(ctx.tx.db, by, id);
  if (b === undefined) throw new DomainError('SUPPLIER_BILL_NOT_FOUND', { [by]: id });
  return b;
}
const owned = (b: BillNow): string => {
  if (b.supplier_id === null) throw new DomainError('SUPPLIER_BILL_NOT_FOUND', { bill_id: b.bill_id });
  return b.supplier_id;
};

/** P-2, P-3, P-43: `manage-suppliers`, or `receive-stock` for one who comes with the goods. */
export const AddSupplier = defineCommand({
  commandType: 'AddSupplier',
  payloadSchema: AddSupplierPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  handle(ctx, p) {
    const me = ctx.actor.staffId;
    if (me === null || !(['manage-suppliers', 'receive-stock', 'order-stock'] as const).some((x) => ctx.directory.resolve(me, x).grant === 'allowed')) {
      throw new DomainError('PERMISSION_DENIED', { permission: 'manage-suppliers', grant: 'not_granted' });
    }
    const name = p.name.replace(/\s+/g, ' ');
    const taken = supplierList(ctx.tx.db, branchConfig()).find((s) => supplierNameKey(s.name) === supplierNameKey(name));
    if (taken !== undefined) throw new DomainError('SUPPLIER_NAME_TAKEN', { supplier_id: taken.supplier_id, active: taken.active });
    const supplier_id = ctx.ids.next();
    return { events: [supplierDraft(ctx, 'SupplierAdded', { supplier_id, name })], result: { supplier_id, name } };
  },
});

/** P-13 */
export const EnterOpeningBalance = defineCommand({
  commandType: 'EnterOpeningBalance',
  payloadSchema: EnterOpeningBalancePayload,
  ...manage,
  hashOmit: ['note'],
  handle(ctx, p) {
    requireSupplier(ctx, p.supplier_id, true);
    if (openingStands(ctx.tx.db, p.supplier_id)) throw new DomainError('SUPPLIER_OPENING_EXISTS', { supplier_id: p.supplier_id });
    requireNoneWaiting(pageState(ctx.tx.db, p.supplier_id));
    p.bills.forEach((b, i) => notAfterToday(ctx, b.date, `bills.${i}.date`));
    const entry_id = ctx.ids.next();
    writeSupplierTexts(ctx, entry_id, { note: p.note });
    const bills = p.bills.map((b) => ({ bill_id: ctx.ids.next(), ...b }));
    return {
      events: [supplierDraft(ctx, 'SupplierOpeningEntered', { entry_id, supplier_id: p.supplier_id, date: todayOf(ctx), bills, advance_minor: p.advance_minor ?? null })],
      result: { entry_id },
    };
  },
});

/** P-15 */
export const AddSupplierBill = defineCommand({
  commandType: 'AddSupplierBill',
  payloadSchema: AddSupplierBillPayload,
  ...manage,
  hashOmit: ['what'],
  handle(ctx, { confirm_same, what, ...bill }) {
    requireSupplier(ctx, bill.supplier_id, true);
    notAfterToday(ctx, bill.date, 'date');
    guardSameBill(ctx, { ...bill, typed: true }, confirm_same);
    const entry_id = ctx.ids.next();
    writeSupplierTexts(ctx, entry_id, { what });
    return { events: [supplierDraft(ctx, 'SupplierBillAdded', { entry_id, ...bill })], result: { entry_id } };
  },
});

/** P-16: money only; a paid bill too. */
export const ReduceSupplierBill = defineCommand({
  commandType: 'ReduceSupplierBill',
  payloadSchema: ReduceSupplierBillPayload,
  ...manage,
  hashOmit: ['note'],
  handle(ctx, { note, ...p }) {
    const b = requireBill(ctx, 'bill_id', p.bill_id);
    const supplier_id = owned(b);
    if (b.amount_minor === null || b.settle === 'petty_cash') throw invalid('bill_id', 'this bill cannot be reduced');
    if (p.amount_minor > b.amount_minor - b.reduced_minor) throw invalid('amount_minor', 'more than the bill');
    notAfterToday(ctx, p.date, 'date');
    if (p.date < b.date) throw invalid('date', 'before the bill');
    const entry_id = ctx.ids.next();
    writeSupplierTexts(ctx, entry_id, { note });
    return { events: [supplierDraft(ctx, 'SupplierBillReduced', { entry_id, supplier_id, ...p })], result: { entry_id } };
  },
});

/** P-17: no stock and no price moves. ⚠️ 15 v0.3 O-34: the same supplier, when "already paid" was a mistake: the bill is to pay from now on. */
export const ChangeDeliverySupplier = defineCommand({
  commandType: 'ChangeDeliverySupplier',
  payloadSchema: ChangeDeliverySupplierPayload,
  ...manage,
  hashOmit: ['note'],
  handle(ctx, p) {
    const b = requireBill(ctx, 'receipt_event_id', p.receipt_event_id);
    const stays = b.supplier_id === p.supplier_id;
    requireSupplier(ctx, p.supplier_id, !stays);
    if (stays && !(b.settle === 'petty_cash' && p.settle === 'later')) throw invalid('supplier_id', 'the same supplier');
    if (!stays && (b.supplier_id === null) !== (p.settle !== undefined)) throw invalid('settle', 'only and always for a delivery without a supplier');
    guardOpening(ctx, p.supplier_id, b);
    guardSameBill(ctx, { supplier_id: p.supplier_id, date: b.date, amount_minor: b.amount_minor, typed: false, but: b.bill_id }, p.confirm_same);
    const entry_id = ctx.ids.next();
    writeSupplierTexts(ctx, entry_id, { note: p.note });
    const change = { entry_id, bill_id: b.bill_id, from_supplier_id: b.supplier_id, supplier_id: p.supplier_id, settle: p.settle ?? null };
    return { events: [...(stays ? [] : closeWaitingFor(ctx, [b.bill_id])), supplierDraft(ctx, 'DeliverySupplierChanged', change)], result: { entry_id } };
  },
});

/** P-21: on the Cash desk or not. */
export const MarkSupplierBill = defineCommand({
  commandType: 'MarkSupplierBill',
  payloadSchema: MarkSupplierBillPayload,
  ...manage,
  handle(ctx, p) {
    const b = requireBill(ctx, 'bill_id', p.bill_id);
    const supplier_id = owned(b);
    if (p.to_pay && (b.amount_minor === null || b.settle === 'petty_cash')) throw invalid('bill_id', 'nothing to pay yet');
    if ((b.to_pay === 1) === p.to_pay) return { events: [], result: { changed: false } };
    return { events: [supplierDraft(ctx, 'SupplierBillMarked', { supplier_id, ...p })], result: { changed: true } };
  },
});

/** P-26, P-29: the owner's cash or a bank payment, either way: no drawer, no shift, no approval. */
export const RecordSupplierPayment = defineCommand({
  commandType: 'RecordSupplierPayment',
  payloadSchema: RecordSupplierPaymentPayload,
  ...manage,
  hashOmit: ['note', 'reference'],
  handle(ctx, p) {
    requireSupplier(ctx, p.supplier_id);
    const page = requireSeen(ctx, p.supplier_id, p.seen_seq);
    notAfterToday(ctx, p.paid_on, 'paid_on');
    const bill_ids = p.bill_ids ?? [];
    pickedBills(ctx.tx.db, p.supplier_id, bill_ids);
    if (p.direction === 'back') requireAdvance(p.amount_minor, page.balance_minor);
    else requireNotOver(p.amount_minor, page.balance_minor, p.confirm_advance);
    const entry = { entry_id: ctx.ids.next(), supplier_id: p.supplier_id, source: p.source, amount_minor: p.amount_minor, date: p.paid_on, requester_staff_id: ctx.actor.staffId! };
    writeSupplierTexts(ctx, entry.entry_id, { note: p.note, reference: p.reference });
    return { events: [p.direction === 'back' ? moneyBackDraft(ctx, entry) : paidDraft(ctx, { ...entry, bill_ids })], result: { entry_id: entry.entry_id } };
  },
});

/** P-36 (7B): only what is the same on both sides can be agreed; a request that waits is on no page yet. */
export const AgreeSupplierBalance = defineCommand({
  commandType: 'AgreeSupplierBalance',
  payloadSchema: AgreeSupplierBalancePayload,
  ...manage,
  handle(ctx, { seen_seq, ...p }) {
    requireSupplier(ctx, p.supplier_id);
    const lines = linesOf(ctx.tx.db, p.supplier_id);
    const last = lines.at(-1)?.seq ?? 0;
    if (last !== seen_seq) throw new DomainError('SUPPLIER_CHANGED', { seen_seq: last });
    notAfterToday(ctx, p.up_to, 'up_to');
    const before = agreedOf(lines);
    if (before !== null && p.up_to <= before.line.date) throw invalid('up_to', 'agreed already');
    if (balanceOf(lines.filter((l) => l.date <= p.up_to)) !== p.claimed_minor) throw invalid('claimed_minor', 'not our balance of that day');
    const entry_id = ctx.ids.next();
    return { events: [supplierDraft(ctx, 'SupplierBalanceAgreed', { entry_id, ...p })], result: { entry_id } };
  },
});
