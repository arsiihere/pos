/// <reference types="node" />
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { copyVerified } from '../../src/backup/nightly';

// 10 v0.22 §13.4 BR-21 (R1-6): the USB copy, its fsync and the SHA-256 check leave the main thread, so orders, KDS,
// printing and stop requests keep running while a stick is written. The gate checks only that the event loop keeps
// turning during the copy (a setImmediate counter); the ~50 ms stall bound is test:perf's (usb-copy.perf.test.ts).
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('[10 v0.22 BR-21, R1-6] the USB copy is asynchronous', () => {
  it('a 48 MB file: the event loop keeps ticking during copy + fsync + hash; the copy is byte-equal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-usbcopy-'));
    dirs.push(dir);
    const src = join(dir, 'pair.sqlite.enc');
    writeFileSync(src, randomBytes(48 * 1024 * 1024));
    let ticks = 0;
    let going = true;
    const spin = (): void => {
      ticks += 1;
      if (going) setImmediate(spin);
    };
    setImmediate(spin);
    await copyVerified(src, join(dir, 'copy.new'));
    going = false;
    expect(ticks).toBeGreaterThan(20);
    expect(readFileSync(join(dir, 'copy.new')).equals(readFileSync(src))).toBe(true);
  });
});
