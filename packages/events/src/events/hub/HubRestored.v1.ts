import { z } from 'zod';
import { defineEvent } from '../../registry.js';

// 10 v0.19 A24-S S4, A24a, A24e: per invoice series the highest invoice number and the stored floor found
// (null = none: no invoice / no floor table).
export const RestorePriorSeries = z
  .object({
    max: z.number().int().positive().nullable(),
    floor: z.number().int().nonnegative().nullable(),
  })
  .strict();

// S4: `prior` = per series (sale, credit) the highest number and floor of every readable data set of this branch,
// plus the `prior` of the live set's newest `HubRestored` and of any `restored.json`; the data sets that could not be
// read are named in `unread` (A24d's "the old numbers could not be read" banner when it is not empty).
export const RestorePrior = z
  .object({
    sale: RestorePriorSeries,
    credit: RestorePriorSeries,
    unread: z.array(z.string().min(1)),
  })
  .strict();
export type RestorePrior = z.infer<typeof RestorePrior>;

// 10 v0.19 §5, A24c, A24d (Foundation v1.21 E-1, F-3): a restore booted. Stream `hub`, stream id = the branch id
// (HA16-8). Held = `hold: true` with no later `RestoreConfirmed` (A24d). `backup_at` = the time (Unix ms) of the
// newest event in the restored DB (A19).
export const HubRestoredPayload = z
  .object({
    restore_id: z.string().min(1),
    source: z.enum(['pair', 'pre_migrate']),
    hold: z.boolean(),
    restored_max_seq: z.number().int().positive(),
    backup_at: z.number().int(),
    prior: RestorePrior,
  })
  .strict();
export type HubRestoredPayload = z.infer<typeof HubRestoredPayload>;

export const HubRestored = defineEvent({
  eventType: 'HubRestored',
  version: 1,
  payload: HubRestoredPayload,
});
