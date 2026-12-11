import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { tokenLabel } from '../../../i18n/token-label';
import { timeText } from '../../alerts/labels';
import { onSlotsChanged, passCardActions, runSlotAction } from '../../kds/slots';
import { dayLabel } from '../../kds/station/Identifier';
import type { PointLine, PointOrder, PointStation } from '../contracts';
import { LineRow } from './LineRow';
import { groupLines, type PassRow } from './parts';
import { readiness, type ReadinessState } from './readiness';
import { qtyText } from '../../kds/station/qty';

// 03b v1.0.8 §3.4 (#74, Q-47, Q-50; P2; frames 03b-S02 Pass / PassRush / PassUrdu, 03b-C10 / C12 PassCards): one card
// per order. Header: the identifier (LTR; a token with its day, a parking plate with the car type), "placed {time}"
// (12-hour, hub zone) and the readiness pill (Ready / HOLD AT PASS / Cooking; none when everything is handed over).
// The order note, then the lines grouped by station in the point's station order ("{station} · no screen" for a
// screenless one), folded after 7 lines when there are more than 8 ("+n more lines"). Then what P3 adds (`band`: the
// Ready band and card messages; `buttons`: Ready to serve / Hand over; `lineActions`: screenless Start / Done), and the
// 03c card actions (Reprint, `btn rp`). The card re-renders on notifySlots (03c's printed set, ticket cache); a slot
// action runs once per tap (ref guard) and its toast goes to the page's toast bus; every button is off while offline.
// 03b v1.0.11 §3.4 (STAB-5): a split line's parts with one stage and hand-over state are one row (`groupLines`); the
// fold counts rows; `lineActions` gets the row's parts.

const SHOWN = 7;
const FOLD_AFTER = 8;

const PILL = {
  // ⚠️ 03b v1.0.19 §8 (QA design review): "Ready" only once the bag is marked ready (`sent`); every line done, not
  // marked yet → "All done" (outlined), so a Ready pill never sits beside Bag ready
  ready: { cls: 'rd c-ok', key: 'pass.all_done', icon: <path d="M5 12.5l4.5 4.5L19 7.5" /> },
  sent: { cls: 'rd c-ok solid', key: 'pass.ready', icon: <path d="M5 12.5l4.5 4.5L19 7.5" /> },
  hold: {
    cls: 'rd c-warn',
    key: 'pass.hold',
    icon: (
      <>
        <rect x="6.5" y="5" width="3.5" height="14" rx="1" />
        <rect x="14" y="5" width="3.5" height="14" rx="1" />
      </>
    ),
  },
  cooking: {
    cls: 'rd c-mute',
    key: 'pass.cooking',
    icon: <path d="M12 21c-4 0-6.5-2.6-6.5-6.2 0-3.6 2.8-5.6 4-8.8 2.2 1.4 2.8 3.6 2.6 5.4 1.2-.4 2-1.6 2.2-3 2 1.8 2.2 4.2 2.2 6.4C16.5 18.4 15 21 12 21z" />,
  },
} as const;

export interface PassCardProps {
  order: PointOrder;
  stations: readonly PointStation[];
  pointId: string;
  utcOffsetMs: number;
  /** the socket is up; every button is off when not */
  up: boolean;
  /** P3: the Ready band and the card's messages; ⚠️ 03b v1.0.40 KQ23-15: in the reserved status strip above the footer */
  band?: ReactNode;
  /** P3: Ready to serve / Hand over, in the footer before the slot actions */
  buttons?: ReactNode[];
  /** P3: a line's own actions (Start / Done); `parts` = the lines a grouped row stands for (v1.0.11, STAB-5) */
  lineActions?: (line: PointLine, parts: readonly PointLine[]) => ReactNode;
  onToast?: (text: string, tone?: 'ok' | 'warn') => void;
  /** ⚠️ 03b v1.0.13 §3.4 (STAB-6): the point's round tags by load (cards/parts.ts passRounds) */
  rounds?: ReadonlyMap<string, string>;
  /** 02b-tk C3-4 (frame PackerPass): the first card of the Takeaway filter ("Pack next") */
  next?: boolean;
  /** 02b-tk C3-4: the takeaway order's promise (open-orders), "Ready by {time}"; null / absent = not shown */
  readyBy?: number | null;
  /** ⚠️ 03b v1.0.20 / 02b v1.0.29 (QA-R2, BUG-12): `readyBy` is the boosted planned time — "Ready ~{time}" */
  readyPlanned?: boolean;
  /** ⚠️ 03b v1.0.21 §3.4 (owner 2026-11-28 QA-R3, BUG-5; BR-1): with `readyPlanned`, the stored promise struck through */
  struckPromise?: number | null;
  /** ⚠️ 03b v1.0.16 §3.4 (R3-M-5): hub now, for a pickup card's station-less hold (absent: the hold never passes) */
  nowMs?: number;
  /** 02b-TK L-CLIENT-1 item 2 (03b v1.0.16 §3.4 Not collected): minutes since the whole bag was ready, past its window */
  late?: number | null;
  /** ⚠️ 03b v1.0.17 §3.4 ("Pass bag = token"): the bag's state (bags.ts bagState); absent = this order's own readiness */
  state?: ReadinessState;
  /** ⚠️ v1.0.17: every order of the bag (03c Reprint for each); absent = the card's order */
  orders?: readonly string[];
  /** ⚠️ v1.0.17 (QA design audit): the one Due pill; ⚠️ v1.0.40 KQ23-15: in the reserved status strip (it arrives late) */
  due?: ReactNode;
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
  return <span className="pc__n">{id.label}</span>;
}

/** "placed {time}" with the time in a `.num` span (LTR inside an Urdu sentence) */
function Placed({ ms, utcOffsetMs }: { ms: number; utcOffsetMs: number }) {
  const [before, after = ''] = t('pass.placed').split('{time}');
  return (
    <span className="pc__m">
      {before}
      <span className="num">{timeText(ms, utcOffsetMs)}</span>
      {after}
    </span>
  );
}

export function PassCard({ order, stations, pointId, utcOffsetMs, up, band, buttons = [], lineActions, onToast, rounds, next = false, readyBy = null, readyPlanned = false, struckPromise = null, nowMs, late = null, state, orders, due = null }: PassCardProps) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onSlotsChanged(rerender), []);
  const running = useRef(new Set<string>());

  const r = { state: state ?? readiness(order, nowMs).state };
  const pill = r.state === 'none' ? null : PILL[r.state];
  const note = order.lines.find((l) => l.order_note !== null)?.order_note ?? null;

  // lines by station, in the point's station order (an unknown station last, in line order)
  const rank = new Map(stations.map((s, i) => [s.station_id, i]));
  const byStation: Array<{ station_id: string; lines: PointLine[] }> = [];
  for (const l of order.lines) {
    const g = byStation.find((x) => x.station_id === l.station_id);
    if (g === undefined) byStation.push({ station_id: l.station_id, lines: [l] });
    else g.lines.push(l);
  }
  byStation.sort((a, b) => (rank.get(a.station_id) ?? stations.length) - (rank.get(b.station_id) ?? stations.length));
  const groups: Array<{ station_id: string; rows: PassRow[] }> = byStation.map((g) => ({ station_id: g.station_id, rows: groupLines(g.lines) }));
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  const only = groups.length === 1 ? stations.find((s) => s.station_id === groups[0]!.station_id) : undefined;
  const oneScreenless = only?.screenless === true ? only.name : null;
  let budget = total > FOLD_AFTER ? SHOWN : total;
  const shown = groups.flatMap((g) => {
    if (budget <= 0) return [];
    const rows = g.rows.slice(0, budget);
    budget -= rows.length;
    return [{ ...g, rows }];
  });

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
  const footer = buttons.length + slot.length > 0;
  const classes = ['pc', r.state === 'ready' || r.state === 'hold' || r.state === 'sent' ? r.state : null, next ? 'pc--next' : null, late !== null ? 'pc--late' : null].filter((c) => c !== null).join(' ');
  const [byBefore, byAfter = ''] = readyPlanned ? t('q.ready_planned').split('{t}') : t('pass.ready_by').split('{time}');
  // ⚠️ 03b v1.0.16 §3.4 (R3-B-1, R3-M-5): the pickup time (Boost keeps it) and the pickup card's station-less lines,
  // under "From the counter", outside the pick and Handover sheets
  const pickup = order.pickup_at_ms ?? null;
  const [puBefore, puAfter = ''] = t('pass.pickup_label').split('{time}');
  const counter = pickup === null ? [] : (order.no_station_lines ?? []);

  return (
    <article className={classes} data-order={order.order_id} {...(orders !== undefined && orders.length > 1 ? { 'data-orders': orders.join(' ') } : {})}>
      <div className="pc__h">
        <div className="pc__id">
          <Ident order={order} />
          {order.pickup_at_ms != null && (
            // ⚠️ v1.0.17 (frame PackerPass): a phone (pickup) order shows the phone glyph by its token
            <span className="pc__ph" title={t('pass.phone_order')} aria-label={t('pass.phone_order')}>
              <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15.5 15.5 0 0 1 4 5.5a2 2 0 0 1 2-2z" />
              </svg>
            </span>
          )}
          {/* ⚠️ v1.0.17 §8 (QA design review): the state title and the times on one line beside the token */}
          <span className="pc__t">
            {next && <b className="pc__next">{t('pass.pack_next')}</b>}
            {!next && r.state === 'sent' && readyBy !== null && <b className="pc__next pc__next--wait">{t('pass.waiting_counter')}</b>}
            {/* ⚠️ 03b v1.0.27 KQ12-1 (QA12-1 (4)): the table was marked clean with this paid food not served */}
            {order.identifier.kind === 'table' && order.identifier.cleared === true && (
              <b className="pc__next pc__clr" data-cleared="">
                {t('pass.table_cleared')}
              </b>
            )}
            {/* ⚠️ 03b v1.0.23 KQ1-3 (D1-3): a round the guest already paid for shows PAID */}
            {/* ⚠️ 03b v1.0.31 KQ16-2 (QA16-21): and every card whose order is billed (paid), not only paid-first rounds */}
            {(order.paid === true || order.lines.some((l) => l.paid === true)) && <b className="pc__next pc__paid">{t('pass.paid')}</b>}
            <span className="pc__ms">
              {readyBy !== null && (
                <span className="pc__m" {...(readyPlanned ? { 'data-planned': '' } : {})}>
                  {byBefore}
                  <span className="num">{timeText(readyBy, utcOffsetMs)}</span>
                  {byAfter}
                </span>
              )}
              {/* ⚠️ 03b v1.0.21 (QA-R3, BUG-5): the counter's struck promise beside "Ready ~"; it stands for the pickup */}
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
              <Placed ms={order.placed_at} utcOffsetMs={utcOffsetMs} />
              {/* ⚠️ v1.0.17 §8 (03b §3.4 "No screen" chip): a one-station card of a screenless station says it here */}
              {oneScreenless !== null && <span className="pc__m pc__nos">{fill(t('pass.group_no_screen'), { station: oneScreenless })}</span>}
            </span>
          </span>
        </div>
        {pill !== null && (
          <span className={pill.cls}>
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              {pill.icon}
            </svg>
            {t(pill.key)}
          </span>
        )}
      </div>
      {note !== null && (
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
      <div className="pc__ls">
        {shown.map((g) => {
          const st = stations.find((s) => s.station_id === g.station_id);
          const name = st?.name ?? '';
          // ⚠️ v1.0.17 §8 (QA design review): the station line only on a card with lines of 2+ stations (a one-station
          // card's "no screen" is the station strip's chip)
          return [
            groups.length > 1 && (
              <div key={`g-${g.station_id}`} className="pc__g">
                {st?.screenless === true ? fill(t('pass.group_no_screen'), { station: name }) : name}
              </div>
            ),
            ...g.rows.map((r) => {
              const round = r.line.load_id == null ? undefined : rounds?.get(r.line.load_id);
              return <LineRow key={r.line.order_item_id} line={r.line} actions={lineActions?.(r.line, r.parts)} {...(round === undefined ? {} : { round })} {...(r.of === undefined ? {} : { of: r.of })} />;
            }),
          ];
        })}
        {counter.length > 0 && [
          <div key="g-counter" className="pc__g">
            {t('cart.from_counter')}
          </div>,
          ...counter.map((l) => (
            <div key={l.order_item_id} className="pl pl--counter" data-id={l.order_item_id}>
              <span className="pl__t">
                <span className="q">{qtyText(l.units)}</span>
                {l.item_name}
              </span>
            </div>
          )),
        ]}
        {total > FOLD_AFTER && <div className="pc__more">{fill(t('pass.more_lines'), { n: String(total - SHOWN) })}</div>}
      </div>
      {/* ⚠️ 03b v1.0.40 KQ23-15 (QA21-15): ONE reserved status strip of fixed height between the lines and the buttons —
          the Due pill and Ask a manager, the Ready band with its Undo, the hand-over row, "Tap Start first", "Not
          collected"; several at once scroll inside it; it never adds height (the card's height is the screen's one) */}
      <div className="pc__slot" data-slot="">
        {due !== null && <div className="pc__duerow">{due}</div>}
        {band}
      </div>
      {/* ⚠️ KQ23-15: the footer is always drawn (empty when there is no button), so nothing above it ever moves */}
      <div className={footer ? (buttons.length <= 1 ? 'pc__f pc__f--1' : 'pc__f') : 'pc__f pc__f--none'}>
        {buttons}
        {slot.map((a) => (
          <button key={a.key} type="button" className="btn rp" disabled={!up} onClick={() => sameKey(a.key).forEach((x, n) => run(`${a.key}:${n}`, x))}>
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 9V3.5h10V9" />
              <rect x="3.5" y="9" width="17" height="8" rx="2" />
              <path d="M7 14.5h10V21H7z" />
            </svg>
            {a.label}
          </button>
        ))}
      </div>
    </article>
  );
}
