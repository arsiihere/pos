// ⚠️ 03b v1.0.35 KQ21-7 (QA21-7): the Pass and the kitchen screen get a kitchen notice as a device target, lock view only
// ("T7 · Not started"). The screen that operates the station names it from its own line with the card text: every joined
// table, the item with its count and the station. A phone (no lines registered) keeps the lock line.
import type { LineDetail } from '@pos/domain';
import type { AlertLock } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { partsOf, registerKitchenLines } from './kitchen-line';
import { alertText, lockText, titleText } from './labels';
import { tableOf } from './ui';

const detail = (o: Partial<LineDetail>): LineDetail =>
  ({
    order_item_id: 'L1',
    order_id: 'O7',
    station_id: 'S-handi',
    point_id: 'P1',
    identifier: { kind: 'table', label: 'T5 + T6' },
    order_type: 'dine_in',
    item_name: 'Halwa Puri',
    units: 1,
    line_kind: 'item',
    for_parent: null,
    deal_name: null,
    options: [],
    kitchen_note: null,
    order_note: null,
    return_of: null,
    cook_ms: 600_000,
    prep_ms: 0,
    from_stock: false,
    placed_by_name: null,
    ...o,
  }) as LineDetail;

const lock: AlertLock = { kind_label_key: 'alert.line_not_started.lock', table_code: 'T5', point_code: null, requester_name: null };
const row = (id: string) => ({ kind: 'line_not_started', family: 'action' as const, lock, target: { type: 'order_line' as const, order_id: 'O7', order_item_id: id } });

describe('[03b v1.0.35 KQ21-7] kitchen notices name the table(s), the item and the station', () => {
  let off: () => void = () => undefined;
  afterEach(() => {
    off();
    setLanguage('en');
  });

  it('a phone (nothing registered) keeps "T5 · Not started"; the Pass names "T5 + T6 · Halwa Puri · Handi · not started"', () => {
    expect(alertText(row('L1'))).toBe('T5 · Not started');
    const lines = [detail({}), detail({ order_item_id: 'L2', item_name: 'Paye', station_id: 'S-karahi' })];
    off = registerKitchenLines((order_id, id) => {
      const details = partsOf(lines, id).filter((d) => d.order_id === order_id);
      return details.length === 0 ? null : { details, station_name: details[0]!.station_id === 'S-handi' ? 'Handi' : 'Karahi', stage: 'added' };
    });
    expect(alertText(row('L1'))).toBe('T5 + T6 · Halwa Puri · Handi · not started');
    expect(lockText(row('L1'))).toBe('T5 + T6 · Halwa Puri · Handi · not started');
    // two notices of one table are two different cards
    expect(alertText(row('L2'))).toBe('T5 + T6 · Paye · Karahi · not started');
    // the card's chip names both tables, the title the rest
    expect(tableOf(row('L1'))).toBe('T5 + T6');
    expect(titleText(row('L1'))).toBe('Halwa Puri · Handi · not started');
    // a line this screen does not hold keeps the hub's lock line
    expect(alertText(row('X'))).toBe('T5 · Not started');
    setLanguage('ur');
    expect(alertText(row('L1'))).toContain('Halwa Puri · Handi');
  });

  it('a cart line sent as one-unit parts counts them; a token reads "Token 4"; cooking long too', () => {
    const naan = [detail({ order_item_id: 'N', identifier: { kind: 'token', token: 4, date: null }, order_type: 'takeaway', item_name: 'Garlic Naan' }), detail({ order_item_id: 'N-p2', part_of: 'N', identifier: { kind: 'token', token: 4, date: null }, item_name: 'Garlic Naan' }), detail({ order_item_id: 'N-p3', part_of: 'N', identifier: { kind: 'token', token: 4, date: null }, item_name: 'Garlic Naan' })];
    off = registerKitchenLines((_o, id) => ({ details: partsOf(naan, id), station_name: 'Tandoor', stage: 'cooking' }));
    expect(alertText({ ...row('N'), lock: { ...lock, table_code: '#4' } })).toBe('Token 4 · 3 × Garlic Naan · Tandoor · not started');
    const long = { ...row('N'), kind: 'line_cooking_long', lock: { ...lock, kind_label_key: 'alert.line_cooking_long.lock', table_code: '#4' } };
    expect(alertText(long)).toBe('Token 4 · 3 × Garlic Naan · Tandoor · cooking long');
  });
});
