import { carriedTag } from '../../../../../i18n/token-label';
import { TokTag } from '../shared/TokTag'; // ⚠️ 12 v1.6 (QA) R3-15, D-28: a carried key "D3 · Carried · 21 Dec"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { newUlid } from '../../../../../app/ulid';
import { t, type MessageKey } from '../../../../../i18n';
import { en, errorKey, fill } from '../../../../../i18n/en';
import { timeText } from '../../../../alerts/labels';
import { CloseX, Dialog, Ico } from '../../../../alerts/ui';
import { useShell } from '../../../shell/hooks';
import { NARROW_KIOSK_QUERY, ONE_COLUMN_QUERY, useMedia } from '../../../shell/layout';
import { MONEY_DIR, money } from '../../money';
import { createDelayed, UNDO_MS } from '../../takeaway/handover';
import { useHubNow } from '../../takeaway/QueueRail';
import { DELIVERY_RUSH_KEY, DELIVERY_RUSH_OPEN, readRushOverride, rushOn, toggledOverride, writeRushOverride } from '../../takeaway/rush';
import type { HubError } from '../../../../../api/hub-admin';
import { doorError } from '../cash/door-list-model';
import { useRiderApp } from '../shared/rider-app';
import { createBoardApi, type DispatchTripPayload } from './api';
import { backForMin, buildBoard, findDeliveries, lateMin, pickable, readyBehindMin, readyInMin, sendRiders, withLate, type AreaGroup, type BoardDelivery, type BoardModel, type DeliveryBoardData, type RiderLane, type RosterRider } from './board-model';
import { axisTicks, axisWindow, laneTrack, pctOf, type AxisDensity, type AxisWindow } from './axis';

/** S35 d: the time axis places marks through CSS custom properties the ui-kit rules read (`--at`, `--w`), not inline style */
const place = (at: number, w?: number) => (el: HTMLElement | null) => {
  if (el === null) return;
  el.style.setProperty('--at', `${at}%`);
  if (w !== undefined) el.style.setProperty('--w', `${w}%`);
};
import { changeHint, changeNeed, FLOAT_STEP_MINOR, loadCheck, picked, prune, startFloat, toggle, toggleArea } from './pick';
import { RiderLine, useMaySeeRiders, useSeesRiders } from '../map/RiderLine';
import { RidersMap, ViewSeg } from '../map/RidersMap';
import type { RiderLive } from '../map/api';
import { useRiderLive, useRiderTripsShown } from '../map/use-riders';
import './styles';

// ⚠️ 12 v1.4 §8 "Delivery — Board" (§11 task 11; owner sign-off of the design round 2026-12-20; frames Board,
// BoardPicked, LoadCheck, LoadCheckMixed, SendUndo, BoardRush, BoardEmpty and their 1280 / 800 / Urdu twins). The
// Delivery tab (05a S-1). Only the hand-off's **exists** and **client-only** rows (docs/design/handoff/12/GAPS-board.md):
//   - Q1 `delivery-board`, read again on `delivery_board_changed`, a reconnect or the page coming back (§3.11);
//   - In the kitchen (n of m ready, Not paid, by …) · Later today · Ready to go (Came back first, then by area with its
//     ride time; Late n min; Paid / Not paid / cash to collect) · On the road (a lane per rider with keys out or
//     delivered; Out since; the stops);
//   - pick bags (per area too), the picked bar (n picked · To collect · Clear), Send with a rider, the load check (read
//     each number, two areas, a late bag left behind, the change float ±500), #2 `DispatchTrip` after a 5 s Undo
//     (G-B16, the hand-over's delay), the refusals per bag (R-2);
//   - rush at 10 open deliveries or by the pill (12-Q40 (15)), the empty board, the tablet tabs (portrait).
// ⚠️ 12 v1.5 §8 (§11 task 11b; frames Board, BoardPicked, BoardRoad, BoardFind, RidersToday, AreasPause): the card
// shows the D-number, first name, items, address and phone (DR-1; owner 12-Q40 (7): everyone on the Delivery screen),
// "Back for n min", "ready in n min"; the riders of the day from attendance (DR-2, DR-15): out lanes with the trip's stops,
// back-by and the cash to hand in (owner 12-Q40 (9)), free lanes "In since · Free to go" — only those are Send buttons
// (12-Q45); Who is in today: mark in / out (#15; RIDER_ON_TRIP shown); find by phone / name / area / D-number (test 75);
// Areas: pause 30 min / 1 hour or open again (#12, `pause-delivery-area`).
// One delivery opens in the drawer of lane DETAIL (`renderDrawer`).

export interface DeliveryBoardProps {
  /** lane DETAIL's `DeliveryDrawer({ order_id, onClose })`; absent = the bags do not open */
  renderDrawer?: (order_id: string, onClose: () => void, start?: 'cancel', onShowMap?: (trip_id: string) => void) => ReactNode;
  /** lane ORDER's New order; absent = no button */
  onNewOrder?: () => void;
  /** ⚠️ 12 v1.6 §8 (QA item 5): this counter's held delivery drafts — "Held · n" opens Held */
  held?: { count: number; onOpen(): void } | undefined;
  /** ⚠️ 12 v1.5 Takeaway strip (G-C28): `send` = only Ready to go and the riders, in the strip's sheet (no kitchen,
   *  tools, tabs, top-bar context or rush — the takeaway screen keeps its own) */
  part?: 'send';
}

interface Trip extends DispatchTripPayload {
  id: string;
  rider_name: string;
  tokens: string[];
}

const BOARD_REFETCH_MS = 150;

/** Q1, read again on its frame (debounced), a reconnect and the page coming back. */
export function useDeliveryBoard(): { data: DeliveryBoardData | null; failed: boolean; retry(): void } {
  const shell = useShell();
  const api = useMemo(() => createBoardApi(shell.api), [shell.api]);
  const [data, setData] = useState<DeliveryBoardData | null>(null);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    const mine = ++request.current;
    const answer = await api.board().catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    if (mine !== request.current) return;
    if (!answer.ok) {
      // a refused read drops what was shown; a lost network keeps it (as the takeaway rail, BUG-12)
      if (answer.error.kind !== 'network') setData(null);
      return setFailed(true);
    }
    setFailed(false);
    setData(answer.data);
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = shell.live.subscribe((m) => {
      if (m.kind !== 'delivery_board_changed' && m.kind !== 'reconnect' && m.kind !== 'visible') return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, BOARD_REFETCH_MS);
    });
    return () => {
      off();
      if (timer !== null) clearTimeout(timer);
    };
  }, [shell.live, load]);
  return { data, failed, retry: () => void load() };
}

/** A reason code's words ("Wrong address"); an unknown code shows as sent. */
function reasonText(prefix: 'dl.board.reason.came_back.' | 'dl.send.reason.', code: string): string {
  const key = `${prefix}${code}`;
  return key in en ? t(key as MessageKey) : code;
}

const f = (key: MessageKey, values: Record<string, string | number>) => fill(t(key), Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])));

function Money({ minor }: { minor: number }) {
  return (
    <span className="money" dir={MONEY_DIR}>
      {money(minor)}
    </span>
  );
}

function PayMark({ x }: { x: BoardDelivery }) {
  if (x.paid)
    return (
      <span className="tk-chip tk-chip--ok">
        <span className="dl-l">{t('dl.board.paid')}</span>
      </span>
    );
  if (x.pay_plan === 'prepaid')
    return (
      <span className="tk-chip tk-chip--danger">
        <span className="dl-l">{t('dl.board.not_paid')}</span>
      </span>
    );
  return (
    <span className="dl-cash">
      <Ico name="cash" />
      <Money minor={x.cash_due_minor} />
    </span>
  );
}

/** ⚠️ 12 v1.5 DR-1: "Rania · 4 items", then the address and the phone (Delivery-screen devices only carry them). */
function Customer({ x }: { x: BoardDelivery }) {
  // 12 delivery QA ui (bug 21): the full name (DR-1 sends it full; "QA" for "QA One" helped nobody), cut by the box
  const name = (x.customer_name ?? '').trim() === '' ? null : x.customer_name!.trim();
  const items = x.items_count === undefined ? null : x.items_count === 1 ? t('dl.board.item_one') : f('dl.board.items', { n: x.items_count });
  const addr = [x.address_text, x.landmark].filter((v): v is string => typeof v === 'string' && v !== '').join(', ');
  if (name === null && items === null && addr === '' && (x.phone ?? '') === '') return null;
  return (
    <span className="dl-who" data-who="">
      {(name !== null || items !== null) && (
        // 12r QA R-49: a long name gives way with "…", the number of items is always whole
        <small className="dl-nm">
          {name !== null && <bdi>{name}</bdi>}
          {items !== null && <span>{name !== null ? ` · ${items}` : items}</span>}
        </small>
      )}
      {addr !== '' && (
        <small className="dl-addr">
          <bdi>{addr}</bdi>
        </small>
      )}
      {(x.phone ?? '') !== '' && (
        <small className="dl-ph" dir="ltr">
          {x.phone}
        </small>
      )}
    </span>
  );
}

function KitchenRow({ x, nowMs, utcOffsetMs, onOpen }: { x: BoardDelivery; nowMs: number; utcOffsetMs: number; onOpen?: (id: string) => void }) {
  const partly = x.ready.points > 1 && x.ready.points_ready > 0;
  const readyIn = readyInMin(x, nowMs);
  // 12 delivery QA ui (bug 21; §8 "late red"): a late card says "Late n min" (the hub's flag, as the bags), and past
  // the kitchen's estimate "Kitchen n min behind" instead of the "ready in" vanishing
  const late = lateMin(x, nowMs);
  const behind = readyIn === null ? readyBehindMin(x, nowMs) : null;
  return (
    <button type="button" className={late === null ? 'dl-k' : 'dl-k dl-k--late'} data-order={x.order_id} onClick={() => onOpen?.(x.order_id)}>
      <b className="tok" dir="ltr">
        <TokTag label={x.token_label} />
      </b>
      <span>
        <b>
          <bdi>{x.area_name}</bdi>
        </b>
        <Customer x={x} />
        <small>
          {partly && <span>{f('dl.board.of_ready', { n: x.ready.points_ready, m: x.ready.points })} </span>}
          {readyIn !== null && <span data-ready-in="">{f('dl.board.ready_in', { n: readyIn })} </span>}
          {behind !== null && behind > 0 && (
            <span className="dl-late" data-ready-behind="">
              {f('dl.board.ready_behind', { n: behind })}
            </span>
          )}
          {x.pay_plan === 'prepaid' && !x.paid && (
            <span className="tk-chip tk-chip--danger">
              <span className="dl-l">{t('dl.board.not_paid')}</span>
            </span>
          )}
        </small>
      </span>
      <i>
        {late !== null && <b className="dl-late" data-late="">{f('dl.board.late_min', { n: late })}</b>}
        <small className={x.late ? 'dl-late' : undefined}>{fill(t('dl.board.by'), { t: timeText(x.promised_at, utcOffsetMs) })}</small>
      </i>
    </button>
  );
}

/** ⚠️ 12 v1.6 (QA, owner D-24, R3-26): "2 h", "1.5 h" — the branch's `order_abandon_ms` as hours */
export function noTapHours(ms: number): string {
  return String(Math.round((ms / 3_600_000) * 10) / 10);
}

/** ⚠️ 12 v1.6 (QA, owner D-24, R3-26): a delivery the kitchen dropped — Dispatch (picks it for a rider's Send, #2) and
 *  Cancel (the drawer's Cancel, D-5 / D-6). Resend to the kitchen has no existing path (owner decision D-27). */
function LookCard(p: { x: BoardDelivery; going: boolean; utcOffsetMs: number; selected: boolean; mayDispatch: boolean; onToggle(id: string): void; onOpen?: ((id: string) => void) | undefined; onCancel?: ((id: string) => void) | undefined }) {
  const { x } = p;
  return (
    <div className={`dl-k dl-k--late${p.going ? ' dl-k--going' : ''}`} data-order={x.order_id} data-dropped="">
      <b className="tok" dir="ltr">
        <TokTag label={x.token_label} />
      </b>
      <span>
        <b>
          <bdi>{x.area_name}</bdi>
        </b>
        <Customer x={x} />
        <small>
          <span className="dl-late" data-dropped-text="">
            {f('dl.board.dropped', { n: noTapHours(x.kitchen_dropped!.no_tap_ms) })}
          </span>
        </small>
        <span className="dl-look__acts">
          {p.mayDispatch && pickable(x) && (
            <button type="button" className="dl-pick" aria-pressed={p.selected} disabled={p.going} onClick={() => p.onToggle(x.order_id)}>
              {t(p.selected ? 'dl.board.look.picked' : 'dl.board.look.dispatch')}
            </button>
          )}
          {p.onCancel !== undefined && (
            <button type="button" className="dl-pick" data-look-cancel="" disabled={p.going} onClick={() => p.onCancel!(x.order_id)}>
              {t('dl.board.look.cancel')}
            </button>
          )}
          {p.onOpen !== undefined && (
            <button type="button" className="dl-bag__open" aria-label={fill(t('dl.board.open_bag'), { d: carriedTag(x.token_label) })} disabled={p.going} onClick={() => p.onOpen!(x.order_id)}>
              <Ico name="info" />
            </button>
          )}
        </span>
      </span>
      <i>
        <small className="dl-late">{fill(t('dl.board.by'), { t: timeText(x.promised_at, p.utcOffsetMs) })}</small>
      </i>
    </div>
  );
}
/** 12 v1.7's words for a refusal (12r v0.12 SW-3) */
const refusedText = (e: HubError): string => (e.kind === 'api' ? t(errorKey(e.code)) : t('dl.board.failed'));

// ⚠️ 12 v1.11 R-2 (12r QA R-52): `going` = sent, not answered yet: it keeps its place, greyed, and cannot be tapped
function Bag({ x, nowMs, utcOffsetMs, selected, going, onToggle, onOpen }: { x: BoardDelivery; nowMs: number; utcOffsetMs: number; selected: boolean; going: boolean; onToggle(id: string): void; onOpen?: (id: string) => void }) {
  const app = useRiderApp();
  const can = pickable(x);
  const late = lateMin(x, nowMs);
  const back = x.state === 'came_back';
  const backFor = backForMin(x, nowMs);
  const cls = ['dl-bag', back ? 'dl-bag--back' : '', late !== null && !back ? 'dl-bag--late' : '', !can ? 'dl-bag--off' : '', selected ? 'is-sel' : '', going ? 'dl-bag--going' : ''].filter((c) => c !== '').join(' ');
  const bag = (
    <button
      type="button"
      className={cls}
      data-order={x.order_id}
      aria-pressed={can ? selected : undefined}
      disabled={going}
      // a bag that cannot go opens the delivery (Not paid → its drawer); a pickable one toggles
      onClick={() => (can ? onToggle(x.order_id) : onOpen?.(x.order_id))}
    >
      <span className="dl-bag__t">
        <b className="tok" dir="ltr">
          <TokTag label={x.token_label} />
        </b>
        {selected ? (
          <i className="dl-tick">
            <Ico name="check" />
          </i>
        ) : backFor !== null ? (
          <em data-back-for="">{f('dl.board.back_for', { n: backFor })}</em>
        ) : late !== null ? (
          <em className="dl-late">{f('dl.board.late_min', { n: late })}</em>
        ) : (
          <em>
            {fill(t('dl.board.by'), { t: timeText(x.promised_at, utcOffsetMs) })}
          </em>
        )}
      </span>
      <span className="dl-bag__n">
        <bdi>{x.area_name}</bdi>
        {back && x.came_back_reason !== undefined && <small>{reasonText('dl.board.reason.came_back.', x.came_back_reason)}</small>}
        {/* ⚠️ 12r RC-8 (QA R-47): the counter answered "Bag lost"; it may be picked all the same */}
        {app && x.bag_lost === true && (
          <span className="tk-chip tk-chip--danger" data-bag-lost="">
            <span className="dl-l">{t('ds.bag.is_lost')}</span>
          </span>
        )}
        {/* ⚠️ 12 v1.6 (QA round 2, bug 33; R-2): why this bag cannot be picked */}
        {x.cod_blacklisted === true && (
          <span className="tk-chip tk-chip--danger" data-blacklisted="">
            <span className="dl-l">{t('dl.board.blacklisted')}</span>
          </span>
        )}
        <Customer x={x} />
      </span>
      <span className="dl-bag__f">
        <PayMark x={x} />
      </span>
    </button>
  );
  // 12 delivery QA ui (bug 38; §8 Board): a pickable bag's tap picks it, so it gets its own Open into the delivery
  if (!can || going || onOpen === undefined) return bag;
  return (
    <div className="dl-bagw">
      {bag}
      <button type="button" className="dl-bag__open" data-open-bag={x.order_id} aria-label={fill(t('dl.board.open_bag'), { d: carriedTag(x.token_label) })} onClick={() => onOpen(x.order_id)}>
        <Ico name="info" />
      </button>
    </div>
  );
}

/** the canvas's `dl-g1` … `dl-g3`: one bag takes a third of the row, two take two, more the whole row (12r QA R-38) */
const groupSize = (n: number, app: boolean): string => (!app ? '' : ` dl-g${Math.min(3, Math.max(1, n))}`);

function AreaBlock({ g, sel, going, nowMs, utcOffsetMs, onToggle, onArea, onOpen }: { g: AreaGroup; sel: ReadonlySet<string>; going: ReadonlySet<string>; nowMs: number; utcOffsetMs: number; onToggle(id: string): void; onArea(g: AreaGroup): void; onOpen?: (id: string) => void }) {
  const can = g.bags.filter((x) => pickable(x) && !going.has(x.order_id));
  const on = can.filter((x) => sel.has(x.order_id)).length;
  return (
    <div className={`dl-g${groupSize(g.bags.length, useRiderApp())}${on > 0 ? ' is-on' : ''}`} data-area={g.area_name}>
      <div className="dl-g__h">
        <Ico name="pin" />
        <b>
          <bdi>{g.area_name}</bdi>
        </b>
        {g.travel_ms !== null && <small>{f('dl.board.ride_min', { n: Math.round(g.travel_ms / 60_000) })}</small>}
        {can.length > 1 && (
          <button type="button" className="dl-pick" onClick={() => onArea(g)}>
            {on > 0 ? f('dl.board.picked_n', { n: on }) : f('dl.board.pick', { n: can.length })}
          </button>
        )}
      </div>
      <div className="dl-bags">
        {g.bags.map((x) => (
          <Bag key={x.order_id} x={x} nowMs={nowMs} utcOffsetMs={utcOffsetMs} selected={sel.has(x.order_id)} going={going.has(x.order_id)} onToggle={onToggle} {...(onOpen === undefined ? {} : { onOpen })} />
        ))}
      </div>
    </div>
  );
}

/** the lane track's width in px, so the axis keeps stops a button apart on a narrow column (axis.ts STOP_PX) */
function useTrackWidth(): { ref: (el: HTMLDivElement | null) => void; width: number } {
  const [width, setWidth] = useState(0);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (el === null) return;
    const read = () => setWidth(Math.round(el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return { ref: setEl, width };
}

/** the time labels over the lanes; ⚠️ 12r QA R-38: as many as the track has room for, none over another */
function TimeAxis({ win, nowMs, utcOffsetMs }: { win: AxisWindow; nowMs: number; utcOffsetMs: number }) {
  const track = useTrackWidth();
  return (
    <div className="dl-axis" aria-hidden="true">
      <span />
      <div ref={track.ref}>
        {axisTicks(win, nowMs, utcOffsetMs, track.width).map((x) => (
          <i key={x.now === true ? 'now' : x.ms} className={x.now === true ? 'dl-axis__now' : undefined} data-pct={x.pct} ref={place(x.pct)}>
            <span className="time" dir="ltr">
              {timeText(x.ms, utcOffsetMs)}
            </span>
          </i>
        ))}
      </div>
    </div>
  );
}

function Lane({ lane, utcOffsetMs, sendCount, onSend, onOpen, win, nowMs, density }: { lane: RiderLane; utcOffsetMs: number; sendCount: number; onSend(lane: RiderLane): void; onOpen?: (id: string) => void; win: AxisWindow; nowMs: number; density: AxisDensity }) {
  // ⚠️ 12 v1.5 §8 Board, DR-2: a lane with an open trip sits on the time axis (bar, leg, stops at their promise, home)
  const trackPx = useTrackWidth();
  const track = lane.state === 'free' ? null : laneTrack({ out_at: lane.out_at, back_by: lane.back_by, behind: lane.behind_min !== null, stops: lane.stops }, win, nowMs, density, trackPx.width);
  const free = lane.state === 'free';
  const late = !free && (lane.behind_min !== null || lane.stops.some((s) => s.late && !s.done));
  const kind = free ? 'in' : late ? 'over' : 'out';
  return (
    <div className={`dl-lane dl-lane--${kind}`} data-rider={lane.staff_id} data-state={lane.state}>
      <div className="dl-lane__w">
        <span className={`dl-av dl-av--${kind}`}>{lane.name.slice(0, 1).toUpperCase()}</span>
        <span>
          <b>
            <bdi>{lane.name}</bdi>
          </b>
          {free ? (
            lane.in_since !== null && <small>{fill(t('dl.board.in_since'), { t: timeText(lane.in_since, utcOffsetMs) })}</small>
          ) : lane.behind_min !== null ? (
            <small className="dl-late">{f('dl.board.should_be_back', { n: lane.behind_min })}</small>
          ) : lane.back_by !== null ? (
            <small>{fill(t('dl.board.back_about'), { t: timeText(lane.back_by, utcOffsetMs) })}</small>
          ) : (
            lane.out_since !== null && <small>{fill(t('dl.board.out_since'), { t: timeText(lane.out_since, utcOffsetMs) })}</small>
          )}
          {lane.to_hand_in_minor !== null && lane.to_hand_in_minor > 0 && (
            <small data-hand-in="">
              {t('dl.board.hand_in').split('{amount}')[0]}
              <Money minor={lane.to_hand_in_minor} />
              {t('dl.board.hand_in').split('{amount}')[1]}
            </small>
          )}
          {lane.earlier.length > 0 && (
            // 12 delivery QA ui (bug 41): an earlier trip's delivered keys, still to settle — not stops of this trip
            <small className="dl-prev" data-earlier="">
              <span className="dl-l">{t('dl.board.earlier')}</span>
              {lane.earlier.map((s) => (
                <button type="button" key={s.order_id} className="dl-prev__t" onClick={() => onOpen?.(s.order_id)}>
                  <span dir="ltr">{carriedTag(s.token_label)}</span>
                </button>
              ))}
            </small>
          )}
        </span>
      </div>
      <div className="dl-lane__t" ref={trackPx.ref}>
        {free && sendCount > 0 && (
          <button type="button" className="tk-btn tk-btn--ok dl-send" onClick={() => onSend(lane)}>
            <Ico name="send" />
            <span className="dl-l">{sendCount === 1 ? fill(t('dl.board.send_with_one'), { name: lane.name }) : f('dl.board.send_with', { n: sendCount, name: lane.name })}</span>
          </button>
        )}
        {free && sendCount === 0 && <span className="dl-idle">{t('dl.board.free')}</span>}
        {track !== null && track.onAxis ? (
          <>
            {track.bar !== null && <span className={`dl-bar${track.bar.over ? ' dl-bar--over' : ''}`} data-pct={track.bar.from} data-width={track.bar.width} ref={place(track.bar.from, track.bar.width)} />}
            {track.leg !== null && (
              <span className={track.leg.low === true ? 'dl-leg dl-leg--low' : 'dl-leg'} data-pct={track.leg.pct} ref={place(track.leg.pct)}>
                <span className="time" dir="ltr">
                  {timeText(track.leg.ms, utcOffsetMs)}
                </span>
              </span>
            )}
            {track.stops.map((s) => (
              <button type="button" key={s.order_id} className={`dl-stop dl-stop--axis${s.done ? ' dl-stop--done' : s.late ? ' dl-stop--late' : ''}`} data-pct={s.pct} ref={place(s.pct)} onClick={() => onOpen?.(s.order_id)}>
                <span dir="ltr">{carriedTag(s.token_label)}</span>
              </button>
            ))}
            {track.home !== null && (
              <span className="dl-home" data-pct={track.home} ref={place(track.home)}>
                <Ico name="home" />
              </span>
            )}
          </>
        ) : (
          <span className="dl-toks">
            {lane.stops.map((s) => (
              <button type="button" key={s.order_id} className={`dl-stop${s.done ? ' dl-stop--done' : s.late ? ' dl-stop--late' : ''}`} onClick={() => onOpen?.(s.order_id)}>
                <span dir="ltr">{carriedTag(s.token_label)}</span>
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}

/** ⚠️ 12 v1.5 DR-15 (#15, frame RidersToday): Who is in today — mark a rider in or out; the hub's refusal is shown. */
function RosterSheet(p: { roster: RosterRider[]; utcOffsetMs: number; phone: boolean; may: boolean; busy: string | null; onMark(r: RosterRider, present: boolean): void; onClose(): void }) {
  return (
    <Dialog sheet={p.phone} labelledBy="dl-riders-t" onClose={p.onClose} className="dl-riders">
      <div className="tk-sheet__h">
        <h2 id="dl-riders-t">{t('dl.riders.title')}</h2>
        <CloseX onClose={p.onClose} />
      </div>
      {p.roster.length === 0 && <p className="dl-idle">{t('dl.riders.none')}</p>}
      <ul className="dl-roster">
        {p.roster.map((r) => (
          <li key={r.staff_id} data-rider={r.staff_id} data-state={r.state}>
            <span className={`dl-av dl-av--${r.state === 'not_in' ? 'off' : r.state === 'free' ? 'in' : 'out'}`}>{r.name.slice(0, 1).toUpperCase()}</span>
            <span>
              <b>
                <bdi>{r.name}</bdi>
              </b>
              <small>
                {r.state === 'not_in'
                  ? t('dl.riders.not_in')
                  : r.state === 'out'
                    ? r.back_by !== null
                      ? fill(t('dl.board.back_about'), { t: timeText(r.back_by, p.utcOffsetMs) })
                      : t('dl.riders.out')
                    : r.in_since !== null
                      ? fill(t('dl.board.in_since'), { t: timeText(r.in_since, p.utcOffsetMs) })
                      : t('dl.board.free')}
              </small>
            </span>
            {p.may && (
              <button type="button" className="tk-btn" disabled={p.busy === r.staff_id} onClick={() => p.onMark(r, r.state === 'not_in')}>
                {r.state === 'not_in' ? t('dl.riders.mark_in') : t('dl.riders.mark_out')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

interface AreaRow {
  area_id: string;
  name: string;
  travel_ms: number;
}

/** ⚠️ 12 v1.5 DR-5 (#12, frame AreasPause): each area with its ride; pause 30 min / 1 hour or open again. */
function AreasSheet(p: { areas: AreaRow[]; paused: ReadonlyMap<string, number>; utcOffsetMs: number; phone: boolean; may: boolean; busy: string | null; onPause(a: AreaRow, minutes: number | null): void; onClose(): void }) {
  return (
    <Dialog sheet={p.phone} labelledBy="dl-areas-t" onClose={p.onClose} className="dl-areas">
      <div className="tk-sheet__h">
        <h2 id="dl-areas-t">{t('dl.areas.title')}</h2>
        <CloseX onClose={p.onClose} />
      </div>
      <ul className="dl-roster">
        {p.areas.map((a) => {
          const until = p.paused.get(a.area_id);
          return (
            <li key={a.area_id} data-area-id={a.area_id} data-paused={until === undefined ? undefined : ''}>
              <span>
                <b>
                  <bdi>{a.name}</bdi>
                </b>
                <small className={until === undefined ? undefined : 'dl-late'}>
                  {until === undefined ? f('dl.areas.ride', { n: Math.round(a.travel_ms / 60_000) }) : fill(t('dl.areas.paused_until'), { t: timeText(until, p.utcOffsetMs) })}
                </small>
              </span>
              {p.may &&
                (until === undefined ? (
                  <span className="dl-acts">
                    <button type="button" className="tk-btn" disabled={p.busy === a.area_id} onClick={() => p.onPause(a, 30)}>
                      {t('dl.areas.pause_30')}
                    </button>
                    <button type="button" className="tk-btn" disabled={p.busy === a.area_id} onClick={() => p.onPause(a, 60)}>
                      {t('dl.areas.pause_60')}
                    </button>
                  </span>
                ) : (
                  <button type="button" className="tk-btn" disabled={p.busy === a.area_id} onClick={() => p.onPause(a, null)}>
                    {t('dl.areas.resume')}
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

/** ⚠️ 12 v1.5 DR-1 (frame BoardFind, test 75): "Where is my order?" — the matches with their state, rider and times. */
function FindResults(p: { found: BoardDelivery[]; utcOffsetMs: number; onOpen?: (id: string) => void; riders: RiderLive | null; onShowMap(trip_id: string): void }) {
  if (p.found.length === 0) return <p className="dl-idle" role="status">{t('dl.board.find_none')}</p>;
  return (
    <ul className="dl-found" role="list">
      {p.found.map((x) => {
        const shown = x.state === 'waiting' ? (pickable(x) ? 'ready' : 'waiting') : x.state;
        return (
          <li key={x.order_id}>
            <button type="button" className="dl-k" data-found={x.order_id} onClick={() => p.onOpen?.(x.order_id)}>
              <b className="tok" dir="ltr">
                <TokTag label={x.token_label} />
              </b>
              <span>
                <b>
                  <bdi>{x.area_name}</bdi>
                </b>
                <Customer x={x} />
                <small>
                  {t(`dl.board.state.${shown}` as MessageKey)}
                  {x.rider !== undefined && (
                    <>
                      {' · '}
                      <bdi>{x.rider.name}</bdi>
                    </>
                  )}
                </small>
              </span>
              <i>
                <small>{fill(t('dl.board.find_door'), { t: timeText(x.promised_at, p.utcOffsetMs) })}</small>
                <PayMark x={x} />
              </i>
            </button>
            {/* 12r v0.10 GL-2: where the rider is, for the customer on the phone */}
            <RiderLine live={p.riders} order_id={x.order_id} onShowMap={p.onShowMap} />
          </li>
        );
      })}
    </ul>
  );
}

/** G-B18: the load check — read each number, two areas, a late bag left behind, the change float; Send. */
function LoadCheckSheet(p: { lane: RiderLane; sel: ReadonlySet<string>; all: readonly BoardDelivery[]; phone: boolean; floatMax: number | null; onAdd(id: string): void; onSend(float_minor: number): void; onClose(): void }) {
  // ⚠️ 12 v1.6 DR-3 (QA R3-03): the customers' change is the hint; the stepper starts there, under the cap
  const hint = changeHint(p.sel, p.all);
  const need = changeNeed(p.sel, p.all); // ⚠️ 12 v1.6 (QA R3-19 (4)): the words say the exact need
  const [float, setFloat] = useState(() => startFloat(hint, p.floatMax));
  // ⚠️ 12 v1.6 (QA round 2, bug 27; R-4): the change money stops at the branch's cap (the snapshot's
  // `delivery.float_max_minor`; the hub's 400 stays the guard), so Send never fails 5 s later for it
  const atMax = p.floatMax !== null && float + FLOAT_STEP_MINOR > p.floatMax;
  const c = loadCheck(p.sel, p.all, float);
  return (
    <Dialog sheet={p.phone} labelledBy="dl-load-t" onClose={p.onClose} className="dlg--w dl-load">
      <div className="tk-sheet__h">
        <span className={`dl-av dl-av--in`}>{p.lane.name.slice(0, 1).toUpperCase()}</span>
        <div>
          <h2 id="dl-load-t">{fill(t('dl.load.title'), { name: p.lane.name })}</h2>
          <p className="dl-say">{t('dl.load.say')}</p>
        </div>
        <CloseX onClose={p.onClose} />
      </div>
      <div className="dl-bags">
        {c.bags.map((x) => (
          <div key={x.order_id} className="dl-bag" data-order={x.order_id}>
            <span className="dl-bag__t">
              <b className="tok" dir="ltr">
                <TokTag label={x.token_label} />
              </b>
            </span>
            <span className="dl-bag__n">
              <bdi>{x.area_name}</bdi>
            </span>
            <span className="dl-bag__f">
              <PayMark x={x} />
            </span>
          </div>
        ))}
      </div>
      {c.areas.length > 1 && (
        <p className="dl-note" role="status" data-warn="areas">
          <Ico name="warn" /> {f('dl.load.two_areas', { n: c.areas.length, areas: c.areas.join(', ') })}
        </p>
      )}
      {c.lateLeft.map((x) => (
        <p key={x.order_id} className="dl-note" data-warn="late">
          <Ico name="clock" /> {fill(t('dl.load.late_left'), { token: carriedTag(x.token_label), area: x.area_name })}
          <button type="button" className="dl-pick" onClick={() => p.onAdd(x.order_id)}>
            {fill(t('dl.load.add'), { token: carriedTag(x.token_label) })}
          </button>
        </p>
      ))}
      <div className="dl-row" data-float="">
        <span>{t('dl.load.float')}</span>
        <span className="tk-step" role="group" aria-label={t('dl.load.float')}>
          <button type="button" aria-label={t('dl.load.float_less')} disabled={float <= 0} onClick={() => setFloat((v) => Math.max(0, v - FLOAT_STEP_MINOR))}>
            <Ico name="down" />
          </button>
          <output className="num" dir={MONEY_DIR}>
            {money(float)}
          </output>
          <button type="button" aria-label={t('dl.load.float_more')} disabled={atMax} onClick={() => setFloat((v) => (p.floatMax !== null && v + FLOAT_STEP_MINOR > p.floatMax ? v : v + FLOAT_STEP_MINOR))}>
            +
          </button>
        </span>
        {need > 0 && (
          <small className="dl-float-hint" data-float-hint="">
            {fill(t('dl.load.float_hint'), { amount: money(need) })}
          </small>
        )}
        {p.floatMax !== null && (
          <small className="dl-float-max" data-float-max="">
            {fill(t('dl.load.float_max'), { amount: money(p.floatMax) })}
          </small>
        )}
      </div>
      {p.floatMax !== null && need > p.floatMax && (
        <p className="dl-note" role="status" data-warn="change">
          <Ico name="warn" /> {fill(t('dl.load.float_short'), { need: money(need), max: money(p.floatMax) })}
        </p>
      )}
      <div className="dl-tot">
        <span>
          {t('dl.board.to_collect')} <Money minor={c.to_collect_minor} />
        </span>
        {c.float_minor > 0 && (
          <span>
            {t('dl.load.total_float')} <Money minor={c.float_minor} />
          </span>
        )}
        <b>
          {t('dl.load.brings_back')} <Money minor={c.brings_back_minor} />
        </b>
      </div>
      <div className="tk-sheet__f">
        <button type="button" className="tk-btn" onClick={p.onClose}>
          {t('dl.load.cancel')}
        </button>
        <button type="button" className="tk-btn tk-btn--xl tk-btn--ok" disabled={c.bags.length === 0} onClick={() => p.onSend(c.float_minor)}>
          {fill(t('dl.load.send'), { name: p.lane.name })}
        </button>
      </div>
    </Dialog>
  );
}

type Tab = 'kitchen' | 'ready' | 'road';

export function DeliveryBoard({ renderDrawer, onNewOrder, part, held }: DeliveryBoardProps) {
  const sendOnly = part === 'send';
  const shell = useShell();
  // ⚠️ QA P9-45: a counter window too narrow for the three columns takes the tablet's layout (Ready to go was 14 px wide)
  const narrow = useMedia(NARROW_KIOSK_QUERY);
  const app = useRiderApp();
  const appRef = useRef(app);
  appRef.current = app;
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const { data, failed, retry } = useDeliveryBoard();
  const nowMs = useHubNow(true);
  const utcOffsetMs = shell.clock.utcOffsetMs;
  const snapshot = useSyncExternalStore(shell.config.subscribe, shell.config.snapshot);
  const travelMs = useMemo(() => new Map((snapshot?.delivery?.areas ?? []).map((a) => [a.name, a.travel_ms] as const)), [snapshot]);
  const model: BoardModel | null = useMemo(() => (data === null ? null : buildBoard(data, { nowMs, travelMs })), [data, nowMs, travelMs]);
  // 12 delivery QA ui (bug 31): the load check's "late bags left" follows the tick too
  const all = useMemo(() => withLate(data?.deliveries ?? [], nowMs), [data, nowMs]);
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set());
  const [loadFor, setLoadFor] = useState<RiderLane | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [openStart, setOpenStart] = useState<'cancel' | undefined>(undefined); // ⚠️ 12 v1.6 (D-24): Needs a look's Cancel
  const [tab, setTab] = useState<Tab>('ready');
  const oneColumn = useMedia(ONE_COLUMN_QUERY);
  const [sheet, setSheet] = useState<'riders' | 'areas' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const found = useMemo(() => findDeliveries(all, query), [all, query]);
  // 12r v0.10 §8.3: the board as a map while the branch's riders are tracked; after that only its Trips, while a trail is
  // kept (off and nothing kept = the board as it was)
  const seesRiders = useSeesRiders() && !sendOnly;
  const hasMap = useRiderTripsShown(useMaySeeRiders() && !sendOnly);
  const [mapOn, setMapOn] = useState(false);
  const [mapTrip, setMapTrip] = useState<string | null>(null);
  const view = hasMap && mapOn ? 'map' : 'board';
  const findRiders = useRiderLive(seesRiders && query.trim() !== '');
  const setView = (v: 'board' | 'map') => (setMapTrip(null), setMapOn(v === 'map'));
  const showOnMap = (trip_id: string) => (setOpen(null), setQuery(''), setMapTrip(trip_id), setMapOn(true));
  const areaRows: AreaRow[] = useMemo(() => (snapshot?.delivery?.areas ?? []).filter((a) => a.is_active).map((a) => ({ area_id: a.area_id, name: a.name, travel_ms: a.travel_ms })), [snapshot]);
  // a refetch keeps only bags still pickable
  useEffect(() => setSel((s) => prune(s, all)), [data]);
  // 12r QA R-73: "Not sent" of a bag that has left after all (from another counter, or the hub's answer was lost)
  useEffect(() => {
    if (data === null || !app) return;
    const toasts = shellRef.current.toasts;
    const here = new Set(data.deliveries.filter((x) => x.state === 'waiting' || x.state === 'came_back').map((x) => x.order_id));
    const gone = toasts.waitsFor().filter((id) => !here.has(id));
    if (gone.length > 0) toasts.left(gone, 'gone');
  }, [data, app]);
  // ⚠️ 12r QA R-52: the trips the hub is asked about; an answered yes stays greyed until the board is read again
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const goneRef = useRef<string[]>([]);
  const retryRef = useRef(retry);
  retryRef.current = retry;
  const settle = useCallback((ids: readonly string[]) => setAsked((s) => new Set([...s].filter((id) => !ids.includes(id)))), []);
  useEffect(() => settle(goneRef.current.splice(0)), [data, settle]);

  // G-B16: the trip goes after UNDO_MS unless undone (the trip id is minted at the tap: a resend is the same trip)
  const api = useMemo(() => createBoardApi(shell.api), [shell.api]);
  const trips = useMemo(
    () =>
      createDelayed<Trip>({
        send: (trip) => {
          const { rider_name, tokens } = trip;
          const payload: DispatchTripPayload = { trip_id: trip.trip_id, rider_staff_id: trip.rider_staff_id, order_ids: trip.order_ids, ...(trip.float_minor === undefined ? {} : { float_minor: trip.float_minor }) };
          const on = appRef.current;
          if (on) setAsked((s) => new Set([...s, ...trip.order_ids]));
          void api.dispatchTrip(payload).then((answer) => {
            const toasts = shellRef.current.toasts;
            if (answer.ok) {
              if (on) {
                goneRef.current.push(...trip.order_ids);
                retryRef.current();
                toasts.left(trip.order_ids, 'sent');
              }
              toasts.show({ text: fill(t('dl.send.done'), { name: rider_name, tokens: tokens.join(' ') }), ...(answer.data.printed ? {} : { sub: t('dl.send.no_slip'), tone: 'warn' as const }) });
              return;
            }
            const e = answer.error;
            if (!on) {
              const token = e.kind === 'api' ? (tokens[trip.order_ids.indexOf(String(e.details['order_id']))] ?? '') : '';
              return toasts.show({ tone: 'warn', text: e.kind === 'api' && e.code === 'DELIVERY_NOT_DISPATCHABLE' ? fill(t('dl.send.refused'), { token, reason: reasonText('dl.send.reason.', String(e.details['reason'] ?? '')) }) : refusedText(e) });
            }
            settle(trip.order_ids);
            const named = (ids: readonly string[]) => ids.map((id) => ({ id, token: tokens[trip.order_ids.indexOf(id)] ?? '' }));
            toasts.left(trip.order_ids, 'sent'); // the new answer stands for the old one
            if (e.kind === 'api' && e.code === 'DELIVERY_NOT_DISPATCHABLE') {
              const order_id = String(e.details['order_id']);
              const code = String(e.details['reason'] ?? '');
              const say = (reason: string) => toasts.show({ tone: 'warn', stay: true, about: { orders: named([order_id]), until: 'sent' }, text: fill(t('dl.send.refused'), { token: tokens[trip.order_ids.indexOf(order_id)] ?? '', reason }) });
              if (code !== 'already_out') return say(reasonText('dl.send.reason.', code));
              // ⚠️ 12r QA R-73: another counter was faster: who has it (the board of this moment; not read = as before)
              void api.board().catch(() => null).then((b) => {
                const rider = b?.ok === true ? b.data.deliveries.find((x) => x.order_id === order_id)?.rider : undefined;
                say(rider === undefined ? reasonText('dl.send.reason.', code) : fill(t('dl.send.reason.out_with'), { name: rider.name }));
              });
            } else toasts.show({ tone: 'warn', stay: true, about: { orders: named(trip.order_ids), until: 'gone' }, text: e.kind === 'api' ? doorError(e) : t('dl.not_sent_no_answer') });
          });
        },
      }),
    [api],
  );
  useEffect(() => trips.attach(), [trips]);
  const pendingVersion = useSyncExternalStore(trips.subscribe, trips.version);
  // ⚠️ 12r v0.12 SW-3: with the rider app off a bag being sent leaves the board, as in 12 v1.7
  const pending = useMemo(() => new Set(trips.pending().flatMap((x) => x.order_ids)), [trips, pendingVersion]);
  const going = useMemo(() => (app ? new Set([...asked, ...pending]) : new Set<string>()), [app, pending, asked]);
  const free = useMemo(() => all.filter((x) => !going.has(x.order_id)), [all, going]);

  // rush: 10 open deliveries or the pill (12-Q40 (15)), the delivery override key
  const openCount = model?.counts.open ?? 0;
  const [rushManual, setRushManual] = useState<boolean | null>(() => readRushOverride(DELIVERY_RUSH_KEY));
  const rush = rushOn(openCount, rushManual, DELIVERY_RUSH_OPEN);
  const countRef = useRef(openCount);
  countRef.current = openCount;
  useEffect(() => {
    if (sendOnly) return;
    shellRef.current.rush?.set({
      on: rush,
      count: openCount,
      toggle: () =>
        setRushManual((manual) => {
          const next = toggledOverride(countRef.current, manual, DELIVERY_RUSH_OPEN);
          writeRushOverride(next, DELIVERY_RUSH_KEY);
          return next;
        }),
    });
  }, [rush, openCount, sendOnly]);
  useEffect(() => (sendOnly ? undefined : () => shellRef.current.rush?.set(null)), [sendOnly]);

  // the top bar: "Delivery board · 19 open · 4 late"
  const sub = view === 'map' ? t('dl.view.map') : model === null ? null : fill(t('dl.board.sub'), { open: String(model.counts.open), late: String(model.counts.late) });
  useEffect(() => {
    if (sendOnly) return;
    shellRef.current.contextSlot?.set({ label: t('dl.board.title'), token: null, name: null, sub, screen: 'delivery' });
  }, [sub, sendOnly]);
  useEffect(() => (sendOnly ? undefined : () => shellRef.current.contextSlot?.set(null)), [sendOnly]);

  const onOpen = renderDrawer === undefined ? undefined : (id: string) => (setOpenStart(undefined), setOpen(id));
  const onCancelLook = renderDrawer === undefined ? undefined : (id: string) => (setOpenStart('cancel'), setOpen(id));
  const may = (perm: 'dispatch-delivery' | 'pause-delivery-area') => shell.permissions?.allowed(perm) === true;
  const refused = (e: HubError) => shell.toasts.show({ tone: 'warn', text: app ? doorError(e) : refusedText(e) });
  const mark = async (r: RosterRider, present: boolean) => {
    setBusy(r.staff_id);
    const answer = await api.setRiderAttendance({ attendance_id: newUlid(shell.clock.nowMs()), rider_staff_id: r.staff_id, present }).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(null);
    if (!answer.ok) refused(answer.error as HubError);
    else retry();
  };
  const pause = async (a: AreaRow, minutes: number | null) => {
    setBusy(a.area_id);
    const until_ms = minutes === null ? null : Math.floor(shell.clock.nowMs()) + minutes * 60_000;
    const answer = await api.setAreaPause({ area_id: a.area_id, until_ms }).catch(() => ({ ok: false as const, error: { kind: 'network' as const } }));
    setBusy(null);
    if (!answer.ok) return refused(answer.error as HubError);
    shell.toasts.show({ text: until_ms === null ? fill(t('dl.areas.resumed_done'), { area: a.name }) : fill(t('dl.areas.paused_done'), { area: a.name, t: timeText(until_ms, utcOffsetMs) }) });
    retry();
  };
  const onToggle = (id: string) => setSel((s) => toggle(s, free, id));
  const onArea = (g: AreaGroup) => setSel((s) => toggleArea(s, g.bags.filter((x) => !going.has(x.order_id))));
  const p = picked(sel, free);

  const send = (lane: RiderLane, float_minor: number) => {
    const bags = picked(sel, free).bags;
    const trip_id = newUlid(shell.clock.nowMs());
    const trip: Trip = { id: trip_id, trip_id, rider_staff_id: lane.staff_id, order_ids: bags.map((x) => x.order_id), ...(float_minor > 0 ? { float_minor } : {}), rider_name: lane.name, tokens: bags.map((x) => carriedTag(x.token_label)) };
    trips.start(trip);
    setSel(new Set());
    setLoadFor(null);
    shell.toasts.show({
      text: fill(t('dl.send.goes_with'), { name: lane.name, tokens: trip.tokens.join(' ') }),
      sub: fill(t('dl.send.slips_in'), { n: String(Math.round(UNDO_MS / 1000)) }),
      ms: UNDO_MS,
      action: { label: t('dl.send.undo'), run: () => void trips.undo(trip_id) },
    });
  };

  if (model === null)
    return (
      <div className="osc dl dl--k">
        {failed ? (
          <div className="empty" role="alert">
            {t('dl.board.failed')}{' '}
            <button type="button" className="tk-btn" onClick={retry}>
              {t('dl.board.retry')}
            </button>
          </div>
        ) : (
          <div className="empty">{t('common.loading')}</div>
        )}
      </div>
    );

  const pausedNames = areaRows.flatMap((a) => {
    const until = model.paused.get(a.area_id);
    return until === undefined || until <= nowMs ? [] : [{ area_id: a.area_id, name: a.name, until_ms: until }];
  });
  const hidePending = (xs: readonly BoardDelivery[]) => (app ? [...xs] : xs.filter((x) => !pending.has(x.order_id)));
  const areas = model.areas.map((g) => ({ ...g, bags: hidePending(g.bags) })).filter((g) => g.bags.length > 0);
  const cameBack = hidePending(model.cameBack);
  // ⚠️ QA P9-55, 12r QA R-38: a phone, a held tablet and a screen under 1,100 px show one column at a time, by its tab
  const tabs = (shell.portrait || shell.phone || oneColumn) && !sendOnly;
  const kiosk = shell.device.type === 'cashier_kiosk' && !narrow;
  const show = (k: Tab) => !tabs || tab === k;

  const kitchen = sendOnly ? null : (
    <section className="dl-kit" hidden={!show('kitchen')}>
      <h2>
        <Ico name="pot" />
        {t('dl.board.kitchen')}
        <span className="dl-n num">{model.kitchen.length}</span>
      </h2>
      <div className="dl-scroll">
        {/* ⚠️ 12 v1.6 (QA R3-07, owner D-23): sent held, not paid — not in the kitchen yet (apart, never counted above) */}
        {model.toPay.length > 0 && (
          <>
            <h3 data-to-pay="">
              {t('dl.board.to_pay')}
              <span className="dl-n num">{model.toPay.length}</span>
            </h3>
            {model.toPay.map((x) => (
              <KitchenRow key={x.order_id} x={x} nowMs={nowMs} utcOffsetMs={utcOffsetMs} {...(onOpen === undefined ? {} : { onOpen })} />
            ))}
          </>
        )}
        {model.kitchen.map((x) => (
          <KitchenRow key={x.order_id} x={x} nowMs={nowMs} utcOffsetMs={utcOffsetMs} {...(onOpen === undefined ? {} : { onOpen })} />
        ))}
        {model.later.length > 0 && (
          <>
            <h3>
              {t('dl.board.later')}
              <span className="dl-n num">{model.later.length}</span>
            </h3>
            {model.later.map((x) => (
              <KitchenRow key={x.order_id} x={x} nowMs={nowMs} utcOffsetMs={utcOffsetMs} {...(onOpen === undefined ? {} : { onOpen })} />
            ))}
          </>
        )}
      </div>
    </section>
  );
  // ⚠️ 12 v1.6 (QA, owner D-24, R3-26): the deliveries the kitchen dropped, at the bottom of the board (own count)
  const needsLook = sendOnly || model.needsLook.length === 0 ? null : (
    <section className="dl-look" data-needs-look="" hidden={!show('kitchen')}>
      <h2>
        <Ico name="info" />
        {t('dl.board.needs_look')}
        <span className="dl-n num">{model.needsLook.length}</span>
      </h2>
      {hidePending(model.needsLook).map((x) => (
        <LookCard key={x.order_id} x={x} going={going.has(x.order_id)} utcOffsetMs={utcOffsetMs} selected={sel.has(x.order_id)} mayDispatch={may('dispatch-delivery')} onToggle={onToggle} onOpen={onOpen} onCancel={onCancelLook} />
      ))}
    </section>
  );
  const ready = (
    <section className="dl-rdy" hidden={!show('ready')}>
      <h2>
        <Ico name="bag" />
        {t('dl.board.ready')}
        <span className="dl-n num">{[...cameBack, ...areas.flatMap((g) => g.bags)].filter((x) => !going.has(x.order_id)).length}</span>
      </h2>
      <div className="dl-scroll">
        <div className="dl-gs">
          {cameBack.length > 0 && (
            <div className={`dl-g dl-g--back${groupSize(cameBack.length, app)}`}>
              <div className="dl-g__h">
                <Ico name="undo" />
                <b>{t('dl.board.came_back')}</b>
              </div>
              <div className="dl-bags">
                {cameBack.map((x) => (
                  <Bag key={x.order_id} x={x} nowMs={nowMs} utcOffsetMs={utcOffsetMs} selected={sel.has(x.order_id)} going={going.has(x.order_id)} onToggle={onToggle} {...(onOpen === undefined ? {} : { onOpen })} />
                ))}
              </div>
            </div>
          )}
          {areas.map((g) => (
            <AreaBlock key={g.area_name} g={g} sel={sel} going={going} nowMs={nowMs} utcOffsetMs={utcOffsetMs} onToggle={onToggle} onArea={onArea} {...(onOpen === undefined ? {} : { onOpen })} />
          ))}
        </div>
      </div>
    </section>
  );
  // ⚠️ 12 v1.5 §8 Board, DR-2: one time window for every rider lane; the kiosk uses the canvas's wide gaps, tablets compact
  // 12 delivery QA ui (bug 41): the window reaches the latest open-trip stop or back-by, so no stop is clamped back
  const latest = model.lanes.reduce<number | null>((m, l) => (l.state === 'free' || l.out_at === null || l.back_by === null ? m : Math.max(m ?? -Infinity, l.back_by, ...l.stops.map((x) => x.promised_at))), null);
  const win = axisWindow(nowMs, latest);
  const nowPct = pctOf(win, nowMs);
  const density: AxisDensity = kiosk && !tabs ? 'wide' : 'compact';
  const axisOn = model.lanes.some((l) => l.state !== 'free' && l.out_at !== null && l.back_by !== null);
  const road = (
    <section className="dl-road" hidden={!show('road')}>
      <h2>
        <Ico name="send" />
        {t('dl.board.road')}
        <span className="dl-n num">{model.roadCount}</span>
      </h2>
      {axisOn && <TimeAxis win={win} nowMs={nowMs} utcOffsetMs={utcOffsetMs} />}
      <div className="dl-lanes">
        {axisOn && (
          <div className="dl-now" aria-hidden="true">
            <span />
            <div>
              <i data-pct={nowPct} ref={place(nowPct)} />
            </div>
          </div>
        )}
        {model.lanes.map((lane) => (
          <Lane key={lane.staff_id} lane={lane} utcOffsetMs={utcOffsetMs} sendCount={p.bags.length} onSend={setLoadFor} win={win} nowMs={nowMs} density={density} {...(onOpen === undefined ? {} : { onOpen })} />
        ))}
        {sendRiders(model).length === 0 && (
          // 12 delivery QA ui (bug 21): a warning, not the green "free" pill
          <p className="dl-idle dl-idle--warn" role="status">
            {/* 12 delivery QA ui (bug 37): riders in but all on a trip is not "nobody is in" */}
            {model.lanes.some((l) => l.state === 'out') ? t('dl.board.all_out') : t('dl.board.no_riders')}
          </p>
        )}
      </div>
    </section>
  );

  if (view === 'map') {
    const free = model.lanes.filter((l) => l.state === 'free').map((l) => ({ staff_id: l.staff_id, name: l.name }));
    return (
      <div className="osc dl dl-s--map">
        <RidersMap key={String(seesRiders)} at={seesRiders ? 'board' : 'manager'} head={<ViewSeg value="map" onPick={setView} />} free={free} show={mapTrip} />
      </div>
    );
  }

  return (
    // the canvas's three layouts: kiosk dl--k (three columns), landscape tablet dl--l (two), portrait / phone dl--p (tabs)
    <div className={`osc dl ${tabs ? 'dl--p' : kiosk ? 'dl--k' : 'dl--l'} dl-s--board${rush ? ' dl--rush' : ''}`} data-rush={rush ? '' : undefined}>
      <div className="dl-tools" hidden={sendOnly && p.bags.length === 0}>
        {hasMap && !tabs && <ViewSeg value="board" onPick={setView} />}
        {p.bags.length > 0 && (
          <div className="dl-sum" role="status">
            <b>{f('dl.board.picked_n', { n: p.bags.length })}</b>
            <span>
              {t('dl.board.to_collect')} <Money minor={p.to_collect_minor} />
            </span>
            <button type="button" className="dl-pick" onClick={() => setSel(new Set())}>
              <Ico name="x" />
              {t('dl.board.clear')}
            </button>
          </div>
        )}
        {!sendOnly && (
        <label className="tk-search dl-find">
          <Ico name="search" />
          <input type="search" value={query} placeholder={t('dl.board.find')} aria-label={t('dl.board.find')} onChange={(e) => setQuery(e.target.value)} />
        </label>
        )}
        {!sendOnly && (
          <button type="button" className="tk-btn" data-open="riders" onClick={() => setSheet('riders')}>
            <span className="dl-l">{t('dl.riders.open')}</span>
          </button>
        )}
        {!sendOnly && (
          <button type="button" className="tk-btn" data-open="areas" onClick={() => setSheet('areas')}>
            <span className="dl-l">{t('dl.areas.open')}</span>
          </button>
        )}
        {held !== undefined && !sendOnly && (
          <button type="button" className="tk-btn" data-open="held" onClick={held.onOpen}>
            <span className="dl-l">{t('q.held')}</span>
            <span className="tk-chip tk-chip--brand num">{held.count}</span>
          </button>
        )}
        {onNewOrder !== undefined && !sendOnly && (
          <button type="button" className="tk-btn tk-btn--primary" onClick={onNewOrder}>
            <span className="dl-l">{t('dl.board.new_order')}</span>
          </button>
        )}
      </div>
      {pausedNames.length > 0 && !sendOnly && (
        // 12 delivery QA ui (bug 19; DR-5): the board says which areas are paused and until when
        <p className="dl-paused" role="status" data-paused-areas="">
          <Ico name="pin" />
          {pausedNames.map((p2) => (
            <span key={p2.area_id}>{fill(t('dl.board.paused'), { area: p2.name, t: timeText(p2.until_ms, utcOffsetMs) })}</span>
          ))}
        </p>
      )}
      {query.trim() !== '' && <FindResults found={found} utcOffsetMs={utcOffsetMs} riders={findRiders.data} onShowMap={showOnMap} {...(onOpen === undefined ? {} : { onOpen })} />}
      {tabs && (
        <nav className="tk-tabs dl-tabs" role="tablist">
          {(['kitchen', 'ready', 'road'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tk-tab${tab === k ? ' is-sel' : ''}`} onClick={() => setTab(k)}>
              {t(`dl.board.tab.${k}`)}
            </button>
          ))}
          {hasMap && (
            <button type="button" role="tab" aria-selected={false} className="tk-tab" onClick={() => setView('map')}>
              {t('dl.view.map')}
            </button>
          )}
        </nav>
      )}
      {model.empty ? (
        <div className="dl-board dl-board--empty">
          <div className="empty" data-empty="">
            <Ico name="bag" />
            <h2>{t('dl.board.empty')}</h2>
            <p>{t('dl.board.empty_body')}</p>
            {onNewOrder !== undefined && (
              <button type="button" className="tk-btn tk-btn--primary" onClick={onNewOrder}>
                {t('dl.board.new_order')}
              </button>
            )}
          </div>
          {road}
        </div>
      ) : (
        <div className="dl-board">
          {kitchen}
          {ready}
          {road}
        </div>
      )}
      {needsLook}
      {loadFor !== null && (
        <LoadCheckSheet lane={loadFor} sel={sel} all={free} phone={shell.phone || shell.portrait} floatMax={snapshot?.delivery?.float_max_minor ?? null} onAdd={(id) => setSel((s) => toggle(s, free, id))} onSend={(fl) => send(loadFor, fl)} onClose={() => setLoadFor(null)} />
      )}
      {sheet === 'riders' && <RosterSheet roster={model.roster} utcOffsetMs={utcOffsetMs} phone={shell.phone || shell.portrait} may={may('dispatch-delivery')} busy={busy} onMark={(r, present) => void mark(r, present)} onClose={() => setSheet(null)} />}
      {sheet === 'areas' && <AreasSheet areas={areaRows} paused={model.paused} utcOffsetMs={utcOffsetMs} phone={shell.phone || shell.portrait} may={may('pause-delivery-area')} busy={busy} onPause={(a, m2) => void pause(a, m2)} onClose={() => setSheet(null)} />}
      {open !== null && renderDrawer?.(open, () => setOpen(null), openStart, showOnMap)}
    </div>
  );
}
