// 10 v0.22 §13.4 BR-21 (R1-6): a backup never holds the hub's event loop more than ~50 ms. 03a AD-32: a wall-clock
// bound, so this file runs only in the clean measurement (`pnpm test:perf`, project perf-hub, real disk), never in the
// normal gate (the gate's twin, usb-copy.int.test.ts, only counts ticks). No agent runs it; the owner does, on the
// pilot hub with the POSBACKUP stick as the target (set POS_PERF_USB_DIR to a folder on the stick; default: tmpdir()).
//
// One sample = the USB step of a backup run on a 300 MB pair file (the review's size): copy, fsync, SHA-256 of both.
// The longest event-loop delay seen by perf_hooks' monitorEventLoopDelay (10 ms resolution) is the result.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { afterAll, describe, expect, it } from 'vitest';
import { copyVerified } from '../../src/backup/nightly';

const SIZE = 300 * 1024 * 1024;
const MAX_STALL_MS = 50; // BR-21
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('[10 v0.22 BR-21] the USB copy never stalls the event loop', () => {
  it(`a ${SIZE / 1024 / 1024} MB pair file: the longest event-loop delay ≤ ${MAX_STALL_MS} ms`, async () => {
    const src = mkdtempSync(join(tmpdir(), 'pos-perf-usb-src-'));
    const dst = mkdtempSync(join(process.env.POS_PERF_USB_DIR ?? tmpdir(), 'pos-perf-usb-dst-'));
    dirs.push(src, dst);
    const file = join(src, 'pair.sqlite.enc');
    const chunk = randomBytes(16 * 1024 * 1024);
    writeFileSync(file, Buffer.concat(Array.from({ length: SIZE / chunk.length }, () => chunk)));
    const h = monitorEventLoopDelay({ resolution: 10 });
    h.enable();
    await copyVerified(file, join(dst, 'pair.sqlite.enc.new'));
    h.disable();
    const maxMs = h.max / 1e6;
    console.log(`[perf] BR-21 USB copy ${SIZE / 1024 / 1024} MB: max event-loop delay ${maxMs.toFixed(1)} ms`);
    expect(maxMs).toBeLessThanOrEqual(MAX_STALL_MS);
  });
});
