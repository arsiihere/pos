import { describe, expect, it } from 'vitest';
import type { MapTile, TableMapBody } from '../contracts';
import { biggerFreeTable, partyWarning } from './seat';

const tile = (table_id: string, seats: number | null, state: MapTile['state'] = 'FREE'): MapTile => ({ table_id, name: table_id, seats, state, archived: false }) as unknown as MapTile;
const map = (floors: Array<{ floor_id: string; tables: MapTile[] }>): TableMapBody =>
  ({ floors: floors.map((f) => ({ floor_id: f.floor_id, name: f.floor_id, archived: false, zones: [{ zone_id: null, name: null, tables: f.tables }] })) }) as unknown as TableMapBody;

describe('[02b DN-2 seat sheet] party bigger than the seats → a warning only, with a same-floor free table that fits', () => {
  const m = map([
    { floor_id: 'G', tables: [tile('G3', 4), tile('G5', 8), tile('G6', 6), tile('G7', 10, 'SEATED')] },
    { floor_id: 'F', tables: [tile('F5', 6)] },
  ]);
  it('6 guests at a 4-seat G3 → warn; the smallest free same-floor table that fits (G6, not F5, not the seated G7)', () => {
    expect(partyWarning(tile('G3', 4), 6)).toEqual({ guests: 6, seats: 4 });
    expect(biggerFreeTable(m, 'G3', 6)?.table_id).toBe('G6');
  });
  it('no warning when it fits, nothing picked, or the seats are unknown; none fits → null', () => {
    expect(partyWarning(tile('G3', 4), 4)).toBeNull();
    expect(partyWarning(tile('G3', 4), null)).toBeNull();
    expect(partyWarning(tile('G3', null), 9)).toBeNull();
    expect(biggerFreeTable(m, 'G3', 12)).toBeNull();
  });
});
