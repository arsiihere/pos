/// <reference types="node" />
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { writeFileAtomic } from '../config/write.js';
import { appDir, isRunnable, listVersions, readCommitted, readCurrent, runCtx, writeCurrent } from './choose.js';
import { retryBusy, type InstallCtx } from './install.js';
import { takeOperatorLock } from './lock.js';
import { readRunFile } from './runfiles.js';

// 10 §3.2 A6f `launcher activate <version> --reason <text> [--lock <token>]` (go-back I-3 step i, downgrade): under the
// operator lock (A6i); refused (exit 2) while `run/restore-in-progress` exists (any phase); the version must be
// runnable (A6b); writes REJECTED { at, reason } into the build current.json names (when another), a new
// COMMITTED.seq into <version> (its REJECTED removed), current.json, then flushes the volume.

export async function activate(ctx: InstallCtx, args: readonly string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], allowPositionals: true, options: { reason: { type: 'string' }, lock: { type: 'string' } } });
  } catch (error) {
    ctx.write(`activate: ${(error as Error).message}\n`);
    return 2;
  }
  const [version, ...extra] = parsed.positionals;
  const reason = parsed.values.reason;
  if (version === undefined || extra.length > 0 || reason === undefined || reason.length === 0) {
    ctx.write('usage: launcher activate <version> --reason <text> [--lock <token>]\n');
    return 2;
  }
  const lock = await takeOperatorLock(
    { runDir: join(ctx.home, 'run'), host: ctx.host, now: ctx.now, log: ctx.log, pid: ctx.pid, newToken: ctx.newToken, sleep: ctx.sleep },
    { kind: 'activate', command: `launcher activate ${version} --reason ${reason}`, token: parsed.values.lock },
  );
  if (!lock.ok) {
    ctx.write(`OPERATOR_BUSY: ${lock.message}\n`);
    return 2;
  }
  try {
    const refuse = (why: string): number => {
      ctx.write(`activate refused: ${why}\n`);
      ctx.log({ level: 40, time: ctx.now(), msg: 'activate_refused', reason: why });
      return 2;
    };
    const journal = (): boolean => readRunFile(runCtx(ctx), 'restore-in-progress') !== null;
    if (journal()) return refuse('a restore is unfinished: finish it first');
    if (!isRunnable(ctx, version)) return refuse(`${version} is not a runnable build`);
    const write = (v: string, name: string, body: unknown): void =>
      writeFileAtomic(join(appDir(ctx), v, name), JSON.stringify(body), undefined, ctx.host, ctx.sleep);
    ctx.parent?.check();
    const current = readCurrent(ctx);
    if (current !== null && current !== version && existsSync(join(appDir(ctx), current))) write(current, 'REJECTED', { at: ctx.now(), reason });
    ctx.parent?.check();
    retryBusy(ctx, () => rmSync(join(appDir(ctx), version, 'REJECTED'), { force: true }));
    const highest = Math.max(0, ...listVersions(ctx).map((x) => readCommitted(ctx, x)?.seq ?? 0));
    write(version, 'COMMITTED', { at: ctx.now(), seq: highest + 1 });
    ctx.parent?.check();
    if (journal()) return refuse('a restore started meanwhile'); // A6i: re-read right before the current.json write
    writeCurrent(ctx, version);
    await ctx.host.flushVolume(appDir(ctx));
    ctx.log({ level: 30, time: ctx.now(), msg: 'activated', version, rejected: current !== version ? current : null, reason });
    ctx.write(`activated ${version}\n`);
    return 0;
  } finally {
    lock.release();
  }
}
