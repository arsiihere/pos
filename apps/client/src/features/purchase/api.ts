import { OrderNeedsResponse, PurchaseOrderResponse, PurchaseOrdersResponse } from '@pos/events';
import { useMemo } from 'react';
import { useShell } from '../staff/shell/hooks';

// 15 v0.3 §6: the device's reads of the orders. The commands go through 14's `useSend`.
export function usePurchaseReads() {
  const { api } = useShell();
  return useMemo(
    () => ({
      needs: (until: string | null) => api.query(`/queries/order-needs${until === null ? '' : `?until=${until}`}`, OrderNeedsResponse),
      orders: (state: 'open' | 'done') => api.query(`/queries/purchase-orders?state=${state}`, PurchaseOrdersResponse),
      order: (order_id: string) => api.query(`/queries/purchase-order?order_id=${encodeURIComponent(order_id)}`, PurchaseOrderResponse),
    }),
    [api],
  );
}
