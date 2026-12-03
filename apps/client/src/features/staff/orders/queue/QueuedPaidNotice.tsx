import { useEffect, useState } from 'react';
import type { SeatingOrdersBody } from '../contracts';
import { ORDER_FRAMES, SEATING_FRAMES } from '../table-view/refetch';
import { useHashRoute } from '../../../../app/router';
import { t } from '../../../../i18n';
import { Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import type { QueueEntry, SubmitOrderPayload } from '../contracts';
import { queueOf } from './enqueue';
import { copyPayload } from './QueueLog';

// ⚠️ 02b v1.0.40 S6b-6 (lead 2026-12-02, DESK QA6 R6-2 MAJOR): a round queued offline that the hub refused on sync
// because the bill the tablet saw was paid meanwhile (409 BILL_NOT_OPEN, S6b-5) is NEVER dropped silently. Whatever
// screen the waiter is on, the tablet says "This bill was paid — round not added" with the round's table and the two
// choices of a live refusal: Discard (it leaves the queue log) or Start a new bill (the round goes again as a new bill
// of that seating — fresh ids, no `bill_order_id` — and leaves the log). Until the waiter chooses it stays here and in
// the queue log. QA: T2 and T11, 2 of 2.

/** a queued round the hub refused because its bill was paid (the queue log's entries with that code) */
export const paidRefusals = (log: readonly QueueEntry[]): QueueEntry[] => log.filter((e) => e.state === 'log' && e.command_type === 'SubmitOrder' && e.log_reason === 'BILL_NOT_OPEN');

/** the seating a refused round was for (its entry's, else its payload's) */
export const seatingOf = (e: QueueEntry): string | null => e.seating_id ?? (e.payload as { seating_id?: string } | null)?.seating_id ?? null;

/**
 * S6b-6: the order screen of that seating shows its own notice (the live refusal, S6b-5) — the shell's stays out of its
 * way there, so one round never has two "Start a new bill" buttons. `route` is the hash path ("/order/dine_in/<id>").
 */
export const shownHere = (e: QueueEntry, route: string): boolean => {
  const seating = seatingOf(e);
  return seating !== null && route.replace(/^#/, '').startsWith(`/order/dine_in/${seating}`);
};

/**
 * ⚠️ 02b v1.0.41 QA7-13 (R7-13, lead ruling): a refused-round notice is tied to the bill it was refused on (the round's
 * `bill_order_id` = an order of that bill). It shows only while that is still the seating's last bill and nothing newer
 * started: that order is on a closed bill and the seating has no open (unbilled) order. Once a new bill started (by
 * this tablet's "Start a new bill", the desk, another waiter) or the seating is gone, the notice is no longer relevant
 * and does not show; it stays in the queue log (never dropped silently). An entry with no `bill_order_id` (an older
 * build) shows while the seating still answers. `answer` = the seating's orders now, null = the seating is gone.
 */
export function stillRelevant(e: QueueEntry, answer: Pick<SeatingOrdersBody, 'orders'> | null): boolean {
  if (answer === null) return false;
  if (answer.orders.some((o) => !o.billed && !o.cancelled)) return false;
  const seen = (e.payload as { bill_order_id?: string } | null)?.bill_order_id;
  if (seen === undefined) return true;
  const was = answer.orders.find((o) => o.order_id === seen);
  if (was === undefined || !was.billed) return false;
  // the refused bill must be the seating's LAST closed bill
  const last = Math.max(...answer.orders.map((o) => o.billed_at ?? -Infinity));
  return was.billed_at === undefined || was.billed_at === null || !Number.isFinite(last) || was.billed_at === last;
}

export function QueuedPaidNotice() {
  const shell = useShell();
  const queue = queueOf(shell.enqueue);
  const [list, setList] = useState<QueueEntry[]>(() => (queue === null ? [] : paidRefusals(queue.log())));
  const [busy, setBusy] = useState(false);
  const route = useHashRoute();
  useEffect(() => {
    if (queue === null) return;
    const read = () => setList(paidRefusals(queue.log()));
    read();
    return queue.subscribe(read);
  }, [queue]);
  // QA7-13: each refusal's seating read again (on mount, on the queue and on order / seating frames); stale ones hide
  const [relevant, setRelevant] = useState<ReadonlySet<string>>(() => new Set());
  const [tick, setTick] = useState(0);
  useEffect(
    () =>
      shell.live.subscribe((m) => {
        if (m.kind === 'catch_up' || (m.kind === 'event' && (ORDER_FRAMES.has(m.event.event_type) || SEATING_FRAMES.has(m.event.event_type) || m.event.event_type === 'OrderPlaced'))) setTick((n) => n + 1);
      }),
    [shell.live],
  );
  const listKey = list.map((x) => x.entry_id).join(',');
  useEffect(() => {
    let live = true;
    void Promise.all(
      list.map(async (x) => {
        const seating = seatingOf(x);
        if (seating === null) return [x.entry_id, true] as const;
        const r = await shell.orders.seatingOrders(seating).catch(() => null);
        // a failed read on the network keeps the notice; the hub saying no (gone) hides it
        if (r === null || (!r.ok && r.error.kind !== 'api')) return [x.entry_id, true] as const;
        return [x.entry_id, stillRelevant(x, r.ok ? r.data : null)] as const;
      }),
    ).then((all) => live && setRelevant(new Set(all.filter(([, ok]) => ok).map(([id]) => id))));
    return () => void (live = false);
  }, [listKey, tick, shell.orders]);
  // the newest relevant refusal first — a stale one never queues ahead of a real one
  const e = [...list].sort((a, b) => b.queued_at - a.queued_at).find((x) => relevant.has(x.entry_id) && !shownHere(x, route));
  if (queue === null || e === undefined) return null;
  const discard = async () => {
    setBusy(true);
    await queue.discard(e.entry_id).catch(() => undefined);
    setBusy(false);
  };
  const newBill = async () => {
    setBusy(true);
    const { bill_order_id: _seen, ...rest } = copyPayload(e.payload as SubmitOrderPayload);
    void _seen;
    await shell.enqueue('SubmitOrder', rest, { label: e.label, ...(e.table_id === undefined ? {} : { table_id: e.table_id }), ...(e.seating_id === undefined ? {} : { seating_id: e.seating_id }) }).catch(() => undefined);
    await queue.discard(e.entry_id).catch(() => undefined);
    setBusy(false);
  };
  return (
    <div className="tk-banner tk-banner--warn" role="alert" data-queued-paid={e.entry_id}>
      <Ico name="warn" />
      <span className="grow">
        <b>{e.label}</b> · {t('held.bill_paid')}
      </span>
      <button type="button" className="btn btn--lg" disabled={busy} onClick={() => void discard()}>
        {t('held.discard')}
      </button>
      <button type="button" className="btn btn--lg btn--pri" disabled={busy} onClick={() => void newBill()}>
        {t('held.new_bill')}
      </button>
    </div>
  );
}
