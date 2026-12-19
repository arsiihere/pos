import type { HostCheck } from '../host/types.js';

// 10 v0.20 §3.6: the pure parts of the nightly backup. Times are the hub clock (ms); names and calendar days are the
// hub's local time (§7.1).
//   A19   pair names `pos-<branch_id>-<YYYYMMDD>-<HHmm>.sqlite.enc` / `.config.enc`
//   A22a  catch-up per destination: > 20 h → next quiet.ok, at boot at once; > 48 h → at once; 6 h after a failure;
//         v0.21 BR-1: at boot also at once when the destination has no pair since the last closing (opening_hours)
//   A22b  backup_age_local / backup_age_usb (v0.22 BR-22): amber > 26 h, red > 48 h, red when never; age from the pair's own time
//   A20b  pruning per destination

export type Destination = 'local' | 'usb';
export const DESTINATIONS: readonly Destination[] = ['local', 'usb'];

export const HOUR_MS = 3_600_000;
export const OVERDUE_MS = 20 * HOUR_MS;
export const AT_ONCE_MS = 48 * HOUR_MS;
export const RETRY_MS = 6 * HOUR_MS;
export const AMBER_MS = 26 * HOUR_MS;
export const RED_MS = 48 * HOUR_MS;
const KEEP_DAYS = 7;
const KEEP_UNKNOWN_FILES = 30;

/** One destination as the hub stream says (A21): the newest good pair and the last failure. */
export interface DestinationFacts {
  /** the newest BackupCompleted's pair time (from its file name), null = never */
  pairAt: number | null;
  /** that pair's DB file name */
  file: string | null;
  /** its BackupCompleted's recorded_at */
  completedAt: number | null;
  /** the newest BackupFailed's recorded_at and reason */
  failedAt: number | null;
  failReason: string | null;
  /** v0.23 BR-35: the newest pair's BackupCompleted says `flush: 'failed'` */
  flushFailed?: boolean;
}

export const NO_FACTS: DestinationFacts = { pairAt: null, file: null, completedAt: null, failedAt: null, failReason: null, flushFailed: false };

/** v0.23 BR-35 (R2-2): the amber `backup_age_usb` line while the newest USB pair's flush failed */
export const USB_NOT_FLUSHED = 'USB stick not flushed: remove it only after Windows says it is safe';

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/** A19: the pair's stem at `at` (hub local time, to the minute). */
export function pairStem(branchId: string, at: number): string {
  const d = new Date(at);
  return `pos-${branchId}-${dayKey(at)}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

const PAIR_FILE = /^pos-(.+)-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\.(sqlite|config)\.enc$/;

/** A22b (HA18-7): a pair file's own time, or null when the name is not a pair file. */
export function pairTimeOf(file: string): number | null {
  const m = PAIR_FILE.exec(file);
  if (m === null) return null;
  const [y, mo, d, h, mi] = [m[2], m[3], m[4], m[5], m[6]].map(Number) as [number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const t = new Date(y, mo - 1, d, h, mi).getTime();
  return new Date(t).getDate() === d ? t : null;
}

const stemOf = (file: string): string => file.replace(/\.(sqlite|config)\.enc$/, '');

/** The reason of a BackupFailed newer than the destination's last good backup, else null. */
export function failedSince(d: DestinationFacts): string | null {
  if (d.failedAt === null || d.failReason === null) return null;
  return d.completedAt === null || d.failedAt > d.completedAt ? d.failReason : null;
}

/**
 * A22a: should the catch-up run this destination now. `lastClosing` (BR-1) = the newest closing by `opening_hours`
 * (null: none configured, or open 24 h): at boot a destination with no pair since then runs at once, even when its
 * newest pair is younger than 20 h (a day never closed after a mid-day catch-up).
 */
export function catchUpDue(now: number, d: DestinationFacts, o: { atBoot: boolean; quietOk: boolean; lastClosing?: number | null }): boolean {
  const age = d.pairAt === null ? Number.POSITIVE_INFINITY : now - d.pairAt;
  const sinceClosing = o.atBoot && o.lastClosing != null && (d.pairAt === null || d.pairAt < o.lastClosing);
  if (age <= OVERDUE_MS && !sinceClosing) return false;
  if (failedSince(d) !== null && now - d.failedAt! < RETRY_MS) return false;
  if (sinceClosing) return true;
  if (age > AT_ONCE_MS || o.atBoot) return true;
  return o.quietOk;
}

function localMinute(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A22b: host check `backup_age_<destination>` for one destination (v0.22 BR-22: one id each, so both rows show).
 *  v0.23 BR-35: a newest pair whose flush failed is at least amber, with USB_NOT_FLUSHED. */
export function backupAgeCheck(destination: Destination, now: number, d: DestinationFacts): HostCheck {
  const reason = failedSince(d);
  const notFlushed = d.flushFailed === true && d.pairAt !== null;
  const detail = `${destination}: ${d.pairAt === null ? 'never' : localMinute(d.pairAt)}${reason === null ? '' : `; failed: ${reason}`}${notFlushed ? `; ${USB_NOT_FLUSHED}` : ''}`;
  const age = d.pairAt === null ? Number.POSITIVE_INFINITY : now - d.pairAt;
  const level = age > RED_MS ? 'red' : age > AMBER_MS || notFlushed ? 'amber' : 'green';
  return { id: `backup_age_${destination}`, level, detail };
}

/**
 * A20b (HA17-4, HA18-4): the files to delete in one destination folder. `completed` = this destination's
 * BackupCompleted files, each with the closed business day it belongs to, or null (a day still open, or none) → it
 * counts per calendar day. Keeps the newest pair of each of the last 7 such days and every pair of today; a file with no
 * matching event is deleted only while more than 30 pair files are there, oldest first.
 */
export function prunePlan(input: { files: readonly string[]; completed: ReadonlyArray<{ file: string; business_day: string | null }>; now: number }): string[] {
  const stems = new Map<string, { at: number; files: string[] }>();
  for (const file of input.files) {
    const at = pairTimeOf(file);
    if (at === null) continue;
    const stem = stemOf(file);
    const entry = stems.get(stem) ?? { at, files: [] };
    entry.files.push(file);
    stems.set(stem, entry);
  }
  const known = new Map<string, string>(); // stem → day key
  for (const c of input.completed) {
    const stem = stemOf(c.file);
    const entry = stems.get(stem);
    if (entry === undefined) continue;
    known.set(stem, c.business_day ?? `cal:${dayKey(entry.at)}`);
  }
  const today = dayKey(input.now);
  const newestPerKey = new Map<string, { stem: string; at: number }>();
  for (const [stem, key] of known) {
    const at = stems.get(stem)!.at;
    const best = newestPerKey.get(key);
    if (best === undefined || at > best.at) newestPerKey.set(key, { stem, at });
  }
  const keptKeys = [...newestPerKey.values()].sort((a, b) => b.at - a.at).slice(0, KEEP_DAYS);
  const keep = new Set(keptKeys.map((k) => k.stem));
  const deleted: string[] = [];
  for (const stem of known.keys()) {
    const entry = stems.get(stem)!;
    if (keep.has(stem) || dayKey(entry.at) === today) continue;
    deleted.push(...entry.files);
    stems.delete(stem);
  }
  let count = [...stems.values()].reduce((n, e) => n + e.files.length, 0);
  const unknown = [...stems.entries()].filter(([stem]) => !known.has(stem)).sort((a, b) => a[1].at - b[1].at);
  for (const [, entry] of unknown) {
    if (count <= KEEP_UNKNOWN_FILES) break;
    deleted.push(...entry.files);
    count -= entry.files.length;
  }
  return deleted;
}
