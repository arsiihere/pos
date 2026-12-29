import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fill } from '../../../../../i18n/en';
import { t } from '../../../../../i18n';
import { timeText } from '../../../../alerts/labels';
import { Ico } from '../../../../alerts/ui';
import { useShell } from '../../../shell/hooks';
import { useHubNow } from '../../takeaway/QueueRail';
import type { MapApi, RiderLive, TripRow, TripTrail } from './api';
import { createMapApi } from './api';
import { MapPane } from './MapPane';
import { endOf, isOld, kmText, livePins, ordersText, progressText, rowGap, rowTitle, rowWhen, stopText, timeline, trailPins, trailSummary, tripTitle, whereText, type Pin } from './model';
import { useRiderLive, useRiderRead, type Read } from './use-riders';
import './styles';

// 12r v0.10 §8.3 (frames RiderMap, TripList, RiderTrip; owner 12-Q69): one screen for the counter and the manager.
//   - the Delivery board's Map: Now (every rider out, his age, what is done and left, where he stands) | Trips; a tap on
//     a rider or his pin opens his current trip: the time list and his road, so the counter can answer a customer;
//   - Manager tools → Rider trips: the list alone, then the same trip.
// The map pins reported points only: riders, the restaurant, orders where their outcome was tapped. An order that is
// still out has no place on it. Without a map file the lists stay as they are (MP-2).

const NO_PINS: readonly Pin[] = [];

function Avatar({ name, kind }: { name: string; kind: 'in' | 'out' | 'over' }) {
  return (
    <span className={`dl-av dl-av--${kind}`} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const Say = ({ read, none }: { read: Pick<Read<unknown>, 'data' | 'failed' | 'retry'>; none: string | null }) =>
  read.data === null && read.failed ? (
    <p className="rm-say" role="alert">
      {t('dl.map.failed')}{' '}
      <button type="button" className="tk-btn" onClick={read.retry}>
        {t('dl.board.retry')}
      </button>
    </p>
  ) : read.data === null ? (
    <p className="rm-say">{t('common.loading')}</p>
  ) : none !== null ? (
    <p className="rm-say" role="status">
      {none}
    </p>
  ) : null;

/** GL-1: the riders out, then those free at the restaurant */
function NowList(p: { live: Read<RiderLive>; free: readonly FreeRider[]; nowMs: number; offset: number; picked: string | null; onTrip(id: string): void }) {
  const trips = p.live.data?.trips ?? [];
  return (
    <div className="rm-list" data-list="now">
      <Say read={p.live} none={trips.length === 0 && p.free.length === 0 ? t('dl.map.nobody') : null} />
      {trips.map((x) => (
        <button key={x.trip_id} type="button" className={`rm-row${p.picked === x.trip_id ? ' is-sel' : ''}`} data-trip={x.trip_id} aria-label={fill(t('dl.map.open_trip'), { name: x.rider.name })} onClick={() => p.onTrip(x.trip_id)}>
          <Avatar name={x.rider.name} kind={isOld(x, p.nowMs) ? 'over' : 'out'} />
          <span className="rm-row__m">
            <b>
              <bdi>{x.rider.name}</bdi>
            </b>
            <small data-where="">{whereText(x, p.nowMs)}</small>
            <small>{progressText(x.stops, p.offset, 'left')}</small>
            {x.stop !== null && (
              <small className="rm-stood" data-stood="">
                {stopText(x.stop, p.offset)}
              </small>
            )}
          </span>
          <Ico name="chev" />
        </button>
      ))}
      {p.free.map((r) => (
        <div key={r.staff_id} className="rm-row" data-free={r.staff_id}>
          <Avatar name={r.name} kind="in" />
          <span className="rm-row__m">
            <b>
              <bdi>{r.name}</bdi>
            </b>
            <small>{t('dl.map.at_restaurant')}</small>
            <small>{t('dl.board.free')}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

const firstPage = (api: MapApi) => api.trips(null);

/** GH-1: the trips of the last 30 days, the open ones first; more pages on request */
function useTrips(on: boolean) {
  const shell = useShell();
  const first = useRiderRead(firstPage, on);
  const [more, setMore] = useState<{ rows: TripRow[]; next: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => {
    const head = first.data?.data.trips ?? [];
    const seen = new Set(head.map((x) => x.trip_id));
    return [...head, ...(more?.rows ?? []).filter((x) => !seen.has(x.trip_id))];
  }, [first.data, more]);
  const next = more === null ? (first.data?.next_cursor ?? null) : more.next;
  const load = async () => {
    if (next === null || busy) return;
    setBusy(true);
    const answer = await createMapApi(shell.api).trips(next).catch(() => ({ ok: false as const }));
    setBusy(false);
    if (answer.ok) setMore((m) => ({ rows: [...(m?.rows ?? []), ...answer.data.data.trips], next: answer.data.next_cursor }));
    else shell.toasts.show({ tone: 'warn', text: t('dl.map.failed') });
  };
  return { first, rows, today: first.data?.data.today ?? null, more: next === null ? null : () => void load(), busy };
}

function TripList({ trips, offset, onTrip }: { trips: ReturnType<typeof useTrips>; offset: number; onTrip(id: string): void }) {
  const [rider, setRider] = useState<string | null>(null);
  const riders = [...new Map(trips.rows.map((r) => [r.rider.staff_id, r.rider.name])).entries()];
  const shown = rider === null ? trips.rows : trips.rows.filter((r) => r.rider.staff_id === rider);
  return (
    <div className="rm-list" data-list="trips">
      {riders.length > 1 && (
        <Seg label={t('dl.trips.title')} value={rider ?? ''} options={[['', t('dl.trips.all')], ...riders]} onPick={(id) => setRider(id === '' ? null : id)} />
      )}
      <Say read={trips.first} none={trips.rows.length === 0 ? t('dl.trips.none') : null} />
      {shown.map((r) => (
        <button key={r.trip_id} type="button" className="rm-row rm-row--trip" data-trip={r.trip_id} data-open={r.open ? '' : undefined} onClick={() => onTrip(r.trip_id)}>
          <Avatar name={r.rider.name} kind="out" />
          <span className="rm-row__m">
            <b>{rowTitle(r, trips.today)}</b>
            <small>{rowWhen(r, offset)}</small>
          </span>
          <span className="rm-row__f">
            <b>{r.tracked ? kmText(r.distance_m) : ''}</b>
            <b>{ordersText(r.orders)}</b>
            <small>{rowGap(r) ?? ''}</small>
          </span>
        </button>
      ))}
      {trips.more !== null && (
        <button type="button" className="tk-btn" data-more="" disabled={trips.busy} onClick={trips.more}>
          {t('dl.trips.more')}
        </button>
      )}
    </div>
  );
}

/** GH-2: the time list of one trip */
function TripTimes({ trail, end, offset }: { trail: TripTrail; end: number | null; offset: number }) {
  return (
    <div className="rm-trip" data-trail={trail.trip.trip_id}>
      <h1>{tripTitle(trail.trip.rider.name, trail.trip.dispatched_at, end, offset)}</h1>
      <p>{trailSummary(trail)}</p>
      <ol>
        {timeline(trail, offset).map((r) => (
          <li key={r.key} data-row={r.kind}>
            <b className="time">
              <span dir="ltr">{timeText(r.at, offset)}</span>
            </b>
            <i aria-hidden="true" />
            <span>
              {r.title}
              {r.sub !== undefined && <small>{r.sub}</small>}
            </span>
          </li>
        ))}
      </ol>
      {trail.stops.some((s) => s.name === null) && <p>{t('dl.trip.note')}</p>}
    </div>
  );
}

function Seg({ label, value, options, onPick }: { label: string; value: string; options: ReadonlyArray<readonly [string, string]>; onPick(v: string): void }) {
  return (
    <div className="rm-seg" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" className={key === value ? 'is-sel' : ''} aria-pressed={key === value} data-seg={key} onClick={() => onPick(key)}>
          <bdi>{text}</bdi>
        </button>
      ))}
    </div>
  );
}

/** the board's Board | Map switch */
export const ViewSeg = ({ value, onPick }: { value: 'board' | 'map'; onPick(v: 'board' | 'map'): void }) => (
  <Seg
    label={t('dl.view')}
    value={value}
    options={[
      ['board', t('dl.view.board')],
      ['map', t('dl.view.map')],
    ]}
    onPick={(v) => onPick(v as 'board' | 'map')}
  />
);

export interface FreeRider {
  staff_id: string;
  name: string;
}

export interface RidersMapProps {
  /** `board` = Now | Trips beside the map; `manager` = the trips alone, the map only with one trip */
  at: 'board' | 'manager';
  /** above the list: the board's own switch */
  head?: ReactNode;
  free?: readonly FreeRider[];
  /** "Show on map": this rider in the middle */
  show?: string | null;
}

export function RidersMap({ at, head, free = [], show = null }: RidersMapProps) {
  const shell = useShell();
  const offset = shell.clock.utcOffsetMs;
  const nowMs = useHubNow(true);
  const [tab, setTab] = useState<'now' | 'trips'>(at === 'board' ? 'now' : 'trips');
  const [picked, setPicked] = useState(show);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (show === null) return;
    setPicked(show);
    setOpen(null);
    setTab('now');
  }, [show]);
  const live = useRiderLive(at === 'board');
  const trips = useTrips(tab === 'trips');
  const readTrail = useCallback((api: MapApi) => api.trail(open ?? ''), [open]);
  const read = useRiderRead(readTrail, open !== null);
  const trail = open !== null && read.data?.trip.trip_id === open ? read.data : null;

  const place = shell.meta.branchName;
  const pins = useMemo(() => {
    if (open !== null) return trail === null ? NO_PINS : trailPins(trail, place);
    return live.data === null ? NO_PINS : livePins(live.data.trips, live.data.restaurant, place, nowMs, picked);
  }, [open, trail, live.data, place, nowMs, picked]);
  const row = open === null ? undefined : trips.rows.find((r) => r.trip_id === open);
  const isOpen = open !== null && (live.data?.trips.some((x) => x.trip_id === open) === true || row?.open === true);
  const outcomes = (trail?.orders ?? []).flatMap((o) => (o.at === null ? [] : [o.at]));
  const end = trail === null || isOpen ? null : (trail.trip.back_at ?? (row === undefined ? null : endOf(row)) ?? (outcomes.length === 0 ? null : Math.max(...outcomes)));
  const at_ = live.data?.trips.find((x) => x.trip_id === picked)?.point ?? null;
  const focus = useMemo(() => (open !== null || at_ === null ? null : { lat: at_.lat, lng: at_.lng }), [open, at_?.lat, at_?.lng]);
  const withMap = at === 'board' || open !== null;

  return (
    <div className={`rm rm--${at}${open === null ? '' : ' rm--trip'}`} data-riders-map={open === null ? tab : 'trip'}>
      <aside className="rm-rail">
        {head}
        {open === null && at === 'board' && (
          <Seg
            label={t('dl.map.now_or_trips')}
            value={tab}
            options={[
              ['now', t('dl.map.tab_now')],
              ['trips', t('dl.map.tab_trips')],
            ]}
            onPick={(v) => setTab(v as 'now' | 'trips')}
          />
        )}
        {open === null && at === 'manager' && (
          <div className="rm-h">
            <h1>{t('dl.trips.title')}</h1>
            <p>{t('dl.trips.sub')}</p>
          </div>
        )}
        {open !== null ? (
          <>
            <button type="button" className="tk-btn rm-back" data-trips-back="" onClick={() => setOpen(null)}>
              <Ico name="back" />
              <span className="dl-l">{tab === 'now' ? t('dl.map.tab_now') : t('dl.trips.back')}</span>
            </button>
            {trail !== null ? <TripTimes trail={trail} end={end} offset={offset} /> : <Say read={{ data: null, failed: read.failed, retry: read.retry }} none={null} />}
          </>
        ) : tab === 'now' ? (
          <NowList live={live} free={free} nowMs={nowMs} offset={offset} picked={picked} onTrip={setOpen} />
        ) : (
          <TripList trips={trips} offset={offset} onTrip={setOpen} />
        )}
      </aside>
      {withMap && (
        <MapPane
          pins={pins}
          {...(trail === null ? {} : { line: trail.segments })}
          fitKey={open === null ? 'now' : `${open}:${trail === null}`}
          focus={focus}
          onPin={setOpen}
        />
      )}
    </div>
  );
}
