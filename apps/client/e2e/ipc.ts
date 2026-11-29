import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

// QA round 4 A-1 (owner 2026-11-29 QA-R4): the e2e drivers (t1-fixture, 03b-fixture) and the specs talk through JSON
// files. A file is written to a temp name and renamed into place (one atomic step on the same file system), and a
// reader that still meets a partial file (an older writer, another file system) retries instead of failing with
// "Unexpected end of JSON input".

let n = 0;
/** Writes `value` as JSON to `path` through `<path>.<pid>-<n>.tmp` and a rename. */
export function writeJsonAtomic(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}-${++n}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, path);
}

/** Reads `path` as JSON, or undefined when it is missing or not yet whole. */
export function tryReadJson<T>(path: string): T | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Waits for `path` to hold whole JSON, removes it and returns it; undefined after `tries` polls. */
export async function readJsonDone<T>(path: string, { tries, everyMs }: { tries: number; everyMs: number }): Promise<T | undefined> {
  for (let i = 0; i < tries; i++) {
    const value = tryReadJson<T>(path);
    if (value !== undefined) {
      rmSync(path, { force: true });
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
  return undefined;
}

let seq = 0;
/** One request to the global setup's T1 driver (t1-fixture `startT1Driver`), answered through its done-file. */
export async function askT1<T>(req: Record<string, unknown> & { kind: string }): Promise<T> {
  const base = (process.env['POS_E2E_HUB'] ?? '').replace(/\.json$/, '');
  const id = `${process.pid}-${++seq}`;
  writeJsonAtomic(`${base}.t1-req.json`, { ...req, id });
  const res = await readJsonDone<T & { error?: string }>(`${base}.t1-${id}.json`, { tries: 300, everyMs: 100 });
  if (res === undefined) throw new Error('the e2e hub did not answer the T1 request');
  if (res.error !== undefined) throw new Error(res.error);
  return res;
}

/**
 * QA round 4 A-2 (owner 2026-11-29 QA-R4): finishes the station's leftover Now lines (fired, waiting or cooking) on the
 * shared e2e hub, so a pull never meets a station another spec or the other viewport project filled.
 */
export const clearStation = async (station: string, keepNewest = 0): Promise<string[]> => (await askT1<{ cleared: string[] }>({ kind: 'clearStation', station, keepNewest })).cleared;
