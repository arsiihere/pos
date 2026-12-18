/* global process, setTimeout */
// 10 §11 spike S2 / S3 on a GitHub Windows runner: shared result writer. Every check prints one line
// `SPIKE <id> PASS|FAIL|SKIP <detail>` and writes spike-results/<id>.json. Never throws.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const OUT = process.env.SPIKE_OUT ?? join(process.cwd(), 'spike-results');

/** monotonic milliseconds (lint: no Date.now / performance.now in this repo) */
export const ms = () => Number(process.hrtime.bigint() / 1_000_000n);

export const sleep = (t) => new Promise((resolve) => setTimeout(resolve, t));

export function report(id, status, detail, data = {}) {
  const line = `SPIKE ${id} ${status} ${detail.replace(/\s+/g, ' ')}`;
  process.stdout.write(`${line}\n`);
  try {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `${id}.json`), `${JSON.stringify({ id, status, detail, at: new Date().toISOString(), data }, null, 2)}\n`);
  } catch (error) {
    process.stdout.write(`SPIKE ${id} note: could not write result file: ${error.message}\n`);
  }
}

/** polls `fn` until it returns a truthy value or `timeout` ms pass; returns the value or null */
export async function until(fn, timeout, every = 100) {
  const end = ms() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (ms() > end) return null;
    await sleep(every);
  }
}
