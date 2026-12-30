import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 02q §5.2 (table stream): the code printed on a table's card, 12 Crockford base-32 characters (60 bits).
export const TableQrCodeSetPayload = z
  .object({
    table_id: z.string(),
    code: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{12}$/),
    by_staff_id: z.string(),
  })
  .strict();
export type TableQrCodeSetPayload = z.infer<typeof TableQrCodeSetPayload>;

export const TableQrCodeSet = defineEvent({ eventType: 'TableQrCodeSet', version: 1, payload: TableQrCodeSetPayload });
