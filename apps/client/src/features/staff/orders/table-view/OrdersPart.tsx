// owned by lane T, task 27a3 (was the W0.6 stub)
import { configForType } from '@pos/events';
import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { currentBillOrders, paidStillCooking, sheetRounds } from './current-bill';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { useShell } from '../../shell/hooks';
import { matchStaffRoute } from '../../shell/routes';
import type { MapTile, OrdersPartProps, TableMapBody } from '../../tables/contracts';
import { CompItPrompt } from '../actions/CompItPrompt';
import { CompWaiting } from '../actions/CompWaiting';
import { usePendingRefund, usePendingVoidsRead } from '../../../voids/pending';
import { VoidWaiting } from '../../../voids/VoidWaiting';
import type { CompItSource } from '../actions/pending-comps';
import { sendAsNewItem } from '../actions/SendBackSheet';
import { useDrafts } from '../order-screen/OrderScreen';
import { onCompItSent, startCompItCart } from '../send/send';
import type { MarkServedPayload, OrdersCatchUp, SeatingLine, SeatingOrder, SeatingOrdersBody, SubmitOrderPayload } from '../contracts';
import { LateCard } from '../late/LateCard';
import { releasable } from '../late/ReleaseSheet';
import { lateCards, LateAlertsContext, type SlipRef } from '../late/late-groups';
import { lateMoreOf, lateNowOf } from '../late/late-now';
import { money, MONEY_DIR } from '../money';
import { queueOf } from '../queue/enqueue';
import { MarkServedSheet } from '../actions/MarkServedSheet';
import { enqueueMeta, LineActions, servedCandidatesOf, showEnqueued, type LineOrder } from '../view/LineActions';
import { isServed, isWeightPending } from '../view/stage';
import { concerns, createLiveReader, idsOf, ORDER_FRAMES, SEATING_FRAMES, type LiveReader } from './refetch';
import { allServed, QueuedRound, Round } from './Round';
import { ZoneUndo } from './ZoneUndo';
import { groupParts } from '../view/parts';
import { paidState } from '../../tables/paid-state';
import { preTicked, serveWhere } from '../../tables/sheet/u3-model';

// 02b v1.0.11 §8 Table view, Zone items, Late cards (02-S06 TableView*, ZoneUndo*, 02b-C04): the orders part of 02a's
// table sheet for one seating — late cards on top (O18 / Q-10), then "Orders · n orders · Rs total · + n to weigh",
// the rounds (by time and person, #36) and, on the selected line, its actions (27a1 / 27a2) and the zone Undo. The
// seating's orders come from `seating-orders`, read again on frames (Q-6, refetch.ts). Offline: rounds still in the
// device queue are drawn dashed "Waiting to send", Mark served queues, and the header says "Updated {time}".

/** E-7: the order screen (26d) announces each comp-it line once its round is sent or queued. */
const COMP_IT_SOURCE: CompItSource = { subscribe: onCompItSent };

const tilesOf = (body: unknown): MapTile[] => {
  const map = body as TableMapBody | undefined;
  return Array.isArray(map?.floors) ? map.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)) : [];
};

/**
 * ⚠️ 02a v1.1.16 DN-29 (v1.1.14 DN-14): the rounds this device last read for each seating, for this page's life — a
 * sheet opened again while the hub is offline shows them (with "as of"), never an empty list. Memory only.
 */
const lastRead = new Map<string, { body: SeatingOrdersBody; at: number }>();
/** tests: forget the page's reads */
export const resetLastReads = (): void => lastRead.clear();

export const OrdersPart = ({ seating_id, table_ids, primary_table_id, mine, onRounds, onOrders, u3 = false, serveOpen = false, onServeClose }: OrdersPartProps) => {
  const shell = useShell();
  const rows = useContext(LateAlertsContext);
  const drafts = useDrafts();
  /** the answer with the seating it is for: a seating change shows nothing of the old one, even for one render */
  const [read, setRead] = useState<{ seating_id: string; body: SeatingOrdersBody } | null>(null);
  const body = read !== null && read.seating_id === seating_id ? read.body : null;
  const [readAt, setReadAt] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // 01d v1.3 §3.13.2 rule 2, §3.13.5 (02b v1.0.15 §8, m6): a deep link to a round or a line unfolds the round that
  // holds it. Each hash with such a `focus` is one request: at mount, and at every `hashchange` (the focus nonce, `n`),
  // read from the hash at that moment. A repeat tap of the very same place lands on the same hash string, which the
  // tap's replaceState hid without a render, so the hash route's snapshot would not change; the event still fires.
  // The request is passed to that round as forceOpen for one commit and then dropped, so the next link turns it
  // false → true and opens it again even if the person folded it. The tap owns the glow and drops `focus`
  // (integrator ruling, Cs #253): this part only makes the place render.
  const [unfold, setUnfold] = useState<{ key: string; n: number } | null>(null);
  const deviceType = shell.device.type;
  useEffect(() => {
    const ask = () => {
      const route = matchStaffRoute(window.location.hash.replace(/^#/, ''), deviceType);
      const f = route.name === 'table' ? route.focus : null;
      if (f === null || (f.kind !== 'order' && f.kind !== 'line')) return;
      const key = f.kind === 'order' ? `order:${f.order_id}` : `line:${f.order_item_id}`;
      setUnfold((cur) => ({ key, n: (cur?.n ?? 0) + 1 }));
    };
    ask();
    window.addEventListener('hashchange', ask);
    return () => window.removeEventListener('hashchange', ask);
  }, [deviceType]);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [liveSlips, setLiveSlips] = useState<SlipRef[] | null>(null);
  /** warnings closed by an ItemsReleased frame since the catch-up */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const known = useRef<{ orders: ReadonlySet<string>; lines: ReadonlySet<string> }>({ orders: new Set(), lines: new Set() });
  const reader = useRef<LiveReader | null>(null);
  const reread = useCallback(() => void reader.current?.read(), []);
  // task 28 e2e: StaffApp hands a new shell object on every render (a clock tick, a frame, a toast); the reader below
  // depends on its stable parts only, or each render would drop the read, the selected line and the folds
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const { live, orders: ordersApi } = shell;

  useEffect(() => {
    // another seating (split, merge): nothing of the old one stays on screen or is acted on
    const kept = lastRead.get(seating_id);
    setRead(kept === undefined ? null : { seating_id, body: kept.body });
    setReadAt(kept === undefined ? null : kept.at);
    setSelected(null);
    const caughtNow = live.part('orders') as OrdersCatchUp | undefined;
    const seeded = (caughtNow?.orders ?? []).filter((o) => o.table_key === `dine_in:${seating_id}`);
    known.current = { orders: new Set(seeded.map((o) => o.order_id)), lines: new Set(seeded.flatMap((o) => o.lines.map((l) => l.order_item_id))) };
    let answered = false;
    const r = createLiveReader({
      live,
      query: () => ordersApi.seatingOrders(seating_id),
      // a new order of this seating names an order this view does not know yet: OrderPlaced always counts
      relevant: (e) =>
        e.event_type === 'OrderPlaced' ||
        SEATING_FRAMES.has(e.event_type) ||
        // before the first answer every order frame counts (the mount read may be older than it, IR-6)
        (ORDER_FRAMES.has(e.event_type) && (!answered || concerns(e.payload, known.current.orders, known.current.lines))),
      onAnswer: (answer) => {
        if (!answer.ok) return;
        answered = true;
        known.current = {
          orders: new Set(answer.data.orders.map((o) => o.order_id)),
          lines: new Set(answer.data.orders.flatMap((o) => o.lines.map((l) => l.order_item_id))),
        };
        const at = shellRef.current.clock.nowMs();
        lastRead.set(seating_id, { body: answer.data, at });
        setRead({ seating_id, body: answer.data });
        setReadAt(at);
      },
    });
    reader.current = r;
    void r.read();
    // H5 (Q-10): SlipWarned frames add late warnings between catch-ups; an ItemsReleased frame carrying a warning's
    // alert_id closes it (accept or ReleaseItems); a new catch-up's open_slips replaces what the frames added
    const offSlips = live.subscribe((m) => {
      if (m.kind === 'catch_up') {
        setLiveSlips(null);
        setGone(new Set());
        return;
      }
      if (m.kind === 'event' && m.event.event_type === 'ItemsReleased') {
        const closed = m.event.payload['alert_id'];
        if (typeof closed === 'string') setGone((cur) => new Set([...cur, closed]));
        return;
      }
      if (m.kind !== 'event' || m.event.event_type !== 'SlipWarned') return;
      const alert_id = m.event.payload['alert_id'];
      if (typeof alert_id !== 'string') return;
      const slip = { alert_id, order_ids: idsOf(m.event.payload['order_ids']) };
      setLiveSlips((cur) => [...(cur ?? []).filter((s) => s.alert_id !== alert_id), slip]);
    });
    return () => {
      r.dispose();
      offSlips();
    };
  }, [seating_id, live, ordersApi]);

  // the queue (offline rounds, queued Mark served) and the clock-driven lines repaint the part
  useEffect(() => shell.enqueue.subscribe(bump), [shell.enqueue]);
  const queue = queueOf(shell.enqueue);
  const queued = queue?.queued() ?? [];
  const queuedRounds = queued.filter((e) => e.command_type === 'SubmitOrder' && e.seating_id === seating_id);
  const queuedServed = new Set(queued.filter((e) => e.command_type === 'MarkServed').flatMap((e) => (e.payload as MarkServedPayload).lines.flatMap((l) => l.order_item_ids)));

  const tiles = tilesOf(shell.live.part('tables'));
  const names = table_ids.map((id) => tiles.find((x) => x.table_id === id)?.name ?? null).filter((x): x is string => x !== null);
  const primaryTile = tiles.find((x) => x.table_id === primary_table_id);
  const paidHere = primaryTile !== undefined && primaryTile.seating_id === seating_id && paidState(primaryTile) !== null;
  // ⚠️ 02b v1.0.56 DN-B77 (QA21-30): the seating's bills were returned in full (02a DN-58's `refunded`)
  const refundedHere = paidHere && primaryTile !== undefined && primaryTile.refunded === true;
  const ident = names.length > 0 ? names.join(' + ') : (tiles.find((x) => x.table_id === primary_table_id)?.name ?? '—');
  const caught = shell.live.part('orders') as OrdersCatchUp | undefined;
  const slips = caught?.open_slips === undefined && liveSlips === null ? undefined : [...(caught?.open_slips ?? []).filter((s) => !(liveSlips ?? []).some((x) => x.alert_id === s.alert_id)), ...(liveSlips ?? [])];

  // 02b v1.0.21 §8 (STAB-5): a split line's parts show as one row per stage (groupParts); the commands name the parts
  // ⚠️ 02b v1.0.41 QA7-7 (R7-7): only the CURRENT bill's orders — a paid bill's rounds never show beside the new bill's
  // ⚠️ 02b v1.0.56 DN-B74 (QA21-13): plus an earlier paid round whose food is still to come (marked Paid, never counted)
  const orders = useMemo(
    () => sheetRounds(body?.orders ?? []).map((o) => ({ ...o, lines: groupParts(o.lines) })),
    [body],
  );
  const billCount = useMemo(() => currentBillOrders(body?.orders ?? []).length, [body]);
  const paidEarlier = useMemo(() => new Set(paidStillCooking(body?.orders ?? []).map((o) => o.order_id)), [body]);
  // the hub's seating total while the seating has one bill (DB-41 and all); after a paid bill, the current bill's lines
  const shownTotal = useMemo(() => (body === null ? 0 : body.orders.every((x) => !x.billed) ? body.total_minor : billTotalOf(currentBillOrders(body.orders))), [body]);
  // 04 §8 Pending tag: pending-voids with every read of the seating's orders. ⚠️ 05 v1.0.47 QA-24 (F21, DB-41): the
  // total is the bill as it stands — a waiting void is NOT taken off (the cash desk shows the same); the line is marked
  const orderIds = orders.map((o) => o.order_id);
  usePendingVoidsRead(orderIds, body);
  const pendingRefund = usePendingRefund(orderIds);
  const may = shell.permissions.allowed;
  // the hub's RemoveItems needs take-order; the lock is the holder's, or take-order-anywhere's
  const canTakeOrder = may('take-order') && (mine || may('take-order-anywhere'));
  const offset = shell.clock.utcOffsetMs;
  const menu = shell.config.snapshot();
  const dineInMenu = menu === null ? null : configForType(menu, 'dine_in'); // 20 §4: a waiting round at the table's prices
  const lineOrderOf = (o: SeatingOrder): LineOrder => ({
    order_id: o.order_id,
    order_type: 'dine_in',
    ident,
    billed: o.billed,
    lines: o.lines,
    seating_id,
    table_id: primary_table_id,
  });
  const lineOrders = orders.map(lineOrderOf);
  // 04 v1.0.5 §8 Cancel table (row S-1): the live rounds of this read, with the table view's round numbers
  const roundsRef = useRef(onRounds);
  roundsRef.current = onRounds;
  // ⚠️ 02a v1.1.15 DN-22: the U3 sheet reads this part's answer (promise box, Serve, slots) — no second read
  const ordersRef = useRef(onOrders);
  ordersRef.current = onOrders;
  useEffect(() => {
    if (body !== null) ordersRef.current?.(body.orders);
  }, [body]);
  const liveKey = body === null ? '' : orders.map((o) => `${o.order_id}:${o.cancelled}:${o.billed}:${o.lines.map((l) => l.live_units).join('.')}`).join('|');
  useEffect(() => {
    if (body === null) return;
    roundsRef.current?.(
      orders.flatMap((o, i) =>
        o.cancelled || o.billed || !o.lines.some((l) => l.live_units > 0)
          ? []
          : [{ n: i + 1, order: { order_id: o.order_id, order_type: 'dine_in' as const, ident, billed: o.billed, lines: o.lines, seating_id, table_id: primary_table_id } }],
      ),
    );
    // liveKey names every order's state; ident and the seating change with seating_id
  }, [liveKey, ident, seating_id, onRounds === undefined]);
  // ⚠️ 02a v1.1.31 DN-96 (3) (QA23-1 with QA16-2): Mark served pre-ticks only what the Pass handed over (and the
  // counter's) — the same serveWhere as the sheet; a dish done at the Pass is listed unticked, tickable on purpose
  const serveTile = primaryTile !== undefined && primaryTile.seating_id === seating_id ? primaryTile : null;
  const candidates = orders.flatMap((o, i) =>
    servedCandidatesOf(o.lines).map((c) => ({ ...c, ready: preTicked(c.line as SeatingLine, serveTile), round: fill(t('order.round'), { n: String(i + 1) }) })),
  );
  const cards = lateCards({
    orders,
    slips,
    rows,
    placedAt: (id) => caught?.orders.find((o) => o.order_id === id)?.placed_at ?? null,
    tableNames: names,
    done: new Set([...answered, ...gone]),
    now_ms: shell.clock.nowMs(),
    lateOf: (ids) => {
      const mine = orders.filter((o) => ids.includes(o.order_id));
      const late = lateNowOf(mine, shell.clock.nowMs());
      return late == null ? late : { ...late, more: lateMoreOf(mine, shell.clock.nowMs()) };
    },
    onItsWay: (ids, item) => orders.some((o) => ids.includes(o.order_id) && o.lines.some((l) => l.name === item && l.live_units > 0 && !isServed(l) && (l.stage === 'added' || l.stage === 'cooking'))),
  });

  // a grouped card whose orders have nothing left to send or hurry is resolved (the hub closes it with them)
  const shown = cards.filter((c) => c.mode !== 'grouped' || releasable(orders.filter((o) => c.order_ids.includes(o.order_id))).length > 0);
  const controls = (order: SeatingOrder) => (line: SeatingLine) => (
    <>
      <LineActions
        line={line}
        order={lineOrderOf(order)}
        servedCandidates={candidates}
        canTakeOrder={canTakeOrder}
        onChanged={reread}
        // E-7 "Send it as a new item": the seating's draft gets the item (26d startCompItCart), then the order screen
        onSendAsNew={(l) => void sendAsNewItem({ shell, start: startCompItCart, drafts, order: lineOrderOf(order), line: l })}
      />
      <ZoneUndo line={line} order={lineOrderOf(order)} canTakeOrder={canTakeOrder} onChanged={reread} />
      {queuedServed.has(line.order_item_id) && <span className="muted">{t('tv.queued_served')}</span>}
    </>
  );
  const below = (line: SeatingLine) => (
    <>
      <CompWaiting line={line} onChanged={reread} />
      <VoidWaiting line={line} onChanged={reread} />
    </>
  );
  const select = (id: string) => setSelected(selected === id ? null : id);
  const toWeigh = orders.flatMap((o) => o.lines).filter((l) => isWeightPending(l) && l.live_units > 0).length;
  const numberOf = new Map(orders.map((o, i) => [o.order_id, i + 1]));
  const open = orders.filter((o) => !allServed(o));
  const served = orders.filter((o) => allServed(o)).reverse();
  const [unfoldKind = '', unfoldId = ''] = unfold === null ? [] : [unfold.key.slice(0, unfold.key.indexOf(':')), unfold.key.slice(unfold.key.indexOf(':') + 1)];
  const forced =
    unfold === null || body === null
      ? null
      : unfoldKind === 'order'
        ? unfoldId
        : (orders.find((o) => o.lines.some((l) => l.order_item_id === unfoldId))?.order_id ?? null);
  // the request is cleared after the first answered read: the round got forceOpen in this commit (its own effect
  // opened it), so the next focus turns forceOpen false → true again
  useEffect(() => {
    if (unfold !== null && body !== null) setUnfold(null);
  }, [unfold, body]);

  return (
    <>
      {/* ⚠️ 02a v1.1.33 DN-102 (QA25T-15): the Serve slot's Mark served — the seating's candidates, pre-ticked as a line's */}
      {serveOpen && candidates.length > 0 && (
        <MarkServedSheet
          ident={ident}
          candidates={candidates}
          meta={(label) => enqueueMeta({ seating_id, table_id: primary_table_id }, label)}
          onClose={() => onServeClose?.()}
          onDone={() => {
            onServeClose?.();
            reread();
          }}
          onChanged={reread}
        />
      )}
      {shown.map((card) => (
        <LateCard
          key={card.key}
          model={card}
          ident={ident}
          orders={orders}
          receiverOf={rows.filter((r) => r.state === 'open').map((r) => r.alert_id)}
          onAnswered={(ids) => setAnswered((cur) => new Set([...cur, ...ids]))}
          onChanged={reread}
        />
      ))}
      <div className="tv__sec">
        <h3>{t('tv.orders')}</h3>
        <span className="end">
          {!shell.online && readAt !== null ? (
            fill(t('tv.updated'), { time: timeText(readAt, offset) })
          ) : body !== null && orders.length > 0 ? (
            <>
              {fill(t('tv.n_orders'), { n: String(billCount) })}
              {/* ⚠️ 02a v1.1.15 DN-22: the U3 sheet shows the total under the rounds ("Bill so far") */}
              {!u3 && (
                <>
                  {' · '}
                  <b className="num" dir={MONEY_DIR}>
                    {money(shownTotal)}
                  </b>
                </>
              )}
              {toWeigh > 0 && <small>{fill(t('tv.to_weigh'), { n: String(toWeigh) })}</small>}
              {pendingRefund > 0 && (
                <span className="xp">{fill(t('void.pending.still_counted'), { amount: money(pendingRefund) })}</span>
              )}
            </>
          ) : null}
        </span>
      </div>
      {queuedRounds.map((e) => (
        <QueuedRound
          key={e.entry_id}
          payload={e.payload as SubmitOrderPayload}
          queuedAt={e.queued_at}
          by={e.staff_id === shell.me?.staff_id ? shell.me.name : (orders.find((o) => o.placed_by.staff_id === e.staff_id)?.placed_by.name ?? null)}
          config={dineInMenu}
          utcOffsetMs={offset}
        />
      ))}
      {[...open, ...served].map((o) => (
        <Round
          key={o.order_id}
          order={o}
          n={numberOf.get(o.order_id) ?? 0}
          utcOffsetMs={offset}
          nowMs={shell.clock.nowMs()}
          selected={selected}
          onSelect={select}
          controls={controls(o)}
          below={below}
          forceOpen={forced === o.order_id}
          paidEarlier={paidEarlier.has(o.order_id)}
          refunded={refundedHere}
          // ⚠️ 02a v1.1.33 DN-103 (QA25T-16): the chip reads the hand-over first (`serveWhere`, the ready box's function)
          placeOf={(l) => (serveTile?.handed_item_ids === undefined ? null : serveWhere(l, serveTile))}
          // ⚠️ 02b v1.0.38 S6b: Send on a held round (queued like any command; the frame re-reads the rounds)
          // ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): refused / needs the hub / failed says why
          onSendHeld={(order_id) =>
            void shell
              .enqueue('SendHeldOrder', { order_id }, { label: `${t(o.held_after === 'karahi' ? 'dn.held.send_naan' : 'dn.held.send_now')} · ${fill(t('order.round'), { n: String(numberOf.get(order_id) ?? 0) })}` })
              .then(
                (r) => {
                  if (r.status === 'refused' || r.status === 'needs_hub') showEnqueued(shell, r, 'dn.held.send_now', () => {}); // the read below follows any answer
                  reread();
                },
                () => shell.toasts.show({ text: t('send.failed'), tone: 'warn' }),
              )
          }
        />
      ))}
      {/* ⚠️ 02b v1.0.47 DN-B52 (QA13-19b NIT): a paid seating's sheet never reads "Bill so far · before service charge
          and tax" — the bill is closed (02a DN-47's paidState, the tile's own rule) */}
      {u3 && body !== null && orders.length > 0 && !paidHere && (
        <div className="dn-tot" data-bill-so-far="">
          <span>{t('dn.total')}</span>
          <b className="money num" dir={MONEY_DIR}>
            {money(shownTotal)}
          </b>
        </div>
      )}
      <CompItPrompt seating_id={seating_id} orders={lineOrders} source={COMP_IT_SOURCE} onChanged={reread} />
    </>
  );
};

export { currentBillOrders };

/** QA7-7: the shown bill's total — Σ billed_minor over its live (not cancelled) orders, as the hub's seating total sums */
export function billTotalOf(orders: ReadonlyArray<{ cancelled: boolean; lines: ReadonlyArray<{ billed_minor: number }> }>): number {
  return orders.filter((o) => !o.cancelled).reduce((n, o) => n + o.lines.reduce((m, l) => m + l.billed_minor, 0), 0);
}
