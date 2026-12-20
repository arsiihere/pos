import type { HubResult } from '../../../../../api/hub-admin';
import type { StaffTransport } from '../../api';
import type { DeliveryBoardData } from './board-model';

// 12 v1.4 §6.3 Q1 `GET /queries/delivery-board` and §6.1 #2 `DispatchTrip` on the staff api's query() / command()
// (the board's only reads and writes; DETAIL's drawer owns #3 – #7).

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
}

export function createBoardApi(staff: StaffTransport): BoardApi {
  return {
    board: () => staff.query<DeliveryBoardData>('/queries/delivery-board'),
    dispatchTrip: (p) => staff.command<DispatchTripResult>('DispatchTrip', p),
  };
}
