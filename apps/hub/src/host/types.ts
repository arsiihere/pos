/// <reference types="node" />
// 10 §3.1 A1: every OS-specific behaviour of the hub is a member of `Host`. Only `src/host/` (and `src/launcher/`)
// may read `process.platform`, `process.getuid` & co. (A2, lint). Tests build hubs with `FakeHost` (A3).

export type HostOs = 'linux' | 'win32';

/** A26: an adapter's kind for the setup tiles; `hidden` = a virtual adapter (Windows `Virtual`), never shown */
export type NicKind = 'cable' | 'wifi' | 'other' | 'hidden';

export type ServiceState = 'running' | 'stopped' | 'starting' | 'stopping' | 'missing';

/** A6h, row H-2: the CLI subcommands that check `isHubOperator` */
export type OperatorCommand = 'issue-admin-bootstrap' | 'restore';

/** A30: one host check row */
export interface HostCheck {
  id: string;
  level: 'green' | 'amber' | 'red';
  detail: string;
}

/** A30: what the OS checks need from the hub (plan task 13) */
export interface HostCheckContext {
  /** the OS clock now */
  now: number;
  /** the hub's local hour of `now` */
  local_hour: number;
  /** A9b: the staff port the firewall rule must open */
  http_port: number;
  advertised_host: string | null;
  /** A9c: `pending_reboot` names the next closed period */
  opening_hours: { opens: number; closes: number } | null;
  /** A6b: the running build's `COMMITTED.at`; null when unknown */
  installed_at: number | null;
}

/** A6i: an exclusive OS lock, freed by `release()` or by the OS when this process ends */
export interface HostLock {
  release(): void;
}

export interface Host {
  readonly os: HostOs;
  /** §3.3: the OS default folders (`POS_HUB_HOME` / `POS_HUB_CONFIG` override them where read) */
  readonly paths: { readonly home: string; readonly config: string };
  /** A9a: make a rename in `dir` durable (Linux: fsync of the folder; Windows: nothing, a folder cannot be opened) */
  fsyncDir(dir: string): void;
  /** A9a: owner-only file (Linux 0600; Windows: the ProgramData ACL of A8 is inherited) */
  secureFile(path: string): void;
  /** A5: a stop request (Linux SIGTERM, Windows Ctrl+C / Ctrl+Break, IPC `stop` or `disconnect`); the first runs `handler` */
  onStop(handler: () => void): void;
  /** A26: one adapter query, then a lookup by interface name (an unknown name is `other`) */
  nicKind(): Promise<(name: string) => NicKind>;
  /** A25, A25a: this PC's non-internal IPv4 addresses, read at call time */
  listOwnIPv4(): string[];
  /** A30: the OS part of the host checks; a check this host has no source for is left out (the hub shows it amber) */
  hostChecks(ctx: HostCheckContext): Promise<HostCheck[]>;
  /** A22: the `POSBACKUP` volume's root, or null */
  findBackupVolume(): Promise<string | null>;
  /** A3b (P-0): a Windows hub never forks a USB child */
  readonly usbPrinter: { readonly supported: boolean };
  /** A6f step 6: flush the volume holding `path` (Windows `Write-VolumeCache`; Linux `sync -f`) */
  flushVolume(path: string): Promise<void>;
  /** I-3: the hub's service (Windows `PosHub`, Linux `pos-hub`) */
  readonly service: { start(): Promise<void>; stop(): Promise<void>; state(): Promise<ServiceState> };
  /** A6i: take the exclusive lock on `path` without waiting; null = another process holds it */
  lock(path: string, opts?: { readOnly?: boolean }): Promise<HostLock | null>;
  /** A1, A6h: may this process run `command` */
  isHubOperator(command: OperatorCommand, ctx: { dataDir: string }): Promise<boolean>;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
}

/** `execFile` without a shell; rejects on a non-zero exit with `stdout` / `code` on the error, as node's does */
export type Exec = (file: string, args: readonly string[], opts: { timeout: number; env?: NodeJS.ProcessEnv }) => Promise<ExecResult>;

/** the part of `process` that carries stop requests (A5); tests pass an EventEmitter */
export interface StopSource {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}
