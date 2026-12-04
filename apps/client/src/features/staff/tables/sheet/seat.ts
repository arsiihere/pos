import type { MapTile, TableMapBody } from '../contracts';

// ⚠️ 02b v1.0.42 §8 DN-2 (02a v1.1.14 DN-G2; owner answer 2026-12-03 Q-2): the seat sheet's facts. A party bigger
// than the table's seats is a warning only (never a block at Send); its "Use F5 instead" is a free table on the same
// floor with enough seats — the smallest that fits, then by the floor's order.

export const GUEST_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export function floorOfTable(map: TableMapBody | null, table_id: string): { floor_id: string; name: string | null } | null {
  for (const f of map?.floors ?? []) for (const z of f.zones) if (z.tables.some((x) => x.table_id === table_id)) return { floor_id: f.floor_id, name: f.name };
  return null;
}

/** A free table of the same floor that seats `guests`, or null; never the table itself. */
export function biggerFreeTable(map: TableMapBody | null, table_id: string, guests: number): MapTile | null {
  const floor = map?.floors.find((f) => f.zones.some((z) => z.tables.some((x) => x.table_id === table_id)));
  if (floor === undefined) return null;
  const fits = floor.zones
    .flatMap((z) => z.tables)
    .filter((x) => x.table_id !== table_id && x.state === 'FREE' && !x.archived && x.seats !== null && x.seats >= guests);
  fits.sort((a, b) => (a.seats ?? 0) - (b.seats ?? 0));
  return fits[0] ?? null;
}

/** The warning on the seat sheet, or null when the party fits (or the table's seats are unknown). */
export function partyWarning(tile: Pick<MapTile, 'seats'>, guests: number | null): { guests: number; seats: number } | null {
  if (guests === null || tile.seats === null || guests <= tile.seats) return null;
  return { guests, seats: tile.seats };
}
