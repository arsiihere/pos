// 14 v0.3 P-22 – P-25, P-28, P-29: a supplier's money out of, or into, the caller's own open drawer. One transaction
// writes the supplier's line and 05's petty cash entry with the same `entry_id`; above the limit, or when the grant
// asks, it waits for 05's `petty_cash` request instead, and approve.ts writes both.
import { DomainError, SUPPLIER_PAYMENT_CATEGORY } from '@pos/domain';
import { PaySupplierFromCounterPayload, TakeSupplierMoneyBackPayload, type AlertDetails, type EventDraft, type SupplierEntryResult } from '@pos/events';
import type Database from 'better-sqlite3';
import { alerts } from '../../alerts/raise.js';
import { hubBilling } from '../../billing/defaults.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from '../../billing/commands/money-shift.js';
import { pettyDraft, sentTo, type PettyEntry } from '../../billing/commands/petty-draft.js';
import type { PettyCashDetails, PettyCashValues } from '../../billing/kinds/values.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { printDocument } from '../../print/api.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { moneyBackDraft, paidDraft } from '../drafts.js';
import { pickedBills, requireAdvance, requireNotOver, requireSeen, requireSupplier, todayOf, writeSupplierTexts } from '../page.js';

/** P-23: counter payments to a supplier in the open business day that no approval passed, less those undone in their shift. */
export const USED_TODAY = `(SELECT COALESCE(SUM(-u.debt_minor), 0) FROM supplier_lines u
    WHERE u.supplier_id = @supplier_id AND u.business_day_id = (SELECT business_day_id FROM supplier_day) AND u.shift_id IS NOT NULL AND u.approved = 0
      AND (u.kind = 'paid' OR u.undoes_kind = 'paid'))`;

export function counterLimit(): number {
  const config = branchConfig();
  return config === null ? 0 : hubBilling(config).settings.petty_cash_limit_minor;
}

interface DrawerRow extends MoneyShiftColumns {
  printer_id: string | null;
  used_minor: number;
}
const DRAWER = `SELECT ${MONEY_SHIFT_COLUMNS}, ${USED_TODAY} AS used_minor,
  (SELECT r.printer_id FROM bill_routes r JOIN printers p ON p.printer_id = r.printer_id AND p.archived_at IS NULL WHERE r.scope = 'device' AND r.ref_id = @device_id) AS printer_id`;

/** The drawer opens when the shift is this device's drawer and it has its own printer (05 §6.20). */
export function kickDrawer(ctx: CommandCtx, on_this_device: boolean, printer_id: string | null): void {
  if (on_this_device && printer_id !== null) printDocument(ctx.tx, printer_id, { blocks: [{ drawer: true }] });
}

export const drawerRow = (db: Database.Database, p: { device_id: string | null; staff_id: string | null; supplier_id: string }): DrawerRow => db.prepare(DRAWER).get(p) as DrawerRow;

function counterMoney(
  ctx: CommandCtx,
  kind: 'out' | 'in',
  p: { supplier_id: string; amount_minor: number; bill_ids: readonly string[]; confirm_advance?: boolean | undefined; note?: string | undefined },
  command_id: string,
): { events: EventDraft[]; result: SupplierEntryResult } {
  const staff_id = ctx.actor.staffId!;
  const drawer = drawerRow(ctx.tx.db, { device_id: ctx.actor.deviceId, staff_id, supplier_id: p.supplier_id });
  const shift_id = moneyShiftOf(ctx, drawer, true);
  const picked = pickedBills(ctx.tx.db, p.supplier_id, p.bill_ids);
  if (ctx.permission === null || !('scope' in ctx.permission) || ctx.permission.scope !== 'branch') throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope' });

  const entry: PettyEntry & { supplier_id: string } = {
    entry_id: ctx.ids.next(),
    kind,
    shift_id,
    amount_minor: p.amount_minor,
    category_id: SUPPLIER_PAYMENT_CATEGORY,
    has_paid_to: false,
    advance_staff_id: null,
    has_note: false, // the note is 14's, in `supplier_texts`
    supplier_id: p.supplier_id,
  };
  const before = kind === 'out' ? drawer.used_minor : 0;
  if (ctx.permission.grant !== 'allowed' || before + p.amount_minor > counterLimit()) {
    const values: PettyCashValues = {
      ...entry,
      ...(kind === 'in' ? {} : { bill_ids: [...p.bill_ids], confirm_advance: p.confirm_advance === true, picked_minor: Math.min(p.amount_minor, picked.reduce((sum, b) => sum + b.open_minor, 0)) }),
    };
    const details: PettyCashDetails = { amount: p.amount_minor, reason: SUPPLIER_PAYMENT_CATEGORY };
    const raised = alerts.raise(ctx, {
      kind: 'petty_cash',
      subject: { stream_type: 'shift', stream_id: shift_id },
      target: { kind: 'answerers' },
      values,
      details: details as AlertDetails,
      display: { kind_label_key: 'alert.petty_cash.lock', table_code: null, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null },
      dedupe_key: `petty:${command_id}`,
      requester_staff_id: staff_id,
      request: {},
    });
    writeSupplierTexts(ctx, entry.entry_id, { note: p.note });
    return { events: raised.events, result: { entry_id: entry.entry_id, pending: { alert_id: raised.alert_id, sent_to: sentTo(ctx, raised.events) } } };
  }

  writeSupplierTexts(ctx, entry.entry_id, { note: p.note });
  const line = { entry_id: entry.entry_id, supplier_id: p.supplier_id, source: 'counter' as const, amount_minor: p.amount_minor, date: todayOf(ctx), shift_id, requester_staff_id: staff_id };
  kickDrawer(ctx, drawer.drawer_shift_id === shift_id, drawer.printer_id);
  return {
    events: [
      pettyDraft(ctx, entry, { requester: staff_id, approver: null, alert_id: null }),
      kind === 'out' ? paidDraft(ctx, { ...line, bill_ids: [...p.bill_ids] }) : moneyBackDraft(ctx, line),
    ],
    result: { entry_id: entry.entry_id },
  };
}

export const PaySupplierFromCounter = defineCommand({
  commandType: 'PaySupplierFromCounter',
  payloadSchema: PaySupplierFromCounterPayload,
  sessionKind: 'device',
  permission: 'record-petty-cash',
  approvable: true,
  hashOmit: ['note'],
  handle(ctx, p, cmd) {
    requireSupplier(ctx, p.supplier_id);
    const page = requireSeen(ctx, p.supplier_id, p.seen_seq);
    requireNotOver(p.amount_minor, page.balance_minor, p.confirm_advance);
    return counterMoney(ctx, 'out', { ...p, bill_ids: p.bill_ids ?? [] }, cmd.command_id);
  },
});

export const TakeSupplierMoneyBack = defineCommand({
  commandType: 'TakeSupplierMoneyBack',
  payloadSchema: TakeSupplierMoneyBackPayload,
  sessionKind: 'device',
  permission: 'record-petty-cash',
  approvable: true,
  hashOmit: ['note'],
  handle(ctx, p, cmd) {
    requireSupplier(ctx, p.supplier_id);
    requireAdvance(p.amount_minor, requireSeen(ctx, p.supplier_id, p.seen_seq).balance_minor);
    return counterMoney(ctx, 'in', { ...p, bill_ids: [] }, cmd.command_id);
  },
});
