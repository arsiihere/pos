import { z } from 'zod';

export { SyncConfigEnvelopeSchema as SyncConfigResponse } from '@pos/events';

export const SyncConfigQuery = z.object({
  config_version: z.coerce.number().int().min(0),
  directory_version: z.coerce.number().int().min(0),
  // 23 E-7, 20 §4 (01a v2.30 TP-3): what this hub can do, names with commas. Never a reason to refuse a hub its config: odd
  // names are left out. undefined = an older hub, which says nothing.
  features: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((said) => said?.toString().split(',').filter((name) => /^[a-z][a-z0-9_]{0,39}$/.test(name)).slice(0, 50)),
});

type SyncConfigQueryParsed = z.infer<typeof SyncConfigQuery>;
export type SyncConfigQueryInput = Omit<SyncConfigQueryParsed, 'features'> & Partial<Pick<SyncConfigQueryParsed, 'features'>>;
