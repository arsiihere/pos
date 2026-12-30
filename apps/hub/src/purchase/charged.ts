import type { GoodsRefused } from '@pos/events';

/** 15 v0.3 O-27: what the amount of a line was asked for. */
export const chargedQty = (l: { stock_item_id: string; qty_stock_units: number }, refused: readonly Pick<GoodsRefused, 'stock_item_id' | 'charged' | 'qty_stock_units'>[] | undefined): number =>
  (refused ?? []).reduce((n, r) => (r.charged && r.stock_item_id === l.stock_item_id ? n + r.qty_stock_units : n), l.qty_stock_units);
