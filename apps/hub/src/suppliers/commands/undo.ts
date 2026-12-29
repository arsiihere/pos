// 14 v0.3 P-30 `UndoSupplierEntry`: an entry taken back, once, by a line of its own. A counter entry whose shift is still
// open puts the drawer right in the same transaction; after the shift only the supplier's page changes, and the right
// entry may come with it (`correct`), on no drawer and in no limit.
import { DomainError, SUPPLIER_PAYMENT_CATEGORY } from '@pos/domain';
import { UndoSupplierEntryPayload, type EventDraft } from '@pos/events';
import { pettyDraft } from '../../billing/commands/petty-draft.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { paidDraft, supplierDraft } from '../drafts.js';
import { closeWaitingFor, invalid, requireNotOver, requireSeen, requireSupplier, writeSupplierTexts } from '../page.js';
import { isUndoable, undoFor, type UndoFacts } from '../undo-rules.js';
import { drawerRow, kickDrawer } from './counter.js';

// the entry's lines, whether it was taken back, and for a bill whether it is gone or left this page after the line
const ENTRY = `SELECT l.kind, l.supplier_id, l.debt_minor, l.date, l.source, l.bill_id, l.shift_id, l.approved, s.state AS shift_state, s.staff_id AS shift_staff_id,
    EXISTS (SELECT 1 FROM supplier_lines u WHERE u.undoes_entry_id = l.entry_id) AS undone,
    COALESCE(b.gone, 0) AS bill_gone,
    EXISTS (SELECT 1 FROM supplier_lines m WHERE m.bill_id = l.bill_id AND m.kind = 'moved_out' AND m.supplier_id = l.supplier_id AND m.seq > l.seq) AS bill_moved
  FROM supplier_lines l LEFT JOIN supplier_bills b ON b.bill_id = l.bill_id LEFT JOIN shifts s ON s.shift_id = l.shift_id
 WHERE l.entry_id = ? AND l.undoes_entry_id IS NULL ORDER BY l.seq, l.line_no`;

interface EntryRow extends Omit<UndoFacts, 'approved'> {
  kind: string;
  supplier_id: string;
  debt_minor: number;
  date: string;
  bill_id: string | null;
  approved: number;
  undone: number;
  bill_gone: number;
  bill_moved: number;
}

function undoSupplierEntry(ctx: CommandCtx, p: UndoSupplierEntryPayload): { events: EventDraft[]; result: { entry_id: string; correct_entry_id?: string } } {
  const me = ctx.actor.staffId;
  const lines = ctx.tx.db.prepare(ENTRY).all(p.entry_id) as EntryRow[];
  const first = lines[0];
  const mine = first === undefined || me === null ? null : undoFor(ctx.directory, me, { ...first, approved: first.approved === 1 });
  if (first === undefined || !isUndoable(first.kind)) throw new DomainError('SUPPLIER_BILL_NOT_FOUND', { entry_id: p.entry_id });
  if (mine === null) throw new DomainError('PERMISSION_DENIED', { permission: first.source === 'counter' ? 'close-shift-for-others' : 'manage-suppliers', grant: 'not_granted' });
  if (first.undone === 1 || (first.kind === 'reduced' && (first.bill_gone === 1 || first.bill_moved === 1))) throw new DomainError('SUPPLIER_ENTRY_UNDONE', { entry_id: p.entry_id });

  const { supplier_id } = first;
  const drawer = mine === 'drawer' ? first.shift_id! : null;
  const entry_id = ctx.ids.next();
  writeSupplierTexts(ctx, entry_id, { note: p.note });
  const bills = first.kind === 'opening' || first.kind === 'bill' ? lines.flatMap((l) => (l.bill_id === null ? [] : [l.bill_id])) : [];
  const events = [...closeWaitingFor(ctx, bills), supplierDraft(ctx, 'SupplierEntryUndone', { entry_id, supplier_id, undone_entry_id: p.entry_id, shift_id: drawer })];

  if (drawer !== null) {
    if (p.correct !== undefined) throw invalid('correct', 'the drawer is open: pay again');
    const kind = first.kind === 'paid' ? 'in' : 'out';
    const back = { entry_id, kind, shift_id: drawer, amount_minor: Math.abs(first.debt_minor), category_id: SUPPLIER_PAYMENT_CATEGORY, has_paid_to: false, advance_staff_id: null, has_note: false, supplier_id, reverses_entry_id: p.entry_id } as const;
    events.push(pettyDraft(ctx, back, { requester: me!, approver: null, alert_id: null }));
    const here = drawerRow(ctx.tx.db, { device_id: ctx.actor.deviceId, staff_id: me, supplier_id });
    kickDrawer(ctx, here.drawer_shift_id === drawer, here.printer_id);
    return { events, result: { entry_id } };
  }
  if (p.correct === undefined) return { events, result: { entry_id } };

  if (first.kind !== 'paid' || first.source !== 'counter') throw invalid('correct', 'only a payment from the counter');
  requireSupplier(ctx, p.correct.supplier_id);
  const page = requireSeen(ctx, p.correct.supplier_id, p.correct.seen_seq);
  requireNotOver(p.correct.amount_minor, page.balance_minor - (p.correct.supplier_id === supplier_id ? first.debt_minor : 0), p.correct.confirm_advance);
  const correct_entry_id = ctx.ids.next();
  writeSupplierTexts(ctx, correct_entry_id, { note: p.note }); // P-33: the owner's list shows this one, with the reason (P7-31)
  events.push(paidDraft(ctx, { entry_id: correct_entry_id, supplier_id: p.correct.supplier_id, source: 'counter', amount_minor: p.correct.amount_minor, date: first.date, requester_staff_id: me!, corrects_entry_id: p.entry_id }));
  return { events, result: { entry_id, correct_entry_id } };
}

export const UndoSupplierEntry = defineCommand({
  commandType: 'UndoSupplierEntry',
  payloadSchema: UndoSupplierEntryPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  hashOmit: ['note'],
  handle: (ctx, p) => undoSupplierEntry(ctx, p),
});
