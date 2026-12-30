// Shared void types, browser-safe [04 §4.4].

export const VOID_REASON_CODES = ['customer_changed_mind', 'wrong_order_taken', 'too_late', 'quality', 'other', 'walk_out', 'wrong_qr_order'] as const; // 'walk_out': 05 row V-2; 'wrong_qr_order': 02q X-8
export type VoidReasonCode = (typeof VOID_REASON_CODES)[number];
export const VOID_DISPOSITIONS = ['moved', 'wastage', 'staff_meal', 'other'] as const;
export type VoidDisposition = (typeof VOID_DISPOSITIONS)[number];
// ⚠️ Changed by 12 v1.4 (04 v1.0.12 row V-1): `none`, for the delivery charge line only (no food, no stock); never
// offered as a choice, so VOID_DISPOSITIONS (the sheet's list, the report order) stays as it is.
export const CHARGE_LINE_DISPOSITION = 'none' as const;
export const VOID_LINE_DISPOSITIONS = [...VOID_DISPOSITIONS, CHARGE_LINE_DISPOSITION] as const;
export type VoidLineDisposition = (typeof VOID_LINE_DISPOSITIONS)[number];
export type VoidBlock = 'not_movable_stage' | 'stock_not_tracked' | 'day_closed' | 'move_not_granted'; // v0.7 (H6-1): no 'return_line'
