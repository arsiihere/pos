import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../src/db/connection';

export function freshDb(): { db: ReturnType<typeof openDb>; path: string; dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'pos-hub-'));
  const path = join(dir, 'hub.sqlite');
  const db = openDb(path, { create: true });
  return {
    db,
    path,
    dir,
    cleanup(): void {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * 10 A3g: a test that makes a new DB file says so (`openDb` refuses a missing or 0-byte file by default); opening an
 * existing one through this is the same as `openDb`.
 */
export function createDb(path: string): ReturnType<typeof openDb> {
  return openDb(path, { create: true });
}
