// 10 T27 (A30, every check and level): the OS part of the host checks. Linux: what the spec names a source for
// (`cable_link` from the A26 adapter kinds, `backup_volume` from A22's lookup); the rest is left to the hub's amber
// "not checked on this host". Windows: the PowerShell / CIM commands are constants (A3a) and their parsers are tested
// here on fixtures; the commands themselves run only on the pilot box (spike S2).
import { describe, expect, it } from 'vitest';
import { createLinuxHost } from '../../src/host/linux';
import { cableLinkCheck } from '../../src/host/shared';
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
