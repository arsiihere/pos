import type { HubResult } from '../../../../../api/hub-admin';
import type { StaffTransport } from '../../api';
import type { CameBackReason, DeliveryBoardBody } from './model';

// 12 v1.4 §6.1 #3 – #6, §6.3 Q1 (task 11): the delivery commands and the board read that one opened delivery uses, on
// the staff api's command() / query(). Payloads go out as the hub's schemas take them (hub `delivery/commands/*`).

export interface DeliveryDetailApi {
  board(): Promise<HubResult<DeliveryBoardBody>>;
  delivered(p: { order_id: string; trip_id: string }): Promise<HubResult<unknown>>;
  cameBack(p: { order_id: string; trip_id: string; came_back_id: string; reason: CameBackReason; note?: string; blacklist?: boolean }): Promise<HubResult<unknown>>;
  setAddress(p: { order_id: string; area_id: string; address_text: string; landmark: string | null }): Promise<HubResult<unknown>>;
  setCharge(p: { order_id: string; note_id: string; amount_minor: number; reason: string }): Promise<HubResult<{ changed: boolean }>>;
}

export function deliveryDetailApi(staff: StaffTransport): DeliveryDetailApi {
  return {
    board: () => staff.query<DeliveryBoardBody>('/queries/delivery-board'),
    delivered: (p) => staff.command('MarkDeliveryDelivered', p),
    cameBack: (p) => staff.command('MarkDeliveryCameBack', p),
    setAddress: (p) => staff.command('SetDeliveryAddress', p),
    setCharge: (p) => staff.command<{ changed: boolean }>('SetDeliveryCharge', p),
  };
}
