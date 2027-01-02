import type { ItemsTakenBackPayload, PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import { alerts, type CloseItem } from '../alerts/raise.js';
import type { PreCommit, Writer } from '../engine-host/writer.js';
import { orderRefusal, rowsToTakeBack } from './commands/take-back.js';
import { servingOrders } from './commands/mark-served.js';
import { askedRows, TAKE_BACK_KIND, type TakeBackValues } from './take-back-request.js';

// 24 v0.3 T-4, T-10, before commit, after the folds:
// - the receiver's card "Served?" closes when nothing of that hand-over is on its way any more (1 read, only with a
//   take-back in the transaction; the answer to a request may only write its own events, so this is not the command's work);
// - an open request ends by itself when the order is cancelled, its day closed, its bag left, its bill is paid and that is
//   switched off, or nothing of it is given out any more. Nothing is read while no request is open.

/** the event streams that can end a request */
const ENDS: ReadonlySet<PosEvent['stream_type']> = new Set<PosEvent['stream_type']>(['order', 'bill', 'delivery', 'hub']);
const NOTES = { cancelled: 'order_cancelled', day_closed: 'day_closed', on_trip: 'left', billed: 'bill_paid' } as const;

function cardsDone(db: Database.Database, events: readonly PosEvent[]): CloseItem[] {
  const handovers = events.flatMap((e) => (e.event_type === 'ItemsTakenBack' ? (e.payload as ItemsTakenBackPayload).lines.flatMap((l) => l.handover_id ?? []) : []));
  if (handovers.length === 0) return [];
  const ids = db
    .prepare('SELECT served_card_alert_id FROM handovers WHERE handover_id IN (SELECT value FROM json_each(?)) AND open_lines <= 0 AND card_closed_at IS NULL AND served_card_alert_id IS NOT NULL')
    .pluck()
    .all(JSON.stringify(handovers)) as string[];
  return ids.map((alert_id) => ({ alert_id, reason: 'obsolete' }));
}

function requestsDone(db: Database.Database): CloseItem[] {
  const open = alerts.listOpen(db, { kind: TAKE_BACK_KIND });
  const orders = servingOrders(db, open.map((a) => a.subject.stream_id));
  return open.flatMap((a): CloseItem[] => {
    const v = a.values as TakeBackValues;
    const order = orders.get(v.order_id);
    if (order === undefined) return [];
    const why = orderRefusal(db, order);
    if (why !== null) return [{ alert_id: a.alert_id, reason: 'obsolete', note: NOTES[why] }];
    const asked = askedRows(v);
    return rowsToTakeBack(db, order, [...asked.keys()], asked).back.length > 0 ? [] : [{ alert_id: a.alert_id, reason: 'obsolete', note: 'not_given_out' }];
  });
}

/** Once per server (registerOrders). `db` = the hub's own, read once for the requests open at the start. */
export function registerTakeBackFollowUp(writer: Pick<Writer, 'addBeforeCommit' | 'addAfterCommit'>, db: Database.Database): void {
  const open = new Set(alerts.listOpen(db, { kind: TAKE_BACK_KIND }).map((a) => a.alert_id));
  writer.addAfterCommit((events) => {
    for (const e of events) {
      const p = e.payload as { kind?: string; alert_id?: string };
      if (e.event_type === 'AlertRaised' && p.kind === TAKE_BACK_KIND) open.add(p.alert_id!);
      else if (open.size > 0 && (e.event_type === 'AlertClosed' || e.event_type === 'RequestAnswered' || e.event_type === 'RequestWithdrawn')) open.delete(p.alert_id!);
    }
  });
  writer.addBeforeCommit((pre: PreCommit) => {
    const taken = pre.appended.some((e) => e.event_type === 'ItemsTakenBack');
    const ends = open.size > 0 && pre.appended.some((e) => ENDS.has(e.stream_type));
    if (!taken && !ends) return;
    const tx = pre.tx();
    const items = [...(taken ? cardsDone(tx.db, pre.appended) : []), ...(ends ? requestsDone(tx.db) : [])];
    if (items.length > 0) tx.append(alerts.closeMany(alerts.tickCtx(tx, tx.clock.branchNow()), items));
  });
}
