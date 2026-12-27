import { DailySheetResponse, DailySheetsResponse, type CloseDailySheetPayload, type CloseDailySheetResult } from '@pos/events';
import type { HubResult } from '../../../api/hub-admin';
import type { StaffApi } from '../../staff/api';
import { saved } from '../api';

// 08 v1.4 Part D §6.7 – §6.9, §8.2 with the v1.0.1 patch (Dp-7: no `supersedes` / `note`; Dp-9: two DEVICE queries for
// the Close screen, `close-daily-sheet` or `view-reports`, the last 14 sheets by default; Dp-10: an unknown day → 404
// BUSINESS_DAY_NOT_FOUND). Only the shared wires (`@pos/events` inventory/wire.ts) and the staff api's `command` /
// `query`; CloseDailySheet is not queueable (§6), so nothing goes through the order queue. `commandId`: one id per
// sent payload, the same id again on a retry after a lost reply (§6 idempotency, "Retransmit → stored result").

export interface CloseApi {
  close(p: CloseDailySheetPayload, commandId: string): Promise<HubResult<CloseDailySheetResult>>;
  /** §6.8 `GET /queries/daily-sheets` without `from` / `to`: the hub's default, the last 14 (Dp-9) */
  sheets(): Promise<HubResult<DailySheetsResponse>>;
  /** §6.9 `GET /queries/daily-sheet?business_day_id=` */
  sheet(businessDayId: string): Promise<HubResult<DailySheetResponse>>;
}

export const DAILY_SHEETS_PATH = '/queries/daily-sheets';
export const dailySheetPath = (businessDayId: string): string => `/queries/daily-sheet?business_day_id=${encodeURIComponent(businessDayId)}`;

export function closeApi(api: Pick<StaffApi, 'command' | 'query'>): CloseApi {
  return {
    close: (p, commandId) => saved(api.command('CloseDailySheet', p, { commandId })),
    sheets: () => api.query(DAILY_SHEETS_PATH, DailySheetsResponse),
    sheet: (id) => api.query(dailySheetPath(id), DailySheetResponse),
  };
}
