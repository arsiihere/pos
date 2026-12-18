/// <reference types="node" />
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { applySettings, configMode, seedConfig, type ConfigCtx } from '../../src/launcher/config';

// 10 §3.3 A9 (seed config), A9a (the one config writer: temp + fsync + rename + fsyncDir + owner-only), A9c (Change
// settings: maintenance_hour and opening_hours only), the launcher's `config` mode.

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function ctx(): ConfigCtx & { host: FakeHost; out: string[] } {
  const home = mkdtempSync(join(tmpdir(), 'pos-launcher-cfg-'));
  dirs.push(home);
  const out: string[] = [];
  return { home, configPath: join(home, 'config.json'), host: new FakeHost(), now: () => 0, log: () => undefined, write: (t) => out.push(t), out };
}
const read = (c: ConfigCtx): Record<string, unknown> => JSON.parse(readFileSync(c.configPath, 'utf8'));

describe('[10 A9] seed config', () => {
  it('missing → the seed with its defaults, the manifest min_client_version and the installer page values; through A9a', () => {
    const c = ctx();
    expect(seedConfig(c, { maintenance_hour: 5, opening_hours: { opens: 12, closes: 3 } }, '1.2.0')).toBe('seeded');
    expect(read(c)).toEqual({
      cloud_base_url: 'https://pos.linecard.co',
      http_port: 3000,
      data_dir: join(c.home, 'data'),
      backup_dir: join(c.home, 'backups'),
      maintenance_hour: 5,
      opening_hours: { opens: 12, closes: 3 },
      cors_origins: ['http://localhost'],
      min_client_version: '1.2.0',
    });
    expect(existsSync(`${c.configPath}.tmp`)).toBe(false);
    // the seeded folders exist, so the hub's setup phase can create its DB
    expect(existsSync(join(c.home, 'data'))).toBe(true);
    expect(existsSync(join(c.home, 'backups'))).toBe(true);
    expect(c.host.calls).toEqual([`secureFile ${c.configPath}.tmp`, `fsyncDir ${c.home}`]);
  });

  it('an existing config is never rewritten', () => {
    const c = ctx();
    writeFileSync(c.configPath, JSON.stringify({ http_port: 1, provisioned: { branch_id: 'b' } }));
    expect(seedConfig(c, { maintenance_hour: 5 }, '1.0.0')).toBe('kept');
    expect(read(c)).toEqual({ http_port: 1, provisioned: { branch_id: 'b' } });
  });

  it('unparseable without a provisioned block → moved to config.json.bad, then seeded; 0 bytes too', () => {
    const c = ctx();
    writeFileSync(c.configPath, '{"http_port": 3');
    expect(seedConfig(c, {}, '1.0.0')).toBe('seeded');
    expect(readFileSync(`${c.configPath}.bad`, 'utf8')).toBe('{"http_port": 3');
    expect(read(c)).toMatchObject({ http_port: 3000, maintenance_hour: 4 });
    writeFileSync(c.configPath, '');
    expect(seedConfig(c, {}, '1.0.0')).toBe('seeded');
  });

  it('unparseable with a provisioned block → kept as it is (never reseeded over a provisioned hub)', () => {
    const c = ctx();
    writeFileSync(c.configPath, '{"provisioned": {"branch_id": "b"}, "http_po');
    expect(seedConfig(c, {}, '1.0.0')).toBe('kept');
    expect(readFileSync(c.configPath, 'utf8')).toBe('{"provisioned": {"branch_id": "b"}, "http_po');
  });

  it('the seed never takes advertised_host, guest_network_cidrs, provisioned or unknown fields', () => {
    const c = ctx();
    for (const key of ['advertised_host', 'guest_network_cidrs', 'provisioned', 'nonsense']) {
      expect(() => seedConfig(c, { [key]: 'x' }, '1.0.0')).toThrow(key);
    }
    expect(() => seedConfig(c, { maintenance_hour: 24 }, '1.0.0')).toThrow('maintenance_hour');
    expect(() => seedConfig(c, { opening_hours: { opens: 1 } }, '1.0.0')).toThrow('opening_hours');
    expect(existsSync(c.configPath)).toBe(false);
  });
});

describe('[10 A9a, A9c] Change settings through the config mode', () => {
  it('updates maintenance_hour and opening_hours only, keeps every other field', () => {
    const c = ctx();
    writeFileSync(c.configPath, JSON.stringify({ http_port: 3000, provisioned: { branch_id: 'b' }, maintenance_hour: 4 }));
    applySettings(c, { maintenance_hour: 2, opening_hours: { opens: 10, closes: 23 } });
    expect(read(c)).toEqual({ http_port: 3000, provisioned: { branch_id: 'b' }, maintenance_hour: 2, opening_hours: { opens: 10, closes: 23 } });
    expect(() => applySettings(c, { http_port: 1 })).toThrow('http_port');
  });

  it('config mode: --set <json> → exit 0; a missing or unreadable config, a bad field or bad arguments → exit 2, nothing written', () => {
    const c = ctx();
    expect(configMode(c, ['--set', '{"maintenance_hour": 3}'])).toBe(2);
    writeFileSync(c.configPath, '{bad');
    expect(configMode(c, ['--set', '{"maintenance_hour": 3}'])).toBe(2);
    expect(readFileSync(c.configPath, 'utf8')).toBe('{bad');
    writeFileSync(c.configPath, JSON.stringify({ http_port: 3000 }));
    expect(configMode(c, ['--set', '{"advertised_host": "1.2.3.4"}'])).toBe(2);
    expect(configMode(c, ['--set', 'not json'])).toBe(2);
    expect(configMode(c, [])).toBe(2);
    expect(read(c)).toEqual({ http_port: 3000 });
    expect(configMode(c, ['--set', '{"maintenance_hour": 3}'])).toBe(0);
    expect(read(c)).toEqual({ http_port: 3000, maintenance_hour: 3 });
  });
});
