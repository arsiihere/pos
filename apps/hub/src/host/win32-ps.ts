/// <reference types="node" />
import type { Exec, HostCheck, NicKind, ServiceState } from './types.js';

// 10 A3a: the Windows host's system queries. Each runs as
//   execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', <constant>]), 10 s, JSON out.
// The command is always one of the constants below, never a string built from input: an input value (a drive
// letter, the lock path, a PID) travels in an environment variable the constant reads. Parsing reads property
// values only. These run only on Windows: they are checked on the pilot box (spike S2, live checks L1–L15); the
// gate tests the parsers and the command building.

export const PS_FILE = 'powershell.exe';
export const PS_ARGS = ['-NoProfile', '-NonInteractive', '-Command'] as const;
export const PS_TIMEOUT_MS = 10_000;
/** 10 v0.22 BR-25 (R1-8): `Stop-Service` waits for the hub's whole stop (A5a up to ~30 s); S2 allows it 60 s */
export const SERVICE_STOP_TIMEOUT_MS = 60_000;

/** A26: the adapters, for the setup tiles */
export const NET_ADAPTERS = 'Get-NetAdapter | Select-Object Name, PhysicalMediaType, Virtual | ConvertTo-Json -Compress';

/**
 * A22: the `POSBACKUP` volume by label. v0.21 BR-4 (spike S2): with no match `Get-Volume -FileSystemLabel` writes a
 * non-terminating error and `powershell -Command` exits 1 even when it is hidden, so the result is collected, `[]`
 * printed when empty and the exit is 0: no stick reads "not found", never "check failed".
 */
export const BACKUP_VOLUME = [
  "$v = @(Get-Volume -FileSystemLabel POSBACKUP -ErrorAction SilentlyContinue | Select-Object @{n='DriveLetter';e={[string]$_.DriveLetter}})",
  "if ($v.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject $v -Compress }",
  'exit 0',
].join('\n');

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

// ------------------------------------------------------------------------------------------- A30 host checks
// Unproven until spike S2 runs them as `NT SERVICE\PosHub` on the pilot box (some CIM classes may need elevation).

/** A30 `firewall_rule` (A9b): the inbound `POS Hub` rule(s) with their port and address filters */
export const FIREWALL_RULE = [
  "$r = @(Get-NetFirewallRule -DisplayName 'POS Hub' -ErrorAction SilentlyContinue | Where-Object { [string]$_.Direction -eq 'Inbound' })",
  '@($r | ForEach-Object {',
  '  $p = $_ | Get-NetFirewallPortFilter; $a = $_ | Get-NetFirewallAddressFilter',
  "  [pscustomobject]@{ Enabled = [string]$_.Enabled; Action = [string]$_.Action; Profile = [string]$_.Profile; Protocol = [string]$p.Protocol; LocalPort = (@($p.LocalPort) -join ','); RemoteAddress = (@($a.RemoteAddress) -join ',') }",
  '}) | ConvertTo-Json -Compress',
].join('\n');

/** A30 `network_private` (§6.4 step 4: the installer asks for Private) */
export const NETWORK_PROFILE =
  "Get-NetConnectionProfile -ErrorAction SilentlyContinue | Select-Object InterfaceAlias, @{n='NetworkCategory';e={[string]$_.NetworkCategory}} | ConvertTo-Json -Compress";

/** A30 `third_party_av`: Windows Security Center's registered antivirus products */
export const ANTIVIRUS =
  'Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction SilentlyContinue | Select-Object displayName, productState | ConvertTo-Json -Compress';

/**
 * A30 `disk_encryption` (HA16-12): BitLocker / device encryption of the system drive. v0.21 BR-3: the service account
 * may not read `Win32_EncryptableVolume` (spike S2: Access denied) → `{ Refused: true }`, exit 0 (amber "not read").
 */
export const DISK_ENCRYPTION = [
  "try { Get-CimInstance -Namespace root/cimv2/Security/MicrosoftVolumeEncryption -ClassName Win32_EncryptableVolume -Filter (\"DriveLetter='\" + $env:SystemDrive + \"'\") -ErrorAction Stop | Select-Object ProtectionStatus | ConvertTo-Json -Compress }",
  'catch { [pscustomobject]@{ Refused = $true } | ConvertTo-Json -Compress }',
  'exit 0',
].join('\n');

const listOf = (value: string): string[] =>
  value
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v.length > 0);

/**
 * A9b: green = an enabled Allow rule for TCP on exactly the staff port, Private and Public, from the local subnet;
 * red = missing, off, blocking, another port or a profile missing (tablets cannot reach the hub); amber = open, but
 * wider than A9b (other ports, any remote address, every profile).
 */
export function parseFirewallRule(value: unknown, port: number): HostCheck {
  const list = rows(value);
  if (list.length === 0) return { id: 'firewall_rule', level: 'red', detail: 'firewall rule "POS Hub" missing' };
  let best: HostCheck = { id: 'firewall_rule', level: 'red', detail: 'firewall rule "POS Hub" does not open the staff port' };
  for (const r of list) {
    const ports = listOf(String(r.LocalPort ?? ''));
    const profiles = listOf(String(r.Profile ?? ''));
    const remote = listOf(String(r.RemoteAddress ?? ''));
    const open =
      String(r.Enabled) === 'True' &&
      String(r.Action) === 'Allow' &&
      String(r.Protocol).toUpperCase() === 'TCP' &&
      ports.includes(String(port)) &&
      (profiles.includes('any') || (profiles.includes('private') && profiles.includes('public')));
    if (!open) continue;
    const exact = ports.length === 1 && !profiles.includes('any') && !profiles.includes('domain') && remote.length === 1 && remote[0] === 'localsubnet';
    if (exact) return { id: 'firewall_rule', level: 'green', detail: `TCP ${port}, Private + Public, local subnet` };
    best = { id: 'firewall_rule', level: 'amber', detail: `TCP ${port} open, but wider than needed: run the installer again` };
  }
  return best;
}

/** A30: amber at most — a Public network profile, or none read */
export function parseNetworkProfile(value: unknown): HostCheck {
  const list = rows(value);
  if (list.length === 0) return { id: 'network_private', level: 'amber', detail: 'no network profile read' };
  const pub = list.filter((r) => String(r.NetworkCategory) === 'Public').map((r) => String(r.InterfaceAlias ?? '?'));
  if (pub.length > 0) return { id: 'network_private', level: 'amber', detail: `${pub.join(', ')} ${pub.length === 1 ? 'is a' : 'are'} Public network${pub.length === 1 ? '' : 's'}: set it to Private` };
  return { id: 'network_private', level: 'green', detail: 'Private' };
}

const DEFENDER = /^(windows|microsoft) defender/i;

/** A30: any registered antivirus but Defender → amber (§6.4 step 4's exclusions are Defender's) */
export function parseAntivirus(value: unknown): HostCheck {
  const others = rows(value)
    .map((r) => (typeof r.displayName === 'string' ? r.displayName : ''))
    .filter((name) => name.length > 0 && !DEFENDER.test(name));
  if (others.length === 0) return { id: 'third_party_av', level: 'green', detail: 'Microsoft Defender only' };
  return { id: 'third_party_av', level: 'amber', detail: `${others.join(', ')}: add the hub folders (data*, backups) to its exclusions` };
}

/**
 * A30 (HA16-12): amber when the system drive is encrypted and RB-5's recovery-key step is not recorded. Nothing records
 * that step on the hub (v0.21 BR-3: RB-5's L-table does), so an encrypted drive is always amber. `ProtectionStatus` 0
 * off, 1 on, 2 unknown; a refused query (BR-3) or anything else → amber "not read". Never red.
 */
export function parseDiskEncryption(value: unknown): HostCheck {
  const [row] = rows(value);
  const status = row?.ProtectionStatus;
  if (status === 0) return { id: 'disk_encryption', level: 'green', detail: 'system drive not encrypted' };
  if (status === 1) return { id: 'disk_encryption', level: 'amber', detail: 'system drive encrypted: keep its recovery key with the key card (RB-5)' };
  return { id: 'disk_encryption', level: 'amber', detail: 'encryption state not read' };
}

/** runs one constant command; the trimmed stdout parsed as JSON (empty → null); 10 s unless `timeoutMs` */
export async function runPs(exec: Exec, command: string, env?: Record<string, string>, timeoutMs: number = PS_TIMEOUT_MS): Promise<unknown> {
  const { stdout } = await exec(PS_FILE, [...PS_ARGS, command], {
    timeout: timeoutMs,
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

/** A22: the first volume with a one-letter drive → `E:\`; `[]` / none (BR-4) or no letter → null ("not found") */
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
