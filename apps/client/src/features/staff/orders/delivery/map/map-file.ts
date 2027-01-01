/** 12r v0.10 MP-1: the branch's city map, from the hub itself (00 v1.30 W-1). */
export const MAP_URL = '/staff/map/city.pmtiles';

/** MP-2: is a map installed? A hub that cannot be reached = null: ask again later. */
export async function mapInstalled(): Promise<boolean | null> {
  try {
    const res = await fetch(MAP_URL, { headers: { Range: 'bytes=0-6' } });
    if (res.status === 206) return (await res.text()) === 'PMTiles';
    return res.status === 404 ? false : null;
  } catch {
    return null;
  }
}
