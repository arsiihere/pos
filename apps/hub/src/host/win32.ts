/// <reference types="node" />
import { spawn as nodeSpawn } from 'node:child_process';
import os from 'node:os';
import { win32 } from 'node:path';
import type { Readable } from 'node:stream';
import { backupVolumeCheck, cableLinkCheck, installStop, nodeExec, nodeInterfaces, ownIPv4, pendingRebootCheck, type Interfaces } from './shared.js';
import type { Exec, Host, HostCheck, HostLock, StopSource } from './types.js';
import {
  ANTIVIRUS,
  BACKUP_VOLUME,
  DISK_ENCRYPTION,
  FIREWALL_RULE,
  NETWORK_PROFILE,
  FLUSH_VOLUME,
  LOCK_HELPER,
  NET_ADAPTERS,
  OPERATOR,
  PS_ARGS,
  PS_FILE,
  PS_TIMEOUT_MS,
  SERVICE_START,
  SERVICE_STATE,
  SERVICE_STOP,
  SERVICE_STOP_TIMEOUT_MS,
  parseAntivirus,
  parseBackupVolume,
  parseDiskEncryption,
  parseFirewallRule,
  parseNetworkProfile,
  parseLockLine,
  parseNetAdapters,
  parseOperator,
  parseServiceState,
  runPs,
} from './win32-ps.js';

// 10 §3.1 A1: the Windows host (service `PosHub` under WinSW, §3.3 folders). System queries in win32-ps.ts (A3a).

const HOME = 'C:\\ProgramData\\PosHub';

/** the part of a child process the lock helper needs */
export interface LockChild {
  stdout: Readable | null;
  kill(): boolean;
  unref(): void;
  once(event: 'exit', listener: () => void): unknown;
  once(event: 'error', listener: (error: Error) => void): unknown;
}

export type LockSpawn = (file: string, args: readonly string[], opts: { env: NodeJS.ProcessEnv }) => LockChild;

export interface Win32HostDeps {
  exec?: Exec;
  proc?: StopSource;
  ifaces?: () => Interfaces;
  spawn?: LockSpawn;
  pid?: number;
  /** seconds since the PC booted (default os.uptime) */
  uptime?: () => number;
}

const realSpawn: LockSpawn = (file, args, opts) =>
  nodeSpawn(file, [...args], { env: opts.env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });

export function createWin32Host(deps: Win32HostDeps = {}): Host {
  const exec = deps.exec ?? nodeExec;
  const ifaces = deps.ifaces ?? nodeInterfaces;
  const spawn = deps.spawn ?? realSpawn;
  const pid = deps.pid ?? process.pid;
  const uptime = deps.uptime ?? os.uptime;
  const host: Host = {
    os: 'win32',
    paths: { home: HOME, config: win32.join(HOME, 'config.json') },
    fsyncDir() {
      // Windows cannot open a folder for fsync (EISDIR / EPERM); NTFS journals the rename. Nothing to do.
    },
    secureFile() {
      // A8: the file inherits the ProgramData\PosHub ACL (SYSTEM, Administrators, the service account).
    },
    onStop(handler) {
      installStop(deps.proc ?? process, ['SIGINT', 'SIGBREAK'], handler);
    },
    async nicKind() {
      return parseNetAdapters(await runPs(exec, NET_ADAPTERS));
    },
    listOwnIPv4() {
      return ownIPv4(ifaces());
    },
    async hostChecks(ctx) {
      // A30: one query after another (each 10 s at most); a failing query leaves only its own row amber
      const rows: HostCheck[] = [];
      const one = async (id: string, read: () => Promise<HostCheck | null>): Promise<void> => {
        try {
          const row = await read();
          if (row !== null) rows.push(row);
        } catch (error) {
          rows.push({ id, level: 'amber', detail: `check failed: ${(error as Error).message}` });
        }
      };
      await one('firewall_rule', async () => parseFirewallRule(await runPs(exec, FIREWALL_RULE), ctx.http_port));
      await one('network_private', async () => parseNetworkProfile(await runPs(exec, NETWORK_PROFILE)));
      await one('cable_link', async () => cableLinkCheck(ifaces(), await host.nicKind(), ctx.advertised_host));
      await one('backup_volume', async () => backupVolumeCheck(await host.findBackupVolume()));
      await one('pending_reboot', async () => pendingRebootCheck(ctx, ctx.now - uptime() * 1000));
      await one('third_party_av', async () => parseAntivirus(await runPs(exec, ANTIVIRUS)));
      // v0.21 BR-3: a query that fails all the same (refused, timeout) reads as "not read", never "check failed"
      await one('disk_encryption', async () => parseDiskEncryption(await runPs(exec, DISK_ENCRYPTION).catch(() => null)));
      return rows;
    },
    async findBackupVolume() {
      return parseBackupVolume(await runPs(exec, BACKUP_VOLUME));
    },
    usbPrinter: { supported: false },
    async flushVolume(path) {
      const drive = /^([A-Za-z]):/.exec(path)?.[1];
      if (drive === undefined) throw new Error('flushVolume: not a drive-letter path');
      await runPs(exec, FLUSH_VOLUME, { POS_HUB_DRIVE: drive.toUpperCase() });
    },
    service: {
      async start() {
        await runPs(exec, SERVICE_START);
      },
      async stop() {
        await runPs(exec, SERVICE_STOP, undefined, SERVICE_STOP_TIMEOUT_MS); // BR-25: not the 10 s query limit
      },
      async state() {
        return parseServiceState(await runPs(exec, SERVICE_STATE));
      },
    },
    lock(path, opts) {
      return helperLock(spawn, path, pid, opts?.readOnly === true);
    },
    async isHubOperator() {
      // A1: every operator command needs an elevated Administrator (or the service account)
      return parseOperator(await runPs(exec, OPERATOR));
    },
  };
  return host;
}

function helperLock(spawn: LockSpawn, path: string, pid: number, readOnly: boolean): Promise<HostLock | null> {
  const child = spawn(PS_FILE, [...PS_ARGS, LOCK_HELPER], {
    env: { ...process.env, POS_HUB_LOCK_PATH: path, POS_HUB_LOCK_PARENT: String(pid), POS_HUB_LOCK_ACCESS: readOnly ? 'Read' : 'ReadWrite' },
  });
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = '';
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const fail = (error: Error): void =>
      settle(() => {
        child.kill();
        reject(error);
      });
    const timer = setTimeout(() => fail(new Error('lock helper: no answer')), PS_TIMEOUT_MS);
    child.once('error', fail);
    child.once('exit', () => fail(new Error('lock helper exited without an answer')));
    child.stdout?.on('data', (chunk: Buffer | string) => {
      buffer += chunk.toString();
      const end = buffer.indexOf('\n');
      if (end < 0) return;
      let locked: boolean;
      try {
        locked = parseLockLine(buffer.slice(0, end));
      } catch (error) {
        fail(error as Error);
        return;
      }
      settle(() => {
        child.stdout?.destroy();
        if (!locked) {
          resolve(null);
          return;
        }
        // the helper lives on, holding the handle, until release() or this process ends
        child.unref();
        let released = false;
        resolve({
          release() {
            if (released) return;
            released = true;
            child.kill();
          },
        });
      });
    });
  });
}
