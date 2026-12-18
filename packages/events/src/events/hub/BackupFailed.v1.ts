import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BackupDestination } from './BackupCompleted.v1.js';

// 10 v0.19 §5, A21, A22 (Foundation v1.21 E-1): a backup run that wrote no good pair to one destination, e.g.
// `usb not_found`. `reason` is shown in `backup_age`'s detail (A22b) and the day-close result (row B-2).
export const BackupFailedPayload = z
  .object({
    destination: BackupDestination,
    reason: z.string().min(1),
  })
  .strict();

export const BackupFailed = defineEvent({
  eventType: 'BackupFailed',
  version: 1,
  payload: BackupFailedPayload,
});
