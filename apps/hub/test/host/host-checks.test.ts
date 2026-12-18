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
    expect(parseNetworkProfile([{ InterfaceAlias: 'Ethernet', NetworkCategory: 'Private' }])).toMatchObject({ id: 'network_private', level: 'green' });
    expect(parseNetworkProfile({ InterfaceAlias: 'Ethernet', NetworkCategory: 'DomainAuthenticated' }).level).toBe('green');
    expect(parseNetworkProfile([{ InterfaceAlias: 'Ethernet', NetworkCategory: 'Public' }])).toEqual({ id: 'network_private', level: 'amber', detail: 'Ethernet is a Public network: set it to Private' });
    expect(parseNetworkProfile(null).level).toBe('amber');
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
    expect(rows.find((r) => r.id === 'firewall_rule')?.detail).toBe('check failed: timeout');
    expect(seen).toEqual(expect.arrayContaining([FIREWALL_RULE, NETWORK_PROFILE, NET_ADAPTERS, BACKUP_VOLUME, ANTIVIRUS, DISK_ENCRYPTION]));
  });

  it('the firewall rule query reads the port from no input: the hub compares it (A3a)', () => {
    expect(FIREWALL_RULE).toContain("-DisplayName 'POS Hub'");
  });
});
