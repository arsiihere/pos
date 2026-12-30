import { OrderNeedsResponse, PurchaseOrderResponse, PurchaseOrdersResponse } from '@pos/events';
import { useMemo } from 'react';
import { useShell } from '../staff/shell/hooks';

const NOTHING = Promise.resolve({ ok: true as const, data: { today: '', orders: [] } });
// 15 v0.3 §6: the device's reads of the orders. The commands go through 14's `useSend`.
export function usePurchaseReads() {
  const { api } = useShell();
  return useMemo(
    () => ({
      needs: (until: string | null) => api.query(`/queries/order-needs${until === null ? '' : `?until=${until}`}`, OrderNeedsResponse),
      orders: (state: 'open' | 'done' | 'did_not_come', time?: { from: string; to?: string }) =>
        api.query(`/queries/purchase-orders?state=${state}${time === undefined ? '' : `&from=${time.from}${time.to === undefined ? '' : `&to=${time.to}`}`}`, PurchaseOrdersResponse),
      /** O-18: what goods of today may be for */
      receive: (supplier_id: string) => (supplier_id === '' ? NOTHING : api.query(`/queries/purchase-orders?state=receive&supplier_id=${encodeURIComponent(supplier_id)}`, PurchaseOrdersResponse)),
      order: (order_id: string) => api.query(`/queries/purchase-order?order_id=${encodeURIComponent(order_id)}`, PurchaseOrderResponse),
    }),
    [api],
  );
}
