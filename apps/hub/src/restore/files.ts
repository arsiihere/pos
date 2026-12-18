/// <reference types="node" />
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { RestorePrior } from '@pos/events';
import { writeFileAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';

// 10 v0.20 §3.6a: the restore's own files.
// - A24-J the journal `run/restore-in-progress`, written with A9a.
// - A24-S S6 / A24c `<data_dir>/restored.json { restore_id, mode, hold, backup_max_seq, backup_at, prior }`.
// - A6j a run file that cannot be parsed (0 bytes, bad JSON, wrong shape) is renamed `<name>.bad-<time>`, logged
//   `error { msg: 'run_file_bad', name }` and read as absent (the journal: absent, always, HA17-5).

export type Prior = z.infer<typeof RestorePrior>;
export type SeriesPrior = Prior['sale'];

export const EMPTY_PRIOR: Prior = { sale: { max: null, floor: null }, credit: { max: null, floor: null }, unread: [] };

const maxOf = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));

/** A24-J (HA11-2): per series the higher value; `unread` keeps every named set */
export function mergePrior(a: Prior, b: Prior): Prior {
  return {
    sale: { max: maxOf(a.sale.max, b.sale.max), floor: maxOf(a.sale.floor, b.sale.floor) },
    credit: { max: maxOf(a.credit.max, b.credit.max), floor: maxOf(a.credit.floor, b.credit.floor) },
    unread: [...new Set([...a.unread, ...b.unread])].sort(),
  };
}

export const Phase = z.enum(['staging', 'switched', 'finishing', 'aborting', 'done']);
export type Phase = z.infer<typeof Phase>;

export const JournalSchema = z
  .object({
    id: z.string().min(1),
    mode: z.enum(['pair', 'pre_migrate']),
    inputs: z.array(z.tuple([z.string(), z.string()])),
    force: z.boolean(),
    damaged: z.boolean(),
    live_before: z.string().nullable(),
    staged_dir: z.string().min(1),
    phase: Phase,
    hold: z.boolean(),
    prior: RestorePrior.nullable(),
    backup_max_seq: z.number().int().nullable(),
    backup_at: z.number().int().nullable(),
  })
  .strict();
export type Journal = z.infer<typeof JournalSchema>;

export const RestoredJsonSchema = z
  .object({
    restore_id: z.string().min(1),
    mode: z.enum(['pair', 'pre_migrate']),
    hold: z.boolean(),
    backup_max_seq: z.number().int().positive(),
    backup_at: z.number().int(),
    prior: RestorePrior,
  })
  .strict();
export type RestoredJson = z.infer<typeof RestoredJsonSchema>;

export const UpgradeJsonSchema = z.object({ phase: z.string(), from: z.string().optional(), to: z.string().optional(), old: z.string().optional() }).passthrough();
export type UpgradeJson = z.infer<typeof UpgradeJsonSchema>;

export const ChildJsonSchema = z.object({ pid: z.number().int(), launcher_pid: z.number().int().optional(), version: z.string().optional(), started_at: z.number().optional() }).passthrough();
export const LauncherJsonSchema = z.object({ pid: z.number().int(), version: z.string().optional() }).passthrough();
export const BootJsonSchema = z.object({ pid: z.number().int(), step: z.number(), version: z.string().optional() }).passthrough();
export const ReadyJsonSchema = z.object({ pid: z.number().int(), version: z.string().optional() }).passthrough();
export const OperatorJsonSchema = z
  .object({ token: z.string(), pid: z.number().int(), kind: z.string(), command: z.string(), started_at: z.number() })
  .passthrough();

export type Log = (entry: Record<string, unknown>) => void;
type Io = Pick<Host, 'fsyncDir' | 'secureFile'>;

/** A6j: read a file of `run/`; absent → null; unparseable → renamed `<name>.bad-<time>`, logged, null */
export function readRunFile<T>(path: string, schema: z.ZodType<T>, o: { log: Log; now: () => number }): T | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
  } catch {
    // bad JSON: the same rule as a wrong shape
  }
  const name = basename(path);
  try {
    renameSync(path, `${path}.bad-${o.now()}`);
  } catch {
    rmSync(path, { force: true });
  }
  o.log({ level: 50, time: o.now(), msg: 'run_file_bad', name });
  return null;
}

export function writeJson(path: string, body: unknown, host: Io): void {
  writeFileAtomic(path, JSON.stringify(body), undefined, host);
}

export function removeFile(path: string, host: Io): void {
  if (!existsSync(path)) return;
  rmSync(path, { force: true });
  try {
    host.fsyncDir(join(path, '..'));
  } catch {
    // the folder fsync is best effort on a delete
  }
}

/** S6 / A24c: `null` = absent, `'bad'` = present but not parseable */
export function readRestoredJson(dir: string): RestoredJson | 'bad' | null {
  const path = join(dir, 'restored.json');
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = RestoredJsonSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : 'bad';
  } catch {
    return 'bad';
  }
}
