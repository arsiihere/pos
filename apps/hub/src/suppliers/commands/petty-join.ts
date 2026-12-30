// 15 v0.3 O-30 to O-33: petty cash said to have paid deliveries, and that taken back. It moves no money: the only thing
// that changes is what a supplier is owed, by a line of its own on the page of the bill.
import { DomainError, settleBills } from '@pos/domain';
import { JoinPettyCashPayload, payloadSchema, UnjoinPettyCashPayload, type EventDraft, type JoinPettyCashResult, type PettyCashChangedDetails } from '@pos/events';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { invalid, requireNotOver, writeSupplierTexts } from '../page.js';
import { pettyEntryNow } from '../petty.js';
import { bySupplier, linesOf } from '../reads.js';

const manage = { sessionKind: 'device', permission: 'manage-suppliers' } as const;

const draft = (ctx: CommandCtx, event_type: string, payload: { join_id: string } & Record<string, unknown>): EventDraft =>
  ({
    stream_type: 'purchase', stream_id: payload.join_id, event_type, schema_version: 1, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId,
    payload: payloadSchema(event_type, 1).parse(payload),
  }) as EventDraft;

// each part's delivery as it stands
const BILLS = `SELECT b.bill_id, b.kind, b.supplier_id, b.settle, b.amount_minor, b.amount_minor - b.reduced_minor - b.petty_minor AS room
  FROM supplier_bills b WHERE b.gone = 0 AND b.bill_id IN (SELECT value FROM json_each(?))`;
interface BillRow {
  bill_id: string;
  kind: string;
  supplier_id: string | null;
  settle: string;
  amount_minor: number | null;
  room: number;
}

/** 4 statements, whatever the number of parts. */
export const JoinPettyCash = defineCommand({
  commandType: 'JoinPettyCash',
  payloadSchema: JoinPettyCashPayload,
  ...manage,
  handle(ctx, p) {
    const { db } = ctx.tx;
    const e = pettyEntryNow(db, p.entry_id);
    if (e === undefined) throw new DomainError('PETTY_CASH_NOT_FOUND', { entry_id: p.entry_id });
    if ((e.kind !== 'out' && e.kind !== 'advance') || e.supplier_id !== null) throw invalid('entry_id', 'not money that went out for goods');
    if (e.kind === 'advance' && e.settled_at === null) throw invalid('entry_id', 'settle the advance first');
    const left = e.left_minor!;
    const sum = p.parts.reduce((n, x) => n + x.amount_minor, 0);
    if (left !== p.seen_left_minor || sum > left) {
      const details: PettyCashChangedDetails = { left_minor: left, by: e.by === null ? null : (ctx.directory.get(e.by)?.display_name ?? null), at: e.at };
      throw new DomainError('PETTY_CASH_CHANGED', details);
    }
    if (left === 0) throw invalid('entry_id', 'nothing left');
    if (db.prepare('SELECT 1 FROM petty_joins WHERE join_id = ?').get(p.join_id) !== undefined) throw invalid('join_id', 'used already');

    const bills = new Map((db.prepare(BILLS).all(JSON.stringify(p.parts.map((x) => x.bill_id))) as BillRow[]).map((b) => [b.bill_id, b]));
    const lowered = new Map<string, number>();
    const owedTo = new Set<string>();
    p.parts.forEach((x, i) => {
      const b = bills.get(x.bill_id);
      if (b === undefined) throw new DomainError('SUPPLIER_BILL_NOT_FOUND', { bill_id: x.bill_id });
      if (b.kind !== 'delivery') throw invalid(`parts.${i}.bill_id`, 'not a delivery');
      if (b.amount_minor === null) throw invalid(`parts.${i}.bill_id`, 'the amount of the delivery is to follow');
      if (x.amount_minor > b.room) throw new DomainError('PETTY_JOIN_TOO_MUCH', { left_minor: Math.max(b.room, 0) });
      if (b.supplier_id === null || b.settle === 'petty_cash') return; // O-32: it weighs nothing
      lowered.set(b.bill_id, x.amount_minor);
      owedTo.add(b.supplier_id);
    });
    // O-32: already paid by other money, bill by bill (P-11), also while its supplier is owed for others (QA P8B-16).
    // More than the whole balance is always more than these bills have open, so P-27 is in it.
    let over = 0;
    if (owedTo.size > 0) {
      for (const lines of bySupplier(linesOf(db, [...owedTo])).values()) {
        for (const b of settleBills(lines).bills) over += Math.max((lowered.get(b.bill_id ?? '') ?? 0) - b.open_minor, 0);
      }
    }
    requireNotOver(over, 0, p.confirm_advance);

    const rest_other_minor = p.rest_other ? left - sum : 0;
    const joined = { join_id: p.join_id, entry_id: p.entry_id, entry_date: e.date, spent_minor: e.spent_minor!, parts: p.parts, rest_other_minor };
    const result: JoinPettyCashResult = { join_id: p.join_id, left_minor: left - sum - rest_other_minor };
    return { events: [draft(ctx, 'PettyCashJoined', joined)], result };
  },
});

/** O-33: once. */
export const UnjoinPettyCash = defineCommand({
  commandType: 'UnjoinPettyCash',
  payloadSchema: UnjoinPettyCashPayload,
  ...manage,
  hashOmit: ['note'],
  handle(ctx, { join_id, note }) {
    const undone = ctx.tx.db.prepare('SELECT undone FROM petty_joins WHERE join_id = ?').pluck().get(join_id) as number | undefined;
    if (undone === undefined) throw new DomainError('PETTY_CASH_NOT_FOUND', { join_id });
    if (undone === 1) throw new DomainError('SUPPLIER_ENTRY_UNDONE', { entry_id: join_id });
    const entry_id = ctx.ids.next();
    writeSupplierTexts(ctx, entry_id, { note });
    return { events: [draft(ctx, 'PettyCashUnjoined', { join_id, entry_id })], result: { entry_id } };
  },
});
