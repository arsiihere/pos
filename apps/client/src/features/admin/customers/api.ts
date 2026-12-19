import type { HubAdminOptions } from '../../../api/hub-admin';
import { createAdminPageApi } from '../kitchen-screens/api';

// 13 v1.1 §6.1 #11, §6.1a, row H-2 (00 HPA): the hub client of /admin/customers/backfill/ (admin session,
// `access-hub-admin`). Sign-in is the admin pages' shared part.

/** §6.1a: one call's counts. */
export interface BackfillResult {
  created: number;
  linked: number;
  remaining: number;
}

export function createCustomersAdminApi(options: HubAdminOptions) {
  const page = createAdminPageApi(options);
  return {
    ...page,
    backfill: (commandId: string) => page.command<BackfillResult>('BackfillCustomers', {}, commandId),
  };
}

export type CustomersAdminApi = ReturnType<typeof createCustomersAdminApi>;
