import { t } from '../../../../../i18n';
import { Ico } from '../../../../alerts/ui';
import { Ico as DeskIco } from '../../../../desk/parts';
import { useShell } from '../../../shell/hooks';
import { useHubNow } from '../../takeaway/QueueRail';
import type { RiderLive } from './api';
import { line, progressText, stopText, whereText } from './model';
import { useRiderLive } from './use-riders';
import './styles';

// 12r v0.10 GL-2, 12-Q69 (frame FindLine): the line that answers a customer's call, on the delivery and in Find.

/** who sees the riders on a Delivery screen (§6.10; the hub's 403 stays the guard) */
export function useMaySeeRiders(): boolean {
  const { permissions } = useShell();
  return permissions.allowed('take-order') || permissions.allowed('dispatch-delivery');
}

/** … and the switch is on */
export function useSeesRiders(): boolean {
  const shell = useShell();
  const may = useMaySeeRiders();
  return may && (shell.config as typeof shell.config | undefined)?.snapshot()?.delivery?.rider_tracking_enabled === true;
}

export function RiderLine({ live, order_id, onShowMap }: { live: RiderLive | null; order_id: string; onShowMap?: ((trip_id: string) => void) | undefined }) {
  const shell = useShell();
  const nowMs = useHubNow(true);
  const offset = shell.clock.utcOffsetMs;
  const trip = live?.trips.find((x) => x.stops.some((s) => s.order_id === order_id && s.state === 'out'));
  if (trip === undefined) return null;
  return (
    <div className="rm-line" data-rider-line={trip.trip_id}>
      <DeskIco n="bike" />
      <span className="rm-line__t">
        <b>{line(trip.rider.name, whereText(trip, nowMs))}</b>
        <small>{progressText(trip.stops, offset, 'next')}</small>
        {trip.stop !== null && <small data-stood="">{stopText(trip.stop, offset)}</small>}
      </span>
      {onShowMap !== undefined && (
        <button type="button" className="tk-btn tk-btn--primary" data-show-map="" onClick={() => onShowMap(trip.trip_id)}>
          <Ico name="pin" />
          <span className="dl-l">{t('dl.map.show')}</span>
        </button>
      )}
    </div>
  );
}

/** the line on one open delivery (the drawer): reads by itself while the order is out */
export function OrderRiderLine({ order_id, onShowMap }: { order_id: string; onShowMap?: ((trip_id: string) => void) | undefined }) {
  const live = useRiderLive(useSeesRiders());
  return <RiderLine live={live.data} order_id={order_id} onShowMap={onShowMap} />;
}
