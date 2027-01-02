// owned by lane T, task 27a1 (was the W0.6 stub)
import { groupParts } from './parts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate } from '../../../../app/router';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { timeText } from '../../../alerts/labels';
import { Ico } from '../../../alerts/ui';
import { useShell } from '../../shell/hooks';
import { BoostConfirm } from '../actions/BoostConfirm';
import { CompWaiting } from '../actions/CompWaiting';
import { usePendingRefund, usePendingVoidsRead } from '../../../voids/pending';
import { VoidWaiting } from '../../../voids/VoidWaiting';
import { CancelOrderSheet } from '../../../voids/CancelOrderSheet';
import { VIco } from '../../../voids/icons';
import { ContactSheet } from '../actions/ContactSheet';
import { MarkServedSheet, type ServedCandidate } from '../actions/MarkServedSheet';
import type { CarType, CatchUpOrder, LineView, OpenOrder, OrdersCatchUp, OrderType, OrderViewBody, SeatingLine, SeatingOrder } from '../contracts';
import { MONEY_DIR, money } from '../money';
import { onHandover, peekOrderView, takeOrderView } from '../preload';
import { concerns, createLiveReader, idsOf, ORDER_FRAMES, takenBackIds, type LiveReader } from '../table-view/refetch';
import { enqueueMeta, LineActions, servedCandidatesOf, showOrderError, type LineOrder } from './LineActions';
import { LineRow } from './LineRow';
import { isServed, readyCount } from './stage';
import { MaskedAction } from '../../shell/MaskedAction';
import { CarriedDate } from '../takeaway/QueueRail';
import { liveLines } from '../takeaway/TokenView';
import { candidatesOf, gateOf, type Gate } from '../unpaid/candidate';
import { useBillRead } from '../unpaid/useBillRead';
import { unpaidRequestsOf } from '../unpaid/requests';

// 02b v1.0.11 §8 Table view, Open orders; §6.18a (frame 02b-S11 OrderView, Boost): one takeaway / parking order at
// #/orders/<order_id> — the token (or plate) big, Ready n/m, the promise, who placed it; Call / Boost / Mark served
// from the session's permissions (R5, Q-23); the lines with their stages and, on the selected line, its actions.
// The lines come from `order-view` (H3, Q-8). Until that route is on the hub (404 route → `missing`) the view shows the
// designed fallback: the catch-up lines with Served / Not served only, and the hub's answers decide.

export interface OrderViewProps {
  order_id: string;
}

/** The order's header data: the catch-up `orders` part (token, plate, customer name O17), else its open-orders row. */
interface Head {
  order_type: OrderType;
  /** `dine_in:<seating_id>` for a dine-in order (hub build-submit.ts) */
  table_key: string;
  token: number | null;
  car_number: string | null;
  car_type: CarType | null;
  customer_name: string | null;
  has_phone: boolean;
  placed_at: number;
  promise_ms: number | null;
  /** ⚠️ 05 v1.0.88 QA24-14: counter items only (open-orders `ready_now`) */
  ready_now: boolean;
  billed: boolean;
  /** a carried token's day (open-orders `from_date`) */
  from_date?: string | null;
}

type View = { kind: 'loading' } | { kind: 'order'; order: SeatingOrder } | { kind: 'fallback' } | { kind: 'gone' };

const CAR: Record<CarType, 'order.parking.small' | 'order.parking.sedan' | 'order.parking.large'> = {
  mini: 'order.parking.small',
  sedan: 'order.parking.sedan',
  large: 'order.parking.large',
};

function headOfCatchUp(o: CatchUpOrder): Head {
  return {
    order_type: o.order_type,
    table_key: o.table_key,
    token: o.token,
    car_number: o.car_number,
    car_type: o.car_type,
    customer_name: o.customer_name ?? null,
    has_phone: o.has_phone,
    placed_at: o.placed_at,
    promise_ms: null,
    ready_now: false,
    billed: o.billed,
  };
}

function headOfRow(o: OpenOrder): Head {
  return {
    order_type: o.order_type,
    table_key: o.table_key,
    token: o.token,
    car_number: o.car_number,
    car_type: o.car_type,
    customer_name: null,
    has_phone: o.has_phone,
    placed_at: o.placed_at,
    promise_ms: o.promise_ms,
    ready_now: o.ready_now === true,
    from_date: o.from_date,
    billed: false,
  };
}

export const identOf = (h: Pick<Head, 'token' | 'car_number'>): string => (h.car_number ?? (h.token === null ? '—' : String(h.token)));

export function OrderView({ order_id }: OrderViewProps) {
  const shell = useShell();
  const caught = (shell.live.part('orders') as OrdersCatchUp | undefined)?.orders.find((o) => o.order_id === order_id) ?? null;
  const [head, setHead] = useState<Head | null>(caught === null ? null : headOfCatchUp(caught));
  // 01d v1.3 §3.13.3 (m3), 02b v1.0.15 §8: a deep link hands over the order-view body its tap read (orders/preload.ts).
  // The first render draws it (peek: pure), the [order_id] effect takes it and skips its read; a view already on this
  // order is told of a new handover and applies it. Always tied to order_id: another order's body is never shown.
  // Frames still read again as before.
  const [view, setView] = useState<View>(() => {
    const peeked = peekOrderView(order_id);
    return peeked === null ? { kind: 'loading' } : { kind: 'order', order: peeked };
  });
  /** the body this view took for order_id (StrictMode runs the effect twice; the second run must not read) */
  const handed = useRef<OrderViewBody | null>(null);
  /** reads asked, the read answering now, and the last read asked before a handover was applied */
  const asked = useRef(0);
  const answering = useRef(0);
  const appliedAt = useRef(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<'call' | 'boost' | 'served' | 'cancel' | null>(null);

  /** Q-6 / IR-6 (table-view/refetch.ts): frame-driven re-reads; only the newest read answers */
  const lineIds = useRef<ReadonlySet<string>>(new Set((caught?.lines ?? []).map((l) => l.order_item_id)));
  /** the fallback has no read to repeat: lines served since the catch-up, from ItemServed frames */
  const [servedSince, setServedSince] = useState<ReadonlySet<string>>(new Set());
  const reader = useRef<LiveReader | null>(null);
  const load = useCallback(async () => {
    await reader.current?.read();
  }, []);

  useEffect(() => {
    const r = createLiveReader({
      live: shell.live,
      // each read is numbered; a read asked before a handover was applied is older than it and is dropped
      query: async () => {
        const n = ++asked.current;
        const answer = await shell.orders.orderView(order_id);
        answering.current = n;
        return answer;
      },
      relevant: (e) => ORDER_FRAMES.has(e.event_type) && concerns(e.payload, new Set([order_id]), lineIds.current),
      onFrame: (e) => {
        // 24 §3: a dish taken back is not served any more
        if (e.event_type === 'ItemsTakenBack') setServedSince((cur) => new Set([...cur].filter((id) => !takenBackIds(e.payload).includes(id))));
        if (e.event_type !== 'ItemServed') return;
        const served = idsOf(e.payload['order_item_ids']);
        setServedSince((cur) => new Set([...cur, ...served]));
      },
      onAnswer: (answer) => {
        if (answering.current <= appliedAt.current) return;
        if (answer.ok) {
          if (answer.data.kind === 'order') lineIds.current = new Set(answer.data.order.lines.map((l) => l.order_item_id));
          setView(answer.data.kind === 'order' ? { kind: 'order', order: answer.data.order } : { kind: 'fallback' });
        } else if (answer.error.kind === 'api' && answer.error.code === 'ORDER_NOT_FOUND') setView({ kind: 'gone' });
        else showOrderError(shell, answer.error, () => {});
      },
    });
    reader.current = r;
    const pre = takeOrderView(order_id) ?? (handed.current?.order_id === order_id ? handed.current : null);
    handed.current = pre;
    if (pre !== null) {
      lineIds.current = new Set(pre.lines.map((l) => l.order_item_id));
      setView({ kind: 'order', order: pre });
    } else {
      // another order in the same view (slots reuse it): nothing of the old one shows while this one is read
      setView((v) => (v.kind === 'order' && v.order.order_id !== order_id ? { kind: 'loading' } : v));
      void r.read();
    }
    // the tap landed on this order while it was open: apply its read
    const offHandover = onHandover(() => {
      const next = takeOrderView(order_id);
      if (next === null) return;
      appliedAt.current = asked.current; // a read in flight now answers older data than the tap's
      handed.current = next;
      lineIds.current = new Set(next.lines.map((l) => l.order_item_id));
      setView({ kind: 'order', order: next });
    });
    let alive = true;
    if (caught === null) {
      // placed after this page's catch-up: its token / plate from open-orders (one read)
      void shell.orders.openOrders({ order_type: 'all' }).then((answer) => {
        const row = answer.ok ? answer.data.orders.find((o) => o.order_id === order_id) : undefined;
        if (alive && row !== undefined) setHead(headOfRow(row));
      });
    }
    return () => {
      alive = false;
      offHandover();
      r.dispose();
    };
    // one reader per order
  }, [order_id]);

  const fallback = shell.device.type === 'cashier_kiosk' ? '/' : '/orders';
  // 01d v1.3.3 §3.13.2 rule 6: a deep-linked view's close returns where the tap started (the shell decides)
  const close = () => (shell.closeRouteSheet === undefined ? navigate(fallback) : shell.closeRouteSheet(fallback));
  const offset = shell.clock.utcOffsetMs;
  const raw = view.kind === 'order' && view.order.order_id === order_id ? view.order : null;
  // 02b v1.0.21 §8 (STAB-5): a split line's parts show as one row per stage (groupParts); the commands name the parts
  const order = useMemo(() => (raw === null ? null : { ...raw, lines: groupParts(raw.lines) }), [raw]);
  const nowMs = shell.clock.nowMs();
  const fallbackLines: LineView[] =
    view.kind === 'fallback' ? (caught?.lines ?? []).map((l) => (l.served_at === null && servedSince.has(l.order_item_id) ? { ...l, served_at: nowMs } : l)) : [];
  const lines: LineView[] = order?.lines ?? fallbackLines;
  const ident = head === null ? '—' : identOf(head);
  const billed = order?.billed ?? head?.billed ?? false;
  const ready = readyCount(order?.lines ?? fallbackLines);
  const promise = order?.promise_ms ?? head?.promise_ms ?? null;
  const placedAt = order?.placed_at ?? head?.placed_at ?? null;
  const placer = order?.placed_by.name ?? null;
  const seatingLine = (l: LineView): SeatingLine | null => order?.lines.find((x) => x.order_item_id === l.order_item_id) ?? null;
  // 04 §8 Pending tag: pending-voids with every read of the order. ⚠️ 05 v1.0.47 QA-24 (F21, DB-41): a waiting void is
  // NOT taken off the total (the bill as it stands, as the cash desk shows it); the line is marked
  usePendingVoidsRead(order === null ? [] : [order_id], order);
  const pendingRefund = usePendingRefund([order_id]);
  const total = lines.reduce((sum, l) => sum + l.billed_minor, 0);

  const title =
    head === null
      ? ''
      : head.order_type === 'parking'
        ? head.car_type === null
          ? t('order.parking')
          : fill(t('ov.parking_car'), { car: t(CAR[head.car_type]) })
        : head.order_type === 'takeaway'
          ? head.customer_name === null || head.customer_name === ''
            ? t('order.takeaway')
            : fill(t('ov.takeaway_name'), { name: head.customer_name })
          : t('order.your_table');
  const what = head === null ? ident : `${t(head.order_type === 'parking' ? 'order.parking' : 'order.takeaway')} · ${ident}`;

  const candidates: ServedCandidate[] =
    order !== null
      ? servedCandidatesOf(order.lines)
      : fallbackLines.filter((l) => l.line_kind !== 'deal' && l.live_units > 0 && !isServed(l)).map((line) => ({ line, stage: null, ready: false }));
  const may = shell.permissions.allowed;
  const showCall = head !== null && head.order_type !== 'dine_in' && head.has_phone && may('view-customer-contact');
  const showBoost = may('boost-order') && !billed && view.kind !== 'gone';
  const showServed = may('mark-served') && candidates.length > 0;
  // ⚠️ 02b-TK L-CLIENT-2 item 4 (02b v1.0.25 §3.7a, §6.4, §8 OR-7 parking / per-line sheet; D2): a takeaway / parking
  // order's Mark served goes through the shared candidate check, its billing from one open-orders read
  const customer = head !== null && head.order_type !== 'dine_in';
  const bills = useBillRead(customer && may('mark-served'));
  const bill = customer ? (bills.read?.rows.get(order_id)?.bill ?? null) : null;
  const due = bill !== null && bill.state === 'due' && bill.due_minor > 0 ? bill.due_minor : null;
  const orderGate = (): Gate => {
    if (billed) return { kind: 'free' };
    const read = bills.read;
    if (read === null || placedAt === null) return { kind: 'unknown' };
    // 03b §3.4 Bill freshness (owner 2026-11-27): an absent row means paid for parking only (a billed parking order
    // leaves open-orders); an absent takeaway row stays unknown, as on the Pass
    return gateOf(read.rows.get(order_id), { absentFree: head?.order_type === 'parking' && read.at >= placedAt, approvedDue: unpaidRequestsOf(shell).approvedDue(order_id) });
  };
  const unpaid = customer && order !== null ? { orders: candidatesOf([order_id], liveLines(order.lines), orderGate) } : undefined;
  const lineOrder: LineOrder | null =
    order === null || head === null
      ? null
      : {
          order_id,
          order_type: head.order_type,
          ident,
          billed,
          lines: order.lines,
          // a dine-in RemoveItems names the seating (§6.2); the hub answers TABLE_SEATING_CHANGED if it moved
          ...(head.order_type === 'dine_in' && head.table_key.startsWith('dine_in:') ? { seating_id: head.table_key.slice('dine_in:'.length) } : {}),
        };
  // 04 §8 Cancel order ("Void all"): a void-item holder (any grant, R5), an open order with a live line
  const voidGrant = shell.permissions.resolution('void-item').grant;
  const showCancel = lineOrder !== null && !billed && (voidGrant === 'allowed' || voidGrant === 'requires_approval') && lineOrder.lines.some((l) => l.live_units > 0);
  const acts = [showCall, showBoost, showServed, showCancel].filter(Boolean).length;

  return (
    <div className={shell.phone ? 'scrim scrim--sheet scrim--route' : 'scrim scrim--side scrim--route'}>
      {/* 01d v1.3.2 §3.13.2 rule 6 (owner Q-A (a)): a route-level screen, not a popup (data-route-sheet) */}
      <section className="tv" role="dialog" aria-modal="true" data-route-sheet="" aria-label={title} data-order={order_id}>
        <div className="tv__h">
          <div className="tv__hd">
            {head?.car_number !== null && head?.car_number !== undefined ? (
              <span className="tcode" dir="ltr">
                <span className="plate">{head.car_number}</span>
              </span>
            ) : (
              <span className="tcode" dir="ltr">
                {ident}
              </span>
            )}
            <div className="tv__t">
              <h2 dir="auto">{title}</h2>
              {head !== null && head.order_type === 'takeaway' && <CarriedDate q={{ token: head.token, from_date: bills.read?.rows.get(order_id)?.from_date ?? head.from_date ?? null }} />}
              <div className="tv__m">
                {ready.m > 0 && (
                  <span className={`stg ${ready.n === ready.m ? 'c-ok' : 'c-mute'}`}>
                    <Ico name="checkc" />
                    {fill(t('orders.ready'), { n: String(ready.n), m: String(ready.m) })}
                  </span>
                )}
                {(promise !== null || head?.ready_now === true) && (
                  <span className="i">
                    <Ico name="clock" />
                    {/* ⚠️ 05 v1.0.88 QA24-14: counter items only → "Ready now" (hub `ready_now`) */}
                    {t('ov.promise')} <b className="num">{head?.ready_now === true ? <span data-ready-now="">{t('send.ready_now')}</span> : timeText(promise!, offset)}</b>
                  </span>
                )}
                {placedAt !== null && (
                  <span className="i">
                    {placer === null
                      ? fill(t('ov.placed'), { time: timeText(placedAt, offset) })
                      : fill(t('ov.placed_by'), { time: timeText(placedAt, offset), name: placer })}
                  </span>
                )}
              </div>
            </div>
            <button type="button" className="btn btn--icon dlg__x" aria-label={t('common.close')} onClick={close}>
              <Ico name="x" />
            </button>
          </div>
          {acts > 0 && (
            <div className={acts === 3 ? 'tv__acts tv__acts--3' : 'tv__acts'}>
              {showCall && (
                <button type="button" className="btn btn--act" onClick={() => setOpen('call')}>
                  <Ico name="hand" />
                  {t('ov.call')}
                </button>
              )}
              {showBoost && (
                <button type="button" className="btn btn--act" aria-expanded={open === 'boost'} onClick={() => setOpen(open === 'boost' ? null : 'boost')}>
                  <Ico name="pulse" />
                  {t('ov.boost')}
                </button>
              )}
              {showServed && (
                <button type="button" className="btn btn--act" onClick={() => setOpen('served')}>
                  <Ico name="check" />
                  {t('served.title')}
                </button>
              )}
              {showCancel && (
                <MaskedAction permissions={shell.permissions} permission="void-item">
                  <button type="button" className="btn btn--act" onClick={() => setOpen('cancel')}>
                    <VIco name="bin" />
                    {t('void.cancel_order')}
                  </button>
                </MaskedAction>
              )}
            </div>
          )}
          {open === 'boost' && <BoostConfirm order_id={order_id} ident={ident} onClose={() => setOpen(null)} onChanged={() => void load()} />}
        </div>
        <div className="tv__b">
          {view.kind === 'gone' && (
            <div className="ro">
              <Ico name="info" />
              <span>{t('line.err.gone')}</span>
            </div>
          )}
          {view.kind === 'fallback' && (
            <div className="ro">
              <Ico name="info" />
              <span>{t('orders.stage_gap')}</span>
            </div>
          )}
          {lines.length > 0 && (
            <div className="rnd">
              {lines.map((line) => (
                <LineRow
                  key={line.order_item_id}
                  line={line}
                  mode={order === null ? 'served' : 'stages'}
                  utcOffsetMs={offset}
                  nowMs={nowMs}
                  selected={selected === line.order_item_id}
                  {...(lineOrder === null ? {} : { onSelect: (id: string) => setSelected(selected === id ? null : id) })}
                  below={
                    <>
                      <CompWaiting line={line} onChanged={() => void load()} />
                      <VoidWaiting line={line} onChanged={() => void load()} />
                    </>
                  }
                >
                  {lineOrder !== null && seatingLine(line) !== null && (
                    <LineActions line={seatingLine(line)!} order={lineOrder} onChanged={() => void load()} unpaid={unpaid} />
                  )}
                </LineRow>
              ))}
            </div>
          )}
          {lines.length > 0 && (
            <div className="tv__sec">
              <h3>{t('ov.total')}</h3>
              <span className="end">
                <b className="num" dir={MONEY_DIR}>
                  {money(total)}
                </b>
                {pendingRefund > 0 && <span className="xp">{fill(t('void.pending.still_counted'), { amount: money(pendingRefund) })}</span>}
              </span>
            </div>
          )}
          {/* ⚠️ 08e QA P9-72: the lines' total is not what is left to pay after a discount, a charge or a part payment */}
          {lines.length > 0 && due !== null && due !== total && (
            <div className="tv__sec" data-due="">
              <h3>{t('q.due')}</h3>
              <span className="end">
                <b className="num" dir={MONEY_DIR}>
                  {money(due)}
                </b>
              </span>
            </div>
          )}
        </div>
      </section>
      {open === 'call' && <ContactSheet order_id={order_id} what={what} onClose={() => setOpen(null)} />}
      {open === 'cancel' && lineOrder !== null && (
        <CancelOrderSheet
          rounds={[{ n: 1, order: lineOrder }]}
          mode="order"
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            void load();
          }}
          onChanged={() => void load()}
        />
      )}
      {open === 'served' && (
        <MarkServedSheet
          ident={ident}
          candidates={candidates}
          meta={(label) => enqueueMeta({}, label)}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            void load();
          }}
          onChanged={() => {
            void load();
            bills.reload();
          }}
          unpaid={unpaid}
        />
      )}
    </div>
  );
}
