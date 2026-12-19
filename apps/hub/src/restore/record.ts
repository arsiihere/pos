/// <reference types="node" />
import { readdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { writeFileAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';
import type { PerSeries } from './confirm-rules.js';

// 10 v0.22 BR-18 (R1-2, owner 2026-12-19): the PC restore record `<home>/restores.json`, outside every data folder.
// - Every Confirm (A24e) appends `{ restore_id, backup_at, floors, at }` with A9a's write (temp + fsync + rename).
// - Its floors (and those of every earlier `restores.json.bad-<time>`) are known values of the next Confirm on this PC:
//   per series floor ≥ every recorded floor + jump − 1 (confirm-rules.ts).
// - A file that cannot be read whole (cut, bad JSON, wrong shape) is damaged: the floors that parse still count and
//   the Confirm needs `confirm_large`. Only the Confirm that goes through renames it `.bad-<time>` (a refused Confirm
//   changes nothing) and starts a new file with its own entry.
// - v0.23 BR-34: `latest_at` = the newest Confirm `at` of every file (entries, or the `"at"` values that parse in a
//   damaged or `.bad-<time>` text): the next Confirm counts its minutes from no earlier time.

export const RESTORES_FILE = 'restores.json';

/** A6j's `.bad-<time>` stamp (launcher/runfiles.ts `fileTime`; the hub does not import the launcher) */
const fileTime = (ms: number): string => new Date(ms).toISOString().replace(/[-:.]/g, '');

const Floors = z.object({ sale: z.number().int().nonnegative(), credit: z.number().int().nonnegative() });
const Entry = z.object({ restore_id: z.string(), backup_at: z.number(), floors: Floors, at: z.number() }).passthrough();
const RecordSchema = z.array(Entry);
export type RestoreRecordEntry = z.infer<typeof Entry>;

export interface RecordRead {
  /** the entries of an undamaged `restores.json` ([] when absent or damaged) */
  entries: RestoreRecordEntry[];
  /** the highest recorded floor per series, of every file; null = none */
  floors: PerSeries | null;
  /** `restores.json` is present and cannot be read whole */
  damaged: boolean;
  /** BR-34: the newest `at` of every file; null = none */
  latest_at: number | null;
}

/** the `"at": <ms>` values in a damaged text (a key exactly `at`, never `backup_at`) */
function salvageAt(text: string): number[] {
  return [...text.matchAll(/"at"\s*:\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])).filter((n) => Number.isFinite(n));
}

/** the `"floors": { … }` objects that parse in a damaged text */
function salvage(text: string): PerSeries[] {
  const out: PerSeries[] = [];
  for (const m of text.matchAll(/"floors"\s*:\s*(\{[^{}]*\})/g)) {
    try {
      const f = Floors.safeParse(JSON.parse(m[1]!));
      if (f.success) out.push(f.data);
    } catch {
      // this one does not parse
    }
  }
  return out;
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

export function readRestoreRecord(home: string): RecordRead {
  const all: PerSeries[] = [];
  const ats: number[] = [];
  let entries: RestoreRecordEntry[] = [];
  let damaged = false;
  const text = readText(join(home, RESTORES_FILE));
  if (text !== null) {
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      value = undefined;
    }
    const parsed = RecordSchema.safeParse(value);
    if (parsed.success) {
      entries = parsed.data;
      all.push(...entries.map((e) => e.floors));
      ats.push(...entries.map((e) => e.at));
    } else {
      damaged = true;
      all.push(...salvage(text));
      ats.push(...salvageAt(text));
    }
  }
  let names: string[];
  try {
    names = readdirSync(home).filter((n) => n.startsWith(`${RESTORES_FILE}.bad-`));
  } catch {
    names = [];
  }
  for (const name of names) {
    const bad = readText(join(home, name)) ?? '';
    all.push(...salvage(bad));
    ats.push(...salvageAt(bad));
  }
  const floors =
    all.length === 0 ? null : { sale: Math.max(...all.map((f) => f.sale)), credit: Math.max(...all.map((f) => f.credit)) };
  return { entries, floors, damaged, latest_at: ats.length === 0 ? null : Math.max(...ats) };
}

/** A9a's write of the record with `entry` appended; a damaged file is renamed `.bad-<time>` first */
export function appendRestoreRecord(home: string, entry: RestoreRecordEntry, o: { host: Pick<Host, 'fsyncDir' | 'secureFile'>; now: () => number }): void {
  const path = join(home, RESTORES_FILE);
  const read = readRestoreRecord(home);
  if (read.damaged) renameSync(path, `${path}.bad-${fileTime(o.now())}`);
  writeFileAtomic(path, JSON.stringify([...read.entries, entry]), undefined, o.host);
}
