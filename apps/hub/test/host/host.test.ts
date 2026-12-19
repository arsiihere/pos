// 10 §3.1 A1–A3 (plan task 2; T1, T2): the Host layer. FakeHost per OS; the Linux host against the real kernel where
// the gate can check it (fsync of a folder, 0600, flock); the Windows host's pure parts with a stubbed exec / spawn:
// the PowerShell itself runs only on the pilot box (spike S2, live checks).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { HubConfigSchema } from '../../src/config/schema';
import { writeHubConfigAtomic } from '../../src/config/write';
import { FakeHost } from '../../src/host/fake';
import { createHost } from '../../src/host/index';
import { createLinuxHost } from '../../src/host/linux';
import type { Exec, Host } from '../../src/host/types';
import { createWin32Host } from '../../src/host/win32';
import {
  BACKUP_VOLUME,
  HOST_QUERY_TIMEOUT_MS,
  FLUSH_VOLUME,
  LOCK_HELPER,
  NET_ADAPTERS,
  OPERATOR,
  PS_ARGS,
  PS_TIMEOUT_MS,
  SERVICE_START,
  SERVICE_STATE,
  SERVICE_STOP,
  parseBackupVolume,
  parseNetAdapters,
  parseOperator,
  parseServiceState,
} from '../../src/host/win32-ps';

const minimal = {
  cloud_base_url: 'https://pos.linecard.co',
  http_port: 3000,
  data_dir: '/var/lib/pos-hub/data',
  backup_dir: '/var/lib/pos-hub/backups',
  min_client_version: '1.0.0',
};

const dirs: string[] = [];
const children: ChildProcess[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill('SIGKILL');
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pos-host-'));
  dirs.push(dir);
  return dir;
}

interface Call {
  file: string;
  args: readonly string[];
  timeout: number;
  env?: NodeJS.ProcessEnv;
}

/** a stubbed exec: records each call and answers from `answer(call)` (a thrown value rejects, as execFile does) */
function stubExec(answer: (call: Call) => string | { reject: { stdout: string; code: number } }): { exec: Exec; calls: Call[] } {
  const calls: Call[] = [];
  const exec: Exec = async (file, args, opts) => {
    const call = { file, args, timeout: opts.timeout, env: opts.env };
    calls.push(call);
    const out = answer(call);
    if (typeof out !== 'string') throw Object.assign(new Error('exit'), { stdout: out.reject.stdout, stderr: '', code: out.reject.code });
    return { stdout: out, stderr: '' };
  };
  return { exec, calls };
}

class FakeProc extends EventEmitter {}

describe('[10 A1, A3] FakeHost per OS', () => {
  it('linux and win32: os, paths, usbPrinter; one stop request runs the handler once', () => {
    const linux = new FakeHost({ os: 'linux' });
    const win = new FakeHost({ os: 'win32' });
    expect(linux.os).toBe('linux');
    expect(win.os).toBe('win32');
    expect(linux.paths.config).toBe('/etc/pos-hub/config.json');
    expect(win.paths.config).toBe('C:\\ProgramData\\PosHub\\config.json');
    expect(linux.usbPrinter.supported).toBe(true);
    expect(win.usbPrinter.supported).toBe(false);
    let stops = 0;
    win.onStop(() => (stops += 1));
    win.requestStop();
    win.requestStop();
    expect(stops).toBe(1);
  });

  it('addresses, adapter kinds, operator, service, backup volume, flush are what the test sets', async () => {
    const host = new FakeHost({ os: 'win32', ipv4: ['192.168.1.20'], nics: { Ethernet: 'cable', 'vEthernet (WSL)': 'hidden' }, operator: true, backupVolume: 'E:\\' });
    expect(host.listOwnIPv4()).toEqual(['192.168.1.20']);
    const kind = await host.nicKind();
    expect([kind('Ethernet'), kind('vEthernet (WSL)'), kind('Wi-Fi')]).toEqual(['cable', 'hidden', 'other']);
    expect(await (host as Host).isHubOperator('restore', { dataDir: 'C:\\ProgramData\\PosHub\\data' })).toBe(true);
    expect(await host.findBackupVolume()).toBe('E:\\');
    expect(await host.service.state()).toBe('stopped');
    await host.service.start();
    expect(await host.service.state()).toBe('running');
    await host.service.stop();
    expect(await host.service.state()).toBe('stopped');
    await host.flushVolume('E:\\pos-backups');
    expect(host.calls).toEqual(['service.start', 'service.stop', 'flushVolume E:\\pos-backups']);
  });

  it('lock: one holder per path; a second take is refused until the first releases', async () => {
    const a = new FakeHost({ os: 'linux' });
    const b = new FakeHost({ os: 'win32' });
    const path = join(tempDir(), 'operator.lock');
    const held = await a.lock(path);
    expect(held).not.toBeNull();
    expect(await b.lock(path)).toBeNull();
    held!.release();
    const again = await b.lock(path);
    expect(again).not.toBeNull();
    again!.release();
  });
});

describe('[10 T1, A9a] FakeHost drives the config writer', () => {
  function recordingFs(opened: string[]): Parameters<typeof writeHubConfigAtomic>[2] {
    return {
      writeFileSync: fs.writeFileSync,
      fsyncSync: fs.fsyncSync,
      renameSync: fs.renameSync,
      closeSync: fs.closeSync,
      openSync: ((path: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
        opened.push(String(path));
        return fs.openSync(path, flags, mode);
      }) as typeof fs.openSync,
    };
  }

  it('linux: the temp file is secured and the folder is fsynced through the host', () => {
    const dir = tempDir();
    const path = join(dir, 'config.json');
    const host = new FakeHost({ os: 'linux' });
    const opened: string[] = [];
    writeHubConfigAtomic(path, HubConfigSchema.parse(minimal), recordingFs(opened), host);
    expect(host.calls).toEqual([`secureFile ${path}.tmp`, `fsyncDir ${dir}`]);
    expect(opened).toEqual([`${path}.tmp`]);
    expect(JSON.parse(fs.readFileSync(path, 'utf8')).http_port).toBe(3000);
  });

  it('windows: the writer never opens the folder (the Windows host has no folder fsync)', () => {
    const dir = tempDir();
    const path = join(dir, 'config.json');
    const host = new FakeHost({ os: 'win32' });
    const opened: string[] = [];
    writeHubConfigAtomic(path, HubConfigSchema.parse(minimal), recordingFs(opened), host);
    expect(opened).toEqual([`${path}.tmp`]);
    expect(host.calls).toEqual([]);
    // the real Windows host does not open a folder either: a missing one is no error
    expect(() => createWin32Host().fsyncDir(join(dir, 'missing'))).not.toThrow();
    expect(() => createWin32Host().secureFile(join(dir, 'missing.json'))).not.toThrow();
  });
});

describe('[10 A1] Linux host', () => {
  it('paths, fsyncDir opens the folder, secureFile is 0600', () => {
    const host = createLinuxHost();
    expect(host.os).toBe('linux');
    expect(host.paths).toEqual({ home: '/var/lib/pos-hub', config: '/etc/pos-hub/config.json' });
    const dir = tempDir();
    expect(() => host.fsyncDir(dir)).not.toThrow();
    expect(() => host.fsyncDir(join(dir, 'missing'))).toThrow();
    const file = join(dir, 'f.json');
    writeFileSync(file, '{}', { mode: 0o644 });
    host.secureFile(file);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(host.usbPrinter.supported).toBe(true);
  });

  it('listOwnIPv4: non-internal IPv4 only; nicKind: en*/eth* cable, wl* wifi', async () => {
    const host = createLinuxHost({
      ifaces: () => ({
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true, netmask: '255.0.0.0', mac: '', cidr: null }],
        enp1s0: [
          { address: '192.168.1.20', family: 'IPv4', internal: false, netmask: '255.255.255.0', mac: '', cidr: null },
          { address: 'fe80::1', family: 'IPv6', internal: false, netmask: 'ffff::', mac: '', cidr: null, scopeid: 2 },
        ],
        wlp2s0: [{ address: '10.0.0.7', family: 'IPv4', internal: false, netmask: '255.0.0.0', mac: '', cidr: null }],
      }),
    });
    expect(host.listOwnIPv4()).toEqual(['192.168.1.20', '10.0.0.7']);
    const kind = await host.nicKind();
    expect([kind('enp1s0'), kind('eth0'), kind('wlp2s0'), kind('docker0')]).toEqual(['cable', 'cable', 'wifi', 'other']);
  });

  it('isHubOperator: issue-admin-bootstrap = the owner of data_dir; restore = root', async () => {
    const dataDir = tempDir();
    const owner = statSync(dataDir).uid;
    expect(await createLinuxHost({ uid: () => owner }).isHubOperator('issue-admin-bootstrap', { dataDir })).toBe(true);
    expect(await createLinuxHost({ uid: () => owner + 1 }).isHubOperator('issue-admin-bootstrap', { dataDir })).toBe(false);
    expect(await createLinuxHost({ uid: () => 0 }).isHubOperator('restore', { dataDir })).toBe(true);
    expect(await createLinuxHost({ uid: () => 1000 }).isHubOperator('restore', { dataDir })).toBe(false);
  });

  it('onStop: SIGTERM, IPC stop and IPC disconnect are stop requests; only the first runs the handler', () => {
    for (const request of [
      (p: FakeProc) => p.emit('SIGTERM'),
      (p: FakeProc) => p.emit('message', { type: 'stop' }),
      (p: FakeProc) => p.emit('disconnect'),
    ]) {
      const proc = new FakeProc();
      let stops = 0;
      createLinuxHost({ proc }).onStop(() => (stops += 1));
      proc.emit('message', { type: 'other' });
      expect(stops).toBe(0);
      request(proc);
      proc.emit('SIGTERM');
      proc.emit('disconnect');
      expect(stops).toBe(1);
    }
    const proc = new FakeProc();
    createLinuxHost({ proc }).onStop(() => undefined);
    expect(proc.listenerCount('SIGTERM')).toBe(1);
    expect(proc.listenerCount('SIGINT')).toBe(0);
  });

  it('service, flushVolume and findBackupVolume through execFile (no shell)', async () => {
    const { exec, calls } = stubExec((call) => {
      if (call.args[0] === 'is-active') return { reject: { stdout: 'inactive\n', code: 3 } };
      return '';
    });
    const host = createLinuxHost({ exec, exists: () => false });
    await host.service.start();
    await host.service.stop();
    expect(await host.service.state()).toBe('stopped');
    await host.flushVolume('/var/lib/pos-hub/app');
    expect(calls.map((c) => [c.file, ...c.args])).toEqual([
      ['systemctl', 'start', 'pos-hub'],
      ['systemctl', 'stop', 'pos-hub'],
      ['systemctl', 'is-active', 'pos-hub'],
      ['sync', '-f', '/var/lib/pos-hub/app'],
    ]);
    const states = ['active', 'activating', 'deactivating', 'failed'];
    const mapped = [];
    for (const state of states) {
      mapped.push(await createLinuxHost({ exec: stubExec(() => `${state}\n`).exec }).service.state());
    }
    expect(mapped).toEqual(['running', 'starting', 'stopping', 'stopped']);
    // A22 (HA16-14): without the label the automount is never touched
    expect(await host.findBackupVolume()).toBeNull();
    expect(calls).toHaveLength(4);
  });

  it('findBackupVolume: the label exists → the automount is touched with a 5 s limit', async () => {
    const seen: string[] = [];
    const ok = stubExec(() => '');
    const host = createLinuxHost({ exec: ok.exec, exists: (p) => (seen.push(p), true) });
    expect(await host.findBackupVolume()).toBe('/media/posbackup');
    expect(seen).toEqual(['/dev/disk/by-label/POSBACKUP']);
    expect(ok.calls.map((c) => [c.file, ...c.args, c.timeout])).toEqual([['stat', '-f', '/media/posbackup', 5_000]]);
    const failing = stubExec(() => ({ reject: { stdout: '', code: 1 } }));
    expect(await createLinuxHost({ exec: failing.exec, exists: () => true }).findBackupVolume()).toBeNull();
  });

  it('[A6i] lock: an exclusive flock; a second process is refused; release and a killed holder free it', async () => {
    const path = join(tempDir(), 'operator.lock');
    const host = createLinuxHost();
    const held = await host.lock(path);
    expect(held).not.toBeNull();
    expect(statSync(path).size).toBe(0);
    expect(spawnSync('flock', ['-xn', path, 'true']).status).toBe(1);
    expect(await host.lock(path)).toBeNull();
    held!.release();
    expect(spawnSync('flock', ['-xn', path, 'true']).status).toBe(0);

    const holder = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./lock-holder.ts', import.meta.url)), path], {
      cwd: fileURLToPath(new URL('../..', import.meta.url)),
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    children.push(holder);
    const first = await new Promise<string>((resolve) => holder.stdout!.once('data', (d: Buffer) => resolve(d.toString().trim())));
    expect(first).toBe('locked');
    expect(await host.lock(path)).toBeNull();
    // try-lock with a read-only descriptor (HA18-2) sees the same holder
    expect(await host.lock(path, { readOnly: true })).toBeNull();
    const exited = new Promise((resolve) => holder.once('exit', resolve));
    holder.kill('SIGKILL');
    await exited;
    const after = await host.lock(path, { readOnly: true });
    expect(after).not.toBeNull();
    after!.release();
  }, 30_000);

  it('[A6i] read-only try-lock works on a file the caller cannot write', async () => {
    const path = join(tempDir(), 'operator.lock');
    writeFileSync(path, '');
    chmodSync(path, 0o400);
    const held = await createLinuxHost().lock(path, { readOnly: true });
    expect(held).not.toBeNull();
    held!.release();
  });
});

describe('[10 A1, A3, A3a] Windows host: pure parts with a stubbed exec', () => {
  const PS_PREFIX = ['-NoProfile', '-NonInteractive', '-Command'];
  const COMMANDS = [NET_ADAPTERS, BACKUP_VOLUME, FLUSH_VOLUME, SERVICE_START, SERVICE_STOP, SERVICE_STATE, OPERATOR];

  it('every query is powershell.exe -NoProfile -NonInteractive -Command <constant>, 10 s (read queries 30 s); input only in env', async () => {
    expect(PS_ARGS).toEqual(PS_PREFIX);
    expect(PS_TIMEOUT_MS).toBe(10_000);
    expect(HOST_QUERY_TIMEOUT_MS).toBe(30_000);
    const { exec, calls } = stubExec((call) => {
      const command = call.args[3];
      if (command === NET_ADAPTERS) return '[]';
      if (command === BACKUP_VOLUME) return '';
      if (command === SERVICE_STATE) return '"Running"';
      if (command === OPERATOR) return '{"name":"PC\\\\admin","admin":true}';
      return '';
    });
    const host = createWin32Host({ exec });
    await host.nicKind();
    await host.findBackupVolume();
    await host.flushVolume('E:\\pos-backups\\x');
    await host.service.start();
    await host.service.stop();
    await host.service.state();
    await host.isHubOperator('issue-admin-bootstrap', { dataDir: 'C:\\ProgramData\\PosHub\\data' });
    expect(calls).toHaveLength(7);
    for (const call of calls) {
      expect(call.file).toBe('powershell.exe');
      expect(call.args.slice(0, 3)).toEqual(PS_PREFIX);
      expect(call.args).toHaveLength(4);
      expect(COMMANDS).toContain(call.args[3]);
      // 10 v0.22 BR-25 (R1-8): Stop-Service may take the hub's whole stop; S2 waits up to 60 s for it, not 10 s.
      // Live finding (Windows 10 laptop, 2026-12-19): the read queries (adapters, POSBACKUP) get 30 s, one at a time.
      expect(call.timeout).toBe(call.args[3] === SERVICE_STOP ? 60_000 : [NET_ADAPTERS, BACKUP_VOLUME].includes(call.args[3]!) ? 30_000 : 10_000);
      expect(call.args[3]).not.toContain('pos-backups');
    }
    const flush = calls.find((c) => c.args[3] === FLUSH_VOLUME)!;
    expect(flush.env?.POS_HUB_DRIVE).toBe('E');
    await expect(host.flushVolume('\\\\server\\share')).rejects.toThrow();
  });

  it('os, paths, usbPrinter, onStop (Ctrl+C, Ctrl+Break, IPC)', () => {
    const proc = new FakeProc();
    const host = createWin32Host({ proc });
    expect(host.os).toBe('win32');
    expect(host.paths).toEqual({ home: 'C:\\ProgramData\\PosHub', config: 'C:\\ProgramData\\PosHub\\config.json' });
    expect(host.usbPrinter.supported).toBe(false);
    let stops = 0;
    host.onStop(() => (stops += 1));
    expect(proc.listenerCount('SIGINT')).toBe(1);
    expect(proc.listenerCount('SIGBREAK')).toBe(1);
    expect(proc.listenerCount('SIGTERM')).toBe(0);
    proc.emit('SIGBREAK');
    proc.emit('message', { type: 'stop' });
    expect(stops).toBe(1);
  });

  it('[T2, A26] Get-NetAdapter fixtures: Virtual hidden, 802.3 cable, Native 802.11 / Wireless LAN wifi', () => {
    const many = JSON.stringify([
      { Name: 'Ethernet', PhysicalMediaType: '802.3', Virtual: false },
      { Name: 'Wi-Fi', PhysicalMediaType: 'Native 802.11', Virtual: false },
      { Name: 'Wi-Fi 2', PhysicalMediaType: 'Wireless LAN', Virtual: false },
      { Name: 'vEthernet (Default Switch)', PhysicalMediaType: 'Unspecified', Virtual: true },
      { Name: 'Bluetooth Network Connection', PhysicalMediaType: 'BlueTooth', Virtual: false },
      { Name: 'Hyper-V cable', PhysicalMediaType: '802.3', Virtual: true },
    ]);
    const kind = parseNetAdapters(JSON.parse(many));
    expect(['Ethernet', 'Wi-Fi', 'Wi-Fi 2', 'vEthernet (Default Switch)', 'Bluetooth Network Connection', 'Hyper-V cable', 'unknown'].map(kind)).toEqual([
      'cable',
      'wifi',
      'wifi',
      'hidden',
      'other',
      'hidden',
      'other',
    ]);
    // ConvertTo-Json writes one adapter as an object, not an array; nothing at all as an empty output
    expect(parseNetAdapters({ Name: 'Ethernet', PhysicalMediaType: '802.3', Virtual: false })('Ethernet')).toBe('cable');
    expect(parseNetAdapters(null)('Ethernet')).toBe('other');
    // property values only: a name that looks like a kind is just a name
    expect(parseNetAdapters([{ Name: '802.3', PhysicalMediaType: 'Native 802.11', Virtual: false }])('802.3')).toBe('wifi');
  });

  it('Get-Volume, Get-Service and the operator check parse property values', () => {
    expect(parseBackupVolume({ DriveLetter: 'E' })).toBe('E:\\');
    expect(parseBackupVolume([{ DriveLetter: '' }, { DriveLetter: 'F' }])).toBe('F:\\');
    expect(parseBackupVolume(null)).toBeNull();
    expect(parseBackupVolume({ DriveLetter: 'EE' })).toBeNull();
    expect(['Running', 'Stopped', 'StartPending', 'StopPending', 'missing', 'Paused'].map(parseServiceState)).toEqual([
      'running',
      'stopped',
      'starting',
      'stopping',
      'missing',
      'stopped',
    ]);
    expect(parseOperator({ name: 'PC\\owner', admin: true })).toBe(true);
    expect(parseOperator({ name: 'NT SERVICE\\PosHub', admin: false })).toBe(true);
    expect(parseOperator({ name: 'PC\\cashier', admin: false })).toBe(false);
    expect(parseOperator({ name: 'PC\\x', admin: 'true' })).toBe(false);
    expect(parseOperator(null)).toBe(false);
  });

  it('[A6i] lock: a PowerShell helper holds the handle and watches this PID; locked / busy; release kills it', async () => {
    const spawned: Array<{ file: string; args: readonly string[]; env: NodeJS.ProcessEnv; child: FakeChild }> = [];
    class FakeChild extends EventEmitter {
      stdout = new PassThrough();
      killed = false;
      kill(): boolean {
        this.killed = true;
        return true;
      }
      unref(): void {}
    }
    const answers = ['locked', 'busy', 'something else'];
    const host = createWin32Host({
      spawn: (file, args, opts) => {
        const child = new FakeChild();
        spawned.push({ file, args, env: opts.env, child });
        const line = answers.shift()!;
        setImmediate(() => child.stdout.write(`${line}\r\n`));
        return child;
      },
      pid: 4321,
    });
    const held = await host.lock('C:\\ProgramData\\PosHub\\run\\operator.lock');
    expect(held).not.toBeNull();
    expect(spawned[0]!.file).toBe('powershell.exe');
    expect(spawned[0]!.args).toEqual([...PS_PREFIX, LOCK_HELPER]);
    expect(spawned[0]!.env.POS_HUB_LOCK_PATH).toBe('C:\\ProgramData\\PosHub\\run\\operator.lock');
    expect(spawned[0]!.env.POS_HUB_LOCK_PARENT).toBe('4321');
    expect(spawned[0]!.env.POS_HUB_LOCK_ACCESS).toBe('ReadWrite');
    expect(spawned[0]!.child.killed).toBe(false);
    held!.release();
    expect(spawned[0]!.child.killed).toBe(true);
    expect(await host.lock('C:\\x.lock', { readOnly: true })).toBeNull();
    expect(spawned[1]!.env.POS_HUB_LOCK_ACCESS).toBe('Read');
    await expect(host.lock('C:\\y.lock')).rejects.toThrow();
    expect(spawned[2]!.child.killed).toBe(true);
    expect(LOCK_HELPER).toContain('[IO.FileShare]::None');
    expect(LOCK_HELPER).toContain('$env:POS_HUB_LOCK_PATH');
    expect(LOCK_HELPER).toContain('$env:POS_HUB_LOCK_PARENT');
  });
});

describe('[10 A1] createHost picks by OS', () => {
  it('win32 → the Windows host; anything else → the Linux host', () => {
    expect(createHost('win32').os).toBe('win32');
    expect(createHost('linux').os).toBe('linux');
  });
});
