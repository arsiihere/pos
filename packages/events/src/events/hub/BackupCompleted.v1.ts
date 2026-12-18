import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 10 v0.19 §5, A19, A21 (Foundation v1.21 E-1): one backup pair written to one destination. Stream `hub`,
// stream id = the branch id (HA16-8). `file` = the pair's DB file name `pos-<branch_id>-<YYYYMMDD>-<HHmm>.sqlite.enc`
// (A19; its `.config.enc` twin has the same stem); `max_seq` = MAX(seq) in the copy; `bytes` = the encrypted file's size.
export const BackupDestination = z.enum(['local', 'usb']);

export const BackupCompletedPayload = z
  .object({
    destination: BackupDestination,
    file: z.string().regex(/^pos-[^\\/]+-\d{8}-\d{4}\.sqlite\.enc$/),
    max_seq: z.number().int().positive(),
    bytes: z.number().int().positive(),
  })
  .strict();

export const BackupCompleted = defineEvent({
  eventType: 'BackupCompleted',
  version: 1,
  payload: BackupCompletedPayload,
});
