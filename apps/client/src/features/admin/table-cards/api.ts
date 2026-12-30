import type { HubAdminOptions } from '../../../api/hub-admin';
import { createAdminPageApi } from '../kitchen-screens/api';

// 02q R12-3, §6.4: the hub client of /admin/table-cards/ (admin session, `manage-devices`).

export interface Qr {
  size: number;
  d: string;
}
export interface TableCard {
  table_id: string;
  name: string;
  /** null = no code yet, or no guest door */
  card: { url: string; qr: Qr } | null;
}
export interface TableCardsData {
  door: { enabled: boolean } | null;
  wifi: { ssid: string; password: string | null; qr: Qr } | null;
  floors: Array<{ floor_id: string; name: string; tables: TableCard[] }>;
}

export function createTableCardsApi(options: HubAdminOptions) {
  const page = createAdminPageApi(options);
  return {
    ...page,
    cards: () => page.query<TableCardsData>('table-cards'),
    ensure: (table_ids: string[], commandId: string) => page.command<{ made: number }>('EnsureTableQrCodes', { table_ids }, commandId),
    newCode: (table_id: string, commandId: string) => page.command<{ code: string }>('SetTableQrCode', { table_id }, commandId),
  };
}
export type TableCardsApi = ReturnType<typeof createTableCardsApi>;
