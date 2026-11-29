/// <reference types="node" />
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { hubDbPath, ROOT } from './env';

// QA-only: the hub's SQLite file opened READ-ONLY (the kit never writes to it): better-sqlite3 is the hub's own
// dependency, so it is loaded from the hub package (pnpm does not hoist it to the repo root).
interface Stmt {
  get(...args: unknown[]): unknown;
  all(...args: unknown[]): unknown[];
}
export interface ReadDb {
  prepare(sql: string): Stmt;
  close(): void;
}
type Ctor = new (path: string, o: { readonly: boolean; fileMustExist: boolean }) => ReadDb;

const load = createRequire(join(ROOT, 'apps/hub/package.json'));
const Database = load('better-sqlite3') as Ctor;

export const hubSqlite = (): ReadDb => new Database(hubDbPath(), { readonly: true, fileMustExist: true });
