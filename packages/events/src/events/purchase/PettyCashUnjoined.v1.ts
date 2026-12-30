import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { SupplierEntryId } from '../supplier/parts.js';

// 15 v0.3 O-33 (stream 'purchase', stream_id = join_id): a join taken back. Its note is in `supplier_texts` under `entry_id`.
export const PettyCashUnjoinedPayload = z.object({ join_id: SupplierEntryId, entry_id: SupplierEntryId }).strict();
export type PettyCashUnjoinedPayload = z.infer<typeof PettyCashUnjoinedPayload>;

export const PettyCashUnjoined = defineEvent({ eventType: 'PettyCashUnjoined', version: 1, payload: PettyCashUnjoinedPayload });
