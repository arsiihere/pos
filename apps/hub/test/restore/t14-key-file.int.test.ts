/// <reference types="node" />
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 180_000 });
import { isTestBuild, parseRestoreArgs } from '../../src/restore/command';
import { cleanupPcs, journalOf, keyFile, makePair, newLedger, newPc, provisionedPc, restore, sell, serviceState } from './pc';

// 10 v0.23 BR-41 (review R2-11): `--key-file` exists only in test builds (a `test: true` manifest or POS_HUB_TEST=1);
// a release build refuses it as a usage error before anything (the key is typed from the key card, H-2, A6h).

afterEach(cleanupPcs);

describe('[10 BR-41] isTestBuild', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const build = (manifest: unknown): string => {
    const d = mkdtempSync(join(tmpdir(), 'pos-br41-'));
    dirs.push(d);
    if (manifest !== undefined) writeFileSync(join(d, 'manifest.json'), typeof manifest === 'string' ? manifest : JSON.stringify(manifest));
    return d;
  };

  it('POS_HUB_TEST=1, or the running build\'s manifest says test: true; anything else is a release build', () => {
    expect(isTestBuild({ POS_HUB_TEST: '1' }, null)).toBe(true);
    expect(isTestBuild({}, null)).toBe(false); // dev checkout, no flag
    expect(isTestBuild({ POS_HUB_TEST: 'true' }, null)).toBe(false);
    expect(isTestBuild({}, build({ version: '1.0.0+7', test: true }))).toBe(true);
    expect(isTestBuild({}, build({ version: '1.0.0+7', test: false }))).toBe(false);
    expect(isTestBuild({}, build({ version: '1.0.0+7' }))).toBe(false);
    expect(isTestBuild({}, build('{ cut'))).toBe(false);
    const empty = build(undefined);
    mkdirSync(join(empty, 'x'));
    expect(isTestBuild({}, empty)).toBe(false);
  });

  it('parseRestoreArgs: --key-file in a release build → usage (exit 2), naming why; in a test build accepted', () => {
    expect(() => parseRestoreArgs(['a.enc', 'b.enc', '--key-file', 'k.txt'], false)).toThrow(/usage: --key-file exists only in test builds/);
    expect(parseRestoreArgs(['a.enc', 'b.enc', '--key-file', 'k.txt'], true).keyFile).toBe('k.txt');
    expect(parseRestoreArgs(['a.enc', 'b.enc'], false).keyFile).toBeUndefined();
  });
});

describe('[10 BR-41 R2-11] a release build refuses --key-file before anything', () => {
  it('pos-hub restore and pos-hub support use-folder with --key-file and no test flag → usage, nothing written, the service untouched', async () => {
    const old = await provisionedPc();
    await sell(old, newLedger(), 1);
    const pair = await makePair(old, join(old.root, 'stick'));
    const pc = newPc();
    const release = { POS_HUB_TEST: '' };
    const r = restore(pc, [pair.db, pair.config, '--key-file', keyFile(pc, old.key)], { answers: ['OLD HUB IS OFF'], env: release });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'usage']);
    expect(String(r.result?.reason)).toContain('--key-file exists only in test builds');
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('stopped');
    const s = restore(old, ['support', 'use-folder', join(old.home, 'data'), pair.db, pair.config, '--key-file', keyFile(old, old.key)], { env: release });
    expect([s.status, s.result?.msg], s.out).toEqual([2, 'usage']);
    expect(String(s.result?.reason)).toContain('--key-file exists only in test builds');
    // the same in a test build goes through (pc.ts runs test builds: POS_HUB_TEST=1)
    const ok = restore(pc, [pair.db, pair.config, '--key-file', keyFile(pc, old.key)], { answers: ['OLD HUB IS OFF'] });
    expect([ok.status, ok.result?.msg], ok.out).toEqual([0, 'restored']);
  });
});
