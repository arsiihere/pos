/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// 10 v0.20 §6.4 I-4 (A6d, A8, A9, A9c, A22, A24-L, §7.5; Foundation §5.8): deploy/linux/install.sh and its units.
// The script runs in a temp root (POS_HUB_TEST_PREFIX: every path under it, no user switch, systemctl logged) with a
// stub package whose launcher.mjs records how it was called and, in `upgrade`, asks two questions through the
// question files (AD-8). shellcheck runs in gate.yml's checks job (preinstalled on ubuntu-24.04); here when present.

const HUB = fileURLToPath(new URL('../..', import.meta.url));
const DIR = join(HUB, 'deploy/linux');
const SCRIPT = join(DIR, 'install.sh');

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const STUB_LAUNCHER = `
import { appendFileSync, existsSync, readFileSync, renameSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const [mode, ...args] = process.argv.slice(2);
const home = process.env.POS_HUB_HOME;
appendFileSync(join(home, '..', 'launcher-calls'), JSON.stringify({ mode, args, home, config: process.env.POS_HUB_CONFIG, tag: TAG }) + '\\n');
if (mode === 'install') {
  if (process.env.STUB_INSTALL_EXIT) process.exit(Number(process.env.STUB_INSTALL_EXIT));
  mkdirSync(join(home, 'app'), { recursive: true });
  if (process.env.STUB_WRITE_CURRENT === '1') writeFileSync(join(home, 'app', 'current.json'), '{"version":"0.3.0"}');
  process.exit(0);
}
if (mode === 'upgrade') {
  const dir = args[args.indexOf('--ask-dir') + 1];
  const qs = [
    { n: 1, id: 'install_anyway-ab12', type: 'choice', text: 'The restaurant is working. Install anyway?', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }], default: 'no' },
    { n: 2, id: 'key-cd34', type: 'secret', text: 'Backup key' },
  ];
  const got = [];
  for (const q of qs) {
    writeFileSync(join(dir, 'q.tmp'), JSON.stringify(q));
    renameSync(join(dir, 'q.tmp'), join(dir, 'question-' + q.n + '.json'));
    const p = join(dir, 'answer-' + q.n + '.json');
    for (let i = 0; i < 400 && !existsSync(p); i += 1) await new Promise((r) => setTimeout(r, 50));
    const a = JSON.parse(readFileSync(p, 'utf8'));
    got.push(a);
    if (q.type === 'secret') unlinkSync(p);
  }
  writeFileSync(join(dir, 'got.json'), JSON.stringify({ got, alive: existsSync(join(dir, 'alive')) }));
  writeFileSync(join(dir, 'result.json'), JSON.stringify({ ok: true, outcome: 'served', text: 'upgraded to 0.3.0' }));
  process.exit(0);
}
process.exit(9);
`;

const DEPLOY_FILES = ['install.sh', 'pos-hub.service', 'media-posbackup.mount', 'media-posbackup.automount', 'pos-hub'];

/** BR-14: a package carries deploy/linux/ (package-hub.mjs linux); `unitTag` marks its units to tell them apart */
function stubPackage(root: string, opts: { version?: string; tag?: string; os?: string; unitTag?: string; noDeploy?: boolean } = {}): string {
  const pkg = join(root, 'src', `pos-hub-${opts.version ?? '0.3.0'}-linux-x64`);
  mkdirSync(join(pkg, 'bin'), { recursive: true });
  mkdirSync(join(pkg, 'launcher'), { recursive: true });
  writeFileSync(join(pkg, 'manifest.json'), JSON.stringify({ version: opts.version ?? '0.3.0', os: opts.os ?? 'linux', files: {} }));
  writeFileSync(join(pkg, 'hub.mjs'), '');
  writeFileSync(join(pkg, 'bin/node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`);
  chmodSync(join(pkg, 'bin/node'), 0o755);
  writeFileSync(join(pkg, 'launcher/launcher.mjs'), `const TAG = ${JSON.stringify(opts.tag ?? 'a')};\n${STUB_LAUNCHER}`);
  if (opts.noDeploy !== true) {
    mkdirSync(join(pkg, 'deploy/linux'), { recursive: true });
    for (const f of DEPLOY_FILES) copyFileSync(join(DIR, f), join(pkg, 'deploy/linux', f));
    if (opts.unitTag !== undefined)
      for (const f of ['pos-hub.service', 'media-posbackup.mount', 'media-posbackup.automount', 'pos-hub'])
        writeFileSync(join(pkg, 'deploy/linux', f), `${readFileSync(join(DIR, f), 'utf8')}# ${opts.unitTag}\n`);
  }
  return pkg;
}

function newRoot(): string {
  const r = mkdtempSync(join(tmpdir(), 'pos-linux-install-'));
  roots.push(r);
  return r;
}

/** BR-14: install.sh runs from the package (`<pkg>/deploy/linux/install.sh`); `script` for another copy */
function run(root: string, args: string[], o: { input?: string; env?: Record<string, string>; script?: string } = {}) {
  const pkgArg = args.find((a) => !a.startsWith('--') && existsSync(join(a, 'deploy/linux/install.sh')));
  const script = o.script ?? (pkgArg === undefined ? SCRIPT : join(pkgArg, 'deploy/linux/install.sh'));
  const res = spawnSync('bash', [script, ...args], {
    env: { ...process.env, POS_HUB_TEST_PREFIX: join(root, 'fs'), ...o.env },
    input: o.input ?? '',
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { code: res.status, out: `${res.stdout}${res.stderr}` };
}

const fsOf = (root: string, p: string): string => join(root, 'fs', p);
const calls = (root: string) =>
  readFileSync(fsOf(root, 'var/lib/launcher-calls'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as { mode: string; args: string[]; home: string; config: string; tag: string });
const mode = (p: string): number => statSync(p).mode & 0o777;

describe('[10 I-4] deploy/linux files', () => {
  it('install.sh is valid bash, strict, and passes shellcheck (when installed; the gate job always has it)', () => {
    const text = readFileSync(SCRIPT, 'utf8');
    expect(text.startsWith('#!/usr/bin/env bash\n')).toBe(true);
    expect(text).toContain('set -euo pipefail');
    expect(statSync(SCRIPT).mode & 0o111).not.toBe(0);
    expect(spawnSync('bash', ['-n', SCRIPT]).status).toBe(0);
    const sc = spawnSync('shellcheck', ['--version']);
    if (sc.status === 0) {
      const res = spawnSync('shellcheck', [SCRIPT, join(DIR, 'pos-hub')], { encoding: 'utf8' });
      expect(res.stdout).toBe('');
      expect(res.status).toBe(0);
    }
  });

  it('pos-hub.service: User=poshub runs the launcher; env, restart, stop window and ordering as I-4', () => {
    const unit = readFileSync(join(DIR, 'pos-hub.service'), 'utf8');
    const unitPart = unit.slice(unit.indexOf('[Unit]'), unit.indexOf('[Service]'));
    for (const line of ['After=network-online.target time-sync.target', 'Wants=network-online.target time-sync.target', 'StartLimitIntervalSec=0'])
      expect(unitPart).toContain(`${line}\n`);
    for (const line of [
      'User=poshub',
      'Environment=POS_HUB_CONFIG=/etc/pos-hub/config.json',
      'Environment=POS_HUB_HOME=/var/lib/pos-hub',
      'ExecStart=/usr/lib/pos-hub/launcher/node /usr/lib/pos-hub/launcher/launcher.mjs run',
      'Restart=on-failure',
      'RestartSec=2',
      'KillMode=control-group',
      'KillSignal=SIGTERM',
      'TimeoutStopSec=35',
      'WantedBy=multi-user.target',
    ])
      expect(unit).toContain(`\n${line}\n`);
    expect(unit).not.toMatch(/^Restart=always/m);
  });

  it('media-posbackup.{mount,automount}: by label, /media/posbackup, nofail, uid=poshub; names fit the path', () => {
    const mount = readFileSync(join(DIR, 'media-posbackup.mount'), 'utf8');
    expect(mount).toContain('\nWhat=/dev/disk/by-label/POSBACKUP\n');
    expect(mount).toContain('\nWhere=/media/posbackup\n');
    expect(mount).toMatch(/\nOptions=.*\bnofail\b.*\buid=poshub\b/);
    const auto = readFileSync(join(DIR, 'media-posbackup.automount'), 'utf8');
    expect(auto).toContain('\nWhere=/media/posbackup\n');
    expect(auto).toContain('[Install]\nWantedBy=multi-user.target');
    const escaped = spawnSync('systemd-escape', ['--path', '/media/posbackup'], { encoding: 'utf8' });
    if (escaped.status === 0) expect(escaped.stdout.trim()).toBe('media-posbackup');
  });
});

describe('[10 A9c, T24] install.sh opening hours = the case table', () => {
  it('every row of test/lifecycle/opening-hours-cases.txt: opens, closes, maintenance_hour, while_open', () => {
    const rows = readFileSync(join(HUB, 'test/lifecycle/opening-hours-cases.txt'), 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '' && !l.startsWith('#'));
    expect(rows.length).toBeGreaterThan(20);
    const script = rows
      .map((r) => {
        const [o, c] = r.split('|')[0]!.trim().split(/\s+/);
        return `oh_seed '${o}' '${c}' || echo invalid`;
      })
      .join('\n');
    const res = spawnSync('bash', ['-c', `. '${SCRIPT}'\n${script}`], { env: { ...process.env, POS_HUB_INSTALL_LIB: '1' }, encoding: 'utf8' });
    expect(res.stderr).toBe('');
    const got = res.stdout.trim().split('\n');
    rows.forEach((r, i) => {
      const cols = r.split('|').map((c) => c.trim());
      const want = cols[1] === 'invalid' ? 'invalid' : `${cols[1]} ${cols[3]}`;
      expect(`${cols[0]} → ${got[i]}`).toBe(`${cols[0]} → ${want}`);
    });
  });
});

describe('[10 I-4] install.sh in a test root', () => {
  it('first install: root-owned package copy, launcher, wrapper, units, chrony drop-in, `launcher install --seed` with the hours, enable + start', () => {
    const root = newRoot();
    const pkg = stubPackage(root, { unitTag: 'from the package' });
    const res = run(root, [pkg, '--opens', '12', '--closes', '3'], { script: SCRIPT });
    expect(res.out).toContain('Open http://localhost:3000/setup');
    expect(res.code).toBe(0);

    const incoming = fsOf(root, 'var/lib/pos-hub-incoming/0.3.0');
    expect(mode(fsOf(root, 'var/lib/pos-hub-incoming'))).toBe(0o755);
    for (const f of ['manifest.json', 'bin/node', 'launcher/launcher.mjs', 'hub.mjs', 'bin', 'launcher'])
      expect(mode(join(incoming, f)) & 0o022).toBe(0);
    expect(readdirSync(fsOf(root, 'var/lib/pos-hub-incoming'))).toEqual(['0.3.0']);

    const launcher = fsOf(root, 'usr/lib/pos-hub/launcher');
    expect(mode(join(launcher, 'node'))).toBe(0o755);
    expect(readFileSync(join(launcher, 'launcher.mjs'), 'utf8')).toBe(readFileSync(join(pkg, 'launcher/launcher.mjs'), 'utf8'));
    expect(existsSync(`${launcher}.prev`)).toBe(false);
    // BR-14: the wrapper and the units are the package's own (its root-owned copy), whichever install.sh ran
    expect(readFileSync(fsOf(root, 'usr/bin/pos-hub'), 'utf8')).toBe(readFileSync(join(pkg, 'deploy/linux/pos-hub'), 'utf8'));
    expect(readFileSync(fsOf(root, 'usr/bin/pos-hub'), 'utf8')).toContain('# from the package');
    expect(mode(fsOf(root, 'usr/bin/pos-hub'))).toBe(0o755);
    for (const u of ['pos-hub.service', 'media-posbackup.mount', 'media-posbackup.automount'])
      expect(readFileSync(fsOf(root, `etc/systemd/system/${u}`), 'utf8')).toBe(readFileSync(join(pkg, 'deploy/linux', u), 'utf8'));
    for (const f of ['deploy/linux/install.sh', 'deploy/linux/pos-hub.service']) expect(mode(join(incoming, f)) & 0o022).toBe(0);
    expect(readFileSync(fsOf(root, 'etc/systemd/system/chrony-wait.service.d/pos-hub.conf'), 'utf8')).toContain('[Service]\nTimeoutStartSec=30s\n');
    expect(mode(fsOf(root, 'var/lib/pos-hub'))).toBe(0o750);
    expect(mode(fsOf(root, 'etc/pos-hub'))).toBe(0o750);

    const [c] = calls(root);
    expect(c).toEqual({
      mode: 'install',
      args: [incoming, '--seed', '{"opening_hours":{"opens":12,"closes":3},"maintenance_hour":4}'],
      home: fsOf(root, 'var/lib/pos-hub'),
      config: fsOf(root, 'etc/pos-hub/config.json'),
      tag: 'a',
    });
    expect(readFileSync(fsOf(root, 'systemctl.log'), 'utf8').trim().split('\n')).toEqual([
      'systemctl daemon-reload',
      'systemctl enable media-posbackup.automount pos-hub.service',
      'systemctl start media-posbackup.automount',
      'systemctl start pos-hub.service',
    ]);
  });

  it('hours: H:MM rounded outwards; closing hour as maintenance when 04:00 is open; open 24 h warns; --allow-test passed on', () => {
    const root = newRoot();
    const res = run(root, [stubPackage(root), '--opens', '18:00', '--closes', '05:30', '--allow-test']);
    expect(res.code).toBe(0);
    expect(calls(root)[0]!.args.slice(1)).toEqual(['--seed', '{"opening_hours":{"opens":18,"closes":6},"maintenance_hour":6}', '--allow-test']);
    const r24 = newRoot();
    const res24 = run(r24, [stubPackage(r24), '--opens', '9', '--closes', '9']);
    expect(res24.code).toBe(0);
    expect(res24.out).toContain('no closed hour');
  });

  it('refusals write nothing: no hours, bad hours, a Windows package, a link inside the package', () => {
    const root = newRoot();
    const pkg = stubPackage(root);
    expect(run(root, [pkg]).out).toContain('needs the opening hours');
    expect(run(root, [pkg, '--opens', '25', '--closes', '3']).code).not.toBe(0);
    expect(existsSync(fsOf(root, 'usr/lib/pos-hub'))).toBe(false);
    const win = newRoot();
    const wres = run(win, [stubPackage(win, { os: 'win32' }), '--opens', '12', '--closes', '3']);
    expect(wres.code).not.toBe(0);
    expect(wres.out).toContain('not Linux');
    const ln = newRoot();
    const lpkg = stubPackage(ln);
    symlinkSync('/etc/passwd', join(lpkg, 'evil'));
    const lres = run(ln, [lpkg, '--opens', '12', '--closes', '3']);
    expect(lres.code).not.toBe(0);
    expect(lres.out).toContain('link or special file');
    expect(readdirSync(fsOf(ln, 'var/lib/pos-hub-incoming'))).toEqual([]);
    // BR-14: a package without deploy/linux/ (an older package-hub.mjs) is not a Linux hub package
    const nd = newRoot();
    const nres = run(nd, [stubPackage(nd, { noDeploy: true }), '--opens', '12', '--closes', '3']);
    expect(nres.code).not.toBe(0);
    expect(nres.out).toMatch(/has no deploy\/linux\/\S+: not a hub package/);
    expect(existsSync(fsOf(nd, 'var/lib/pos-hub-incoming'))).toBe(false);
  });

  it('BR-14: run from the package folder itself (sudo ./install.sh <package> from <package>/deploy/linux)', () => {
    const root = newRoot();
    const pkg = stubPackage(root);
    const res = spawnSync('bash', ['./install.sh', pkg, '--opens', '12', '--closes', '3'], {
      cwd: join(pkg, 'deploy/linux'),
      env: { ...process.env, POS_HUB_TEST_PREFIX: join(root, 'fs') },
      input: '',
      encoding: 'utf8',
      timeout: 60_000,
    });
    expect(`${res.stdout}${res.stderr}`).toContain('Open http://localhost:3000/setup');
    expect(res.status).toBe(0);
    expect(readFileSync(fsOf(root, 'etc/systemd/system/pos-hub.service'), 'utf8')).toBe(readFileSync(join(DIR, 'pos-hub.service'), 'utf8'));
  });

  it('A6d: the same installer again keeps no launcher.prev; another launcher → the installed one becomes launcher.prev; a repair stops the service first', () => {
    const root = newRoot();
    expect(run(root, [stubPackage(root, { tag: 'a' }), '--opens', '12', '--closes', '3']).code).toBe(0);
    expect(run(root, [stubPackage(root, { tag: 'a' }), '--opens', '12', '--closes', '3']).code).toBe(0);
    const launcher = fsOf(root, 'usr/lib/pos-hub/launcher');
    expect(existsSync(`${launcher}.prev`)).toBe(false);
    expect(run(root, [stubPackage(root, { tag: 'b', version: '0.4.0' }), '--opens', '12', '--closes', '3']).code).toBe(0);
    expect(readFileSync(join(`${launcher}.prev`, 'launcher.mjs'), 'utf8')).toContain('const TAG = "a"');
    expect(readFileSync(join(launcher, 'launcher.mjs'), 'utf8')).toContain('const TAG = "b"');
    // the same (new) installer again: launcher.prev stays the good one (HA17-10)
    expect(run(root, [stubPackage(root, { tag: 'b', version: '0.4.0' }), '--opens', '12', '--closes', '3']).code).toBe(0);
    expect(readFileSync(join(`${launcher}.prev`, 'launcher.mjs'), 'utf8')).toContain('const TAG = "a"');
    expect(readFileSync(fsOf(root, 'systemctl.log'), 'utf8')).toContain('systemctl stop pos-hub.service');
  });

  it('a launcher install that refuses (exit 2) stops the script before enable / start', () => {
    const root = newRoot();
    const res = run(root, [stubPackage(root), '--opens', '12', '--closes', '3'], { env: { STUB_INSTALL_EXIT: '2' } });
    expect(res.code).not.toBe(0);
    expect(res.out).toContain('refused this package');
    expect(readFileSync(fsOf(root, 'systemctl.log'), 'utf8')).not.toContain('start');
  });

  it('upgrade (installed hub): only `launcher upgrade <package> --ask-dir run/ask-…` from the package; questions on the terminal, answers as files', () => {
    const root = newRoot();
    expect(run(root, [stubPackage(root), '--opens', '12', '--closes', '3'], { env: { STUB_WRITE_CURRENT: '1' } }).code).toBe(0);
    const before = readFileSync(fsOf(root, 'systemctl.log'), 'utf8');
    const res = run(root, [stubPackage(root, { tag: 'u', version: '0.5.0' })], { input: '1\nmy-secret-key\n' });
    expect(res.out).toContain('The restaurant is working. Install anyway?');
    expect(res.out).toContain('2) No (default)');
    expect(res.out).not.toContain('my-secret-key');
    expect(res.out).toContain('Done: upgraded to 0.3.0');
    expect(res.code).toBe(0);
    const up = calls(root).find((c) => c.mode === 'upgrade')!;
    expect(up.tag).toBe('u');
    const incoming = fsOf(root, 'var/lib/pos-hub-incoming/0.5.0');
    expect(up.args[0]).toBe(incoming);
    expect(up.args[1]).toBe('--ask-dir');
    const ask = up.args[2]!;
    expect(ask.startsWith(`${fsOf(root, 'var/lib/pos-hub/run')}/ask-`)).toBe(true);
    expect(mode(ask)).toBe(0o700);
    const got = JSON.parse(readFileSync(join(ask, 'got.json'), 'utf8')) as { got: unknown[]; alive: boolean };
    expect(got).toEqual({ got: [{ id: 'install_anyway-ab12', value: 'yes' }, { id: 'key-cd34', value: 'my-secret-key' }], alive: true });
    // no launcher copy, units or service calls by the shell in upgrade mode (the launcher does them, I-3)
    expect(readFileSync(join(fsOf(root, 'usr/lib/pos-hub/launcher'), 'launcher.mjs'), 'utf8')).toContain('const TAG = "a"');
    expect(readFileSync(fsOf(root, 'systemctl.log'), 'utf8')).toBe(before);
  });

  it('uninstall keeps the data; --delete-data deletes it only after DELETE is typed', () => {
    const root = newRoot();
    expect(run(root, [stubPackage(root), '--opens', '12', '--closes', '3']).code).toBe(0);
    writeFileSync(fsOf(root, 'etc/pos-hub/config.json'), '{}');
    const res = run(root, ['--uninstall']);
    expect(res.code).toBe(0);
    for (const p of ['usr/lib/pos-hub', 'usr/bin/pos-hub', 'var/lib/pos-hub-incoming', 'etc/systemd/system/pos-hub.service', 'etc/systemd/system/media-posbackup.automount'])
      expect(existsSync(fsOf(root, p))).toBe(false);
    expect(existsSync(fsOf(root, 'etc/pos-hub/config.json'))).toBe(true);
    expect(readFileSync(fsOf(root, 'systemctl.log'), 'utf8')).toContain('systemctl disable --now pos-hub.service');
    expect(run(root, ['--uninstall', '--delete-data'], { input: 'yes\n' }).out).toContain('Not confirmed');
    expect(existsSync(fsOf(root, 'etc/pos-hub/config.json'))).toBe(true);
    expect(run(root, ['--uninstall', '--delete-data'], { input: 'DELETE\n' }).code).toBe(0);
    expect(existsSync(fsOf(root, 'etc/pos-hub'))).toBe(false);
    expect(existsSync(fsOf(root, 'var/lib/pos-hub'))).toBe(false);
  });
});
