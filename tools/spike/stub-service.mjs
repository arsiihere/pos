/* global process, setInterval, setTimeout, fetch */
// 10 §11 spike S2 / S3: the program WinSW runs as `NT SERVICE\PosHub` on the runner. Builtins only (as the launcher).
// Reads <POS_SPIKE_DIR>\plan.json and appends one JSON line per event to <POS_SPIKE_DIR>\log.jsonl.
//   { mode: 'exits', exits: [3, 4, 0] }   start n exits with exits[n-1] (restart contract, A6)
//   { mode: 'run', port }                  stays up: account, ProgramData write + fsync + rename, port bind, cloud
//                                          reach; logs every stop signal it sees (WinSW's Ctrl+C), exits 0 on it
//   { mode: 'launcher', node, hub, home, config, natives }
//                                          a minimal launcher: runs the natives check, forks `<node> <hub> run` with
//                                          IPC; on a stop signal sends IPC { type: 'stop' } and logs how the hub ended
import { execFileSync, fork } from 'node:child_process';
import { appendFileSync, closeSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import { join } from 'node:path';

const DIR = process.env.POS_SPIKE_DIR;
const ms = () => Number(process.hrtime.bigint() / 1_000_000n);
const log = (event, data = {}) => appendFileSync(join(DIR, 'log.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, event, ...data })}\n`);
const safe = (fn) => {
  try {
    return fn();
  } catch (error) {
    return `error: ${error.message}`;
  }
};

const plan = JSON.parse(readFileSync(join(DIR, 'plan.json'), 'utf8'));
const readStarts = () => {
  try {
    return Number(readFileSync(join(DIR, 'starts.txt'), 'utf8'));
  } catch {
    return 0;
  }
};
const starts = readStarts() + 1;
writeFileSync(join(DIR, 'starts.txt'), String(starts));
log('start', {
  n: starts,
  mode: plan.mode,
  user: safe(() => os.userInfo().username),
  whoami: safe(() => execFileSync('whoami', { encoding: 'utf8' }).trim()),
  ppid: process.ppid,
});

function onStops(handler) {
  for (const signal of ['SIGINT', 'SIGBREAK', 'SIGTERM', 'SIGHUP']) process.on(signal, () => handler(signal));
  process.on('message', (m) => handler(`message ${JSON.stringify(m)}`));
  process.on('disconnect', () => handler('disconnect'));
}

if (plan.mode === 'exits') {
  const code = plan.exits[starts - 1] ?? 0;
  log('exit', { code });
  setTimeout(() => process.exit(code), 300);
} else if (plan.mode === 'run') {
  const facts = {};
  facts.fsync_rename = safe(() => {
    const t = ms();
    const tmp = join(DIR, 'probe.json.tmp');
    const fd = openSync(tmp, 'w');
    writeSync(fd, JSON.stringify({ at: new Date().toISOString() }));
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, join(DIR, 'probe.json'));
    return `ok ${ms() - t} ms`;
  });
  const server = createServer();
  server.once('error', (error) => log('bind', { result: `error: ${error.code}` }));
  server.listen(plan.port, '0.0.0.0', () => log('bind', { result: `ok 0.0.0.0:${plan.port}` }));
  fetch('https://api.github.com/zen', { headers: { 'user-agent': 'pos-spike' } })
    .then((r) => log('cloud', { result: `HTTP ${r.status}` }))
    .catch((error) => log('cloud', { result: `error: ${error.message}` }));
  // run 5: A30's Get-Volume (backup_volume) and Win32_EncryptableVolume (disk_encryption) failed as this account;
  // record the full errors and what .NET's DriveInfo sees instead
  const psErr = (command) => {
    try {
      return `ok: ${execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000 }).trim()}`;
    } catch (error) {
      return `exit ${error.status}: ${String(error.stderr ?? error.message).slice(0, 600)}`;
    }
  };
  facts.get_volume = psErr("Get-Volume -FileSystemLabel POSBACKUP -ErrorAction SilentlyContinue | Select-Object @{n='DriveLetter';e={[string]$_.DriveLetter}} | ConvertTo-Json -Compress");
  facts.get_volume_all = psErr('Get-Volume | Select-Object DriveLetter, FileSystemLabel | ConvertTo-Json -Compress');
  facts.drive_info = psErr('[IO.DriveInfo]::GetDrives() | Where-Object IsReady | Select-Object Name, VolumeLabel, DriveFormat, DriveType | ConvertTo-Json -Compress');
  log('running', facts);
  const t0 = ms();
  onStops((what) => {
    log('stop-seen', { what, after_ms: ms() - t0 });
    setTimeout(() => process.exit(0), 200);
  });
  setInterval(() => {}, 60_000);
} else if (plan.mode === 'launcher') {
  const env = { ...process.env, POS_HUB_HOME: plan.home, POS_HUB_CONFIG: plan.config };
  const natives = safe(() => execFileSync(plan.node, [plan.natives], { encoding: 'utf8', env, timeout: 60_000 }).trim());
  log('natives', { result: natives });
  const child = fork(plan.hub, ['run'], { execPath: plan.node, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  let out = '';
  child.stdout.on('data', (d) => (out = (out + d.toString()).slice(-4000)));
  child.stderr.on('data', (d) => (out = (out + d.toString()).slice(-4000)));
  log('hub-started', { child_pid: child.pid });
  let stopAt = null;
  child.on('exit', (code, signal) => {
    log('hub-exit', { code, signal, after_stop_ms: stopAt === null ? null : ms() - stopAt, tail: out.slice(-1500) });
    process.exit(stopAt === null ? 1 : 0);
  });
  onStops((what) => {
    log('stop-seen', { what });
    if (stopAt !== null) return;
    stopAt = ms();
    safe(() => child.send({ type: 'stop' }));
    log('ipc-stop-sent');
  });
}
