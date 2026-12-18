import { describe, expect, it } from 'vitest';
import { aBranchConfig } from '@pos/events/testing';
import { hasKitchenLine } from './kitchen-line';

// ⚠️ 05 v1.0.74 QA16-24 (MINOR): Token 9 (Kheer + Chai only) showed the toast "Not printed · Kitchen printer" — the
// Send follows the kitchen ticket only for a token with a kitchen line
describe('[05 v1.0.74 QA16-24] hasKitchenLine', () => {
  const base = aBranchConfig();
  const s = base.stations[0]!;
  const config = {
    ...base,
    stations: [s, { ...s, station_id: 'ST_COUNTER', name: 'Counter', is_counter: true }],
    items: [
      { ...base.items[0]!, item_id: 'KARAHI', station_id: s.station_id },
      { ...base.items[0]!, item_id: 'KHEER', station_id: 'ST_COUNTER' },
      { ...base.items[0]!, item_id: 'CHAI', station_id: 'ST_COUNTER' },
    ],
  } as typeof base;
  it('Kheer + Chai (counter only) → none; + Karahi → yes; an unknown item or no config → yes', () => {
    expect(hasKitchenLine(config, [{ item_id: 'KHEER' }, { item_id: 'CHAI' }])).toBe(false);
    expect(hasKitchenLine(config, [{ item_id: 'KHEER' }, { item_id: 'KARAHI' }])).toBe(true);
    expect(hasKitchenLine(config, [{ item_id: 'NEW' }])).toBe(true);
    expect(hasKitchenLine(null, [{ item_id: 'KHEER' }])).toBe(true);
  });
});
