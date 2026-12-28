// 14 v0.3 P-24: what an approved counter request writes: 05's petty cash entry and the supplier's line, together. The
// shift is still open: 05's `applyPettyCash` checked it. Read-only; it writes nothing itself.
import { balanceOf, DomainError, settleBills } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { AlertApplyCtx } from '../alerts/kinds.js';
import { pettyDraft } from '../billing/commands/petty-draft.js';
import type { PettyCashDetails, PettyCashValues } from '../billing/kinds/values.js';
import { moneyBackDraft, paidDraft } from './drafts.js';
import { linesOf } from './reads.js';
import { supplierToday } from './page.js';

export function applySupplierCash(
  ctx: AlertApplyCtx<PettyCashValues, PettyCashDetails>,
  v: PettyCashValues,
  who: { requester: string; approver: string | null; alert_id: string },
): EventDraft[] {
  const supplier_id = v.supplier_id!;
  const petty = pettyDraft(ctx, v, who);
  const entry = {
    entry_id: v.entry_id,
    supplier_id,
    source: 'counter' as const,
    amount_minor: v.amount_minor,
    date: supplierToday(ctx.state.business_day, ctx.clock.branchNow()),
    shift_id: v.shift_id,
    requester_staff_id: who.requester,
    approver_staff_id: who.approver,
    alert_id: who.alert_id,
  };
  if (v.kind === 'in') return [petty, moneyBackDraft(ctx, entry)]; // P-29: whatever the advance is by now
  const lines = linesOf(ctx.tx.db, supplier_id); // 1
  const bill_ids = v.bill_ids ?? [];
  const picked = settleBills(lines).bills.filter((b) => b.bill_id !== null && bill_ids.includes(b.bill_id) && b.state !== 'gone');
  const fits = v.confirm_advance === true || v.amount_minor <= Math.max(balanceOf(lines), 0);
  if (!fits || picked.length < bill_ids.length || picked.reduce((sum, b) => sum + b.open_minor, 0) < (v.picked_minor ?? 0)) {
    throw new DomainError('SUPPLIER_CHANGED', { seen_seq: lines.at(-1)?.seq ?? 0 });
  }
  return [petty, paidDraft(ctx, { ...entry, bill_ids })];
}
