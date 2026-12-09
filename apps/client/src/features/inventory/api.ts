import {
  InventoryDayResponse,
  type ReceiveGoodsRequest,
  type ReceiveGoodsResult,
  type ReceiveTransferRequest,
  type ReceiveTransferResult,
  type RecordCountRequest,
  type RecordCountResult,
  type RecordWasteRequest,
  type RecordWasteResult,
  type ReverseInventoryEntryRequest,
  type ReverseInventoryEntryResult,
} from '@pos/events';
import type { HubResult } from '../../api/hub-admin';
import type { StaffApi } from '../staff/api';

// 08 v1.4 Part D §6.1–§6.6, §8.1 (08d plan u1): the device Inventory screen's hub calls. Only the shared wires
// (`@pos/events` inventory/wire.ts) and the staff api's `command` / `query` (the shell's fetch, session and envelope);
// commands are not queueable (§6: "queueable no"), so nothing here goes through the order queue.

export interface InventoryApi {
  /** §6.6 `GET /queries/inventory-day`; null = the hub's default day (the open day, else the latest closed one without a sheet) */
  day(businessDayId: string | null): Promise<HubResult<InventoryDayResponse>>;
  receive(p: ReceiveGoodsRequest): Promise<HubResult<ReceiveGoodsResult>>;
  transfer(p: ReceiveTransferRequest): Promise<HubResult<ReceiveTransferResult>>;
  waste(p: RecordWasteRequest): Promise<HubResult<RecordWasteResult>>;
  count(p: RecordCountRequest): Promise<HubResult<RecordCountResult>>;
  reverse(p: ReverseInventoryEntryRequest): Promise<HubResult<ReverseInventoryEntryResult>>;
}

export function inventoryDayPath(businessDayId: string | null): string {
  return businessDayId === null ? '/queries/inventory-day' : `/queries/inventory-day?business_day_id=${encodeURIComponent(businessDayId)}`;
}

export function inventoryApi(api: Pick<StaffApi, 'command' | 'query'>): InventoryApi {
  return {
    day: (id) => api.query(inventoryDayPath(id), InventoryDayResponse),
    receive: (p) => api.command('ReceiveGoods', p),
    transfer: (p) => api.command('ReceiveTransfer', p),
    waste: (p) => api.command('RecordWaste', p),
    count: (p) => api.command('RecordCount', p),
    reverse: (p) => api.command('ReverseInventoryEntry', p),
  };
}
