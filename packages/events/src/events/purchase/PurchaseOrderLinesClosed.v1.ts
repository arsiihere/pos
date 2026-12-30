import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PurchaseCloseReason, PurchaseLineId, PurchaseOrderId } from './parts.js';

// 15 v0.3 O-13: the rest of these lines does not come any more (or came without this order).
export const PurchaseOrderLinesClosedPayload = z.object({ order_id: PurchaseOrderId, line_ids: z.array(PurchaseLineId).min(1).max(20), reason: PurchaseCloseReason }).strict();
export type PurchaseOrderLinesClosedPayload = z.infer<typeof PurchaseOrderLinesClosedPayload>;

export const PurchaseOrderLinesClosed = defineEvent({ eventType: 'PurchaseOrderLinesClosed', version: 1, payload: PurchaseOrderLinesClosedPayload });
