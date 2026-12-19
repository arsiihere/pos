/// <reference types="node" />
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { HostOs } from '../../src/host/types';

// 10 A7 / A7a test builds and packages for the launcher tests (T7, T9, T22): a folder with `manifest.json` listing
// every file with its size and sha256. The hub entry `hub.mjs` is whatever the test gives (a fake child script).

export const WALL = Date.UTC(2026, 11, 19, 10, 0, 0);

export interface BuildSpec {
  os?: HostOs;
  build?: number;
  commit?: string;
  migrations?: number;
  launcherMin?: string;
  test?: boolean;
  builtAt?: string;
  /** extra or replaced files (path → text) */
  files?: Record<string, string>;
}

export const versionOf = (build: number): string => `0.${build}.0`;
export const nodeName = (os: HostOs): string => (os === 'win32' ? 'pos-hub.exe' : 'bin/node');

/** writes a package / build folder at `dir` for version 0.<build>.0 and returns its manifest */
export function writeBuild(dir: string, spec: BuildSpec = {}): Record<string, unknown> {
  const os = spec.os ?? 'linux';
  const build = spec.build ?? 1;
  const files: Record<string, string> = {
    [nodeName(os)]: `node binary of build ${build}`,
    'hub.mjs': `// hub ${build}\n`,
    'db/migrations/0001_event_store.sql': '-- one\n',
    ...spec.files,
  };
  const listed: Record<string, { size: number; sha256: string }> = {};
  for (const [rel, text] of Object.entries(files)) {
    const path = join(dir, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    listed[rel] = { size: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex') };
  }
  const manifest = {
    version: versionOf(build),
    build,
    commit: spec.commit ?? 'c'.repeat(40),
    os,
    node: 'v22.0.0',
    built_at: spec.builtAt ?? new Date(WALL - 86_400_000).toISOString(),
    launcher_min: spec.launcherMin ?? '0.1.0',
    migrations_count: spec.migrations ?? 1,
    min_client_version: '1.0.0',
    test: spec.test ?? false,
    files: listed,
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

/** an installed build `app/<v>/` with optional COMMITTED / REJECTED / READY_ONCE */
export function writeApp(appDir: string, spec: BuildSpec & { seq?: number; rejected?: string; readyOnce?: boolean } = {}): string {
  const v = versionOf(spec.build ?? 1);
  const dir = join(appDir, v);
  writeBuild(dir, spec);
  if (spec.seq !== undefined) writeFileSync(join(dir, 'COMMITTED'), JSON.stringify({ at: WALL, seq: spec.seq }));
  if (spec.rejected !== undefined) writeFileSync(join(dir, 'REJECTED'), JSON.stringify({ at: WALL, reason: spec.rejected }));
  if (spec.readyOnce === true) writeFileSync(join(dir, 'READY_ONCE'), JSON.stringify({ at: WALL }));
  return v;
}

export function tempHome(cleanups: Array<() => void>): string {
  const home = mkdtempSync(join(tmpdir(), 'pos-launcher-'));
  cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, 'app'), { recursive: true });
  mkdirSync(join(home, 'run'), { recursive: true });
  return home;
}
