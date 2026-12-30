import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { PurchaseDate, PurchaseOrderId } from './parts.js';

// 15 v0.3 O-12: "Comes on another day".
export const PurchaseOrderMovedPayload = z.object({ order_id: PurchaseOrderId, due_date: PurchaseDate }).strict();
export type PurchaseOrderMovedPayload = z.infer<typeof PurchaseOrderMovedPayload>;

export const PurchaseOrderMoved = defineEvent({ eventType: 'PurchaseOrderMoved', version: 1, payload: PurchaseOrderMovedPayload });
