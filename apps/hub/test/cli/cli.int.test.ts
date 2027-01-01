/// <reference types="node" />
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const HUB = fileURLToPath(new URL('../../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'hub-cli-'));
const MISSING_CONFIG = join(dir, 'no-such-config.json');

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function tsx(file: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', file, ...args], {
    cwd: HUB,
    env: { ...process.env, POS_HUB_CONFIG: MISSING_CONFIG },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

// 10 §3.1a A3e: no library module runs because it is the entry file; src/cli.ts is the only dispatcher.
describe('[10 §3.1a A3e] src/cli.ts dispatcher', () => {
  it('an unknown subcommand → usage naming exactly the A3e subcommands, exit 2', () => {
    const r = tsx('src/cli.ts', 'nope');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(
      'usage: hub [run | issue-admin-bootstrap | app-release | restore | restore-worker | db-version | verify-backup | newer-data <file> | booted <dir> <restore_id> | map install <file>]',
    );
  });

  it('issue-admin-bootstrap, app-release, verify-backup (10 A20) and db-version (I-3 d) reach their commands (the config is read)', () => {
    for (const [command, ...rest] of [['issue-admin-bootstrap', 'mark-good', '1'], ['app-release', 'mark-good', '1'], ['verify-backup', 'pos-b-20261218-2310.sqlite.enc'], ['db-version'], ['newer-data', 'pre-migrate-1-2.sqlite.enc']]) {
      const r = tsx('src/cli.ts', command!, ...rest);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(MISSING_CONFIG);
    }
  });

  it('10 v0.21 BR-7: support (developer-only, not in the usage line) reaches its command: a wrong form → its usage, exit 2', () => {
    const r = tsx('src/cli.ts', 'support', 'use-folder');
    expect(r.status).toBe(2);
    expect(r.stdout).toContain('usage: pos-hub support use-folder <dir> <db.enc> <config.enc>');
  });

  it('the dev entries src/bin/*.ts run their subcommand', () => {
    for (const bin of ['src/bin/issue-admin-bootstrap.ts', 'src/bin/app-release.ts']) {
      const r = tsx(bin, 'mark-good', '1');
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(MISSING_CONFIG);
    }
  });

  it('the library modules no longer run as the entry file (guards removed): nothing read, nothing written, exit 0', () => {
    for (const library of ['src/setup/issue-admin-bootstrap.ts', 'src/app-update/cli.ts']) {
      const r = tsx(library, 'mark-good', '1');
      expect({ library, status: r.status, stdout: r.stdout, stderr: r.stderr }).toEqual({ library, status: 0, stdout: '', stderr: '' });
    }
  });
});
