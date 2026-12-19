// 10 T27 (A30, every check and level): the OS part of the host checks. Linux: what the spec names a source for
// (`cable_link` from the A26 adapter kinds, `backup_volume` from A22's lookup); the rest is left to the hub's amber
// "not checked on this host". Windows: the PowerShell / CIM commands are constants (A3a) and their parsers are tested
// here on fixtures; the commands themselves run only on the pilot box (spike S2).
import { describe, expect, it } from 'vitest';
import { createLinuxHost } from '../../src/host/linux';
import { cableLinkCheck, pendingRebootCheck } from '../../src/host/shared';
import { createWin32Host } from '../../src/host/win32';
import {
  ANTIVIRUS,
  BACKUP_VOLUME,
  DISK_ENCRYPTION,
  FIREWALL_RULE,
  NET_ADAPTERS,
  NETWORK_PROFILE,
  parseAntivirus,
  parseBackupVolume,
  parseDiskEncryption,
  parseFirewallRule,
  parseNetAdapters,
  parseNetshFirewall,
  parseNetworkProfile,
} from '../../src/host/win32-ps';
import type { HostCheckContext } from '../../src/host/types';

const ctx = (o: Partial<HostCheckContext> = {}): HostCheckContext => ({
  now: 1_761_000_000_000,
  local_hour: 14,
  http_port: 3000,
  advertised_host: '192.168.1.20',
  opening_hours: { opens: 12, closes: 3 },
  installed_at: null,
  ...o,
});

const v4 = (address: string) => ({ address, family: 'IPv4' as const, internal: false, netmask: '255.255.255.0', mac: '', cidr: null });

describe('[10 T27, A30, A26] cable_link', () => {
  const kind = (name: string) => (name.startsWith('en') ? 'cable' : name.startsWith('wl') ? 'wifi' : name === 'vEthernet' ? 'hidden' : 'other');
  it.each<[string, Record<string, ReturnType<typeof v4>[]>, string | null, 'green' | 'amber' | 'red']>([
    ['the hub address on a cable adapter', { enp1s0: [v4('192.168.1.20')], wlp2s0: [v4('10.0.0.7')] }, '192.168.1.20', 'green'],
    ['the hub address on Wi-Fi', { enp1s0: [v4('192.168.1.21')], wlp2s0: [v4('192.168.1.20')] }, '192.168.1.20', 'amber'],
    ['no hub address yet, a cable address', { enp1s0: [v4('192.168.1.20')] }, null, 'green'],
    ['no hub address yet, only Wi-Fi', { wlp2s0: [v4('10.0.0.7')] }, null, 'amber'],
    ['the hub address gone, a cable address left', { enp1s0: [v4('192.168.1.99')] }, '192.168.1.20', 'green'],
    ['only a virtual adapter or link-local', { vEthernet: [v4('172.20.0.1')], enp1s0: [v4('169.254.3.4')] }, '192.168.1.20', 'red'],
    ['no network at all', {}, null, 'red'],
  ])('%s → %s', (_name, ifaces, advertised, level) => {
    expect(cableLinkCheck(ifaces, kind, advertised).level).toBe(level);
  });
});

describe('[10 T27, A30] Linux host', () => {
  it('cable_link and backup_volume (A22: by label, the automount touched only when the label exists); nothing else', async () => {
    const ifaces = () => ({ enp1s0: [v4('192.168.1.20')] });
    const none = createLinuxHost({ ifaces, exists: () => false, exec: async () => ({ stdout: '', stderr: '' }) });
    expect(await none.hostChecks(ctx())).toEqual([
      { id: 'cable_link', level: 'green', detail: 'enp1s0 (cable)' },
      { id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not found' },
    ]);
    const stick = createLinuxHost({ ifaces, exists: () => true, exec: async () => ({ stdout: '', stderr: '' }) });
    expect((await stick.hostChecks(ctx())).find((r) => r.id === 'backup_volume')).toEqual({ id: 'backup_volume', level: 'green', detail: '/media/posbackup' });
  });
});

describe('[10 T27, A30, A3a] Windows host: commands (constants) and parsers (fixtures); run on the box in spike S2', () => {
  it('firewall_rule (A9b: `POS Hub`, the staff port only, Private + Public, local subnet)', () => {
    const rule = { Enabled: 'True', Action: 'Allow', Profile: 'Private, Public', Protocol: 'TCP', LocalPort: '3000', RemoteAddress: 'LocalSubnet' };
    expect(parseFirewallRule(rule, 3000)).toMatchObject({ id: 'firewall_rule', level: 'green' });
    expect(parseFirewallRule([rule], 3000).level).toBe('green');
    expect(parseFirewallRule(null, 3000)).toEqual({ id: 'firewall_rule', level: 'red', detail: 'firewall rule "POS Hub" missing' });
    expect(parseFirewallRule({ ...rule, Enabled: 'False' }, 3000).level).toBe('red');
    expect(parseFirewallRule({ ...rule, Action: 'Block' }, 3000).level).toBe('red');
    expect(parseFirewallRule({ ...rule, LocalPort: '3001' }, 3000).level).toBe('red');
    expect(parseFirewallRule({ ...rule, Profile: 'Private' }, 3000).level).toBe('red');
    expect(parseFirewallRule({ ...rule, RemoteAddress: 'Any' }, 3000).level).toBe('amber');
    expect(parseFirewallRule({ ...rule, LocalPort: '3000,8080' }, 3000).level).toBe('amber');
    expect(parseFirewallRule({ ...rule, Profile: 'Any' }, 3000).level).toBe('amber');
  });

  it('network_private: amber at most', () => {
    expect(parseNetworkProfile([{ InterfaceAlias: 'Ethernet', NetworkCategory: 'Private' }], 0)).toMatchObject({ id: 'network_private', level: 'green' });
    expect(parseNetworkProfile({ InterfaceAlias: 'Ethernet', NetworkCategory: 'DomainAuthenticated' }, 0).level).toBe('green');
    expect(parseNetworkProfile([{ InterfaceAlias: 'Ethernet', NetworkCategory: 'Public' }], 0)).toEqual({ id: 'network_private', level: 'amber', detail: 'Ethernet is a Public network: set it to Private' });
    expect(parseNetworkProfile(null, 0)).toEqual({ id: 'network_private', level: 'amber', detail: 'network type not read' });
  });

  it('third_party_av: Defender only → green; another product → amber naming it', () => {
    expect(parseAntivirus([{ displayName: 'Windows Defender', productState: 397568 }])).toMatchObject({ id: 'third_party_av', level: 'green' });
    expect(parseAntivirus(null).level).toBe('green');
    expect(parseAntivirus([{ displayName: 'Windows Defender' }, { displayName: 'Avast Antivirus' }])).toEqual({
      id: 'third_party_av',
      level: 'amber',
      detail: 'Avast Antivirus: add the hub folders (data*, backups) to its exclusions',
    });
  });

  it('disk_encryption (HA16-12): encrypted system drive → amber (the recovery-key step has no record); off → green; unread → amber', () => {
    expect(parseDiskEncryption({ ProtectionStatus: 1 })).toEqual({ id: 'disk_encryption', level: 'amber', detail: 'system drive encrypted: keep its recovery key with the key card (RB-5)' });
    expect(parseDiskEncryption({ ProtectionStatus: 0 })).toMatchObject({ level: 'green' });
    expect(parseDiskEncryption(null)).toMatchObject({ level: 'amber' });
    expect(parseDiskEncryption({ ProtectionStatus: 2 })).toMatchObject({ level: 'amber' });
  });

  it('v0.21 BR-3 (A30, spike S2): a refused query (Access denied to the service account) → amber "not read", never red', async () => {
    expect(DISK_ENCRYPTION).toMatch(/^try \{/);
    expect(DISK_ENCRYPTION).toMatch(/catch \{[^}]*Refused/);
    expect(parseDiskEncryption({ Refused: true })).toEqual({ id: 'disk_encryption', level: 'amber', detail: 'encryption state not read' });
    for (const value of [null, {}, [], 'x', { ProtectionStatus: 'Access denied' }, { ProtectionStatus: 7 }, { Refused: true }]) {
      expect(parseDiskEncryption(value).level, JSON.stringify(value)).not.toBe('red');
    }
    const host = createWin32Host({
      ifaces: () => ({}),
      exec: async (_file, args) => {
        if (args[3] === DISK_ENCRYPTION) throw Object.assign(new Error('Command failed: Access denied'), { stdout: '', code: 1 });
        return { stdout: '', stderr: '' };
      },
    });
    const rows = await host.hostChecks(ctx());
    expect(rows.find((r) => r.id === 'disk_encryption')).toEqual({ id: 'disk_encryption', level: 'amber', detail: 'encryption state not read' });
  });

  it('v0.21 BR-4 (A22, spike S2): no POSBACKUP volume → "not found", never "check failed" (the command exits 0 with [])', async () => {
    expect(BACKUP_VOLUME).toMatch(/\$v\.Count -eq 0\) \{ '\[\]' \}/);
    expect(BACKUP_VOLUME).toMatch(/\nexit 0$/);
    for (const value of [null, [], {}, { DriveLetter: '\u0000' }, [{ DriveLetter: null }]]) expect(parseBackupVolume(value), JSON.stringify(value)).toBeNull();
    const host = createWin32Host({
      ifaces: () => ({}),
      exec: async (_file, args) => ({ stdout: args[3] === BACKUP_VOLUME ? '[]\r\n' : '', stderr: '' }),
    });
    expect(await host.findBackupVolume()).toBeNull();
    const rows = await host.hostChecks(ctx());
    expect(rows.find((r) => r.id === 'backup_volume')).toEqual({ id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not found' });
  });

  it('pending_reboot: booted before the install → amber naming the next closed period; after → green; install time unknown → left out', () => {
    const installed = 1_761_000_000_000 - 3_600_000;
    expect(pendingRebootCheck(ctx({ installed_at: installed }), installed - 1)).toEqual({ id: 'pending_reboot', level: 'amber', detail: 'restart the PC once, in the next closed period (03:00–12:00)' });
    expect(pendingRebootCheck(ctx({ installed_at: installed, opening_hours: null }), installed - 1)?.detail).toBe('restart the PC once, after closing');
    expect(pendingRebootCheck(ctx({ installed_at: installed, opening_hours: { opens: 0, closes: 0 } }), installed - 1)?.detail).toBe('restart the PC once (open 24 h: choose the quietest hour)');
    expect(pendingRebootCheck(ctx({ installed_at: installed }), installed + 1)).toMatchObject({ level: 'green' });
    expect(pendingRebootCheck(ctx(), 0)).toBeNull();
  });

  it('every check command is a constant (no input in the text); hostChecks runs them through powershell.exe and keeps going when one fails', async () => {
    for (const command of [FIREWALL_RULE, NETWORK_PROFILE, ANTIVIRUS, DISK_ENCRYPTION]) {
      expect(command).not.toMatch(/3000|POS_HUB_PORT/);
    }
    const seen: string[] = [];
    const host = createWin32Host({
      ifaces: () => ({ Ethernet: [v4('192.168.1.20')] }),
      uptime: () => 1_800, // booted 30 min ago, installed 60 min ago → restarted since
      exec: async (file, args) => {
        expect(file).toBe('powershell.exe');
        const command = args[3]!;
        seen.push(command);
        if (command === FIREWALL_RULE) throw Object.assign(new Error('timeout'), { stdout: '' });
        if (command === NET_ADAPTERS) return { stdout: '[{"Name":"Ethernet","PhysicalMediaType":"802.3","Virtual":false}]', stderr: '' };
        if (command === NETWORK_PROFILE) return { stdout: '{"InterfaceAlias":"Ethernet","NetworkCategory":"Public"}', stderr: '' };
        if (command === BACKUP_VOLUME) return { stdout: '{"DriveLetter":"E"}', stderr: '' };
        if (command === ANTIVIRUS) return { stdout: '[{"displayName":"Windows Defender"}]', stderr: '' };
        if (command === DISK_ENCRYPTION) return { stdout: '{"ProtectionStatus":0}', stderr: '' };
        return { stdout: '', stderr: '' };
      },
    });
    const rows = await host.hostChecks(ctx({ installed_at: 1_761_000_000_000 - 3_600_000 }));
    expect(Object.fromEntries(rows.map((r) => [r.id, r.level]))).toEqual({
      firewall_rule: 'amber',
      network_private: 'amber',
      cable_link: 'green',
      backup_volume: 'green',
      pending_reboot: 'green',
      third_party_av: 'green',
      disk_encryption: 'green',
    });
    // live finding 2026-12-19: a failed query reads "not read", never "check failed: <command>"
    expect(rows.find((r) => r.id === 'firewall_rule')?.detail).toBe('firewall rule not read (query failed)');
    expect(seen).toEqual(expect.arrayContaining([FIREWALL_RULE, NETWORK_PROFILE, NET_ADAPTERS, BACKUP_VOLUME, ANTIVIRUS, DISK_ENCRYPTION]));
  });

  it('the firewall rule query reads the port from no input: the hub compares it (A3a)', () => {
    expect(FIREWALL_RULE).toContain("-DisplayName 'POS Hub'");
  });
});

// Live finding (owner's Windows 10 laptop, release 0.1.0, service as `NT SERVICE\PosHub`, 2026-12-19): the checks read
// either "check failed: Command failed: powershell.exe … <command>" (several PowerShells at once after boot, the 10 s
// limit) or empty answers (the virtual account reads the NetSecurity / NetConnection / NetAdapter cmdlets as nothing,
// while an Administrator sees the rule, the Private profile and the adapters). Fix: 30 s, one query at a time, "not
// read" for a failed query, and a second source inside each constant when the cmdlet answers nothing.
describe('[10 A30, A26, A22, A3a] Windows host on a Windows 10 service account: fallbacks, time-out, one at a time', () => {
  const NETSH_RULE = [
    '',
    'Rule Name:                            POS Hub',
    '----------------------------------------------------------------------',
    'Enabled:                              Yes',
    'Direction:                            In',
    'Profiles:                             Private,Public',
    'Grouping:                             ',
    'LocalIP:                              Any',
    'RemoteIP:                             LocalSubnet',
    'Protocol:                             TCP',
    'LocalPort:                            3000',
    'RemotePort:                           Any',
    'Edge traversal:                       No',
    'InterfaceTypes:                       Any',
    'Security:                             NotRequired',
    'Rule source:                          Local Setting',
    'Action:                               Allow',
    '',
    'Ok.',
    '',
  ].join('\r\n');

  it('netsh text: the rule fields (Enabled, Direction, Profiles, LocalPort, Protocol, RemoteIP, Action), names in any case', () => {
    expect(parseNetshFirewall(NETSH_RULE)).toEqual([
      { Enabled: 'True', Direction: 'Inbound', Action: 'Allow', Profile: 'Private,Public', Protocol: 'TCP', LocalPort: '3000', RemoteAddress: 'LocalSubnet' },
    ]);
    const odd = NETSH_RULE.replace('Enabled:', 'ENABLED:').replace('RemoteIP:', 'remoteip:').replace('Rule Name:', 'rule name:').replace('LocalPort:', 'Local Port:');
    expect(parseNetshFirewall(odd)).toEqual(parseNetshFirewall(NETSH_RULE));
    // two rules of that name (an older one disabled), and an outbound one: inbound only
    const two = `${NETSH_RULE.replace('Yes', 'No')}\r\n${NETSH_RULE.replace('Direction:                            In', 'Direction: Out')}\r\n${NETSH_RULE}`;
    expect(parseNetshFirewall(two)?.map((r) => r.Enabled)).toEqual(['False', 'True']);
    expect(parseNetshFirewall('\r\nNo rules match the specified criteria.\r\n')).toEqual([]);
    for (const text of ['', 'The requested operation requires elevation (Run as administrator).', 'An error occurred']) {
      expect(parseNetshFirewall(text), text).toBeNull();
    }
  });

  it('firewall_rule from netsh when the cmdlet answers nothing: the same A9b rules; unreadable → amber "not read", never red', () => {
    expect(FIREWALL_RULE).toContain('netsh');
    expect(FIREWALL_RULE).toContain('advfirewall firewall show rule');
    expect(FIREWALL_RULE).toMatch(/\nexit 0$/);
    expect(parseFirewallRule({ Netsh: NETSH_RULE }, 3000)).toEqual({ id: 'firewall_rule', level: 'green', detail: 'TCP 3000, Private + Public, local subnet' });
    expect(parseFirewallRule({ Netsh: NETSH_RULE.replace('LocalSubnet', 'Any') }, 3000).level).toBe('amber');
    expect(parseFirewallRule({ Netsh: NETSH_RULE.replace('Private,Public', 'Private') }, 3000).level).toBe('red');
    expect(parseFirewallRule({ Netsh: NETSH_RULE.replace('Action:                               Allow', 'Action: Block') }, 3000).level).toBe('red');
    expect(parseFirewallRule({ Netsh: NETSH_RULE }, 3001).level).toBe('red');
    expect(parseFirewallRule({ Netsh: 'No rules match the specified criteria.' }, 3000)).toEqual({ id: 'firewall_rule', level: 'red', detail: 'firewall rule "POS Hub" missing' });
    for (const value of [{ Netsh: '' }, { Netsh: 'Access is denied.' }, { Netsh: null }]) {
      expect(parseFirewallRule(value, 3000), JSON.stringify(value)).toEqual({ id: 'firewall_rule', level: 'amber', detail: 'firewall rule not read' });
    }
  });

  // registry rows as NETWORK_PROFILE prints them: LastConnected = DateLastConnected (SYSTEMTIME, local time) as text
  const local = (ms: number): string => {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  };
  const booted = new Date(2026, 11, 19, 9, 0, 0).getTime();

  it('network_private from the registry (NetworkList\\Profiles, Category 0 Public / 1 Private / 2 Domain): the networks joined since boot', () => {
    expect(NETWORK_PROFILE).toContain('NetworkList\\Profiles');
    expect(NETWORK_PROFILE).toContain('DateLastConnected');
    expect(NETWORK_PROFILE).toMatch(/\nexit 0$/);
    const rows = [
      { ProfileName: 'Arif Chatkhara', Category: 1, LastConnected: local(booted + 40_000) },
      { ProfileName: 'Cafe guest', Category: 0, LastConnected: local(booted - 86_400_000) },
    ];
    expect(parseNetworkProfile({ Registry: rows }, booted)).toEqual({ id: 'network_private', level: 'green', detail: 'Private' });
    expect(parseNetworkProfile({ Registry: rows[0] }, booted).level).toBe('green');
    expect(parseNetworkProfile({ Registry: [{ ...rows[0], Category: 2 }] }, booted).level).toBe('green');
    expect(parseNetworkProfile({ Registry: [rows[0], { ...rows[1], LastConnected: local(booted + 60_000) }] }, booted)).toEqual({
      id: 'network_private',
      level: 'amber',
      detail: 'Cafe guest is a Public network: set it to Private',
    });
    // nothing joined since boot, no rows, an unreadable key, rows without a date or category → amber "not read", never red
    for (const value of [{ Registry: [rows[1]] }, { Registry: [] }, { Registry: null }, { Registry: [{ ProfileName: 'x', Category: 1, LastConnected: '' }] }, { Registry: [{ ProfileName: 'x', LastConnected: local(booted + 1) }] }]) {
      expect(parseNetworkProfile(value, booted), JSON.stringify(value)).toEqual({ id: 'network_private', level: 'amber', detail: 'network type not read' });
    }
  });

  it('adapters from Win32_NetworkAdapter when Get-NetAdapter answers nothing: Wi-Fi is never a cable', () => {
    expect(NET_ADAPTERS).toContain('Win32_NetworkAdapter');
    expect(NET_ADAPTERS).toMatch(/\nexit 0$/);
    const kind = parseNetAdapters({
      Win32: [
        { NetConnectionID: 'Ethernet', Name: 'Realtek PCIe GbE Family Controller', AdapterTypeID: 0, PhysicalAdapter: true, NetEnabled: true },
        // Windows reports most Wi-Fi adapters as Ethernet 802.3 (AdapterTypeID 0): the names decide
        { NetConnectionID: 'Wi-Fi 2', Name: 'Intel(R) Wi-Fi 6 AX201 160MHz', AdapterTypeID: 0, PhysicalAdapter: true, NetEnabled: true },
        { NetConnectionID: 'WLAN', Name: 'Realtek RTL8822CE 802.11ac PCIe Adapter', AdapterTypeID: 0, PhysicalAdapter: true, NetEnabled: true },
        { NetConnectionID: 'Network 3', Name: 'Qualcomm Atheros QCA9377 Wireless Network Adapter', AdapterTypeID: 0, PhysicalAdapter: true, NetEnabled: true },
        { NetConnectionID: 'Wireless 9', Name: 'Some adapter', AdapterTypeID: 9, PhysicalAdapter: true, NetEnabled: true },
        { NetConnectionID: 'Bluetooth Network Connection', Name: 'Bluetooth Device (Personal Area Network)', AdapterTypeID: 0, PhysicalAdapter: true, NetEnabled: false },
        { NetConnectionID: 'Local Area Connection* 16', Name: 'Microsoft Wi-Fi Direct Virtual Adapter #3', AdapterTypeID: 0, PhysicalAdapter: false, NetEnabled: false },
        { NetConnectionID: 'vEthernet (WSL)', Name: 'Hyper-V Virtual Ethernet Adapter', AdapterTypeID: 0, PhysicalAdapter: false, NetEnabled: true },
        { NetConnectionID: 'USB LAN', Name: 'ASIX AX88179 USB 3.0 to Gigabit Ethernet Adapter', AdapterTypeID: 0, PhysicalAdapter: true, NetEnabled: true },
        { NetConnectionID: 'Odd', Name: 'Thing', AdapterTypeID: 3, PhysicalAdapter: true, NetEnabled: true },
      ],
    });
    expect(
      ['Ethernet', 'Wi-Fi 2', 'WLAN', 'Network 3', 'Wireless 9', 'Bluetooth Network Connection', 'Local Area Connection* 16', 'vEthernet (WSL)', 'USB LAN', 'Odd', 'missing'].map(kind),
    ).toEqual(['cable', 'wifi', 'wifi', 'wifi', 'wifi', 'other', 'hidden', 'hidden', 'cable', 'other', 'other']);
    expect(parseNetAdapters({ Win32: { NetConnectionID: 'Ethernet', Name: 'Intel(R) Ethernet Connection I219-V', AdapterTypeID: 0, PhysicalAdapter: true } })('Ethernet')).toBe('cable');
    expect(parseNetAdapters({ Win32: null })('Ethernet')).toBe('other');
  });

  it('POSBACKUP from Win32_Volume when Get-Volume answers nothing (still "[]" and exit 0 when neither finds it)', () => {
    expect(BACKUP_VOLUME).toContain("Win32_Volume -Filter \"Label='POSBACKUP'\"");
    expect(parseBackupVolume([{ DriveLetter: 'F' }])).toBe('F:\\');
  });

  it('the live laptop: empty cmdlets, netsh / registry / Win32 answer → firewall green, network Private, Wi-Fi 2 amber (not "no network address")', async () => {
    const at = booted + 2 * 3_600_000;
    const host = createWin32Host({
      ifaces: () => ({ 'Wi-Fi 2': [v4('192.168.18.186')], 'Loopback Pseudo-Interface 1': [{ ...v4('127.0.0.1'), internal: true }] }),
      uptime: () => (at - booted) / 1000,
      exec: async (_file, args) => {
        const command = args[3]!;
        if (command === FIREWALL_RULE) return { stdout: JSON.stringify({ Netsh: NETSH_RULE }), stderr: '' };
        if (command === NETWORK_PROFILE) return { stdout: JSON.stringify({ Registry: [{ ProfileName: 'Home', Category: 1, LastConnected: local(booted + 30_000) }] }), stderr: '' };
        if (command === NET_ADAPTERS) return { stdout: JSON.stringify({ Win32: [{ NetConnectionID: 'Wi-Fi 2', Name: 'Intel(R) Wi-Fi 6 AX201', AdapterTypeID: 0, PhysicalAdapter: true, NetEnabled: true }] }), stderr: '' };
        if (command === BACKUP_VOLUME) return { stdout: '[]', stderr: '' };
        return { stdout: '', stderr: '' };
      },
    });
    const rows = await host.hostChecks(ctx({ now: at, advertised_host: '192.168.18.186' }));
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.firewall_rule).toEqual({ id: 'firewall_rule', level: 'green', detail: 'TCP 3000, Private + Public, local subnet' });
    expect(by.network_private).toEqual({ id: 'network_private', level: 'green', detail: 'Private' });
    expect(by.cable_link).toEqual({ id: 'cable_link', level: 'amber', detail: 'Wi-Fi 2 (Wi-Fi): connect the hub by cable' });
    expect(by.backup_volume).toEqual({ id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not found' });
  });

  it('a timed-out or failed query → the row amber "<thing> not read (timed out)", never the command; 30 s each', async () => {
    const timeouts: number[] = [];
    const host = createWin32Host({
      ifaces: () => ({ 'Wi-Fi 2': [v4('192.168.18.186')] }),
      uptime: () => 60,
      exec: async (_file, args, opts) => {
        timeouts.push(opts.timeout);
        // node's execFile on its time-out: killed, SIGTERM, the message holds the whole command line
        throw Object.assign(new Error(`Command failed: powershell.exe -NoProfile -NonInteractive -Command ${args[3]}`), { killed: true, signal: 'SIGTERM', code: null, stdout: '' });
      },
    });
    const rows = await host.hostChecks(ctx({ advertised_host: '192.168.18.186' }));
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by.firewall_rule).toEqual({ id: 'firewall_rule', level: 'amber', detail: 'firewall rule not read (timed out)' });
    expect(by.network_private).toEqual({ id: 'network_private', level: 'amber', detail: 'network type not read (timed out)' });
    // the address comes from os.networkInterfaces(): only the adapter's type is unread
    expect(by.cable_link).toEqual({ id: 'cable_link', level: 'amber', detail: 'Wi-Fi 2: adapter type not read (timed out)' });
    expect(by.backup_volume).toEqual({ id: 'backup_volume', level: 'amber', detail: 'POSBACKUP USB drive not read (timed out)' });
    expect(by.third_party_av).toEqual({ id: 'third_party_av', level: 'amber', detail: 'antivirus not read (timed out)' });
    expect(by.disk_encryption).toEqual({ id: 'disk_encryption', level: 'amber', detail: 'encryption state not read' });
    for (const row of rows) {
      expect(row.detail, row.id).not.toMatch(/powershell|Command failed|check failed|Get-/i);
      expect(row.level, row.id).not.toBe('red');
    }
    expect(new Set(timeouts)).toEqual(new Set([30_000]));
  });

  it('no address on any adapter stays red "no network address" even when the adapter query fails', async () => {
    const host = createWin32Host({
      ifaces: () => ({}),
      exec: async () => {
        throw Object.assign(new Error('Command failed: powershell.exe'), { code: 1, stdout: '' });
      },
    });
    const rows = await host.hostChecks(ctx({ advertised_host: null }));
    expect(rows.find((r) => r.id === 'cable_link')).toEqual({ id: 'cable_link', level: 'red', detail: 'no network address' });
  });

  it('PowerShell queries run one after another: hostChecks, nicKind and findBackupVolume called at once never overlap', async () => {
    let running = 0;
    let most = 0;
    const host = createWin32Host({
      ifaces: () => ({ Ethernet: [v4('192.168.1.20')] }),
      exec: async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((r) => setTimeout(r, 5));
        running -= 1;
        return { stdout: '', stderr: '' };
      },
    });
    await Promise.all([host.hostChecks(ctx()), host.hostChecks(ctx()), host.nicKind(), host.findBackupVolume(), host.findBackupVolume()]);
    expect(most).toBe(1);
    // a failing query does not block the ones after it
    let n = 0;
    const flaky = createWin32Host({
      exec: async () => {
        n += 1;
        if (n === 1) throw new Error('boom');
        return { stdout: '[]', stderr: '' };
      },
    });
    await expect(flaky.findBackupVolume()).rejects.toThrow('boom');
    expect(await flaky.findBackupVolume()).toBeNull();
  });
});

describe('[10 A30, A25] cable_link: a hub address in os.networkInterfaces() is never "no network address"', () => {
  it('the hub address on an adapter the adapter query calls virtual → amber, not red', () => {
    const kind = (name: string) => (name === 'Wi-Fi 2' ? 'hidden' : 'other');
    expect(cableLinkCheck({ 'Wi-Fi 2': [v4('192.168.18.186')] }, kind, '192.168.18.186')).toEqual({
      id: 'cable_link',
      level: 'amber',
      detail: 'Wi-Fi 2 (not a cable): connect the hub by cable',
    });
    expect(cableLinkCheck({ 'Wi-Fi 2': [v4('192.168.18.186')] }, kind, null).level).toBe('red');
  });
});
