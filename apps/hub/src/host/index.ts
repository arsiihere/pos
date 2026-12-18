/// <reference types="node" />
import { createLinuxHost } from './linux.js';
import type { Host } from './types.js';
import { createWin32Host } from './win32.js';

// 10 A1, A2: the one place the hub asks which OS it runs on.

export type { Host, HostCheck, HostCheckContext, HostLock, HostOs, NicKind, OperatorCommand, ServiceState } from './types.js';

export function createHost(platform: string = process.platform): Host {
  return platform === 'win32' ? createWin32Host() : createLinuxHost();
}

let current: Host | undefined;

/** this process's host, created on first use */
export function thisHost(): Host {
  current ??= createHost();
  return current;
}
