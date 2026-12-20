/// <reference types="node" />
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cliMode, type CliDeps } from '../../src/launcher/cli';
import { tempHome, writeApp } from './fixtures';

// 10 §3.2 A6h: `launcher cli [--build <version>] <args>` runs `app/<v>/<node> app/<v>/hub.mjs <args>` for the build
// A6b picks (without spawning the service and without writing current.json) or for `--build`; relays the exit code;
// the hub child learns that the parent is gone through IPC `disconnect` (A6i, HA18-5). The `pos-hub` wrappers set
// POS_HUB_HOME / POS_HUB_CONFIG and run `launcher cli <args>`.

const HUB = fileURLToPath(new URL('../../', import.meta.url));
const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

const SCRIPT = (v: string): string => `
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
const note = (l) => appendFileSync(join(process.env.POS_HUB_HOME, 'cli-log'), l + '\\n');
const args = process.argv.slice(2);
note('${v} ' + args.join(' ') + ' ipc=' + (process.connected === true));
if (args[0] === 'wait') {
  process.on('disconnect', () => { note('disconnect'); process.exit(5); });
  setInterval(() => undefined, 1e6);
} else process.exit(Number(args[1] ?? 0));
`;

function build(home: string, n: number, seq: number | undefined): string {
  const v = `0.${n}.0`;
  writeApp(join(home, 'app'), { build: n, seq, files: { 'hub.mjs': SCRIPT(v) } });
  const node = join(home, 'app', v, 'bin/node');
  unlinkSync(node);
  symlinkSync(process.execPath, node);
  const mp = join(home, 'app', v, 'manifest.json');
  const m = JSON.parse(readFileSync(mp, 'utf8'));
  m.files['bin/node'].size = statSync(process.execPath).size;
  writeFileSync(mp, JSON.stringify(m));
  return v;
}

function deps(home: string, o: Partial<CliDeps> = {}): CliDeps & { logs: Array<Record<string, unknown>>; out: string[] } {
  const logs: Array<Record<string, unknown>> = [];
  const out: string[] = [];
  return { home, os: 'linux', env: { ...process.env, POS_HUB_HOME: home }, now: () => 0, log: (e: Record<string, unknown>) => logs.push(e), write: (t: string) => out.push(t), logs, out, ...o } as never;
}
const lines = (home: string): string[] => readFileSync(join(home, 'cli-log'), 'utf8').trim().split('\n');

describe('[10 A6h] launcher cli', () => {
  it('runs hub.mjs <args> of current.json\'s build with IPC and relays its exit code', async () => {
    const home = tempHome(cleanups);
    build(home, 11, 1);
    build(home, 12, 2);
    writeFileSync(join(home, 'app/current.json'), JSON.stringify({ version: '0.11.0' }));
    expect(await cliMode(deps(home), ['db-version', '7'])).toBe(7);
    expect(lines(home)).toEqual(['0.11.0 db-version 7 ipc=true']);
  });

  it('--build <version> runs that build; a build that is not runnable → exit 1, nothing run', async () => {
    const home = tempHome(cleanups);
    build(home, 11, 1);
    build(home, 12, 2);
    writeFileSync(join(home, 'app/current.json'), JSON.stringify({ version: '0.12.0' }));
    expect(await cliMode(deps(home), ['--build', '0.11.0', 'restore', '0', '--lock', 'tok'])).toBe(0);
    expect(lines(home)).toEqual(['0.11.0 restore 0 --lock tok ipc=true']);
    const d = deps(home);
    expect(await cliMode(d, ['--build', '0.99.0', 'restore'])).toBe(1);
    expect(d.out.join('')).toContain('0.99.0');
    expect(lines(home)).toHaveLength(1);
  });

  it('without a runnable current.json: the highest-seq candidate, and current.json is not written', async () => {
    const home = tempHome(cleanups);
    build(home, 11, 2);
    build(home, 12, 1);
    expect(await cliMode(deps(home), ['x', '0'])).toBe(0);
    expect(lines(home)).toEqual(['0.11.0 x 0 ipc=true']);
    expect(existsSync(join(home, 'app/current.json'))).toBe(false);
  });

  it('no runnable build → exit 1; no arguments → usage, exit 2', async () => {
    const home = tempHome(cleanups);
    expect(await cliMode(deps(home), ['x'])).toBe(1);
    build(home, 11, 1);
    expect(await cliMode(deps(home), [])).toBe(2);
  });

  it('runs during a restore journal and a go-back (the run refusals are the service\'s, not the operator\'s)', async () => {
    const home = tempHome(cleanups);
    build(home, 11, 1);
    writeFileSync(join(home, 'run/restore-in-progress'), JSON.stringify({ mode: 'pair', phase: 'staging' }));
    writeFileSync(join(home, 'run/upgrade.json'), JSON.stringify({ phase: 'going_back', old: '0.11.0' }));
    expect(await cliMode(deps(home), ['restore', '0'])).toBe(0);
  });

  it('the parent gone (IPC disconnect) → the hub child gets disconnect and stops (A6i, HA18-5)', async () => {
    const home = tempHome(cleanups);
    build(home, 11, 1);
    const parent = new EventEmitter() as EventEmitter & { connected: boolean };
    parent.connected = true;
    const done = cliMode(deps(home, { parent }), ['wait']);
    for (let i = 0; i < 500 && !existsSync(join(home, 'cli-log')); i += 1) await new Promise((r) => setTimeout(r, 10));
    parent.emit('disconnect');
    expect(await done).toBe(5);
    expect(lines(home)).toEqual(['0.11.0 wait ipc=true', 'disconnect']);
  });
});

describe('[10 A6h] pos-hub wrappers', () => {
  it('Linux /usr/bin/pos-hub: sets POS_HUB_HOME and POS_HUB_CONFIG, execs the launcher in cli mode with every argument; valid sh', () => {
    const path = join(HUB, 'deploy/linux/pos-hub');
    const text = readFileSync(path, 'utf8');
    expect(text.startsWith('#!/bin/sh\n')).toBe(true);
    expect(text).toContain('POS_HUB_HOME=/var/lib/pos-hub');
    expect(text).toContain('POS_HUB_CONFIG=/etc/pos-hub/config.json');
    expect(text).toContain('export POS_HUB_HOME POS_HUB_CONFIG');
    expect(text).toContain('exec /usr/lib/pos-hub/launcher/node /usr/lib/pos-hub/launcher/launcher.mjs cli "$@"');
    expect(statSync(path).mode & 0o111).not.toBe(0);
    expect(spawnSync('sh', ['-n', path]).status).toBe(0);
  });

  it('Windows pos-hub.cmd: sets POS_HUB_HOME and POS_HUB_CONFIG, runs the launcher in cli mode, relays the exit code', () => {
    const text = readFileSync(join(HUB, 'deploy/windows/pos-hub.cmd'), 'utf8');
    expect(text).toContain('set "POS_HUB_HOME=%ProgramData%\\PosHub"');
    expect(text).toContain('set "POS_HUB_CONFIG=%ProgramData%\\PosHub\\config.json"');
    expect(text).toContain('"%~dp0launcher\\pos-hub-launcher.exe" "%~dp0launcher\\launcher.mjs" cli %*');
    expect(text).toContain('exit /b %ERRORLEVEL%');
    expect(text).toContain('\r\n');
  });
});
