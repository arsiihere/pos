/// <reference types="node" />
import { execFile } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import { join, resolve as resolvePath } from 'node:path';
import { hostChoices } from '../lib/net.js';
import { nextClosedPeriod } from '../lifecycle/opening-hours.js';
import type { Exec, HostCheck, HostCheckContext, NicKind, StopSource } from './types.js';

// 10 A1: the parts both hosts share (the stop wiring of A5, the address list of A25, execFile without a shell).

export const nodeExec: Exec = (file, args, opts) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { timeout: opts.timeout, env: opts.env, windowsHide: true }, (error, stdout, stderr) => {
      if (error !== null) reject(Object.assign(error, { stdout, stderr }));
      else resolve({ stdout, stderr });
    });
  });

/** A5: the first stop request runs `handler`; later ones are ignored */
export function installStop(proc: StopSource, signals: readonly string[], handler: () => void): void {
  let done = false;
  const stop = (): void => {
    if (done) return;
    done = true;
    handler();
  };
  for (const signal of signals) proc.on(signal, stop);
  proc.on('message', (message: unknown) => {
    if (typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'stop') stop();
  });
  proc.on('disconnect', stop);
}

export type Interfaces = ReturnType<typeof os.networkInterfaces>;

export const nodeInterfaces = (): Interfaces => os.networkInterfaces();

/** A25: non-internal IPv4 addresses */
export function ownIPv4(ifaces: Interfaces): string[] {
  const addresses: string[] = [];
  for (const entries of Object.values(ifaces)) {
    for (const entry of entries ?? []) {
      if (!entry.internal && entry.family === 'IPv4') addresses.push(entry.address);
    }
  }
  return addresses;
}

/**
 * A30 `cable_link` (A26 kinds; RB-5 "hub on cable"): the adapter carrying `advertised_host` (or, without it, the best
 * address, cable first) is a cable → green; Wi-Fi or another kind → amber; no usable address → red.
 */
export function cableLinkCheck(ifaces: Interfaces, kindOf: (name: string) => NicKind, advertised: string | null): HostCheck {
  const choices = hostChoices(ifaces, kindOf);
  const choice = choices.find((c) => c.address === advertised) ?? choices[0];
  if (choice === undefined) {
    // live finding 2026-12-19: the hub address in os.networkInterfaces() is never "no network address", even on an
    // adapter the adapter query calls virtual
    const owner = advertised === null ? undefined : Object.entries(ifaces).find(([, list]) => (list ?? []).some((e) => !e.internal && e.family === 'IPv4' && e.address === advertised));
    if (owner !== undefined) return { id: 'cable_link', level: 'amber', detail: `${owner[0]} (not a cable): connect the hub by cable` };
    return { id: 'cable_link', level: 'red', detail: 'no network address' };
  }
  if (choice.kind === 'cable') return { id: 'cable_link', level: 'green', detail: `${choice.name} (cable)` };
  return { id: 'cable_link', level: 'amber', detail: `${choice.name} (${choice.kind === 'wifi' ? 'Wi-Fi' : 'not a cable'}): connect the hub by cable` };
}

/** A30 `backup_volume` (A22's lookup): the `POSBACKUP` volume found → green, else amber */
export function backupVolumeCheck(root: string | null): HostCheck {
  return root === null
    ? { id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not found' }
    : { id: 'backup_volume', level: 'green', detail: root };
}

/** BR-32 (A24-P): count and total bytes of the `data` / `data-*` folders under `home` other than the live `dataDir` */
export function oldDataFolders(home: string, dataDir: string): { count: number; bytes: number } {
  const live = resolvePath(dataDir);
  let count = 0;
  let bytes = 0;
  let entries;
  try {
    entries = readdirSync(home, { withFileTypes: true });
  } catch {
    return { count, bytes };
  }
  for (const e of entries) {
    if (!e.isDirectory() || !(e.name === 'data' || e.name.startsWith('data-'))) continue;
    const dir = join(home, e.name);
    if (resolvePath(dir) === live) continue;
    count += 1;
    for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!f.isFile()) continue;
      try {
        bytes += statSync(join(f.parentPath, f.name)).size;
      } catch {
        // gone meanwhile
      }
    }
  }
  return { count, bytes };
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
function sizeText(bytes: number): string {
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < UNITS.length - 1) {
    n /= 1024;
    u += 1;
  }
  return u === 0 ? `${n} B` : `${n.toFixed(1)} ${UNITS[u]}`;
}

/** BR-32: the `backup_volume` row (level as the volume lookup gave it) with the old data folders' total size */
export function withOldDataSize(row: HostCheck, old: { count: number; bytes: number }): HostCheck {
  return { ...row, detail: `${row.detail}; old data folders: ${old.count === 0 ? 'none' : `${old.count}, ${sizeText(old.bytes)}`}` };
}

const hh = (h: number): string => `${String(h).padStart(2, '0')}:00`;

/**
 * A30 `pending_reboot` (§6.4 step 5: the shutdown timeout takes effect only after one restart): the PC booted before
 * the running build was installed → amber, naming the next closed period (A9c); null when the install time is unknown.
 */
export function pendingRebootCheck(ctx: HostCheckContext, bootedAt: number): HostCheck | null {
  if (ctx.installed_at === null) return null;
  if (bootedAt >= ctx.installed_at) return { id: 'pending_reboot', level: 'green', detail: 'restarted since the install' };
  if (ctx.opening_hours === null) return { id: 'pending_reboot', level: 'amber', detail: 'restart the PC once, after closing' };
  const closed = nextClosedPeriod(ctx.opening_hours, ctx.local_hour);
  if (closed === null) return { id: 'pending_reboot', level: 'amber', detail: 'restart the PC once (open 24 h: choose the quietest hour)' };
  return { id: 'pending_reboot', level: 'amber', detail: `restart the PC once, in the next closed period (${hh(closed.from)}–${hh(closed.to)})` };
}
