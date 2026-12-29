import {
  InventoryDayResponse,
  ReceiptsResponse,
  type PriceReceiptRequest,
  type PriceReceiptResult,
  SuppliersResponse,
  SuppliersToPayResponse,
  type PaySupplierFromCounterPayload,
  type SupplierEntryResult,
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
// commands are not queueable (§6: "queueable no"), so nothing here goes through the order queue. Each command takes
// the screen's `commandId` (§6 command_id idempotency, §6.1 "retransmit → stored result"): one id per submitted
// payload, the same id again on a retry after a lost reply.

export interface InventoryApi {
  /** §6.6 `GET /queries/inventory-day`; null = the hub's default day (the open day, else the latest closed one without a sheet) */
  day(businessDayId: string | null): Promise<HubResult<InventoryDayResponse>>;
  receive(p: ReceiveGoodsRequest, commandId: string): Promise<HubResult<ReceiveGoodsResult>>;
  transfer(p: ReceiveTransferRequest, commandId: string): Promise<HubResult<ReceiveTransferResult>>;
  waste(p: RecordWasteRequest, commandId: string): Promise<HubResult<RecordWasteResult>>;
  count(p: RecordCountRequest, commandId: string): Promise<HubResult<RecordCountResult>>;
  reverse(p: ReverseInventoryEntryRequest, commandId: string): Promise<HubResult<ReverseInventoryEntryResult>>;
  /** ⚠️ 08 v1.4.8 E5-5 */
  price(p: PriceReceiptRequest, commandId: string): Promise<HubResult<PriceReceiptResult>>;
  /** ⚠️ 08 v1.4.8 E5-10 `GET /queries/receipts` */
  receipts(q: ReceiptsAsk): Promise<HubResult<ReceiptsResponse>>;
  /** ⚠️ 14 v0.3 P-19: the list of suppliers */
  suppliers(): Promise<HubResult<SuppliersResponse>>;
  /** ⚠️ 14 v0.3 P-19, P-22: "Pay from the counter": what is marked, then this bill's payment */
  toPay(): Promise<HubResult<SuppliersToPayResponse>>;
  pay(p: PaySupplierFromCounterPayload, commandId: string): Promise<HubResult<SupplierEntryResult>>;
}
export type ReceiptsAsk = { show: 'missing' | 'all'; limit?: number; cursor?: string } | { event_id: string };
export const receiptsPath = (q: ReceiptsAsk): string => `/queries/receipts?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)])).toString()}`;

/** ⚠️ 08 v1.4.7 E4-11: a count or a sheet the hub took from this device: the shell's reminder reads again */
export const INVENTORY_SAVED = 'pos.inventory.saved';
export async function saved<T>(call: Promise<HubResult<T>>): Promise<HubResult<T>> {
  const r = await call;
  if (r.ok) window.dispatchEvent(new Event(INVENTORY_SAVED));
  return r;
}

export function inventoryDayPath(businessDayId: string | null): string {
  return businessDayId === null ? '/queries/inventory-day' : `/queries/inventory-day?business_day_id=${encodeURIComponent(businessDayId)}`;
}

export function inventoryApi(api: Pick<StaffApi, 'command' | 'query'>): InventoryApi {
  return {
    day: (id) => api.query(inventoryDayPath(id), InventoryDayResponse),
    receive: (p, commandId) => api.command('ReceiveGoods', p, { commandId }),
    transfer: (p, commandId) => api.command('ReceiveTransfer', p, { commandId }),
    waste: (p, commandId) => api.command('RecordWaste', p, { commandId }),
    count: (p, commandId) => saved(api.command('RecordCount', p, { commandId })),
    reverse: (p, commandId) => api.command('ReverseInventoryEntry', p, { commandId }),
    price: (p, commandId) => api.command('PriceReceipt', p, { commandId }),
    receipts: (q) => api.query(receiptsPath(q), ReceiptsResponse),
    suppliers: () => api.query('/queries/suppliers', SuppliersResponse),
    toPay: () => api.query('/queries/suppliers-to-pay', SuppliersToPayResponse),
    pay: (p, commandId) => api.command('PaySupplierFromCounter', p, { commandId }),
  };
}
