import type { InventoryDayResponse, LastDeliveryWire, ReceiptWire } from '@pos/events';
import { act } from 'react';
import type { HubResult } from '../../api/hub-admin';
import type { Resolution } from '../staff/api';
import type { Shell } from '../staff/shell/hooks';
import { createPermissions } from '../staff/shell/permissions';
import type { InventoryApi } from './api';

// 08d u1 test fixtures (no test runner imports): a §6.6 day view as the hub sends it (Part D §6.1 / §6.4 edges: paye
// 18.5 kg · 92 pcs, beef, packet TP-1, PAYE-COOKED in pieces), a fake hub for the six calls, a staff shell.

export const OFFSET = 5 * 3_600_000; // PKT
export const NOW = Date.UTC(2026, 11, 9, 17, 10); // 10:10 PM hub time
export const DAY_ID = '01JDAY0000000000000000000D';

export const ALLOW: Resolution = { grant: 'allowed', scope: 'branch' };
/** a store keeper: the three recording keys and Undo (S15, OQ-4 / OQ-11) */
export const KEEPER: Record<string, Resolution> = { 'receive-stock': ALLOW, 'record-waste': ALLOW, 'count-inventory': ALLOW, 'reverse-inventory-entry': ALLOW };

export function dayView(over: Partial<InventoryDayResponse> = {}): InventoryDayResponse {
  return {
    business_day_id: DAY_ID,
    business_date: '2026-12-09',
    day_state: 'open',
    sheet: null,
    closable_day: null,
    required_frozen: false,
    no_longer_tracked: [],
    a_items: [
      {
        stock_item_id: 'PAYE',
        name: 'Paye',
        code: null,
        kind: 'ingredient',
        stock_unit: 'g',
        units: [
          { unit_name: 'g', num: '1', den: '1' },
          { unit_name: 'kg', num: '1000', den: '1' },
        ],
        must_weigh_on_receipt: true,
        track_piece_count: true,
        todays_cost: { unit_cost_micro: '180000000', source: 'mwa', display_per: { unit: 'kg', minor: '180000' } },
        received: 18_500,
        received_pieces: 92,
        transfer_in: 0,
        user_waste_raw: 0,
        count: null,
        moves_after_count: false,
        last_delivery: null,
      },
      {
        stock_item_id: 'BEEF',
        name: 'Beef',
        code: null,
        kind: 'ingredient',
        stock_unit: 'g',
        units: [
          { unit_name: 'g', num: '1', den: '1' },
          { unit_name: 'kg', num: '1000', den: '1' },
        ],
        must_weigh_on_receipt: false,
        track_piece_count: false,
        todays_cost: null,
        received: 0,
        received_pieces: 0,
        transfer_in: 0,
        user_waste_raw: 500,
        count: { qty_stock_units: 1_200, is_estimated: true, counted_by_name: 'Bilal', counted_at: NOW - 60 * 60_000 },
        moves_after_count: true,
        last_delivery: null,
      },
      {
        stock_item_id: 'TP1',
        name: 'TP-1',
        code: 'TP-1',
        kind: 'packet',
        stock_unit: 'g',
        units: [{ unit_name: 'g', num: '1', den: '1' }],
        must_weigh_on_receipt: false,
        track_piece_count: false,
        todays_cost: { unit_cost_micro: '300000000', source: 'menu', display_per: { unit: 'kg', minor: '300000' } },
        received: 0,
        received_pieces: 0,
        transfer_in: 2_400,
        user_waste_raw: 0,
        count: null,
        moves_after_count: false,
        last_delivery: null,
      },
    ],
    cooked_items: [
      {
        stock_item_id: 'PAYE-COOKED',
        name: 'PAYE-COOKED',
        count_only: null,
        stock_unit: 'piece',
        user_waste: 0,
        count: { qty_stock_units: 14, is_estimated: false, counted_by_name: 'Bilal', counted_at: NOW - 30 * 60_000 },
        moves_after_count: false,
      },
    ],
    other_items: [],
    weekly_items: [],
    next_day_open: false,
    dropped: 0,
    my_entries: [
      { event_id: 'EV-GRN', type: 'GoodsReceived', summary: 'Paye 18500 g', reversible: true },
      { event_id: 'EV-CNT', type: 'CountRecorded', summary: 'PAYE-COOKED 14 piece', reversible: false },
    ],
    ...over,
  };
}

/** a manager: the store keeper's keys plus `close-daily-sheet` (G-15 (a): the day view lists every entry of the day) */
export const MANAGER: Record<string, Resolution> = { ...KEEPER, 'close-daily-sheet': ALLOW };

/**
 * G-15 (a): the §6.6 view a `close-daily-sheet` holder (Imran) gets: every entry of the day, another person's named by
 * the hub ("<name>: …"), each `reversible` per S19 + close-daily-sheet; a count never.
 */
export function managerDayView(): InventoryDayResponse {
  return dayView({
    my_entries: [
      { event_id: 'EV-GRN', type: 'GoodsReceived', summary: 'Bilal: Paye 18500 g', reversible: true },
      { event_id: 'EV-WST', type: 'WasteRecorded', summary: 'Bilal: Beef 500 g', reversible: true },
      { event_id: 'EV-CNT', type: 'CountRecorded', summary: 'Bilal: PAYE-COOKED 14 piece', reversible: false },
      { event_id: 'EV-TRF', type: 'StockTransferReceived', summary: 'TP-1 2400 g', reversible: true },
    ],
  });
}

/** 14 v0.3 P-1: the branch's suppliers */
export const SUPPLIERS = [
  { supplier_id: 'HAJI', name: 'Haji', cadence: 'weekly', late_after_days: 7, active: true },
  { supplier_id: 'KARIM', name: 'Al-Karim', cadence: null, late_after_days: null, active: true },
  { supplier_id: 'DAIRY', name: 'City Dairy', cadence: 'daily', late_after_days: 1, active: true },
];

export type Call = { m: keyof InventoryApi; arg: unknown; id?: string };
type Reply = HubResult<unknown>;
export const ok = <T,>(data: T): HubResult<T> => ({ ok: true, data });
export const refused = (status: number, code: string, details: Record<string, unknown> = {}): Reply => ({ ok: false, error: { kind: 'api', status, code, details } });

/** A fake hub: each method answers from its queue (the last answer repeats); every call is recorded in order. */
export function fakeHub({ receipt: one, ...replies }: Partial<Record<keyof InventoryApi, Reply[]>> & { /** the answers to a read of one receipt (E5-10 `event_id`) */ receipt?: Reply[] } = {}) {
  const calls: Call[] = [];
  const answer = (m: keyof InventoryApi, arg: unknown, fallback: Reply, id?: string): Promise<never> => {
    calls.push(id === undefined ? { m, arg } : { m, arg, id });
    const q = replies[m];
    const r = q === undefined || q.length === 0 ? fallback : q.length === 1 ? q[0]! : q.shift()!;
    return Promise.resolve(r as never);
  };
  const api: InventoryApi = {
    day: (id) => answer('day', id, ok(dayView())),
    receive: (p, id) => answer('receive', p, ok({ grn_id: 'G1', lines: [] }), id),
    transfer: (p, id) => answer('transfer', p, ok({ transfer_id: 'X1', lines: [] }), id),
    waste: (p, id) => answer('waste', p, ok({ waste_id: 'W1', qty_stock_units: 1, unit_cost: null }), id),
    count: (p, id) => answer('count', p, ok({ business_day_id: DAY_ID, counts: [] }), id),
    reverse: (p, id) => answer('reverse', p, ok({ reversed_event_id: 'EV-GRN', items: [] }), id),
    price: (p, id) => answer('price', p, ok({ event_id: 'EV-GRN', price_event_id: 'EV-P1', items: [] }), id),
    suppliers: () => answer('suppliers', null, ok({ suppliers: SUPPLIERS })),
    toPay: () => answer('toPay', null, ok({ today: '2026-12-09', limit_minor: 1_000_000, suppliers: [] })),
    pay: (p, id) => answer('pay', p, ok({ entry_id: 'SP1' }), id),
    receipts: (q) => {
      if (!('event_id' in q)) return answer('receipts', q, ok({ total: 0, receipts: [], next_cursor: null }));
      calls.push({ m: 'receipts', arg: q });
      const paye = receipt({ event_id: q.event_id, supplier: null, reversible: true, lines: [receiptLine({ stock_item_id: 'PAYE', name: 'Paye', qty_num: 19, qty_stock_units: 19_000, piece_count: 90 })] });
      return Promise.resolve((one === undefined ? ok({ total: 1, receipts: [paye], next_cursor: null }) : one.length > 1 ? one.shift()! : one[0]!) as never);
    },
  };
  return {
    api,
    calls,
    sent: (m: keyof InventoryApi) => calls.filter((c) => c.m === m).map((c) => c.arg),
    /** the command_id of each call to `m`, in order */
    ids: (m: keyof InventoryApi) => calls.filter((c) => c.m === m).map((c) => c.id),
  };
}

/**
 * The branch config snapshot the staff shell holds (`GET /queries/branch-config`, 01a A-3 `inventory` key): the item
 * kinds the Transfer in list reads (S8: packets only). Only the fields the screen reads.
 */
export const CONFIG_WITH_KINDS = {
  inventory: {
    items: [
      { stock_item_id: 'PAYE', kind: 'ingredient' },
      { stock_item_id: 'BEEF', kind: 'ingredient' },
      { stock_item_id: 'TP1', kind: 'packet' },
      { stock_item_id: 'PAYE-COOKED', kind: 'prepared' },
    ],
  },
};

/** a command whose reply was lost (the hub may or may not have stored it) */
export const lost: Reply = { ok: false, error: { kind: 'network' } };

/** 15 v0.3 S-1, 17 v0.4 C-25: the page's row of orders and its card of forms read for themselves: neither has any here */
export const NO_ORDERS = Promise.resolve(ok({ today: '2026-12-09', orders: [], left_out: 0, forms: [] })) as Promise<never>;
export const isOrders = (path: string): boolean => path.startsWith('/queries/purchase-orders') || path === '/queries/forms';

export function shellFor(perms: Record<string, Resolution> = KEEPER, staffId = 'S-BILAL', snapshot: unknown = CONFIG_WITH_KINDS): Shell {
  return {
    config: { snapshot: () => snapshot },
    device: { token: 'DEV', id: 'D-TAB', type: 'tablet' },
    meta: { tenantId: 'T', branchId: 'B1', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: OFFSET },
    permissions: createPermissions(perms),
    clock: { nowMs: () => NOW, utcOffsetMs: OFFSET },
    me: { staff_id: staffId, name: staffId === 'S-BILAL' ? 'Bilal' : 'Imran' },
    api: { query: () => NO_ORDERS },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
}

/** types into an input or picks a select option as a person does (React reads the native value setter) */
export function setValue(el: Element | null, value: string): void {
  if (el === null) throw new Error('no field');
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** 08 v1.4.8: `qty` stock units came for `rupees` */
export const lastTime = (rupees: number, qty: number, unit: 'kg' | 'l' | 'piece' = 'kg', date = '2026-12-01'): LastDeliveryWire => ({
  display_per: { unit, minor: String(Math.round((rupees * 100 * (unit === 'piece' ? 1 : 1_000)) / qty)) },
  business_date: date,
  price_total_minor: String(rupees * 100),
  qty_stock_units: qty,
});

type ReceiptLine = ReceiptWire['lines'][number];
export const receiptLine = (over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  line_no: 1, stock_item_id: 'BEEF', name: 'Beef', stock_unit: 'g', unit_name: 'kg', qty_num: 90, qty_den: 1, conv_num: 1_000, conv_den: 1, qty_stock_units: 90_000, piece_count: null, price_total_minor: null, last_delivery: null,
  ...over,
});
export const receipt = (over: Partial<ReceiptWire> = {}): ReceiptWire => ({
  event_id: 'R1', business_day_id: DAY_ID, business_date: '2026-12-09', supplier: 'Haji', received_by_name: 'Bilal', received_at: NOW, already_counted: false,
  price_event_id: null, priced_by_name: null, priced_at: null, bill_total_minor: null, rounded: false, amount_minor: null, reversible: false, bill: null, purchase: null, refused: [],
  lines: [receiptLine()],
  ...over,
});
