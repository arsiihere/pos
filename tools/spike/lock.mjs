/* global process, setInterval */
// 10 §11 spike S2, A6i: the Windows operator lock through the hub's own host.lock() (apps/hub/src/host/win32.ts, whose
// helper is LOCK_HELPER in win32-ps.ts: powershell -NoProfile, [IO.File]::Open(<lock>, OpenOrCreate, ReadWrite, None),
// Wait-Process on the parent PID). Run through tsx (it imports the TypeScript source):
//   pnpm --filter @pos/hub exec tsx <repo>/tools/spike/lock.mjs            the check (S2-lock)
//   ... lock.mjs holder <lock> <operator.json>                             a holder process (used by the check)
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWin32Host } from '../../apps/hub/src/host/win32.ts';
import { ms, report, until } from './lib.mjs';

const host = createWin32Host();

async function holder(lockPath, opPath) {
  const lock = await host.lock(lockPath);
  if (lock === null) {
    process.stdout.write('BUSY\n');
    process.exit(1);
  }
  // A6i: operator.json written right after the lock is taken (never locked)
  writeFileSync(opPath, JSON.stringify({ token: 'spike', pid: process.pid, kind: 'operator', command: 'spike holder', started_at: new Date().toISOString() }));
  process.stdout.write('HELD\n');
  setInterval(() => {}, 60_000);
}

function startHolder(lockPath, opPath) {
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1], 'holder', lockPath, opPath], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes('HELD')) resolve(child);
      if (out.includes('BUSY')) reject(new Error('holder: busy'));
    });
    child.once('exit', (code) => reject(new Error(`holder exited ${code}`)));
  });
}

/** PIDs of powershell.exe children of `pid` (the lock helper) */
function helperPids(pid) {
  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${Number(pid)} AND Name='powershell.exe'" | ForEach-Object { $_.ProcessId }) -join ','`],
    { encoding: 'utf8' },
  ).trim();
  return out.length === 0 ? [] : out.split(',').map(Number);
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** a raw .NET open with FileShare.None from a second PowerShell: what another tool sees */
function rawOpen(lockPath) {
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "try { $f = [IO.File]::Open($env:L, 'OpenOrCreate', 'ReadWrite', 'None'); $f.Close(); 'opened' } catch { $e = $_.Exception; if ($e.InnerException) { $e = $e.InnerException }; 'refused ' + ($e.HResult -band 0xFFFF) + ' ' + $e.GetType().Name }",
      ],
      { encoding: 'utf8', env: { ...process.env, L: lockPath } },
    );
    return out.trim();
  } catch (error) {
    return `error ${error.message}`;
  }
}

async function check() {
  const dir = mkdtempSync(join(tmpdir(), 'spike-lock-'));
  const lockPath = join(dir, 'operator.lock');
  const opPath = join(dir, 'operator.json');
  const steps = {};
  const ok = {};
  try {
    // 1. a holder takes the lock (helper spawn + first answer)
    let t = ms();
    const h1 = await startHolder(lockPath, opPath);
    steps.take_ms = ms() - t;
    ok.take = true;
    const helpers1 = helperPids(h1.pid);
    steps.helper_pids = helpers1;
    ok.helper_seen = helpers1.length === 1;

    // 2. a second process is refused: host.lock() in this process, read-only try-lock, and a raw .NET open
    t = ms();
    const second = await host.lock(lockPath);
    steps.second_ms = ms() - t;
    ok.second_refused = second === null;
    if (second !== null) second.release();
    const ro = await host.lock(lockPath, { readOnly: true });
    ok.readonly_refused = ro === null;
    if (ro !== null) ro.release();
    steps.raw_open = rawOpen(lockPath);
    ok.raw_refused = steps.raw_open.startsWith('refused 32');

    // 3. operator.json readable meanwhile (Node and PowerShell)
    try {
      steps.operator_json = JSON.parse(readFileSync(opPath, 'utf8'));
      steps.operator_json_ps = execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-Content -Raw -LiteralPath '${opPath}'`], { encoding: 'utf8' }).trim().length > 0;
      ok.operator_readable = steps.operator_json.pid === h1.pid && steps.operator_json_ps;
    } catch (error) {
      steps.operator_json_error = error.message;
      ok.operator_readable = false;
    }

    // 4. kill the holder (TerminateProcess, as a crash): the helper exits with it, the lock is free
    t = ms();
    h1.kill();
    const freed1 = await until(async () => {
      const l = await host.lock(lockPath);
      if (l === null) return null;
      return l;
    }, 20_000, 100);
    steps.free_after_holder_kill_ms = ms() - t;
    ok.free_after_holder_kill = freed1 !== null;
    steps.helper_alive_after_holder_kill = helpers1.filter(alive);
    ok.helper_exited_with_parent = steps.helper_alive_after_holder_kill.length === 0;
    // 5. release() frees it at once
    if (freed1 !== null) {
      t = ms();
      freed1.release();
      const again = await until(() => host.lock(lockPath), 10_000, 50);
      steps.free_after_release_ms = ms() - t;
      ok.free_after_release = again !== null;
      again?.release();
    }

    // 6. kill the helper itself (holder lives on): the lock is free (the OS closes the handle)
    rmSync(opPath, { force: true });
    const h2 = await startHolder(lockPath, opPath);
    const helpers2 = helperPids(h2.pid);
    t = ms();
    for (const pid of helpers2) process.kill(pid);
    const freed2 = await until(() => host.lock(lockPath), 20_000, 100);
    steps.free_after_helper_kill_ms = ms() - t;
    ok.free_after_helper_kill = freed2 !== null;
    steps.holder_alive_after_helper_kill = alive(h2.pid);
    freed2?.release();
    h2.kill();
    steps.lock_file_exists = existsSync(lockPath);
  } catch (error) {
    steps.error = error.message;
  }
  const failed = Object.entries(ok)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  const pass = failed.length === 0 && steps.error === undefined && Object.keys(ok).length >= 9;
  report(
    'S2-lock',
    pass ? 'PASS' : 'FAIL',
    pass
      ? `host.lock() helper: take ${steps.take_ms} ms, second process + read-only + raw open refused (${steps.raw_open}), operator.json readable, free ${steps.free_after_holder_kill_ms} ms after holder kill (helper exits with it), ${steps.free_after_helper_kill_ms} ms after helper kill, ${steps.free_after_release_ms} ms after release()`
      : `failed: ${failed.join(', ')}${steps.error ? ` error: ${steps.error}` : ''}`,
    { ok, steps },
  );
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === 'holder') await holder(rest[0], rest[1]);
else await check();
