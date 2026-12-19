import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { newUlid } from '../../../../../app/ulid';
import { t, type MessageKey } from '../../../../../i18n';
import { en, errorKey, fill } from '../../../../../i18n/en';
import { timeText } from '../../../../alerts/labels';
import { CloseX, Dialog, Ico } from '../../../../alerts/ui';
import { useShell } from '../../../shell/hooks';
import { MONEY_DIR, money } from '../../money';
import { createDelayed, UNDO_MS } from '../../takeaway/handover';
import { useHubNow } from '../../takeaway/QueueRail';
import { DELIVERY_RUSH_KEY, DELIVERY_RUSH_OPEN, readRushOverride, rushOn, toggledOverride, writeRushOverride } from '../../takeaway/rush';
import { createBoardApi, type DispatchTripPayload } from './api';
import { buildBoard, lateMin, pickable, type AreaGroup, type BoardDelivery, type BoardModel, type DeliveryBoardData, type RiderLane } from './board-model';
import { FLOAT_STEP_MINOR, loadCheck, picked, prune, toggle, toggleArea } from './pick';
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
// Waiting for 12 v1.5 (GAP rows, no fake data): customer first name and items count (G-B1), "Back for n min" (G-B2),
// "ready in n min" (G-B3), the riders who are in but not out (G-B4) — so a rider becomes a Send button only once Q1
// lists him — the trip timeline's back-by (G-B5), rider cash (G-B6), find (G-B7), areas pause (G-B13).
// One delivery opens in the drawer of lane DETAIL (`renderDrawer`).

export interface DeliveryBoardProps {
  /** lane DETAIL's `DeliveryDrawer({ order_id, onClose })`; absent = the bags do not open */
  renderDrawer?: (order_id: string, onClose: () => void) => ReactNode;
  /** lane ORDER's New order; absent = no button */
  onNewOrder?: () => void;
}

interface Trip extends DispatchTripPayload {
  id: string;
  rider_name: string;
  tokens: string[];
}

const BOARD_REFETCH_MS = 150;

/** Q1, read again on its frame (debounced), a reconnect and the page coming back. */
function useDeliveryBoard(): { data: DeliveryBoardData | null; failed: boolean; retry(): void } {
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

function KitchenRow({ x, utcOffsetMs, onOpen }: { x: BoardDelivery; utcOffsetMs: number; onOpen?: (id: string) => void }) {
  const partly = x.ready.points > 1 && x.ready.points_ready > 0;
  return (
    <button type="button" className="dl-k" data-order={x.order_id} onClick={() => onOpen?.(x.order_id)}>
      <b className="tok" dir="ltr">
        {x.token_label}
      </b>
      <span>
        <b>
          <bdi>{x.area_name}</bdi>
        </b>
        <small>
          {partly && <span>{f('dl.board.of_ready', { n: x.ready.points_ready, m: x.ready.points })} </span>}
          {x.pay_plan === 'prepaid' && !x.paid && (
            <span className="tk-chip tk-chip--danger">
              <span className="dl-l">{t('dl.board.not_paid')}</span>
            </span>
          )}
        </small>
      </span>
      <i>
        <small className={x.late ? 'dl-late' : undefined}>{fill(t('dl.board.by'), { t: timeText(x.promised_at, utcOffsetMs) })}</small>
      </i>
    </button>
  );
}

function Bag({ x, nowMs, utcOffsetMs, selected, onToggle, onOpen }: { x: BoardDelivery; nowMs: number; utcOffsetMs: number; selected: boolean; onToggle(id: string): void; onOpen?: (id: string) => void }) {
  const can = pickable(x);
  const late = lateMin(x, nowMs);
  const back = x.state === 'came_back';
  const cls = ['dl-bag', back ? 'dl-bag--back' : '', late !== null && !back ? 'dl-bag--late' : '', !can ? 'dl-bag--off' : '', selected ? 'is-sel' : ''].filter((c) => c !== '').join(' ');
  return (
    <button
      type="button"
      className={cls}
      data-order={x.order_id}
      aria-pressed={can ? selected : undefined}
      // a bag that cannot go opens the delivery (Not paid → its drawer); a pickable one toggles
      onClick={() => (can ? onToggle(x.order_id) : onOpen?.(x.order_id))}
    >
      <span className="dl-bag__t">
        <b className="tok" dir="ltr">
          {x.token_label}
        </b>
        {selected ? (
          <i className="dl-tick">
            <Ico name="check" />
          </i>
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
      </span>
      <span className="dl-bag__f">
        <PayMark x={x} />
      </span>
    </button>
  );
}

function AreaBlock({ g, sel, nowMs, utcOffsetMs, onToggle, onArea, onOpen }: { g: AreaGroup; sel: ReadonlySet<string>; nowMs: number; utcOffsetMs: number; onToggle(id: string): void; onArea(g: AreaGroup): void; onOpen?: (id: string) => void }) {
  const can = g.bags.filter(pickable);
  const on = can.filter((x) => sel.has(x.order_id)).length;
  return (
    <div className={`dl-g${on > 0 ? ' is-on' : ''}`} data-area={g.area_name}>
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
          <Bag key={x.order_id} x={x} nowMs={nowMs} utcOffsetMs={utcOffsetMs} selected={sel.has(x.order_id)} onToggle={onToggle} {...(onOpen === undefined ? {} : { onOpen })} />
        ))}
      </div>
    </div>
  );
}

function Lane({ lane, utcOffsetMs, sendCount, onSend, onOpen }: { lane: RiderLane; utcOffsetMs: number; sendCount: number; onSend(lane: RiderLane): void; onOpen?: (id: string) => void }) {
  const late = lane.stops.some((s) => s.late && !s.done);
  return (
    <div className={`dl-lane ${late ? 'dl-lane--over' : 'dl-lane--out'}`} data-rider={lane.staff_id}>
      <div className="dl-lane__w">
        <span className={`dl-av ${late ? 'dl-av--over' : 'dl-av--out'}`}>{lane.name.slice(0, 1).toUpperCase()}</span>
        <span>
          <b>
            <bdi>{lane.name}</bdi>
          </b>
          {lane.out_since !== null && <small>{fill(t('dl.board.out_since'), { t: timeText(lane.out_since, utcOffsetMs) })}</small>}
        </span>
      </div>
      <div className="dl-lane__t">
        {sendCount > 0 && (
          <button type="button" className="tk-btn tk-btn--ok dl-send" onClick={() => onSend(lane)}>
            <Ico name="send" />
            <span className="dl-l">{sendCount === 1 ? fill(t('dl.board.send_with_one'), { name: lane.name }) : f('dl.board.send_with', { n: sendCount, name: lane.name })}</span>
          </button>
        )}
        <span className="dl-toks">
          {lane.stops.map((s) => (
            <button type="button" key={s.order_id} className={`dl-stop${s.done ? ' dl-stop--done' : s.late ? ' dl-stop--late' : ''}`} onClick={() => onOpen?.(s.order_id)}>
              <span dir="ltr">{s.token_label}</span>
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}

/** G-B18: the load check — read each number, two areas, a late bag left behind, the change float; Send. */
function LoadCheckSheet(p: { lane: RiderLane; sel: ReadonlySet<string>; all: readonly BoardDelivery[]; phone: boolean; onAdd(id: string): void; onSend(float_minor: number): void; onClose(): void }) {
  const [float, setFloat] = useState(0);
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
                {x.token_label}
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
          <Ico name="clock" /> {fill(t('dl.load.late_left'), { token: x.token_label, area: x.area_name })}
          <button type="button" className="dl-pick" onClick={() => p.onAdd(x.order_id)}>
            {fill(t('dl.load.add'), { token: x.token_label })}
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
          <button type="button" aria-label={t('dl.load.float_more')} onClick={() => setFloat((v) => v + FLOAT_STEP_MINOR)}>
            +
          </button>
        </span>
      </div>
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

export function DeliveryBoard({ renderDrawer, onNewOrder }: DeliveryBoardProps) {
  const shell = useShell();
  const shellRef = useRef(shell);
  shellRef.current = shell;
  const { data, failed, retry } = useDeliveryBoard();
  const nowMs = useHubNow(true);
  const utcOffsetMs = shell.clock.utcOffsetMs;
  const snapshot = useSyncExternalStore(shell.config.subscribe, shell.config.snapshot);
  const travelMs = useMemo(() => new Map((snapshot?.delivery?.areas ?? []).map((a) => [a.name, a.travel_ms] as const)), [snapshot]);
  const model: BoardModel | null = useMemo(() => (data === null ? null : buildBoard(data, { nowMs, travelMs })), [data, nowMs, travelMs]);
  const all = data?.deliveries ?? [];
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set());
  const [loadFor, setLoadFor] = useState<RiderLane | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('ready');
  // a refetch keeps only bags still pickable
  useEffect(() => setSel((s) => prune(s, all)), [data]);

  // G-B16: the trip goes after UNDO_MS unless undone (the trip id is minted at the tap: a resend is the same trip)
  const api = useMemo(() => createBoardApi(shell.api), [shell.api]);
  const trips = useMemo(
    () =>
      createDelayed<Trip>({
        send: (trip) => {
          const { rider_name, tokens } = trip;
          const payload: DispatchTripPayload = { trip_id: trip.trip_id, rider_staff_id: trip.rider_staff_id, order_ids: trip.order_ids, ...(trip.float_minor === undefined ? {} : { float_minor: trip.float_minor }) };
          void api.dispatchTrip(payload).then((answer) => {
            const toasts = shellRef.current.toasts;
            if (answer.ok) {
              toasts.show({ text: fill(t('dl.send.done'), { name: rider_name, tokens: tokens.join(' ') }), ...(answer.data.printed ? {} : { sub: t('dl.send.no_slip'), tone: 'warn' as const }) });
              return;
            }
            const e = answer.error;
            if (e.kind === 'api' && e.code === 'DELIVERY_NOT_DISPATCHABLE') {
              const token = tokens[trip.order_ids.indexOf(String(e.details['order_id']))] ?? '';
              toasts.show({ tone: 'warn', text: fill(t('dl.send.refused'), { token, reason: reasonText('dl.send.reason.', String(e.details['reason'] ?? '')) }) });
            } else toasts.show({ tone: 'warn', text: e.kind === 'api' ? t(errorKey(e.code)) : t('dl.board.failed') });
          });
        },
      }),
    [api],
  );
  useEffect(() => trips.attach(), [trips]);
  const pendingVersion = useSyncExternalStore(trips.subscribe, trips.version);
  const pending = useMemo(() => new Set(trips.pending().flatMap((x) => x.order_ids)), [trips, pendingVersion]);

  // rush: 10 open deliveries or the pill (12-Q40 (15)), the delivery override key
  const openCount = model?.counts.open ?? 0;
  const [rushManual, setRushManual] = useState<boolean | null>(() => readRushOverride(DELIVERY_RUSH_KEY));
  const rush = rushOn(openCount, rushManual, DELIVERY_RUSH_OPEN);
  const countRef = useRef(openCount);
  countRef.current = openCount;
  useEffect(() => {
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
  }, [rush, openCount]);
  useEffect(() => () => shellRef.current.rush?.set(null), []);

  // the top bar: "Delivery board · 19 open · 4 late"
  const sub = model === null ? null : fill(t('dl.board.sub'), { open: String(model.counts.open), late: String(model.counts.late) });
  useEffect(() => {
    shellRef.current.contextSlot?.set({ label: t('dl.board.title'), token: null, name: null, sub, screen: 'delivery' });
  }, [sub]);
  useEffect(() => () => shellRef.current.contextSlot?.set(null), []);

  const onOpen = renderDrawer === undefined ? undefined : (id: string) => setOpen(id);
  const onToggle = (id: string) => setSel((s) => toggle(s, all, id));
  const onArea = (g: AreaGroup) => setSel((s) => toggleArea(s, g.bags));
  const p = picked(sel, all);

  const send = (lane: RiderLane, float_minor: number) => {
    const bags = picked(sel, all).bags;
    const trip_id = newUlid(shell.clock.nowMs());
    const trip: Trip = { id: trip_id, trip_id, rider_staff_id: lane.staff_id, order_ids: bags.map((x) => x.order_id), ...(float_minor > 0 ? { float_minor } : {}), rider_name: lane.name, tokens: bags.map((x) => x.token_label) };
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

  const hidePending = (xs: readonly BoardDelivery[]) => xs.filter((x) => !pending.has(x.order_id));
  const areas = model.areas.map((g) => ({ ...g, bags: hidePending(g.bags) })).filter((g) => g.bags.length > 0);
  const cameBack = hidePending(model.cameBack);
  const tabs = shell.portrait;
  const show = (k: Tab) => !tabs || tab === k;

  const kitchen = (
    <section className="dl-kit" hidden={!show('kitchen')}>
      <h2>
        <Ico name="pot" />
        {t('dl.board.kitchen')}
        <span className="dl-n num">{model.kitchen.length}</span>
      </h2>
      <div className="dl-scroll">
        {model.kitchen.map((x) => (
          <KitchenRow key={x.order_id} x={x} utcOffsetMs={utcOffsetMs} {...(onOpen === undefined ? {} : { onOpen })} />
        ))}
        {model.later.length > 0 && (
          <>
            <h3>
              {t('dl.board.later')}
              <span className="dl-n num">{model.later.length}</span>
            </h3>
            {model.later.map((x) => (
              <KitchenRow key={x.order_id} x={x} utcOffsetMs={utcOffsetMs} {...(onOpen === undefined ? {} : { onOpen })} />
            ))}
          </>
        )}
      </div>
    </section>
  );
  const ready = (
    <section className="dl-rdy" hidden={!show('ready')}>
      <h2>
        <Ico name="bag" />
        {t('dl.board.ready')}
        <span className="dl-n num">{cameBack.length + areas.reduce((n, g) => n + g.bags.length, 0)}</span>
      </h2>
      <div className="dl-scroll">
        <div className="dl-gs">
          {cameBack.length > 0 && (
            <div className="dl-g dl-g--back">
              <div className="dl-g__h">
                <Ico name="undo" />
                <b>{t('dl.board.came_back')}</b>
              </div>
              <div className="dl-bags">
                {cameBack.map((x) => (
                  <Bag key={x.order_id} x={x} nowMs={nowMs} utcOffsetMs={utcOffsetMs} selected={sel.has(x.order_id)} onToggle={onToggle} {...(onOpen === undefined ? {} : { onOpen })} />
                ))}
              </div>
            </div>
          )}
          {areas.map((g) => (
            <AreaBlock key={g.area_name} g={g} sel={sel} nowMs={nowMs} utcOffsetMs={utcOffsetMs} onToggle={onToggle} onArea={onArea} {...(onOpen === undefined ? {} : { onOpen })} />
          ))}
        </div>
      </div>
    </section>
  );
  const road = (
    <section className="dl-road" hidden={!show('road')}>
      <h2>
        <Ico name="send" />
        {t('dl.board.road')}
        <span className="dl-n num">{model.roadCount}</span>
      </h2>
      <div className="dl-lanes">
        {model.lanes.map((lane) => (
          <Lane key={lane.staff_id} lane={lane} utcOffsetMs={utcOffsetMs} sendCount={p.bags.length} onSend={setLoadFor} {...(onOpen === undefined ? {} : { onOpen })} />
        ))}
        {model.lanes.length === 0 && <p className="dl-idle">{t('dl.board.no_riders')}</p>}
      </div>
    </section>
  );

  return (
    <div className={`osc dl ${tabs ? 'dl--p' : 'dl--k'} dl-s--board${rush ? ' dl--rush' : ''}`} data-rush={rush ? '' : undefined}>
      <div className="dl-tools">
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
        {onNewOrder !== undefined && (
          <button type="button" className="tk-btn tk-btn--primary" onClick={onNewOrder}>
            <span className="dl-l">{t('dl.board.new_order')}</span>
          </button>
        )}
      </div>
      {tabs && (
        <nav className="tk-tabs dl-tabs" role="tablist">
          {(['kitchen', 'ready', 'road'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tk-tab${tab === k ? ' is-sel' : ''}`} onClick={() => setTab(k)}>
              {t(`dl.board.tab.${k}`)}
            </button>
          ))}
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
      {loadFor !== null && (
        <LoadCheckSheet lane={loadFor} sel={sel} all={all} phone={shell.phone || shell.portrait} onAdd={(id) => setSel((s) => toggle(s, all, id))} onSend={(fl) => send(loadFor, fl)} onClose={() => setLoadFor(null)} />
      )}
      {open !== null && renderDrawer?.(open, () => setOpen(null))}
    </div>
  );
}
