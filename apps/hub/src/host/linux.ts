/// <reference types="node" />
import { spawn } from 'node:child_process';
import { chmodSync, closeSync, existsSync, fsyncSync, openSync, statSync } from 'node:fs';
import { backupVolumeCheck, cableLinkCheck, installStop, nodeExec, nodeInterfaces, ownIPv4, type Interfaces } from './shared.js';
import type { Exec, Host, HostLock, NicKind, ServiceState, StopSource } from './types.js';

// 10 §3.1 A1: the Linux host (systemd unit `pos-hub`, §3.3 folders). Unchanged behaviour of the hub on Linux.

const UNIT = 'pos-hub';
const BACKUP_LABEL = '/dev/disk/by-label/POSBACKUP';
const BACKUP_MOUNT = '/media/posbackup';
const DEVICE_TIMEOUT_MS = 5_000;
const COMMAND_TIMEOUT_MS = 10_000;
const SYSTEMCTL_TIMEOUT_MS = 90_000;

export interface LinuxHostDeps {
  exec?: Exec;
  proc?: StopSource;
  ifaces?: () => Interfaces;
  uid?: () => number;
  exists?: (path: string) => boolean;
}

export function createLinuxHost(deps: LinuxHostDeps = {}): Host {
  const exec = deps.exec ?? nodeExec;
  const ifaces = deps.ifaces ?? nodeInterfaces;
  const uid = deps.uid ?? (() => process.getuid!());
  const exists = deps.exists ?? existsSync;
  const host: Host = {
    os: 'linux',
    paths: { home: '/var/lib/pos-hub', config: '/etc/pos-hub/config.json' },
    fsyncDir(dir) {
      const fd = openSync(dir, 'r');
      try {
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    },
    secureFile(path) {
      chmodSync(path, 0o600);
    },
    onStop(handler) {
      installStop(deps.proc ?? process, ['SIGTERM'], handler);
    },
    async nicKind() {
      return linuxNicKind;
    },
    listOwnIPv4() {
      return ownIPv4(ifaces());
    },
    async hostChecks(ctx) {
      // A30 on Linux: only the checks the spec names a Linux source for; the hub shows the rest amber
      return [cableLinkCheck(ifaces(), linuxNicKind, ctx.advertised_host), backupVolumeCheck(await host.findBackupVolume())];
    },
    async findBackupVolume() {
      // A22 (HA16-14): the automount is touched only when the labelled device exists; 5 s device timeout
      if (!exists(BACKUP_LABEL)) return null;
      try {
        await exec('stat', ['-f', BACKUP_MOUNT], { timeout: DEVICE_TIMEOUT_MS });
        return BACKUP_MOUNT;
      } catch {
        return null;
      }
    },
    usbPrinter: { supported: true },
    async flushVolume(path) {
      await exec('sync', ['-f', path], { timeout: COMMAND_TIMEOUT_MS });
    },
    service: {
      async start() {
        await exec('systemctl', ['start', UNIT], { timeout: SYSTEMCTL_TIMEOUT_MS });
      },
      async stop() {
        await exec('systemctl', ['stop', UNIT], { timeout: SYSTEMCTL_TIMEOUT_MS });
      },
      async state() {
        let out: string;
        try {
          out = (await exec('systemctl', ['is-active', UNIT], { timeout: COMMAND_TIMEOUT_MS })).stdout;
        } catch (error) {
          // is-active exits non-zero for every state but `active`; its answer is still on stdout
          out = String((error as { stdout?: unknown }).stdout ?? '');
        }
        return systemdState(out.trim());
      },
    },
    lock(path, opts) {
      return flockTry(path, opts?.readOnly === true);
    },
    async isHubOperator(command, ctx) {
      // A1 (HA5-19, HA6-5): issue-admin-bootstrap runs as the owner of data_dir; restore runs as root
      if (command === 'restore') return uid() === 0;
      return uid() === statSync(ctx.dataDir).uid;
    },
  };
  return host;
}

function linuxNicKind(name: string): NicKind {
  if (/^(en|eth)/.test(name)) return 'cable';
  if (/^wl/.test(name)) return 'wifi';
  return 'other';
}

function systemdState(out: string): ServiceState {
  if (out === 'active' || out === 'reloading') return 'running';
  if (out === 'activating') return 'starting';
  if (out === 'deactivating') return 'stopping';
  return 'stopped';
}

/**
 * A6i (Linux): `flock -xn 3` on a descriptor this process opened and passes as fd 3. The flock belongs to the open
 * file description, which this process keeps open after `flock` exits: the lock stays until `release()` closes it or
 * the process ends (exit, crash, SIGKILL, reboot). A try-lock may open the file read-only (HA18-2).
 */
function flockTry(path: string, readOnly: boolean): Promise<HostLock | null> {
  const fd = openSync(path, readOnly ? 'r' : 'a', 0o600);
  return new Promise((resolve, reject) => {
    const child = spawn('flock', ['-xn', '3'], { stdio: ['ignore', 'ignore', 'ignore', fd] });
    child.once('error', (error) => {
      closeSync(fd);
      reject(error);
    });
    child.once('exit', (code) => {
      if (code === 0) {
        let released = false;
        resolve({
          release() {
            if (released) return;
            released = true;
            closeSync(fd);
          },
        });
        return;
      }
      closeSync(fd);
      if (code === 1) resolve(null);
      else reject(new Error(`flock exited ${String(code)}`));
    });
  });
}
