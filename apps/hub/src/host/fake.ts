/// <reference types="node" />
import type { Host, HostCheck, HostLock, HostOs, NicKind, OperatorCommand, ServiceState } from './types.js';

// 10 A3: the Host tests build hubs with. Everything is what the test sets; side effects are recorded in `calls`.
// `os: 'win32'` behaves as the Windows host does where that matters to hub code: no USB child, no folder fsync,
// Windows paths.

export interface FakeHostOptions {
  os?: HostOs;
  ipv4?: string[];
  nics?: Record<string, NicKind>;
  operator?: boolean | ((command: OperatorCommand) => boolean);
  backupVolume?: string | null;
  checks?: HostCheck[];
  service?: ServiceState;
}

/** held locks by path, shared by every FakeHost in this process (two FakeHosts stand for two processes) */
const heldLocks = new Set<string>();

export class FakeHost implements Host {
  readonly os: HostOs;
  readonly paths: { readonly home: string; readonly config: string };
  readonly usbPrinter: { readonly supported: boolean };
  readonly calls: string[] = [];
  ipv4: string[];
  nics: Record<string, NicKind>;
  operator: boolean | ((command: OperatorCommand) => boolean);
  backupVolume: string | null;
  checks: HostCheck[];
  serviceState: ServiceState;
  private readonly stopHandlers: Array<() => void> = [];
  private stopped = false;

  constructor(o: FakeHostOptions = {}) {
    this.os = o.os ?? 'linux';
    this.paths =
      this.os === 'win32'
        ? { home: 'C:\\ProgramData\\PosHub', config: 'C:\\ProgramData\\PosHub\\config.json' }
        : { home: '/var/lib/pos-hub', config: '/etc/pos-hub/config.json' };
    this.usbPrinter = { supported: this.os !== 'win32' };
    this.ipv4 = o.ipv4 ?? ['192.168.10.2'];
    this.nics = o.nics ?? {};
    this.operator = o.operator ?? true;
    this.backupVolume = o.backupVolume ?? null;
    this.checks = o.checks ?? [];
    this.serviceState = o.service ?? 'stopped';
  }

  fsyncDir(dir: string): void {
    if (this.os === 'win32') return;
    this.calls.push(`fsyncDir ${dir}`);
  }

  secureFile(path: string): void {
    if (this.os === 'win32') return;
    this.calls.push(`secureFile ${path}`);
  }

  onStop(handler: () => void): void {
    this.stopHandlers.push(handler);
  }

  /** a stop request (A5): the first runs every handler, later ones are ignored */
  requestStop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const handler of this.stopHandlers) handler();
  }

  async nicKind(): Promise<(name: string) => NicKind> {
    const nics = { ...this.nics };
    return (name) => nics[name] ?? 'other';
  }

  listOwnIPv4(): string[] {
    return [...this.ipv4];
  }

  async hostChecks(): Promise<HostCheck[]> {
    return [...this.checks];
  }

  async findBackupVolume(): Promise<string | null> {
    return this.backupVolume;
  }

  async flushVolume(path: string): Promise<void> {
    this.calls.push(`flushVolume ${path}`);
  }

  readonly service = {
    start: async (): Promise<void> => {
      this.calls.push('service.start');
      this.serviceState = 'running';
    },
    stop: async (): Promise<void> => {
      this.calls.push('service.stop');
      this.serviceState = 'stopped';
    },
    state: async (): Promise<ServiceState> => this.serviceState,
  };

  async lock(path: string): Promise<HostLock | null> {
    if (heldLocks.has(path)) return null;
    heldLocks.add(path);
    let released = false;
    return {
      release() {
        if (released) return;
        released = true;
        heldLocks.delete(path);
      },
    };
  }

  async isHubOperator(command: OperatorCommand): Promise<boolean> {
    return typeof this.operator === 'function' ? this.operator(command) : this.operator;
  }
}
