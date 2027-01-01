import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { isAllergyNote } from '@pos/domain';
import { AllergyNote } from '../../../components/AllergyNote';
import { piece, t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { deliveryLabel, tokenLabel } from '../../../i18n/token-label';
import { timeText } from '../../alerts/labels';
import { lineTags, onSlotsChanged, passCardActions, runSlotAction } from '../../kds/slots';
import { dayLabel } from '../../kds/station/Identifier';
import type { RefundedNote } from '../../kds/store';
import type { PointLine, PointOrder, PointStation } from '../contracts';
import { orderTypeOf } from '../order-filter';
import { PassIcon } from './icons';
import { LineRow } from './LineRow';
import { deliveryPaidMark, dishName, refundedRow, rowView, type CardLate, type RowEnd } from './marks';
import { dishColumns } from '../layout';
import { groupLines, type PassRow } from './parts';
import { readiness, type ReadinessState } from './readiness';
import { isWeighed } from '../../../i18n/line-qty';
import { passQty } from '../../kds/station/qty';

// 03b v1.0.8 §3.4 (#74, Q-47, Q-50; P2): one card per order (⚠️ v1.0.17: per bag).
// ⚠️ 03b v1.0.45 KR3-1 – KR3-5 (Pass redesign round 3, part 1; design `Final`, `Late3`, `States-round1`):
// - head: the ID (26 px), the type icon + "Dine-in" / "Takeaway · Paid|Unpaid", the minutes since placed or "Ready 7:12"
//   in green, the order-late ⏱ (b), "7 of 15 done" on a long card, the kept 02b-tk words (Pack next, Waiting at counter,
//   table cleared, ready-by / pickup times) on the same line, and the printer icon (48 × 48) = Reprint (03c's action);
// - the rows by station, every group with its small-caps heading (an offline station's red with ⚠), each row drawn by
//   LineRow from `rowView` (marks.ts) — and a refunded line of this card struck through until the dock's OK;
// - the status strip (`band`: the Ready's Undo, the card's messages; KQ23-15, kept in part 1);
// - the foot (`foot`): one main button only when it can act, or the Due panel, or nothing (PassScreen builds it).
// The card re-renders on notifySlots (03c's printed set, ticket cache); a slot action runs once per tap (ref guard).

/** a card is "long" past this many rows: it shows "n of m done" in its head (KR3-3) */
export const LONG_CARD_ROWS = 8;

export interface PassCardProps {
  order: PointOrder;
  stations: readonly PointStation[];
  pointId: string;
  utcOffsetMs: number;
  /** the socket is up; every button is off when not */
  up: boolean;
  /** ⚠️ KR3-4: the Ready's Undo and the card's messages, in the reserved status strip (KQ23-15) */
  band?: ReactNode;
  /** ⚠️ KR3-4: the card's foot — the main button (+ ⏱), the Due panel, or null (nothing drawn) */
  foot?: ReactNode;
  /** a row's own pill (Start / Done / Undo, ScreenlessActions) for the end rowView decided */
  lineActions?: (line: PointLine, parts: readonly PointLine[], end: RowEnd) => ReactNode;
  /** ⚠️ KR3-1: this person runs the Pass (rows offer their pills) */
  canRun?: boolean;
  /** order_item_id → hub ms of this tablet's own Done (the rows' Undo) */
  doneAt?: ReadonlyMap<string, number>;
  onToast?: (text: string, tone?: 'ok' | 'warn') => void;
  /** 02b-tk C3-4: the first card of the Takeaway filter ("Pack next") */
  next?: boolean;
  /** 02b-tk C3-4: the takeaway order's promise, "Ready by {time}"; null / absent = not shown */
  readyBy?: number | null;
  /** ⚠️ 03b v1.0.20 / 02b v1.0.29: `readyBy` is the boosted planned time — "Ready ~{time}" */
  readyPlanned?: boolean;
  /** ⚠️ 03b v1.0.21 §3.4: with `readyPlanned`, the stored promise struck through */
  struckPromise?: number | null;
  /** hub now (minutes since placed, the rows' Undo; a pickup card's station-less hold) */
  nowMs?: number;
  /** ⚠️ KR3-5: the card's late state (marks.ts cardLate) */
  late?: CardLate;
  /** ⚠️ 03b v1.0.17 §3.4 ("Pass bag = token"): the bag's state; absent = this order's own readiness */
  state?: ReadinessState;
  /** ⚠️ v1.0.17: every order of the bag (03c Reprint for each); absent = the card's order */
  orders?: readonly string[];
  /** ⚠️ KR3-3: " · Paid" / " · Unpaid" once known; null = not known / not shown */
  paid?: 'paid' | 'unpaid' | null;
  /** ⚠️ KR3-3: the latest Ready's time of a card marked ready ("Ready 7:12"); null = not marked */
  readyAt?: number | null;
  /** ⚠️ KR3-3: the Ready's full line ("Ready · 7:12 PM · Asif", Q-55) — the title of "Ready 7:12" (who marked it) */
  readyTitle?: string | null;
  /** ⚠️ KR3-2: refunded lines of this card still on the dock's notice (struck rows) */
  refunded?: readonly RefundedNote[];
  /** ⚠️ KR3-8: the card's motion now ('late' / 'ready' / 'new'), or null */
  motion?: 'late' | 'ready' | 'new' | null;
  /** ⚠️ 03b v1.0.46 KR3-16 (3): the columns this card spans (pass/layout.ts cardSpan); > 1 = its dishes in that many columns */
  span?: number;
  /** ⚠️ KR3-18: the branch's `dish_late_pct` (absent = 125) */
  latePct?: number;
  /** ⚠️ v1.0.55 KR4-4: the stations with no Start to press */
  oneTap?: ReadonlySet<string>;
  /** ⚠️ 03b v1.0.55 KR4-9: the texts of the branch's allergy chips */
  allergyChips?: readonly string[];
  /** ⚠️ KR3-18: a line not fired → its fire time from the station plan (null = not known) */
  dueOf?: (order_item_id: string) => number | null;
  /** ⚠️ KR3-20: the rows flashing now (a row that just became late) */
  flashRows?: ReadonlySet<string>;
  /** ⚠️ KR3-17: the waiter list, drawn in the foot in the main button's place while it is open */
  picker?: ReactNode;
  /** ⚠️ KR3-19 (§3.10, #208 P-7): false on an archived point — no Reprint (the rows stay) */
  reprint?: boolean;
}

/** ⚠️ 03b v1.0.46 KR3-16: a card's station groups (the point's order), its counter rows and its row count — what the card
 *  draws and what the layout measures (span, estimate) */
export function cardGroups(order: PointOrder, stations: readonly PointStation[], refunded: readonly RefundedNote[] = []) {
  const rank = new Map(stations.map((s, i) => [s.station_id, i]));
  const byStation: Array<{ station_id: string; lines: PointLine[]; gone: RefundedNote[] }> = [];
  const groupOf = (station_id: string) => {
    let g = byStation.find((x) => x.station_id === station_id);
    if (g === undefined) {
      g = { station_id, lines: [], gone: [] };
      byStation.push(g);
    }
    return g;
  };
  for (const l of order.lines) groupOf(l.station_id).lines.push(l);
  for (const r of refunded) groupOf(r.station_id ?? '').gone.push(r);
  byStation.sort((a, b) => (rank.get(a.station_id) ?? stations.length) - (rank.get(b.station_id) ?? stations.length));
  const groups: Array<{ station_id: string; rows: PassRow[]; gone: RefundedNote[] }> = byStation.map((g) => ({ station_id: g.station_id, rows: groupLines(g.lines), gone: g.gone }));
  const counter = (order.pickup_at_ms ?? null) === null ? [] : (order.no_station_lines ?? []);
  const rowCount = groups.reduce((n, g) => n + g.rows.length + g.gone.length, 0) + counter.length;
  return { groups, counter, rowCount };
}

function Ident({ order }: { order: PointOrder }) {
  const id = order.identifier;
  if (id.kind === 'parking') {
    return (
      <span className="pc__n">
        <span className="plt">{id.car_number}</span>
        <small>{t(`kds.car.${id.car_type}`)}</small>
      </span>
    );
  }
  if (id.kind === 'token') {
    return (
      <span className="pc__n">
        {tokenLabel(id.token)}
        {id.date !== null && <small>{dayLabel(id.date)}</small>}
      </span>
    );
  }
  if (id.kind === 'delivery') {
    // ⚠️ 12 v1.3 ID-1: "D12" (+ an earlier day's date)
    return (
      <span className="pc__n">
        {deliveryLabel(id.token)}
        {id.date !== null && <small>{dayLabel(id.date)}</small>}
      </span>
    );
  }
  return <span className="pc__n">{id.label}</span>;
}

/** "{before}<num>{value}</num>{after}" for a sentence with one number or time in it (LTR inside an Urdu sentence) */
function Num({ text, value, slot }: { text: string; value: string; slot: string }) {
  const [before, after = ''] = text.split(slot);
  return (
    // one inline run: a flex parent would drop the space between the word and the number ("Ready7:12")
    <span>
      {before}
      <span className="num">{value}</span>
      {after}
    </span>
  );
}

export function PassCard({
  order,
  stations,
  pointId,
  utcOffsetMs,
  up,
  band,
  foot = null,
  lineActions,
  canRun = false,
  doneAt,
  onToast,
  next = false,
  readyBy = null,
  readyPlanned = false,
  struckPromise = null,
  nowMs,
  late = null,
  state,
  orders,
  paid = null,
  readyAt = null,
  readyTitle = null,
  refunded = [],
  motion = null,
  span = 1,
  latePct,
  oneTap,
  allergyChips = [],
  dueOf,
  flashRows,
  picker = null,
  reprint = true,
}: PassCardProps) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onSlotsChanged(rerender), []);
  const running = useRef(new Set<string>());
  const now = nowMs ?? order.placed_at;

  const st = state ?? readiness(order, nowMs).state;
  const cardReady = st === 'ready' || st === 'sent';
  const note = order.lines.find((l) => l.order_note !== null)?.order_note ?? null;
  const type = orderTypeOf(order);

  // lines by station, in the point's station order (an unknown station last, in line order); a refunded line's station too
  const { groups, counter, rowCount } = cardGroups(order, stations, refunded);
  const open = order.lines.filter((l) => !l.handed_over);
  const doneN = open.filter((l) => l.stage === 'done').length;

  // ⚠️ v1.0.17: a bag's Reprint runs for every order of it (one button per action key)
  const slotsByOrder = (orders ?? [order.order_id]).map((order_id) => passCardActions({ order_id, point_id: pointId }));
  const slot = slotsByOrder[0] ?? [];
  const sameKey = (key: string) => slotsByOrder.flatMap((list) => list.filter((a) => a.key === key));
  const run = (key: string, action: (typeof slot)[number]) => {
    if (running.current.has(key)) return;
    running.current.add(key);
    runSlotAction(action).then(
      (res) => {
        running.current.delete(key);
        if (res.toast !== undefined) onToast?.(res.toast);
      },
      () => {
        running.current.delete(key);
        onToast?.(t('errors.UNKNOWN'), 'warn');
      },
    );
  };
  const classes = [
    'pc',
    'pc--r3',
    st === 'ready' || st === 'hold' || st === 'sent' ? st : null,
    next ? 'pc--next' : null,
    late?.kind === 'order' ? 'pc--lateb' : null,
    late?.kind === 'waiting' ? 'pc--late' : null,
  ]
    .filter((c) => c !== null)
    .join(' ');
  const [byBefore, byAfter = ''] = readyPlanned ? t('q.ready_planned').split('{t}') : t('pass.ready_by').split('{time}');
  // ⚠️ 03b v1.0.16 §3.4 (R3-B-1, R3-M-5): the pickup time and the pickup card's station-less lines ("From the counter")
  const pickup = order.pickup_at_ms ?? null;
  const [puBefore, puAfter = ''] = t('pass.pickup_label').split('{time}');
  const mins = Math.max(0, Math.floor((now - order.placed_at) / 60_000));
  // ⚠️ KR3-3 (KQ16-2): a billed order is " · Paid" on any card (was the PAID chip); the screen's bill read wins
  // ⚠️ 12 v1.4 P-2: a delivery bag shows its own bold PAID / NOT PAID in place of " · Paid"
  const deliveryPaid = deliveryPaidMark(order);
  const paidShown = deliveryPaid !== null ? null : (paid ?? (order.paid === true ? 'paid' : null));
  const typeIcon = type === 'dine_in' ? 'dine_in' : type === 'parking' ? 'car' : 'bag';

  return (
    <article
      className={span > 1 ? `${classes} pc--wide` : classes}
      data-span={span}
      data-order={order.order_id}
      data-late={late?.kind ?? 'none'}
      {...(motion !== null ? { 'data-motion': motion } : {})}
      {...(orders !== undefined && orders.length > 1 ? { 'data-orders': orders.join(' ') } : {})}
    >
      <div className="pc__h">
        <Ident order={order} />
        <span className="pc__hm">
          <span className="pc__ty" data-type={type}>
            <PassIcon name={typeIcon} />
            {/* ⚠️ 12 v1.6 (QA) R3-01: a delivery bag says Delivery (12 K-1 identifier DELIVERY D12); the filter still counts it under Takeaway */}
            <span>{order.lines[0]?.order_type === 'delivery' || order.identifier.kind === 'delivery' ? t('order.delivery') : t(`pass.filter.${type}`)}</span>
            {paidShown !== null && (
              <span className="pc__pd" data-paid={paidShown}>
                {' · '}
                <b>{t(paidShown === 'paid' ? 'pass.r3.paid' : 'pass.r3.unpaid')}</b>
              </span>
            )}
            {deliveryPaid !== null && (
              <b className="pc__dp" data-delivery-paid={deliveryPaid}>
                {t(deliveryPaid === 'paid' ? 'dd.pass.paid' : deliveryPaid === 'cash_at_door' ? 'dd.pass.cash_at_door' : 'dd.pass.not_paid')}
              </b>
            )}
            {order.pickup_at_ms != null && (
              // ⚠️ v1.0.17 (frame PackerPass): a phone (pickup) order shows the phone glyph
              <span className="pc__ph" title={t('pass.phone_order')} aria-label={t('pass.phone_order')}>
                <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15.5 15.5 0 0 1 4 5.5a2 2 0 0 1 2-2z" />
                </svg>
              </span>
            )}
          </span>
          <span className="pc__t pc__ms">
            {late?.kind === 'order' ? (
              // ⚠️ 03b v1.0.55 KR4-2: "Karahi 8 min late", the latest dish, its name whole
              <span className="pc__lt pc__lt--what c-warn" data-late-mark="order" data-minutes={late.minutes}>
                <PassIcon name="late" />
                <span>{late.name === null ? fill(t('pass.r4.late'), { n: String(late.minutes) }) : fill(t('pass.r4.item_late'), { item: piece(late.name), n: String(late.minutes) })}</span>
              </span>
            ) : readyAt !== null && st === 'sent' ? (
              <span className="pc__m pc__rdat c-ok" data-ready-at="" {...(readyTitle !== null ? { title: readyTitle } : {})}>
                <Num text={t('pass.r3.ready_at')} slot="{time}" value={timeText(readyAt, utcOffsetMs)} />
              </span>
            ) : (
              <span className="pc__m pc__min" data-min="">
                <b>
                  <Num text={t('pass.r3.min')} slot="{n}" value={String(mins)} />
                </b>
              </span>
            )}
            {rowCount > LONG_CARD_ROWS && (
              <span className="pc__m pc__of" data-of-done="">
                {fill(t('pass.r3.of_done'), { done: String(doneN), all: String(open.length) })}
              </span>
            )}
            {order.lines.some((l) => l.qr === true) && <b className="pc__m" data-qr="">QR</b>}
            {next && <b className="pc__m pc__next">{t('pass.pack_next')}</b>}
            {!next && st === 'sent' && readyBy !== null && <b className="pc__m pc__next pc__next--wait">{t('pass.waiting_counter')}</b>}
            {/* ⚠️ 03b v1.0.27 KQ12-1 (QA12-1 (4)): the table was marked clean with this paid food not served */}
            {order.identifier.kind === 'table' && order.identifier.cleared === true && (
              <b className="pc__m pc__next pc__clr" data-cleared="">
                {t('pass.table_cleared')}
              </b>
            )}
            {readyBy !== null && (
              <span className="pc__m" {...(readyPlanned ? { 'data-planned': '' } : {})}>
                {byBefore}
                <span className="num">{timeText(readyBy, utcOffsetMs)}</span>
                {byAfter}
              </span>
            )}
            {readyPlanned && struckPromise !== null && (
              <s className="pc__m muted num" dir="ltr" data-promise="">
                {timeText(struckPromise, utcOffsetMs)}
              </s>
            )}
            {pickup !== null && !(readyPlanned && struckPromise !== null) && (
              <span className="pc__m pc__pickup">
                {puBefore}
                <span className="num">{timeText(pickup, utcOffsetMs)}</span>
                {puAfter}
              </span>
            )}
          </span>
        </span>
        {/* ⚠️ KR3-3: Reprint = the printer icon in the head's corner, 48 × 48 (03c's card action, one tap) */}
        {/* ⚠️ 03b v1.0.46 KR3-19 (§3.10, #208 P-7, was the takeover row's rule): no Reprint on an archived point */}
        {reprint && slot.map((a) => (
          <button key={a.key} type="button" className="btn rp pc__rp" disabled={!up} aria-label={a.label} title={a.label} onClick={() => sameKey(a.key).forEach((x, n) => run(`${a.key}:${n}`, x))}>
            <PassIcon name="printer" />
          </button>
        ))}
      </div>
      {note !== null && !isAllergyNote(note, allergyChips) && (
        <div className="pc__on">
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4h10l4 4v12H5z" />
            <path d="M15 4v4h4" />
            <path d="M8.5 12.5h7" />
            <path d="M8.5 16h5" />
          </svg>
          <span>{note}</span>
        </div>
      )}
      {note !== null && isAllergyNote(note, allergyChips) && (
        <div className="pc__al">
          <AllergyNote note={note} />
        </div>
      )}
      {/* ⚠️ 03b v1.0.46 KR3-16 (2), (3): every row shows (no inner scroll); a wide card stands its station groups in
          `span` dish columns (pass/layout.ts dishColumns: a group never splits, the stations in the point's order) */}
      {(() => {
        const drawGroup = (g: (typeof groups)[number]) => {
          const station = stations.find((x) => x.station_id === g.station_id) ?? null;
          const name = station?.name ?? '';
          return [
            name !== '' && (
              <div key={`g-${g.station_id}`} className={station?.dark === true ? 'pc__g pc__g--off' : 'pc__g'} data-station={g.station_id}>
                {station?.dark === true && <PassIcon name="warn" />}
                <span>{name}</span>
              </div>
            ),
            ...g.rows.map((r) => {
              const ownDoneAt = r.parts.reduce<number | null>((n, p) => {
                const at = doneAt?.get(p.order_item_id);
                return at === undefined ? n : n === null ? at : Math.max(n, at);
              }, null);
              const due = dueOf === undefined ? null : r.parts.reduce<number | null>((n, p) => {
                const at = dueOf(p.order_item_id);
                return at === null ? n : n === null ? at : Math.min(n, at);
              }, null);
              const view = rowView(r.line, {
                station,
                cardReady,
                canRun: canRun && lineActions !== undefined,
                tags: lineTags(r.line),
                ownDoneAt,
                nowMs: now,
                ...(latePct === undefined ? {} : { latePct }),
                dueAt: due,
                parts: r.parts,
                oneTap: oneTap?.has(r.line.station_id) === true,
              });
              const acts = view.end.kind === 'start' || view.end.kind === 'done' || view.end.kind === 'undo';
              return (
                <LineRow
                  key={r.line.order_item_id}
                  line={r.line}
                  view={view}
                  utcOffsetMs={utcOffsetMs}
                  nowMs={now}
                  allergyChips={allergyChips}
                  flash={flashRows?.has(r.line.order_item_id) === true}
                  {...(acts && lineActions !== undefined ? { action: lineActions(r.line, r.parts, view.end) } : {})}
                  {...(r.of === undefined ? {} : { of: r.of })}
                  {...(r.split === undefined ? {} : { split: r.split })}
                />
              );
            }),
            ...g.gone.map((n) => (
              <div key={`rf-${n.order_item_id}`} className="pl pl--r3 pl--muted pl--struck" data-id={n.order_item_id} data-state="refunded" data-end="none">
                <span className={`pl__si c-${refundedRow().tone}`} title={t('pass.r3.refunded')}>
                  <PassIcon name="refunded" />
                  <span className="sr">{t('pass.r3.refunded')}</span>
                </span>
                <span className="pl__t">
                  <bdi className="pl__nm">{dishName(n.item_name)}</bdi>
                  {n.units !== null && n.units > 1 && ' '}
                  {n.units !== null && n.units > 1 && <span className="q num" dir="ltr">{`×${n.units}`}</span>}
                </span>
                <span className="pl__end" />
              </div>
            )),
          ];
        };
        const counterRows = counter.length > 0 && [
          <div key="g-counter" className="pc__g">
            {t('cart.from_counter')}
          </div>,
          ...counter.map((l) => (
            <div key={l.order_item_id} className="pl pl--r3 pl--counter" data-id={l.order_item_id}>
              <span className="pl__si c-mute" />
              <span className="pl__t">
                <bdi className="pl__nm">{dishName(l.item_name)}</bdi>
                {(l.units > 1 || isWeighed(l)) && ' '}
                {(l.units > 1 || isWeighed(l)) && <span className="q num" dir="ltr">{passQty(l) /* ⚠️ 05 v1.0.94 D7G-1 */}</span>}
              </span>
              <span className="pl__end" />
            </div>
          )),
        ];
        if (span <= 1) return <div className="pc__ls">{groups.map(drawGroup)}{counterRows}</div>;
        const cols = dishColumns(
          groups.map((g) => g.rows.length + g.gone.length),
          span,
        );
        return (
          <div className="pc__ls pc__ls--cols" data-cols={cols.length}>
            {cols.map((idx, c) => (
              <div key={c} className="pc__dc" data-dish-col={c}>
                {idx.map((i) => drawGroup(groups[i]!))}
                {c === cols.length - 1 && counterRows}
              </div>
            ))}
          </div>
        );
      })()}
      {/* ⚠️ 03b v1.0.40 KQ23-15 (kept in part 1): the reserved status strip — the Ready's Undo and the card's messages */}
      <div className="pc__slot" data-slot="">
        {band}
      </div>
      {/* ⚠️ KR3-4: the foot only when it holds something (the main button, its ⏱, the Due panel) */}
      {/* ⚠️ 03b v1.0.46 KR3-17: the waiter list takes the foot's place while it is open */}
      {picker !== null && picker !== false ? <div className="pc__f pc__f--r3 pc__f--pick">{picker}</div> : foot !== null && foot !== false && <div className="pc__f pc__f--r3">{foot}</div>}
    </article>
  );
}
