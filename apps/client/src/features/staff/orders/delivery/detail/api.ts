import type { HubResult } from '../../../../../api/hub-admin';
import type { StaffTransport } from '../../api';
import type { CameBackReason, DeliveryBoardBody } from './model';

// 12 v1.4 §6.1 #3 – #6, ⚠️ 12 v1.5 #13, #14, §6.3 Q1 (task 11 / 11b): the delivery commands and the board read that one opened delivery uses, on
// the staff api's command() / query(). Payloads go out as the hub's schemas take them (hub `delivery/commands/*`).

export interface DeliveryDetailApi {
  board(): Promise<HubResult<DeliveryBoardBody>>;
  /** ⚠️ 12 v1.5 §8: open delivery orders (02b open-orders, `order_type=delivery`): a delivery's additions share its bill key */
  openDeliveries(): Promise<HubResult<{ orders: Array<{ order_id: string; table_key: string }> }>>;
  /** ⚠️ 12r v0.10 RC-9: `after_came_back` corrects a wrong Came back on the same trip */
  delivered(p: { order_id: string; trip_id: string; after_came_back?: true }): Promise<HubResult<unknown>>;
  /** ⚠️ 12r v0.10 RC-8 #18: is the bag here; Not here with a note, a manager's */
  confirmBag(p: { order_id: string; trip_id: string; here: true } | { order_id: string; trip_id: string; here: false; note: string }): Promise<HubResult<{ changed: boolean }>>;
  cameBack(p: { order_id: string; trip_id: string; came_back_id: string; reason: CameBackReason; note?: string; blacklist?: boolean; ask_blacklist?: boolean }): Promise<HubResult<{ changed: boolean; state: string; blacklist_request?: { alert_id: string; changed: boolean } }>>;
  /** #5: a typed address, or (⚠️ 12 v1.5 §8) a saved one of the customer by `address_id` */
  setAddress(p: { order_id: string; area_id: string; address_text: string; landmark: string | null } | { order_id: string; area_id: string; address_id: string }): Promise<HubResult<unknown>>;
  /** ⚠️ 12 v1.5 DR-6 #13 Print slip again */
  reprint(p: { order_id: string; reprint_id: string }): Promise<HubResult<{ changed: boolean; printed: boolean }>>;
  /** ⚠️ 12 v1.5 DR-7 #14 Collect at the door instead (a blacklisted customer: the cash-once permit's alert id) */
  payPlan(p: { order_id: string; pay_plan: 'cod'; permit_alert_id?: string }): Promise<HubResult<{ changed: boolean }>>;
  setCharge(p: { order_id: string; note_id: string; amount_minor: number; reason: string }): Promise<HubResult<{ changed: boolean }>>;
}

export function deliveryDetailApi(staff: StaffTransport): DeliveryDetailApi {
  return {
    board: () => staff.query<DeliveryBoardBody>('/queries/delivery-board'),
    openDeliveries: () => staff.query<{ orders: Array<{ order_id: string; table_key: string }> }>('/queries/open-orders?order_type=delivery'),
    delivered: (p) => staff.command('MarkDeliveryDelivered', p),
    confirmBag: (p) => staff.command<{ changed: boolean }>('ConfirmBag', p),
    cameBack: (p) => staff.command<{ changed: boolean; state: string; blacklist_request?: { alert_id: string; changed: boolean } }>('MarkDeliveryCameBack', p),
    setAddress: (p) => staff.command('SetDeliveryAddress', p),
    setCharge: (p) => staff.command<{ changed: boolean }>('SetDeliveryCharge', p),
    reprint: (p) => staff.command<{ changed: boolean; printed: boolean }>('ReprintRiderSlip', p),
    payPlan: (p) => staff.command<{ changed: boolean }>('SetDeliveryPayPlan', p),
  };
}
