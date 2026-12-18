import type { CloseDailySheetResult, DailySheetItem, DailySheetResponse, DailySheetsResponse } from '@pos/events';
import type { HubResult } from '../../../api/hub-admin';
import { DAY_ID, ok } from '../test-fixtures';
import type { CloseApi } from './api';

// 08d u2 test fixtures (no test runner imports): §6.7 – §6.9 wires as the hub sends them (S13 rows for paye, beef and
// the packet TP-1), and a fake hub for the close api. The day view and the inventory fake come from ../test-fixtures.

export function sheetItem(over: Partial<DailySheetItem> = {}): DailySheetItem {
  return {
    stock_item_id: 'PAYE',
    stock_unit: 'g',
    opening: 2_000,
    received: 18_500,
    transfer_in: 0,
    user_waste: 300,
    closing: 1_500,
    closing_raw: 1_000,
    closing_cooked_equiv: 500,
    actual_usage: 18_700,
    sold: 17_000,
    comp: 400,
    void_waste: 200,
    staff_meal: 250,
    theoretical_usage: 17_850,
    sold_after_count_qty: 0,
    variance_qty: 850,
    variance_bp: 476,
    variance_value_minor: '153000',
    unit_cost_micro: '180000000',
    unit_cost_source: 'mwa',
    cost_from: 'close',
    variance_flag: 'over',
    flag: 'over',
    unreliable_reasons: [],
    ...over,
  };
}

/** paye `over` at today's cost; beef sold after the count (unreliable, variance_flag under), no cost; TP-1 at menu cost */
export function sheetItems(): DailySheetItem[] {
  return [
    sheetItem(),
    sheetItem({
      stock_item_id: 'BEEF',
      opening: null,
      actual_usage: null,
      variance_qty: null,
      variance_bp: null,
      variance_value_minor: null,
      unit_cost_micro: null,
      unit_cost_source: null,
      variance_flag: null,
      flag: 'unreliable',
      sold_after_count_qty: 1_200,
      staff_meal: 0,
      unreliable_reasons: ['baseline', 'no_cost', 'sales_after_count'],
    }),
    sheetItem({
      stock_item_id: 'TP1',
      variance_qty: -300,
      variance_bp: -125,
      variance_value_minor: '-90000',
      unit_cost_micro: '300000000',
      unit_cost_source: 'menu',
      variance_flag: 'under',
      flag: 'unreliable',
      staff_meal: 0,
      unreliable_reasons: ['estimated'],
    }),
  ];
}

export function closeResult(): CloseDailySheetResult {
  return { event_id: 'EV-SHEET', business_day_id: DAY_ID, items: sheetItems(), flag_summary: { over: 1, under: 0, unreliable: 2, ok: 0 } };
}

/** 15 sheets, newest first: 2026-12-08 back to 2026-11-24 (the hub would send 14; the 15th is the older one) */
export function fifteenSheets(): DailySheetsResponse {
  return {
    sheets: Array.from({ length: 15 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 11, 8 - i)).toISOString().slice(0, 10);
      return {
        business_day_id: `BD-${date}`,
        business_date: date,
        flag_summary: { over: i === 0 ? 1 : 0, under: 0, unreliable: i === 0 ? 2 : 0, ok: i === 0 ? 0 : 3 },
        out_of_date: i === 1,
        closed_by: 'Imran',
        closed_at: Date.UTC(2026, 11, 9 - i, 4, 0),
      };
    }),
  };
}

export function sheetDetail(businessDayId = 'BD-2026-12-08', date = '2026-12-08'): DailySheetResponse {
  return {
    event_id: 'EV-SHEET-8',
    sheet: {
      business_day_id: businessDayId,
      business_date: date,
      period_business_day_ids: [businessDayId],
      required: { a_item_ids: ['PAYE', 'BEEF', 'TP1'], cooked_item_ids: ['PAYE-COOKED'] },
      settings: { pct_bp: 300, value_minor: '50000' },
      coverage_bp: 10_000,
      items: sheetItems(),
    },
    closed_by: 'Imran',
    closed_at: Date.UTC(2026, 11, 9, 4, 0),
    moves: [],
    counts: [],
  };
}

type Reply = HubResult<unknown>;
export type CloseCall = { m: keyof CloseApi; arg: unknown; id?: string };

/** A fake hub for the close api: each method answers from its queue (the last answer repeats). */
export function fakeCloseHub(replies: Partial<Record<keyof CloseApi, Reply[]>> = {}) {
  const calls: CloseCall[] = [];
  const answer = (m: keyof CloseApi, arg: unknown, fallback: Reply, id?: string): Promise<never> => {
    calls.push(id === undefined ? { m, arg } : { m, arg, id });
    const q = replies[m];
    const r = q === undefined || q.length === 0 ? fallback : q.length === 1 ? q[0]! : q.shift()!;
    return Promise.resolve(r as never);
  };
  const api: CloseApi = {
    close: (p, id) => answer('close', p, ok(closeResult()), id),
    sheets: () => answer('sheets', null, ok(fifteenSheets())),
    sheet: (id) => answer('sheet', id, ok(sheetDetail(id))),
  };
  return {
    api,
    calls,
    sent: (m: keyof CloseApi) => calls.filter((c) => c.m === m).map((c) => c.arg),
    ids: (m: keyof CloseApi) => calls.filter((c) => c.m === m).map((c) => c.id),
  };
}
