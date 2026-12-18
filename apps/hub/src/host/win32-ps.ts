/// <reference types="node" />
import type { Exec, NicKind, ServiceState } from './types.js';

// 10 A3a: the Windows host's system queries. Each runs as
//   execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', <constant>]), 10 s, JSON out.
// The command is always one of the constants below, never a string built from input: an input value (a drive
// letter, the lock path, a PID) travels in an environment variable the constant reads. Parsing reads property
// values only. These run only on Windows: they are checked on the pilot box (spike S2, live checks L1–L15); the
// gate tests the parsers and the command building.

export const PS_FILE = 'powershell.exe';
export const PS_ARGS = ['-NoProfile', '-NonInteractive', '-Command'] as const;
export const PS_TIMEOUT_MS = 10_000;

/** A26: the adapters, for the setup tiles */
export const NET_ADAPTERS = 'Get-NetAdapter | Select-Object Name, PhysicalMediaType, Virtual | ConvertTo-Json -Compress';

/** A22: the `POSBACKUP` volume by label */
export const BACKUP_VOLUME =
  "Get-Volume -FileSystemLabel POSBACKUP -ErrorAction SilentlyContinue | Select-Object @{n='DriveLetter';e={[string]$_.DriveLetter}} | ConvertTo-Json -Compress";

/** A6f step 6 (HA5-25): the drive letter comes from `POS_HUB_DRIVE` */
export const FLUSH_VOLUME = "$ErrorActionPreference = 'Stop'; Write-VolumeCache -DriveLetter $env:POS_HUB_DRIVE";

export const SERVICE_START = "$ErrorActionPreference = 'Stop'; Start-Service -Name PosHub";
export const SERVICE_STOP = "$ErrorActionPreference = 'Stop'; Stop-Service -Name PosHub";
export const SERVICE_STATE =
  "$s = Get-Service -Name PosHub -ErrorAction SilentlyContinue; if ($null -eq $s) { 'missing' | ConvertTo-Json } else { $s.Status.ToString() | ConvertTo-Json }";

/** A1 (HA5-19): elevated as Administrators (the elevated token's role), or the service account */
export const OPERATOR =
  '$id = [Security.Principal.WindowsIdentity]::GetCurrent(); [pscustomobject]@{ name = $id.Name; admin = ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } | ConvertTo-Json -Compress';

/**
 * A6i (Windows): the lock helper. Opens the lock file with `FileShare.None` (no other process can open it), prints
 * `locked` (or `busy` on a sharing / lock violation), holds the handle while the parent PID lives, then exits; the OS
 * closes the handle when the helper ends in any way. Spike S2 confirms the mechanism on the pilot box.
 */
export const LOCK_HELPER = [
  "$ErrorActionPreference = 'Stop'",
  "$ro = $env:POS_HUB_LOCK_ACCESS -eq 'Read'",
  'try {',
  '  if ($ro) { $f = [IO.File]::Open($env:POS_HUB_LOCK_PATH, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::None) }',
  '  else { $f = [IO.File]::Open($env:POS_HUB_LOCK_PATH, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) }',
  '} catch {',
  '  $e = $_.Exception; if ($null -ne $e.InnerException) { $e = $e.InnerException }',
  "  $w = $e.HResult -band 0xFFFF; if ($w -eq 32 -or $w -eq 33) { [Console]::Out.WriteLine('busy'); exit 1 }",
  "  [Console]::Out.WriteLine('error ' + $e.GetType().Name); exit 2",
  '}',
  "[Console]::Out.WriteLine('locked'); [Console]::Out.Flush()",
  'try { Wait-Process -Id ([int]$env:POS_HUB_LOCK_PARENT) -ErrorAction Stop } catch {}',
  '$f.Close()',
].join('\n');

/** runs one constant command; the trimmed stdout parsed as JSON (empty → null) */
export async function runPs(exec: Exec, command: string, env?: Record<string, string>): Promise<unknown> {
  const { stdout } = await exec(PS_FILE, [...PS_ARGS, command], {
    timeout: PS_TIMEOUT_MS,
    env: env === undefined ? undefined : { ...process.env, ...env },
  });
  const text = stdout.trim();
  return text.length === 0 ? null : (JSON.parse(text) as unknown);
}

function rows(value: unknown): Array<Record<string, unknown>> {
  const list = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  return list.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null);
}

/** A26: `Virtual` hidden; `802.3` cable; `Native 802.11` / `Wireless LAN` wifi; an unknown name `other` */
export function parseNetAdapters(value: unknown): (name: string) => NicKind {
  const kinds = new Map<string, NicKind>();
  for (const row of rows(value)) {
    if (typeof row.Name !== 'string') continue;
    const media = typeof row.PhysicalMediaType === 'string' ? row.PhysicalMediaType : '';
    const kind: NicKind =
      row.Virtual === true ? 'hidden' : media === '802.3' ? 'cable' : media === 'Native 802.11' || media === 'Wireless LAN' ? 'wifi' : 'other';
    kinds.set(row.Name, kind);
  }
  return (name) => kinds.get(name) ?? 'other';
}

/** A22: the first volume with a one-letter drive → `E:\` */
export function parseBackupVolume(value: unknown): string | null {
  for (const row of rows(value)) {
    if (typeof row.DriveLetter === 'string' && /^[A-Za-z]$/.test(row.DriveLetter)) return `${row.DriveLetter.toUpperCase()}:\\`;
  }
  return null;
}

export function parseServiceState(value: unknown): ServiceState {
  switch (value) {
    case 'Running':
      return 'running';
    case 'StartPending':
    case 'ContinuePending':
      return 'starting';
    case 'StopPending':
    case 'PausePending':
      return 'stopping';
    case 'missing':
      return 'missing';
    default:
      return 'stopped';
  }
}

const SERVICE_ACCOUNT = 'nt service\\poshub';

export function parseOperator(value: unknown): boolean {
  const [row] = rows(value);
  if (row === undefined) return false;
  if (row.admin === true) return true;
  return typeof row.name === 'string' && row.name.toLowerCase() === SERVICE_ACCOUNT;
}

/** `locked` → true, `busy` → false, anything else → an error */
export function parseLockLine(line: string): boolean {
  const text = line.trim();
  if (text === 'locked') return true;
  if (text === 'busy') return false;
  throw new Error(`lock helper: ${text.length > 0 ? text : 'no answer'}`);
}
