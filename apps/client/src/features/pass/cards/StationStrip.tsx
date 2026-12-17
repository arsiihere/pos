import { useEffect, useRef, useState } from 'react';
import { t } from '../../../i18n';
import { errorKey, fill } from '../../../i18n/en';
import type { KdsApi, SetLaneStateResult } from '../../kds/contracts';
import type { ActionTimers } from '../../kds/actions/actions';
import { GiveMeMore } from '../../kds/actions/GiveMeMore';
import { laneTargets, type Lanes } from '../../kds/header/LaneControl';
import type { PointStation } from '../contracts';
import { PassIcon } from './icons';

// 03b v1.0.8 §3.4, §3.7 (Q-44, Q-45; P2; frame 03b-C13 in Pass, PassTakeover, PassPortrait): one tile per station of
// the point.
// - dark (under takeover) → `pst dark off`, "Screen offline" (its lanes live in the takeover section, P4);
// - screenless (HK2 `stations[].screenless`) → `pst off`, "No screen" — never shown without the flag (Q-45);
// - lane_count > 1 → "{on} of {count} lanes" ("Custom capacity" when lanes_on is null) with Lane Off / Lane On by the
//   KDS rule (laneTargets, AD-46; K/header/LaneControl, read only): Lane Off hidden at the minimum, Lane On off when
//   all are on; `SetLaneState` on the staff session (`run-pass`); the own result shows at once, a `LanesSet` frame
//   (Q-44) or a catch-up replaces it;
// - else `pst off` with the name only.
// No api (no run-pass) → no lane buttons; offline → buttons off.

const LANES_ICON = ['M8 3v18', 'M16 3v18', 'M12 5v2', 'M12 11v2', 'M12 17v2'];
const NO_SCREEN_ICON = 'M3 3l18 18';

function Tile({ station, api, up }: { station: PointStation; api: Pick<KdsApi, 'setLaneState'> | null; up: boolean }) {
  const [own, setOwn] = useState<SetLaneStateResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const inFlight = useRef(false);
  useEffect(() => setOwn(null), [station.lanes.lanes_on, station.lanes.lane_count]);

  // ⚠️ 03b v1.0.46 KR3-19: an offline station's lanes stay here (the takeover section that held them is gone)
  if (station.screenless === true && !station.dark) {
    return (
      <div className="pst off">
        <b>{station.name}</b>
        <span className="w c-mute">
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M8 20h8" />
            <path d="M12 16v4" />
            <path d={NO_SCREEN_ICON} />
          </svg>
          {t('pass.no_screen')}
        </span>
      </div>
    );
  }
  const lanes: Lanes = own ?? station.lanes;
  if (lanes.lane_count <= 1) {
    return (
      <div className="pst off">
        <b>{station.name}</b>
      </div>
    );
  }
  const { off, on } = laneTargets(lanes);
  const send = async (lanes_on: number) => {
    if (api === null || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMsg(null);
    const r = await api.setLaneState({ station_id: station.station_id, lanes_on });
    inFlight.current = false;
    setBusy(false);
    if (r.ok) setOwn(r.data);
    else if (r.error.kind === 'api') setMsg(r.error.code === 'VALIDATION_FAILED' ? t('kds.lanes_failed') : t(errorKey(r.error.code)));
  };
  return (
    <div className="pst">
      <b>{station.name}</b>
      <span className="w c-mute">
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          {LANES_ICON.map((d) => (
            <path key={d} d={d} />
          ))}
        </svg>
        {lanes.lanes_on === null ? t('kds.lanes_custom') : fill(t('pass.lanes'), { on: String(lanes.lanes_on), count: String(lanes.lane_count) })}
      </span>
      {api !== null && off !== null && (
        <button type="button" className="btn" disabled={!up || busy} onClick={() => void send(off)}>
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h14" />
          </svg>
          {t('kds.lane_off')}
        </button>
      )}
      {api !== null && (
        <button type="button" className="btn" disabled={!up || busy || on === null} onClick={() => on !== null && void send(on)}>
          <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
          {t('kds.lane_on')}
        </button>
      )}
      {msg !== null && (
        <span className="w c-danger" role="status">
          {msg}
        </span>
      )}
    </div>
  );
}

/**
 * ⚠️ 03b v1.0.45 KR3-6 (design `Final`): the station line under the top bar, always drawn (one fixed height, so it never
 * moves the cards): a red pill per offline station "⚠ {Station} screen is offline — cook its dishes from here", then
 * "{A}, {B}: no screen" and "{C}, {D}: own screens"; a station with more than one lane keeps its lane tile (§3.7);
 * ⚠️ KR3-12: Tidy at its inline end while something would move.
 */
export function StationStrip({
  stations,
  api,
  up,
  wrap = false,
  tidy = null,
  more = null,
}: {
  stations: readonly PointStation[];
  api: Pick<KdsApi, 'setLaneState'> | null;
  up: boolean;
  /** portrait: the strip wraps (IR-18) */
  wrap?: boolean;
  /**
   * ⚠️ 03b v1.0.45 KR3-12 (`Taps3` "Close gaps 1"): the cards Tidy would move (`slotsPending`, KQ26-8) and its tap. Drawn at
   * the strip's inline end ONLY when n > 0 ("Tidy · 2"); with nothing to move there is no button.
   */
  tidy?: { n: number; onTidy: () => void } | null;
  /**
   * ⚠️ 03b v1.0.46 KR3-19: the takeover panel is gone; its "Give me more" (pull the next fire of that station now,
   * K/actions/GiveMeMore) sits on the offline station's red pill. Null = no run-pass (no button).
   */
  more?: { api: KdsApi; timers: ActionTimers } | null;
}) {
  const dark = stations.filter((s) => s.dark);
  // ⚠️ 03b v1.0.48 KQ28-1: a ready-at-once (counter) station needs no screen — never "no screen"
  const none = stations.filter((s) => !s.dark && s.screenless === true && s.ready_at_once !== true);
  const own = stations.filter((s) => !s.dark && s.screenless !== true);
  const laned = stations.filter((s) => s.screenless !== true && s.lanes.lane_count > 1);
  const names = (list: readonly PointStation[]) => list.map((s) => s.name).join(', ');
  return (
    <div className={wrap ? 'pstrip pstrip--r3 pstrip--wrap' : 'pstrip pstrip--r3'} data-station-strip="">
      {dark.map((s) => {
        const [lead, rest = ''] = fill(t('pass.r3.offline_strip'), { station: s.name }).split(' — ');
        return (
          <span key={s.station_id} className="pst-off" role="status" data-offline={s.station_id}>
            <PassIcon name="warn" />
            <b>{lead}</b>
            {rest !== '' && <span className="pst-r">{` — ${rest}`}</span>}
            {more !== null && <GiveMeMore api={more.api} stationId={s.station_id} up={up} timers={more.timers} />}
          </span>
        );
      })}
      {none.length > 0 && (
        <span className="pst-l" data-no-screen="">
          <PassIcon name="no_screen" />
          <b>{fill(t('pass.r3.no_screen_list'), { stations: names(none) })}</b>
        </span>
      )}
      {own.length > 0 && (
        <span className="pst-l" data-own-screens="">
          <PassIcon name="screen" />
          <span>{fill(t('pass.r3.own_screens_list'), { stations: names(own) })}</span>
        </span>
      )}
      {laned.map((s) => (
        <Tile key={s.station_id} station={s} api={api} up={up} />
      ))}
      {tidy !== null && tidy.n > 0 && (
        <button type="button" className="btn pst-tidy" data-tidy="" onClick={tidy.onTidy}>
          {fill(t('pass.tidy_n'), { n: String(tidy.n) })}
        </button>
      )}
    </div>
  );
}
