import type { LatLng, TrailGap, TrailGapReason, TrailPoint, TrailStop } from '@pos/domain';
import type { HubResult } from '../../../../../api/hub-admin';
import type { StaffTransport } from '../../api';

// 12r v0.10 §6.10, §6.11: where the riders are and were. The hub's answers carry no phone, address or money.

export interface LiveTrip {
  trip_id: string;
  rider: { staff_id: string; name: string };
  dispatched_at: number;
  /** the last point known, however old */
  point: (LatLng & { acc: number; at: number; mock: boolean }) | null;
  gap: TrailGapReason | null;
  /** 12-Q69: the latest place he stood 3 min or more; `still` = he had not left it at his last point */
  stop: { from: number; to: number; still: boolean } | null;
  /** `point` only on a stop that is done */
  stops: Array<{ order_id: string; token_label: string; state: string; at: number | null; point: LatLng | null }>;
}
export interface RiderLive {
  now_ms: number;
  restaurant: LatLng | null;
  trips: LiveTrip[];
}

export interface TripRow {
  trip_id: string;
  rider: { staff_id: string; name: string };
  business_date: string | null;
  dispatched_at: number;
  orders: number;
  open: boolean;
  tracked: boolean;
  gap: TrailGapReason | null;
  back_at: number | null;
  last_outcome_at: number | null;
  distance_m: number;
  stops: number;
  without_location_ms: number;
}
export interface RiderTripList {
  today: string | null;
  /** a trail is still kept */
  kept: boolean;
  trips: TripRow[];
}

export interface TripTrail {
  trip: { trip_id: string; rider: { staff_id: string; name: string }; dispatched_at: number; back_at: number | null };
  restaurant: LatLng | null;
  orders: Array<{ order_id: string; token_label: string; state: string | null; came_back_reason: string | null; at: number | null; point: LatLng | null }>;
  segments: TrailPoint[][];
  gaps: TrailGap[];
  stops: TrailStop[];
  distance_m: number;
  mock_count: number;
}

export interface MapApi {
  live(): Promise<HubResult<RiderLive>>;
  trips(cursor: string | null): Promise<HubResult<{ data: RiderTripList; next_cursor: string | null }>>;
  trail(trip_id: string): Promise<HubResult<TripTrail>>;
}

/** the staff api: its cursor-paged read too */
export type MapTransport = Pick<StaffTransport, 'query'> & { page<T>(path: string): Promise<HubResult<{ data: T; next_cursor: string | null }>> };

export function createMapApi(staff: MapTransport): MapApi {
  return {
    live: () => staff.query<RiderLive>('/queries/rider-live'),
    trips: (cursor) => staff.page<RiderTripList>(`/queries/rider-trips${cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`}`),
    trail: (trip_id) => staff.query<TripTrail>(`/queries/rider-trail?trip_id=${encodeURIComponent(trip_id)}`),
  };
}
