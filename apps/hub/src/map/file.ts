import { join } from 'node:path';

/** 12r v0.10 MP-2: the branch's one city map, beside the database; not in the nightly backup. */
export function mapDir(dataDir: string): string {
  return join(dataDir, 'map');
}

export function mapPath(dataDir: string): string {
  return join(mapDir(dataDir), 'city.pmtiles');
}
