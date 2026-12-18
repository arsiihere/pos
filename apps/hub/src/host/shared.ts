/// <reference types="node" />
import { execFile } from 'node:child_process';
import os from 'node:os';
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
  if (choice === undefined) return { id: 'cable_link', level: 'red', detail: 'no network address' };
  if (choice.kind === 'cable') return { id: 'cable_link', level: 'green', detail: `${choice.name} (cable)` };
  return { id: 'cable_link', level: 'amber', detail: `${choice.name} (${choice.kind === 'wifi' ? 'Wi-Fi' : 'not a cable'}): connect the hub by cable` };
}

/** A30 `backup_volume` (A22's lookup): the `POSBACKUP` volume found → green, else amber */
export function backupVolumeCheck(root: string | null): HostCheck {
  return root === null
    ? { id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not found' }
    : { id: 'backup_volume', level: 'green', detail: root };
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
