import { piece } from '../../../../i18n';
import { useEffect, useState } from 'react';
import { newUlid } from '../../../../app/ulid';
import { navigate } from '../../../../app/router';
import { fill } from '../../../../i18n/en';
import { tableHref } from '../../shell/routes';
import { pageMapStore } from '../../tables/map/map-store';
import type { MapTile } from '../../tables/contracts';
import type { Draft, DraftStore, SeatingOrdersBody } from '../contracts';
import { createIdbDraftStore } from '../drafts/idb-drafts';
import { ORDER_FRAMES, SEATING_FRAMES } from '../table-view/refetch';
import { useHashRoute } from '../../../../app/router';
import { t } from '../../../../i18n';
import { Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import type { QueueEntry, SubmitOrderPayload } from '../contracts';
import { queueOf } from './enqueue';
import { copyPayload } from './QueueLog';
import type { BranchConfig } from '@pos/events';
import type { Shell } from '../../shell/hooks';
import type { Enqueue } from '../../tables/contracts';
import { refusalText } from '../send/send';

// ⚠️ 02b v1.0.40 S6b-6 (lead 2026-12-02, DESK QA6 R6-2 MAJOR): a round queued offline that the hub refused on sync
// because the bill the tablet saw was paid meanwhile (409 BILL_NOT_OPEN, S6b-5) is NEVER dropped silently. Whatever
// screen the waiter is on, the tablet says "This bill was paid — round not added" with the round's table and the two
// choices of a live refusal: Discard (it leaves the queue log) or Start a new bill (the round goes again as a new bill
// of that seating — fresh ids, no `bill_order_id` — and leaves the log). Until the waiter chooses it stays here and in
// the queue log. QA: T2 and T11, 2 of 2.

// ⚠️ 02b QA19-33 (MAJOR, owner ruling): the whole bill paid on a counter closes the seating — the replay is refused
// 409 TABLE_NEEDS_CLEANING, not BILL_NOT_OPEN, and lay in the queue log with no card. Both are a paid refusal; a dine-in
// round refused TABLE_SEATING_CHANGED (the table cleaned meanwhile) is a refused round too. The card follows the table
// as it is now: its seating still there → "T9's bill was paid before this round reached the kitchen · 1 × Kheer not
// sent · Start a new bill on T9 / Discard"; the table free → "T9 was cleared … · Seat T9 again / Discard" (a free-table
// draft with the round's lines, the table opened to seat it). The hub never opens the new bill by itself. Until the
// waiter chooses, the round is "1 order not sent" on the tile and listed in Held.
export const PAID_CODES: ReadonlySet<string> = new Set(['BILL_NOT_OPEN', 'TABLE_NEEDS_CLEANING']);

/** a queued round the hub refused because its bill was paid (the queue log's entries with those codes) */
export const paidRefusals = (log: readonly QueueEntry[]): QueueEntry[] => log.filter((e) => e.state === 'log' && e.command_type === 'SubmitOrder' && PAID_CODES.has(e.log_reason ?? ''));

/** QA19-33: every refused dine-in round the waiter still has to decide on (paid, or its table cleaned meanwhile) */
export const refusedRounds = (log: readonly QueueEntry[]): QueueEntry[] =>
  log.filter(
    (e) =>
      e.state === 'log' &&
      e.command_type === 'SubmitOrder' &&
      (PAID_CODES.has(e.log_reason ?? '') || (e.log_reason === 'TABLE_SEATING_CHANGED' && (e.payload as { order_type?: string } | null)?.order_type === 'dine_in')),
  );

type MenuNames = { items?: Array<{ item_id: string; name: string; variant_name?: string | null }>; deals?: Array<{ deal_id: string; name: string }> } | null;

/** QA19-33: the round's lines as the card says them ("1 × Kheer, 2 × Garlic Naan") */
export function roundLines(e: QueueEntry, menu: MenuNames): string {
  const lines = (e.payload as { lines?: Array<{ item_id?: string; deal_id?: string; quantity?: number }> } | null)?.lines ?? [];
  const name = (l: { item_id?: string; deal_id?: string }) => {
    const item = l.item_id === undefined ? undefined : menu?.items?.find((i) => i.item_id === l.item_id);
    if (item !== undefined) return item.variant_name ? `${item.name} ${item.variant_name}` : item.name;
    const deal = l.deal_id === undefined ? undefined : menu?.deals?.find((d) => d.deal_id === l.deal_id);
    return deal?.name ?? t('queue.item');
  };
  return lines.map((l) => piece(`${l.quantity ?? 1} × ${name(l)}`)).join(', ');
}

/**
 * QA19-33: which card the round gets, by its table now — 'paid' (its seating is still the table's: a new bill on it),
 * 'free' (the table is free: seat it again), null (another party sat down: no card; it stays in Held and the queue log).
 * No map read yet: by the refusal's code.
 */
export function roundCard(e: QueueEntry, tile: Pick<MapTile, 'state' | 'seating_id'> | null): 'paid' | 'free' | null {
  if (tile === null) return PAID_CODES.has(e.log_reason ?? '') ? 'paid' : null;
  if (tile.state === 'FREE') return 'free';
  return tile.seating_id !== null && tile.seating_id === seatingOf(e) ? 'paid' : null;
}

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

/**
 * S6b-6 "Start a new bill on T9": the refused round goes again as a new bill of that seating (fresh ids, no
 * bill_order_id), live; sent or queued → it leaves the queue log. ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no
 * silent failures): refused, needs the hub or failed → the reason on screen and the round stays (it was discarded with
 * the answer dropped).
 */
export async function startNewBill(
  o: { enqueue: Enqueue; toasts: Pick<Shell['toasts'], 'show'>; config: BranchConfig | null; utcOffsetMs: number },
  discard: (entry_id: string) => Promise<void>,
  e: QueueEntry,
): Promise<void> {
  const { bill_order_id: _seen, ...rest } = copyPayload(e.payload as SubmitOrderPayload);
  void _seen;
  const r = await o.enqueue('SubmitOrder', rest, { label: e.label, ...(e.table_id === undefined ? {} : { table_id: e.table_id }), ...(e.seating_id === undefined ? {} : { seating_id: e.seating_id }), ...(e.cart_sum === undefined ? {} : { cart_sum: e.cart_sum }) }).catch(() => null);
  if (r === null) return o.toasts.show({ text: t('send.failed'), tone: 'warn' });
  if (r.status === 'refused' || r.status === 'needs_hub') {
    const outcome = r.status === 'refused' ? { kind: 'refused' as const, error: r.error } : { kind: 'needs_hub' as const };
    return o.toasts.show({ text: o.config === null ? t('send.failed') : refusalText(o.config, outcome, o.utcOffsetMs), tone: 'warn' });
  }
  await discard(e.entry_id).catch(() => undefined); // the round went: its log copy leaves (best effort, as Discard)
}

/** QA19-33: the table's name and its tile now (the page's map store; null before its first read) */
function useTileOf(): (table_id: string | undefined) => MapTile | null {
  const shell = useShell();
  const store = pageMapStore(shell.live);
  const [, setTick] = useState(0);
  useEffect(() => store?.subscribe(() => setTick((n) => n + 1)), [store]);
  return (table_id) => (table_id === undefined ? null : (store?.tile(table_id) ?? null));
}

/**
 * QA19-33: one refused round's card — the shell's banner and the Held list show the same one. `kind` from roundCard;
 * null = another party sat down meanwhile (Discard only; the queue log still offers its copy).
 */
export function RefusedRound({ e, kind, tile, drafts }: { e: QueueEntry; kind: 'paid' | 'free' | null; tile: MapTile | null; drafts?: DraftStore }) {
  const shell = useShell();
  const queue = queueOf(shell.enqueue);
  const [busy, setBusy] = useState(false);
  if (queue === null) return null;
  const table = tile?.name ?? e.label;
  const lines = roundLines(e, shell.config.snapshot() as MenuNames);
  const discard = async () => {
    setBusy(true);
    await queue.discard(e.entry_id).catch(() => undefined);
    setBusy(false);
  };
  // the waiter's choice: the round goes again as a new bill of that seating (fresh ids, no bill_order_id), live
  const newBill = async () => {
    setBusy(true);
    await startNewBill({ enqueue: shell.enqueue, toasts: shell.toasts, config: shell.config.snapshot(), utcOffsetMs: shell.clock.utcOffsetMs }, (id) => queue.discard(id), e);
    setBusy(false);
  };
  // the table is free: its lines become the table's free-table draft, and the table opens to seat it
  const seatAgain = async () => {
    const me = shell.me;
    const table_id = e.table_id ?? (e.payload as { table_id?: string } | null)?.table_id;
    if (me === null || table_id === undefined) return;
    setBusy(true);
    const { bill_order_id: _seen, seating_id: _s, ...rest } = copyPayload(e.payload as SubmitOrderPayload);
    void _seen;
    void _s;
    const draft: Draft = {
      draft_id: newUlid(),
      device_id: shell.device.id,
      staff_id: me.staff_id,
      order_type: 'dine_in',
      table_id,
      free_table: true,
      party_size: tile?.seats ?? 1,
      cart: { copy_of: rest, from_entry_id: e.entry_id },
      updated_at: Math.floor(shell.clock.nowMs()),
      held: false,
    };
    try {
      await (drafts ?? createIdbDraftStore()).put(draft);
    } catch {
      setBusy(false);
      return shell.toasts.show({ tone: 'warn', text: t('queue.copy_failed') });
    }
    await queue.discard(e.entry_id).catch(() => undefined);
    setBusy(false);
    navigate(tableHref(table_id, null));
  };
  const head = kind === 'free' ? t('held.r.cleared') : t('held.r.paid');
  return (
    <div className="tk-banner tk-banner--warn" role="alert" data-queued-paid={e.entry_id}>
      <Ico name="warn" />
      <span className="grow">
        <b>{fill(head, { table })}</b> · {fill(t('held.r.not_sent'), { lines })}
      </span>
      <button type="button" className="btn btn--lg" disabled={busy} onClick={() => void discard()}>
        {t('held.discard')}
      </button>
      {kind === 'paid' && (
        <button type="button" className="btn btn--lg btn--pri" disabled={busy} onClick={() => void newBill()}>
          {fill(t('held.r.new_bill'), { table })}
        </button>
      )}
      {kind === 'free' && (
        <button type="button" className="btn btn--lg btn--pri" disabled={busy} onClick={() => void seatAgain()}>
          {fill(t('held.r.seat_again'), { table })}
        </button>
      )}
    </div>
  );
}

/** QA19-33: the refused rounds of this device, each with its card kind (for Held) */
export function useRefusedRounds(): Array<{ e: QueueEntry; kind: 'paid' | 'free' | null; tile: MapTile | null }> {
  const shell = useShell();
  const queue = queueOf(shell.enqueue);
  const tileOf = useTileOf();
  const [list, setList] = useState<QueueEntry[]>(() => (queue === null ? [] : refusedRounds(queue.log())));
  useEffect(() => {
    if (queue === null) return;
    const read = () => setList(refusedRounds(queue.log()));
    read();
    return queue.subscribe(read);
  }, [queue]);
  return list.map((e) => {
    const tile = tileOf(e.table_id);
    return { e, kind: roundCard(e, tile), tile };
  });
}

export function QueuedPaidNotice() {
  const shell = useShell();
  const queue = queueOf(shell.enqueue);
  const rounds = useRefusedRounds();
  const route = useHashRoute();
  // QA7-13: each paid refusal's seating read again (on mount, on the queue and on order / seating frames); stale ones hide
  const [relevant, setRelevant] = useState<ReadonlySet<string>>(() => new Set());
  const [tick, setTick] = useState(0);
  useEffect(
    () =>
      shell.live.subscribe((m) => {
        if (m.kind === 'catch_up' || (m.kind === 'event' && (ORDER_FRAMES.has(m.event.event_type) || SEATING_FRAMES.has(m.event.event_type) || m.event.event_type === 'OrderPlaced'))) setTick((n) => n + 1);
      }),
    [shell.live],
  );
  const paid = rounds.filter((r) => r.kind === 'paid').map((r) => r.e);
  const listKey = paid.map((x) => x.entry_id).join(',');
  useEffect(() => {
    let live = true;
    void Promise.all(
      paid.map(async (x) => {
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
  const r = [...rounds]
    .sort((a, b) => b.e.queued_at - a.e.queued_at)
    .find((x) => (x.kind === 'free' || (x.kind === 'paid' && relevant.has(x.e.entry_id))) && !shownHere(x.e, route));
  if (queue === null || r === undefined) return null;
  return <RefusedRound e={r.e} kind={r.kind} tile={r.tile} />;
}
