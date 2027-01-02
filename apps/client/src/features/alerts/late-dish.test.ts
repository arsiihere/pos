// ⚠️ 03b v1.0.55 KR4-3, KR4-5: a late dish's notice names the dish, its minutes as they are now and its station; "Running
// late" says the same words on the banner, the inbox and the late card.
import type { AlertCard, AlertLock } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { lateCards, type LateAlertRow } from '../staff/orders/late/late-groups';
import { slipFacts } from './Banner';
import { lateNow, registerKitchenLines } from './kitchen-line';
import { alertText, detailsText, lateDishText, lockText, titleText } from './labels';
import type { AlertRow } from './store';

const MIN = 60_000;
const lock: AlertLock = { kind_label_key: 'alert.line_cooking_long.lock', table_code: '12', point_code: null, requester_name: null };
const noticeCard = (details: object): AlertCard => ({ ...lock, kind_label_key: 'alert.line_cooking_long.card', device_name: null, details: { identifier: 'T12', station_name: 'Karahi', lines: [{ name: 'Chicken Karahi', quantity: 1, state: 'cooking' }], ...details } });
const notice = (details: object) => ({ kind: 'line_cooking_long', family: 'action' as const, lock, card: noticeCard(details), raised_at: 0 });

afterEach(() => setLanguage('en'));

describe('[03b v1.0.55 KR4-3] the notice of a late dish', () => {
  it('says its minutes and the station; a dish with nothing to cook "not served yet"; an old card keeps "cooking long"', () => {
    const late = notice({ minutes_late: 10, late_since_ms: 0, late_why: 'cooking' });
    expect(alertText(late)).toBe('T12 · Chicken Karahi 10 min late · Karahi');
    expect(titleText(late)).toBe('Chicken Karahi 10 min late · Karahi');
    expect(alertText(notice({ minutes_late: 4, late_since_ms: 0, late_why: 'not_served' }))).toBe('T12 · Chicken Karahi not served yet · 4 min late · Karahi');
    expect(alertText(notice({}))).toBe('T12 · Chicken Karahi · Karahi · cooking long');
  });

  it('a lock view says the minutes, never the item; the station\'s own screen names the line; the minutes count on', () => {
    const row = { kind: 'line_cooking_long', family: 'action' as const, lock, raised_at: 10 * MIN, late: { since_ms: 0, why: 'not_served' as const }, target: { type: 'order_line' as const, order_id: 'O1', order_item_id: 'L1' } };
    expect(lockText(row)).toBe('T12 · Not served yet · 10 min late');
    expect(lockText({ ...row, late: { since_ms: 0, why: 'cooking' } })).toBe('T12 · 10 min late');
    const off = registerKitchenLines(() => ({ details: [{ order_item_id: 'L1', identifier: { kind: 'table', label: 'T12' }, item_name: 'Lassi', units: 2 }] as never, station_name: 'Bar', stage: 'cooking' }));
    try {
      expect(lockText(row)).toBe('T12 · 2 × Lassi not served yet · 10 min late · Bar');
      expect(lockText(lateNow(row, 12 * MIN))).toBe('T12 · 2 × Lassi not served yet · 12 min late · Bar');
    } finally {
      off();
    }
  });

  it('Urdu', () => {
    setLanguage('ur');
    expect(alertText(notice({ minutes_late: 10, late_since_ms: 0, late_why: 'cooking' }))).toContain('منٹ لیٹ');
    expect(alertText(notice({ minutes_late: 4, late_since_ms: 0, late_why: 'not_served' }))).toContain('ابھی نہیں دیا');
  });
});

describe('[03b v1.0.55 KR4-5] "Running late" names the dish', () => {
  const dish = { item: 'Karahi', station_name: 'Karahi', minutes_late: 8, late_since_ms: 100 * MIN };
  const slip = (details: object): AlertRow =>
    ({ alert_id: 'S1', kind: 'slip_warning', family: 'action', state: 'open', raised_at: 0, lock: { ...lock, kind_label_key: 'alert.slip_warning.lock' }, card: { ...lock, kind_label_key: 'alert.slip_warning.card', device_name: null, details: { lines: [{ name: 'Karahi', quantity: 1, state: 'cooking' }], ...details } } }) as unknown as AlertRow;

  it('"Karahi 8 min late · Karahi station", "+ 2 more" for the other late dishes; a card without a dish as before', () => {
    expect(lateDishText(dish)).toBe('Karahi 8 min late · Karahi station');
    expect(lateDishText({ ...dish, station_name: 'Main Station', late_more: 2 })).toBe('Karahi 8 min late · Main Station · + 2 more');
    expect(slipFacts(slip(dish), null)?.det).toBe('Karahi 8 min late · Karahi station');
    expect(detailsText(dish)).toBe('Karahi 8 min late · Karahi station');
    expect(slipFacts(slip({ minutes_late: 7 }), null)?.det).toBe('about 7 min late · 1× Karahi');
    setLanguage('ur');
    expect(lateDishText({ ...dish, late_more: 2 })).toMatch(/منٹ لیٹ.*اسٹیشن/);
  });

  it('the minutes are live: the banner and the late card count from the due time', () => {
    const now = 111 * MIN;
    expect(slipFacts(lateNow(slip(dish), now), null)?.det).toBe('Karahi 11 min late · Karahi station');
    const rows = [slip(dish), { ...slip({ ...dish, item: 'Naan', late_since_ms: 105 * MIN }), alert_id: 'S2' }] as unknown as LateAlertRow[];
    const [card] = lateCards({ orders: [{ order_id: 'O1', placed_at: 0 }], slips: [{ alert_id: 'S1', order_ids: ['O1'] }, { alert_id: 'S2', order_ids: ['O1'] }], rows, placedAt: () => 0, tableNames: [], done: new Set(), now_ms: now });
    expect(card?.dish).toMatchObject({ item: 'Karahi', minutes_late: 11 });
  });
});
