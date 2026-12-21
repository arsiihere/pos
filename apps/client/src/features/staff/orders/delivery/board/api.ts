import type { HubResult } from '../../../../../api/hub-admin';
import type { StaffTransport } from '../../api';
import type { DeliveryBoardData } from './board-model';

// 12 v1.4 §6.3 Q1 `GET /queries/delivery-board` and §6.1 #2 `DispatchTrip` on the staff api's query() / command()
// (the board's only reads and writes; DETAIL's drawer owns #3 – #7). ⚠️ 12 v1.5: + #15 attendance, #12 area pause.

export interface DispatchTripPayload {
  trip_id: string;
  rider_staff_id: string;
  order_ids: string[];
  float_minor?: number;
}

/** #2's result; `changed: false` = this trip id was already sent with the same rider and roots (a resend). */
export interface DispatchTripResult {
  trip_id: string;
  printed: boolean;
  changed?: boolean;
}

export interface BoardApi {
  board(): Promise<HubResult<DeliveryBoardData>>;
  dispatchTrip(p: DispatchTripPayload): Promise<HubResult<DispatchTripResult>>;
  /** ⚠️ 12 v1.5 #15 `SetRiderAttendance` (DR-15, `dispatch-delivery`) */
  setRiderAttendance(p: { attendance_id: string; rider_staff_id: string; present: boolean }): Promise<HubResult<{ changed?: boolean }>>;
  /** ⚠️ 12 v1.5 #12 `SetDeliveryAreaPause` (DR-5, `pause-delivery-area`); `until_ms: null` lifts it */
  setAreaPause(p: { area_id: string; until_ms: number | null }): Promise<HubResult<{ changed?: boolean }>>;
}

export function createBoardApi(staff: StaffTransport): BoardApi {
  return {
    board: () => staff.query<DeliveryBoardData>('/queries/delivery-board'),
    dispatchTrip: (p) => staff.command<DispatchTripResult>('DispatchTrip', p),
    setRiderAttendance: (p) => staff.command<{ changed?: boolean }>('SetRiderAttendance', p),
    setAreaPause: (p) => staff.command<{ changed?: boolean }>('SetDeliveryAreaPause', p),
  };
}
