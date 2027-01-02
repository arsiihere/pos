import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { HubError } from '../../../../api/hub-admin';
import { timeText } from '../../../alerts/labels';
import { askedByText } from '../../../alerts/waiting-for';
import { Ico, type IconName } from '../../../alerts/ui';
import { billingApi } from '../../../billing/api';
import { BILL_LIST_FRAMES } from '../../../billing/frames';
import { latestRead } from '../../../desk/latest-read';
import { useLiveRefetch } from '../../orders/lists/OpenOrders';
import type { BillView } from '../../../billing/contracts';
import { pendingVoidsOf } from '../../../voids/pending';
import { pendingCompsOf } from '../../orders/actions/pending-comps';
import { followCheckBill } from '../../../print/check-bill';
import type { MarkServedResult, SeatingOrder } from '../../orders/contracts';
import { lateText } from '../../orders/late/late-now';
import { money, MONEY_DIR } from '../../orders/money';
import { useShell, type Shell } from '../../shell/hooks';
import type { MapTile, SeatingRef } from '../contracts';
import { tableErrorKey } from '../errors';
import { billHold } from './bill-hold';
import type { MoreId } from './more-model';
import { judgePendingAsk, PAGE_SESSION, pendingAsks, type PendingAsk } from './pending-ask';
import type { DishEntry, DishGroup, PromiseBox, ReadyServe, ServeGroups, Slot } from './u3-model';
import { liveRounds } from './u3-model';
import { withYouText } from '../map/FloorTile';

// ⚠️ 02a v1.1.15 §8 DN-22 / §3.13 DN-19c (desk lead U3 brief): the drawn parts of the U3 table sheet — the promise box,
// the lock and approval cards, the four slots, the "Served all n" bar and the bill part (cash / card, Pay at the
// counter, the 5 s ask with Undo, Print check bill). TableSheet owns the state; these draw and send.

const MIN = 60_000;

// ------------------------------------------------------------------------------------------- the promise box (#114)

export function PromiseView({ box, offset, onUndoAsk, groups = null, pays = null }: { box: PromiseBox; offset: number; /** 02q §3.11: how the guests said they pay */ pays?: string | null; onUndoAsk?: () => void; groups?: ServeGroups | null }) {
  const at = (ms: number) => timeText(ms, offset);
  // ⚠️ 02a v1.1.31 DN-94 (QA23-1, QA23-9): the box lists exactly the dishes its heading counts (serveGroups): "With you"
  // = what the Pass handed over; "Food ready at the pass" = what is still there; the counter's alone = the counter's.
  // The other places get a row of their own ("Ready at the counter · …"); the dishes still at the Pass are their own
  // section under the box (AtPassRow, DN-96), so nothing is listed under the wrong heading and Served all n adds up
  // from what is on screen.
  const main: DishGroup | null = groups === null ? null : groups.legacy ? (box.kind === 'with_you' || box.kind === 'ready' ? groups.with_you : null) : box.kind === 'with_you' ? groups.with_you : box.kind === 'ready' ? (box.drinks === true ? groups.counter : groups.at_pass) : null;
  const names = main?.names ?? '';
  const rows: Array<{ key: string; k: MessageKey; g: DishGroup }> =
    groups === null || main === null || groups.legacy
      ? []
      : [
          { key: 'with_you', k: 'dn.prom.row_with_you' as MessageKey, g: groups.with_you },
          { key: 'counter', k: 'dn.prom.row_counter' as MessageKey, g: groups.counter },
        ].filter((r) => r.g !== main && r.g.dishes > 0);
  const { tone, icon, k, b, s } = ((): { tone: string; icon: IconName; k: string; b: string; s: string | null } => {
    switch (box.kind) {
      // ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): the 5 s hold — "Asking… · Undo", never "the counter has it"
      case 'asking':
        return { tone: 'info', icon: 'receipt', k: t('dn.prom.asking_k'), b: t('dn.prom.asking'), s: null };
      case 'late':
        return { tone: 'late', icon: 'warn', k: fill(t('dn.prom.late_k'), { t: at(box.due_ms) }), b: box.dish === undefined ? fill(t('dn.prom.late'), { n: String(box.minutes) }) : lateText({ name: box.dish, minutes: box.minutes }), s: t('dn.prom.late_s') };
      case 'ready':
        // ⚠️ 02a v1.1.20 DN-57 (QA14-13): the counter's items, never "Food ready at the pass"
        // ⚠️ 02a v1.1.29 DN-86 (QA21-4): the tile's Pass Ready dishes; "The rest is still cooking" while a round cooks
        return { tone: 'ready', icon: 'tray', k: t(box.drinks === true ? 'dn.prom.drinks_k' : 'dn.prom.ready_k'), b: fill(t('dn.prom.ready'), { n: String(box.dishes) }), s: t((box.cooking ?? 0) > 0 ? 'dn.prom.part_s' : 'dn.prom.ready_s') };
      // ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): handed over at the Pass — "With you · serve now" / "With you · 1 round cooking"
      case 'with_you':
        return { tone: 'ready', icon: 'tray', k: `${t('dn.st.with_you')} · ${withYouText(box.cooking)}`, b: fill(t('dn.prom.ready'), { n: String(box.dishes) }), s: t('dn.prom.with_you_s') };
      case 'bill':
        return {
          tone: 'info',
          icon: 'receipt',
          k: fill(t('dn.prom.bill_k'), { t: at(box.asked_at) }),
          b: fill(t('dn.prom.bill'), { n: String(box.minutes) }),
          s: pays !== null ? fill(t('billing.desk.asked_mode'), { mode: pays }) : box.printed ? t('dn.prom.bill_s_printed') : t('dn.prom.bill_s'),
        };
      case 'together':
        return {
          tone: 'ok',
          icon: 'clock',
          k: box.karahi ? t('dn.prom.karahi_k') : t('dn.prom.together_k'),
          b: at(box.at_ms),
          // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): a plain held round says "Held", never "Naan waits"
          s: box.karahi ? t('dn.prom.karahi_s') : fill(t(box.held ? 'dn.prom.held_s' : 'dn.prom.in'), { n: String(box.minutes) }),
        };
    }
  })();
  return (
    <div className={`dn-prom${tone === 'ok' ? '' : ` dn-prom--${tone}`}`} role="status" data-promise={box.kind}>
      <span className="dn-prom__ic">
        <Ico name={icon} />
      </span>
      <div className="dn-prom__t">
        <small>{k}</small>
        <b className={box.kind === 'together' ? 'num' : 'num num--line'} dir={box.kind === 'together' ? 'ltr' : undefined}>
          {b}
        </b>
        {/* ⚠️ 02a QA19-35: which dishes are ready ("1 × Lassi, 1 × Soft drink"), not only how many */}
        {(box.kind === 'ready' || box.kind === 'with_you') && names !== '' && (
          <span className="sub" data-ready-names="">
            {names}
          </span>
        )}
        {s !== null && <span className="sub">{s}</span>}
        {rows.map((r) => (
          <span key={r.key} className="sub" data-box-row={r.key}>
            {fill(t(r.k), { n: String(r.g.dishes), names: r.g.names })}
          </span>
        ))}
      </div>
      {box.kind === 'asking' && onUndoAsk !== undefined && (
        <button type="button" className="btn btn--tone c-bill" data-undo-ask="" onClick={onUndoAsk}>
          {t('dn.bl.undo')}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- lock / approval (#119, #120)

export function LockCard({ name }: { name: string }) {
  return (
    <div className="dn-lock" role="status" data-lock-card="">
      <Ico name="lock" />
      <div>
        <b>{fill(t('dn.lk.t'), { name })}</b>
        <span>{t('dn.lk.s')}</span>
      </div>
    </div>
  );
}

/** #120: the seating's first waiting void (04 pending-voids, the store the rounds already read); Take back for the asker. */
export function ApprovalCard({ orders, onChanged }: { orders: readonly SeatingOrder[]; onChanged(): void }) {
  const shell = useShell();
  const store = pendingVoidsOf(shell);
  useSyncExternalStore(store.subscribe, store.version);
  // ⚠️ 02a v1.1.33 DN-101 (QA25T-9): a comp waiting for a manager has the card too (DN-22: "a void / comp of this
  // seating waits"), so it shows at the top of the sheet as the void's does — never only under its line
  const comps = pendingCompsOf(shell);
  useSyncExternalStore(comps.subscribe, comps.version);
  const [busy, setBusy] = useState(false);
  const lines = liveRounds(orders).flatMap((o) => o.lines);
  const found = lines.map((l) => ({ line: l, pending: store.forLine(l.order_item_id) })).find((x) => x.pending !== null && x.pending.order_item_id === x.line.order_item_id);
  const comp = found === undefined ? lines.map((l) => ({ line: l, waiting: comps.forLine(l) })).find((x) => x.waiting !== null) : undefined;
  const card =
    found !== undefined && found.pending !== null
      ? {
          alert_id: found.pending.alert_id,
          title: fill(t('dn.ap.t'), { units: String(found.pending.units), item: found.line.name }),
          mine: shell.me !== null && found.pending.requester_staff_id === shell.me.staff_id,
          asker: (shell.me !== null && found.pending.requester_staff_id === shell.me.staff_id ? shell.me.name : store.nameOf(found.pending.requester_staff_id)) ?? '',
          waiting: found.pending.waiting_for, // ⚠️ 01d v1.3.41 QA26-5
          forget: () => store.forget(found.pending!.alert_id),
        }
      : comp !== undefined && comp.waiting !== null
        ? {
            alert_id: comp.waiting.alert_id,
            title: fill(t('dn.ap.comp'), { units: String(comp.waiting.units ?? comp.line.live_units), item: comp.line.name }),
            mine: comps.isMine(comp.waiting.alert_id),
            // ⚠️ 01d v1.3.41 QA26-5: the hub names the requester ("Asked by Bilal"), never "Someone"
            asker: comp.waiting.requester_name ?? (comps.isMine(comp.waiting.alert_id) ? (shell.me?.name ?? '') : ''),
            waiting: comp.waiting.waiting_for,
            forget: () => comps.forget(comp.waiting!.alert_id),
          }
        : null;
  if (card === null) return null;
  const takeBack = async () => {
    if (busy) return;
    setBusy(true);
    const answer = await shell.api.command('WithdrawRequest', { alert_id: card.alert_id });
    setBusy(false);
    if (answer.ok || (answer.error.kind === 'api' && answer.error.code === 'REQUEST_NOT_PENDING')) card.forget();
    else shell.toasts.show({ text: t(tableErrorKey(answer.error)), tone: 'warn' });
    onChanged();
  };
  return (
    <div className="dn-ap" role="status" data-approval={card.alert_id}>
      <Ico name="shield" />
      <div>
        <b>{card.title}</b>
        <small>{askedByText(card.asker, card.waiting)}</small>
      </div>
      {card.mine && (
        <button type="button" className="btn" disabled={busy} onClick={() => void takeBack()}>
          {t('dn.ap.take_back')}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- the four slots (#113)

// ⚠️ 02a v1.1.18 DN-48: a paid seating's Clean slot; its Add slot reads "Start a new bill" (slotWord)
const SLOT_ICON: Record<Slot['id'], IconName> = { add: 'bowl', serve: 'tray', bill: 'receipt', more: 'down', clean: 'checkc' };
const SLOT_WORD: Record<Slot['id'], MessageKey> = { add: 'dn.sl.add', serve: 'dn.sl.serve', bill: 'dn.sl.bill', more: 'dn.sl.more', clean: 'dn.sl.clean' };
const slotWord = (slot: Slot): string => t(slot.sub.kind === 'new_bill' ? 'held.new_bill' : SLOT_WORD[slot.id]);

function subText(slot: Slot): string {
  const s = slot.sub;
  switch (s.kind) {
    case 'add':
      return t('dn.sl.add_sub');
    case 'add_locked':
      return fill(t('dn.sl.add_locked'), { name: s.name });
    case 'add_off':
      return s.action?.off !== null && s.action?.off !== undefined ? t(s.action.off) : t('dn.sl.add_view');
    case 'new_bill':
      return t('dn.sl.new_bill_sub');
    case 'bill_paid':
      return t('dn.sl.paid');
    case 'clean':
      return s.n > 0 ? fill(t('dn.sl.clean_n'), { n: String(s.n) }) : t('dn.sl.clean_sub');
    case 'serve':
      return fill(t('dn.sl.serve_n'), { n: String(s.n) });
    case 'serve_pass':
      return fill(t('dn.sl.serve_pass'), { n: String(s.n) }); // ⚠️ 02a v1.1.33 DN-101
    case 'serve_none':
      return t('dn.sl.serve_none');
    case 'bill':
      return t('dn.sl.bill_sub');
    case 'bill_asked':
      return fill(t('dn.sl.bill_asked'), { n: String(s.minutes) });
    case 'bill_asking':
      return t('dn.sl.bill_asking');
    case 'bill_off':
      return t('dn.sl.bill_off');
    case 'bill_queued':
      return t('dn.sl.bill_queued');
    case 'more':
      // ⚠️ 02a v1.1.17 DN-40 (QA2 D2-29): the first rows this person can use now, never a fixed "move · join · give"
      if (s.rows !== undefined && s.rows.length > 0) return s.rows.slice(0, MORE_WORDS).map((id) => t(MORE_WORD[id])).join(' · ');
      if (s.off !== undefined && s.off !== null) return s.off.name === undefined ? t(s.off.key) : fill(t(s.off.key), { name: s.off.name });
      return t('dn.sl.more_sub');
  }
}

/** ⚠️ 02a v1.1.17 DN-40: More's sub-line names at most three rows, in the sheet's order */
const MORE_WORDS = 3;
const MORE_WORD: Record<MoreId, MessageKey> = {
  move: 'dn.sl.mw.move',
  join: 'dn.sl.mw.join',
  split: 'dn.sl.mw.split',
  give: 'dn.sl.mw.give',
  call: 'dn.sl.mw.call',
  phones: 'dn.sl.mw.phones',
  guests_left: 'dn.sl.mw.guests_left',
  cancel: 'dn.sl.mw.cancel',
  release_mine: 'dn.sl.mw.release_mine',
  release_other: 'dn.sl.mw.release_other',
};

const LONG_PRESS_MS = 500;

/**
 * #113: the four slots. The Add slot opens the order screen; its sub-line "aur 4 naan…" (its own button) or a long press
 * on Add opens Quick add (#116) — `onQuick` absent or Add greyed → a plain slot.
 */
export function SlotsRow({ slots, open, onTap, onQuick }: { slots: readonly Slot[]; open: Slot['id'] | null; onTap(slot: Slot): void; onQuick?: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longFired = useRef(false);
  const stop = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  return (
    <div className="dn-slots" role="group" aria-label={t('dn.sl.group')}>
      {slots.map((slot) => {
        const tone = slot.id === 'serve' && !slot.off ? ' dn-slot--ok' : slot.id === 'bill' && slot.sub.kind === 'bill_asked' ? ' dn-slot--bill' : '';
        if (slot.id === 'add' && onQuick !== undefined && !slot.off) {
          return (
            <div key={slot.id} className="dn-slot dn-slot--split" data-slot={slot.id}>
              <button
                type="button"
                className="dn-slot__main"
                onPointerDown={() => {
                  longFired.current = false;
                  stop();
                  timer.current = setTimeout(() => {
                    timer.current = null;
                    longFired.current = true;
                    onQuick();
                  }, LONG_PRESS_MS);
                }}
                onPointerUp={stop}
                onPointerLeave={stop}
                onPointerCancel={stop}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (longFired.current) {
                    longFired.current = false;
                    return;
                  }
                  onTap(slot);
                }}
              >
                <Ico name={SLOT_ICON[slot.id]} />
                {slotWord(slot)}
              </button>
              <button type="button" className="dn-slot__sub" data-quick-add-open="" onClick={onQuick}>
                {subText(slot)}
              </button>
            </div>
          );
        }
        return (
          <button
            key={slot.id}
            type="button"
            className={`dn-slot${tone}`}
            data-slot={slot.id}
            aria-disabled={slot.off ? 'true' : undefined}
            aria-expanded={slot.id === 'more' || slot.id === 'bill' || slot.id === 'serve' ? open === slot.id : undefined}
            onClick={() => onTap(slot)}
          >
            <Ico name={SLOT_ICON[slot.id]} />
            {slotWord(slot)}
            <small>{subText(slot)}</small>
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- Served all n (#115)

/** One `MarkServed` for exactly the ready lines (queueable, the one Enqueue); the toast names the table. One at a time. */
export function useServe(): { busy: boolean; serve(code: string, ready: ReadyServe, onServed: () => void, label?: string): Promise<void> } {
  const { enqueue, toasts } = useShell();
  const inflight = useRef(false);
  const [busy, setBusy] = useState(false);
  const serve = async (code: string, ready: ReadyServe, onServed: () => void, label?: string) => {
    if (inflight.current || ready.dishes === 0) return;
    inflight.current = true;
    setBusy(true);
    const r = await enqueue<MarkServedResult>('MarkServed', { lines: ready.lines }, { label: label ?? fill(t('dn.sv.all'), { n: String(ready.dishes), c: code }) });
    inflight.current = false;
    setBusy(false);
    if (r.status === 'refused') {
      const e = r.error;
      const weigh = e.kind === 'api' && e.code === 'ITEM_WRONG_STAGE' && e.details['stage'] === 'weight_pending';
      toasts.show({ text: weigh ? t('dn.sv.weigh') : t(tableErrorKey(e)), tone: 'warn' });
    } else if (r.status === 'queued') toasts.show({ text: t('tables.toast.queued'), tone: 'info' });
    else if (r.status === 'needs_hub') toasts.show({ text: t('tables.toast.needs_hub'), tone: 'warn' });
    else toasts.show({ text: fill(t('dn.sv.done'), { n: String(ready.dishes), c: r.result.table_label ?? code }), tone: 'ok' });
    onServed();
  };
  return { busy, serve };
}

export function ServeBar({ code, ready, busy, onServe }: { code: string; ready: ReadyServe; busy: boolean; onServe(): void }) {
  if (ready.dishes === 0) return null;
  return (
    <button type="button" className="dn-serve" data-serve-all="" aria-disabled={busy ? 'true' : undefined} onClick={onServe}>
      <Ico name="tray" />
      {fill(t('dn.sv.all'), { n: String(ready.dishes), c: code })}
    </button>
  );
}

// ------------------------------------------------------------------------------------------- Ready at the Pass (DN-96)

/**
 * ⚠️ 02a v1.1.31 DN-96 (QA23-1 with QA16-2: bulk vs deliberate): the dishes done and still at the Pass (not handed over)
 * are their own section, "Ready at the Pass · 1 × Mutton Karahi — Half", each with its own "Served (I took it)": the
 * deliberate QA16-2 case (the waiter took the Karahi while the Naan cooks). The tap sends MarkServed for exactly that
 * dish's lines (its `entry.lines`, `entry.units` = what it shows), which takes its card off the Pass. Never in Served all.
 */
export function AtPassRow({ group, canServe, busy, onServe }: { group: DishGroup; canServe: boolean; busy: boolean; onServe(entry: DishEntry): void }) {
  if (group.entries.length === 0) return null;
  return (
    <div className="dn-prom dn-prom--info" role="group" data-at-pass="">
      <span className="dn-prom__ic">
        <Ico name="tray" />
      </span>
      <div className="dn-prom__t">
        <small>{t('dn.prom.at_pass_k')}</small>
        {group.entries.map((e) => (
          // ⚠️ 02a v1.1.32 DN-99 (QA24-11 NIT): a flex row — the name takes the free width and wraps, the button keeps its
          // own width beside it (or wraps under it); never over the name (`.dn-prom__dish`, pulse-dine.css)
          <span key={e.name} className="sub dn-prom__dish" data-at-pass-dish={e.name}>
            <span className="dn-prom__dish-n" data-at-pass-name="">
              {fill(t('dn.prom.dish'), { n: String(e.units), name: e.name })}
            </span>
            {canServe && (
              <button type="button" className="btn" data-served-took="" aria-disabled={busy ? 'true' : undefined} onClick={() => onServe(e)}>
                {t('dn.prom.took')}
              </button>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- the 5 s ask (DN-19c)

/** The held ask of `seating` (DN-19c): repaints on start / send / Undo. */
export function useHeldAsk(seating_id: string | null): boolean {
  const hold = billHold();
  return useSyncExternalStore(hold.subscribe, () => (seating_id === null ? false : hold.pending(seating_id)));
}

/**
 * DN-19c: one tap holds `RequestBill` for 5 s (toast "Bill asked for G5 · Undo"); the hold sends it when the 5 s end,
 * at once on page hide / sheet close / navigation. The send is the normal enqueue: queued offline or on failure, a
 * refusal shown as a toast (the sheet may be gone by then). Returns false when nothing new was held (double tap).
 */
/** The normal enqueue of one RequestBill; a refusal / queue state as a toast (the sheet may be gone). Resolves true when the queue has it. */
function sendAsk(shell: Pick<Shell, 'enqueue' | 'toasts'>, code: string, seating: SeatingRef): Promise<boolean> {
  return shell
    .enqueue<{ requested: boolean }>('RequestBill', { table_id: seating.table_id, seating_id: seating.seating_id }, { table_id: seating.table_id, seating_id: seating.seating_id, label: `${t('sheet.act.bill')} · ${code}` })
    .then((r) => {
      if (r.status === 'refused') shell.toasts.show({ text: t(tableErrorKey(r.error)), tone: 'warn' });
      else if (r.status === 'queued') shell.toasts.show(r.logged === true ? { text: t('queue.in_log'), tone: 'warn' } : { text: t('tables.toast.queued'), tone: 'info' });
      else if (r.status === 'needs_hub') shell.toasts.show({ text: t('tables.toast.needs_hub'), tone: 'warn' });
      return true;
    });
}

/** ⚠️ 02a v1.1.17 DN-33 (QA2 D2-15): the Undo of each held ask (the toast's and the sheet's "Asking… · Undo") */
const undos = new Map<string, () => void>();

/** ⚠️ 02a v1.1.17 DN-33: Undo the ask this tablet holds for `seating_id` (as the toast's Undo); false when none is held. */
export function undoAsk(seating_id: string): boolean {
  const undo = undos.get(seating_id);
  if (undo === undefined || !billHold().pending(seating_id)) return false;
  undo();
  return true;
}

export function askForBill(shell: Pick<Shell, 'enqueue' | 'toasts'> & { clock?: Shell['clock'] }, code: string, seating: SeatingRef): boolean {
  const hold = billHold();
  const store = pendingAsks();
  const id = seating.seating_id;
  let written: Promise<void> = Promise.resolve();
  // ⚠️ 02a v1.1.15 DN-19d: the record goes once the queue has the ask, or on Undo (after its own write, never before)
  const forget = (): void => void written.then(() => store.remove(id)).catch(() => undefined);
  const send = (): void => {
    undos.delete(id);
    void sendAsk(shell, code, seating).then(forget, () => undefined);
  };
  const undo = (): void => {
    if (hold.undo(id)) {
      undos.delete(id);
      forget();
    }
  };
  if (!hold.start(id, send)) return false;
  undos.set(id, undo);
  // ⚠️ 02a v1.1.15 DN-19d: the pending ask is on disk before the toast shows (a failed write still holds and asks)
  // ⚠️ 05 v1.0.86 QA23-4: its time is shown, so it is stamped on the hub's clock (never the device's)
  written = store.put({ seating_id: id, table_id: seating.table_id, table_code: code, asked_at: shell.clock?.nowMs() ?? Date.now(), page: PAGE_SESSION }).catch(() => undefined);
  void written.then(() => {
    if (!hold.pending(id)) return; // already sent (the sheet closed at once): no Undo to offer
    shell.toasts.show({
      text: fill(t('dn.bl.asked_toast'), { c: code }),
      tone: 'ok',
      ms: 5_000,
      action: { label: t('dn.bl.undo'), run: undo },
    });
  });
  return true;
}

// ------------------------------------------------------------------------------------------- a lost hold (DN-19d)

/**
 * DN-19d: a pending ask this tablet wrote in an earlier page session and never sent (power cut / app killed inside the
 * 5 s). Read when the sheet opens: stale ones (seating closed, or already asked) are deleted; a live one shows "Bill not
 * asked yet" with Ask now. Never sent by itself.
 */
export function useLostAsk(tile: Pick<MapTile, 'table_id' | 'seating_id' | 'bill_requested_at' | 'state'> | null): PendingAsk | null {
  const [ask, setAsk] = useState<PendingAsk | null>(null);
  const table_id = tile?.table_id ?? null;
  const seating_id = tile?.seating_id ?? null;
  const bill_requested_at = tile?.bill_requested_at ?? null;
  const state = tile?.state ?? null;
  useEffect(() => {
    let live = true;
    if (table_id === null || state === null) {
      setAsk(null);
      return;
    }
    const store = pendingAsks();
    void store
      .list()
      .then(async (all) => {
        let shown: PendingAsk | null = null;
        for (const a of all) {
          if (a.seating_id !== seating_id && a.table_id !== table_id) continue;
          const verdict = judgePendingAsk(a, { table_id, seating_id, bill_requested_at, state });
          if (verdict === 'stale') await store.remove(a.seating_id);
          else if (verdict === 'show') shown = a;
        }
        if (live) setAsk(shown);
      })
      .catch(() => undefined);
    return () => void (live = false);
  }, [table_id, seating_id, bill_requested_at, state]);
  return ask;
}

export function LostAsk({ ask, offset, onDone }: { ask: PendingAsk; offset: number; onDone: () => void }) {
  const shell = useShell();
  const flight = useRef(false);
  const [busy, setBusy] = useState(false);
  const now = () => {
    if (flight.current) return; // a double tap → one ask
    flight.current = true;
    setBusy(true);
    void sendAsk(shell, ask.table_code, { table_id: ask.table_id, seating_id: ask.seating_id })
      .then(
        () => pendingAsks().remove(ask.seating_id).catch(() => undefined),
        () => undefined,
      )
      .then(onDone);
  };
  return (
    <div className="dn-prom dn-prom--late dn-lost" data-lost-ask={ask.seating_id} role="status">
      <span className="dn-prom__ic">
        <Ico name="receipt" />
      </span>
      <div className="dn-prom__t">
        <b className="dn-lost__t">{t('dn.bl.lost_t')}</b>
        <span className="sub">{fill(t('dn.bl.lost_s'), { time: timeText(ask.asked_at, offset) })}</span>
      </div>
      <button type="button" className="btn btn--tone c-bill" data-ask-now="" aria-disabled={busy ? 'true' : undefined} onClick={now}>
        {t('dn.bl.ask_now')}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- the bill part (D3)

export interface BillPartProps {
  code: string;
  seating: SeatingRef;
  /** the seating already asked (the tile's bill_requested_at, or the ask this tablet holds) */
  asked: boolean;
  /** the Bill slot's own action is off (no take-order, no orders) */
  canAsk: boolean;
}

/** 05 bill view totals at a class: the active mode of that class with the lowest due (the desk's own per-mode figure). */
function totalOf(view: BillView | null, cls: 'cash' | 'digital'): { total: number; rate: number | null } | null {
  const modes = (view?.totals_by_mode ?? []).filter((m) => m.class === cls && m.total_minor !== null);
  if (modes.length === 0) return null;
  const m = modes[0]!;
  return { total: m.total_minor as number, rate: m.tax_rate_bp };
}

export function BillPart({ code, seating, asked, canAsk }: BillPartProps) {
  const shell = useShell();
  const api = useMemo(() => billingApi(shell.api), [shell.api]);
  const [view, setView] = useState<BillView | null>(null);
  const [printing, setPrinting] = useState(false);
  const printFlight = useRef(false);
  const seatingId = seating.seating_id;
  // ⚠️ 05 v1.0.93 D7F-2: the totals are read again on every bill / order / table frame (a line removed, a round
  // added, a discount) — never the totals of the first read (Rs 3,828 / 3,465 kept for a Rs 2,550 bill); the
  // newest-started read wins (IQ25-2)
  const reads = useMemo(() => latestRead(), [seatingId]);
  const alive = useRef(true);
  const load = useCallback(() => {
    const ticket = reads.start();
    void api.bill({ seating_id: seatingId }).then((answer) => {
      if (alive.current && answer.ok && reads.fresh(ticket)) setView(answer.data);
    });
  }, [api, seatingId, reads]);
  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);
  useLiveRefetch(shell.live, load, BILL_LIST_FRAMES);
  const cash = totalOf(view, 'cash');
  const card = totalOf(view, 'digital');
  // ⚠️ 02a v1.1.19 DN-55 (QA13-22 MINOR): this part's own ask is never "asked again": the first tap holds the ask (its
  // Undo toast); a second tap on a slow link (before or after the re-render) sends nothing and keeps that toast; the
  // "Asked again?" note is only for an ask made before (the hub's, or another device's)
  const askedHere = useRef(false);
  const [mine, setMine] = useState(false);
  const wasAsked = useRef(asked);
  // ⚠️ 02a v1.1.20 DN-61 (QA14 NIT): "Asked again?" only after a real second ask — a tap on Ask while the bill is asked
  const [again, setAgain] = useState(false);
  useEffect(() => {
    // Undo (or the ask gone): a new tap asks again
    if (wasAsked.current && !asked) {
      askedHere.current = false;
      setMine(false);
      setAgain(false);
    }
    wasAsked.current = asked;
  }, [asked]);
  const ask = () => {
    if (askedHere.current) return;
    if (asked) {
      shell.toasts.show({ text: t('dn.bl.asked_again'), tone: 'info' });
      setAgain(true);
      return;
    }
    askedHere.current = true;
    setMine(true);
    if (!askForBill(shell, code, seating)) {
      // no ask started (already held): the button stays live
      askedHere.current = false;
      setMine(false);
    }
  };
  // 05 v1.0.64 D3: the desk's bill_ref for a dine-in seating; never part of the ask; not queueable ("Needs the hub")
  const print = async () => {
    if (printFlight.current) return;
    if (!shell.online) {
      shell.toasts.show({ text: t('tables.toast.needs_hub'), tone: 'warn' });
      return;
    }
    printFlight.current = true;
    setPrinting(true);
    const answer = await api.printCheckBill({ bill_ref: { seating_id: seatingId } });
    printFlight.current = false;
    setPrinting(false);
    if (!answer.ok) {
      shell.toasts.show({ text: checkBillRefusal(answer.error), tone: 'warn' });
      return;
    }
    // ⚠️ 05 v1.0.71 QA13-7: never "Printed" from the reply (it only means queued) — "sent", then the printer's answer
    followCheckBill(shell, answer.data, async () => {
      const b = await api.bill({ seating_id: seatingId });
      return b.ok ? (b.data.prints ?? null) : null;
    }, { noPrinter: t('dn.bl.no_printer') });
  };
  const rate = (r: number | null) => (r === null ? null : fill(t('dn.bl.tax'), { n: String(r / 100) }));
  return (
    <div className="dn-bill" data-bill-part="">
      {(cash !== null || card !== null) && (
        <div className="dn-pay">
          {cash !== null && (
            <div data-pay="cash">
              <b>{t('dn.bl.cash')}</b>
              <span className="money num" dir={MONEY_DIR}>
                {money(cash.total)}
              </span>
              {rate(cash.rate) !== null && <small>{rate(cash.rate)}</small>}
            </div>
          )}
          {card !== null && (
            <div data-pay="card">
              <b>{t('dn.bl.card')}</b>
              <span className="money num" dir={MONEY_DIR}>
                {money(card.total)}
              </span>
              {rate(card.rate) !== null && <small>{rate(card.rate)}</small>}
            </div>
          )}
        </div>
      )}
      <div className="dn-counter">
        <Ico name="user" />
        <div>
          <b>{t('dn.bl.counter')}</b>
          {cash !== null && card !== null && <small>{fill(t('dn.bl.counter_sub'), { m: money(cash.total), c: money(card.total) })}</small>}
        </div>
      </div>
      {asked && !mine && again && (
        <div className="dn-note">
          <Ico name="info" />
          <span>{t('dn.bl.asked_again')}</span>
        </div>
      )}
      <div className="dn-bill__acts">
        <button type="button" className="btn btn--tone c-bill" data-ask-bill="" aria-disabled={!canAsk || asked ? 'true' : undefined} onClick={canAsk ? ask : undefined}>
          <Ico name="receipt" />
          {t('dn.bl.ask')}
        </button>
        <button type="button" className="btn" data-print-check="" aria-disabled={printing || !shell.online ? 'true' : undefined} onClick={() => void print()}>
          <Ico name="receipt" />
          {t('dn.bl.print')}
          <small>{shell.online ? t('dn.bl.print_where') : t('tables.toast.needs_hub')}</small>
        </button>
      </div>
    </div>
  );
}

/** D3: a PrintCheckBill refusal on the tablet, never a raw code. */
function checkBillRefusal(e: HubError): string {
  if (e.kind === 'api' && e.code === 'BILL_NOT_OPEN') return t('dn.bl.paid');
  if (e.kind !== 'api') return t('tables.toast.needs_hub');
  return t(tableErrorKey(e));
}

export const minutesSince = (ms: number, now: number): number => Math.max(0, Math.floor((now - ms) / MIN));
