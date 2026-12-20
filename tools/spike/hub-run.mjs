/* global process, fetch */
// 10 §11 spike S2 / S3: start the packaged win32 hub (`<pos-hub.exe> <hub.mjs> run`) as the runner user with a config
// in a temp folder, the way the launcher does (fork + IPC, A6a), wait for /health, then stop it with IPC
// { type: 'stop' } (A5) and record how it ends.
//   node hub-run.mjs <id> <pos-hub.exe> <hub.mjs> <home> <config> <port> [expect-db-missing]
// expect-db-missing (10 v0.23 BR-42): a provisioned config with no live DB must not start (A3g: a provisioned hub never
// creates its DB): PASS = exit 1 with `db_missing`. A provisioned hub that runs is the installer job's (setup path).
import { fork } from 'node:child_process';
import { ms, report, until } from './lib.mjs';

const [id, node, hub, home, config, port, expect] = process.argv.slice(2);
const child = fork(hub, ['run'], { execPath: node, env: { ...process.env, POS_HUB_HOME: home, POS_HUB_CONFIG: config }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
let out = '';
child.stdout.on('data', (d) => (out = (out + d.toString()).slice(-6000)));
child.stderr.on('data', (d) => (out = (out + d.toString()).slice(-6000)));
let exited = null;
child.on('exit', (code, signal) => (exited = { code, signal, at: ms() }));

const t0 = ms();
let health = null;
const ok = await until(async () => {
  if (exited !== null) return 'exited';
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`);
    health = { status: r.status, body: await r.json() };
    return r.status === 200 ? 'up' : null;
  } catch {
    return null;
  }
}, 90_000, 250);
const upMs = ms() - t0;
let stop = null;
let checks = [];
if (ok === 'up') {
  // A30: wait for the host checks to run once (as this user)
  await until(async () => {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      health = { status: r.status, body: await r.json() };
      checks = health.body?.data?.host_checks ?? [];
      return checks.length >= 5;
    } catch {
      return false;
    }
  }, 60_000, 1000);
  const t = ms();
  child.send({ type: 'stop' });
  await until(() => exited !== null, 40_000, 50);
  stop = exited === null ? { timeout: true } : { code: exited.code, signal: exited.signal, ms: exited.at - t };
  if (exited === null) child.kill();
} else if (exited === null) child.kill();
if (expect === 'expect-db-missing') {
  const refused = ok === 'exited' && exited?.code === 1 && out.includes('"msg":"db_missing"');
  report(
    id,
    refused ? 'PASS' : 'FAIL',
    refused
      ? `A3g: a provisioned config without a live DB is refused (exit 1, db_missing, fix "pos-hub restore <backup pair>"); the provisioned hub that runs is in windows-installer (release-provision)`
      : `expected exit 1 with db_missing, got ${ok ?? 'timeout'}${exited ? ` exit ${exited.code}` : ''}; tail: ${out.slice(-400)}`,
    { exited, tail: out.slice(-3000) },
  );
  process.exit(0);
}
const pass = ok === 'up' && stop !== null && stop.code === 0;
report(
  id,
  pass ? 'PASS' : 'FAIL',
  ok === 'up'
    ? `/health 200 after ${upMs} ms (status ${health.body?.data?.status}, provisioned ${health.body?.data?.provisioned}, hub_version ${health.body?.data?.hub_version}); host checks as this user: ${checks.map((c) => `${c.id}=${c.level}`).join(', ') || 'none'}; IPC stop -> exit ${stop.code ?? 'none'} in ${stop.ms ?? '?'} ms`
    : `hub not up (${ok ?? 'timeout'}${exited ? `, exit ${exited.code}` : ''}); tail: ${out.slice(-400)}`,
  { up_ms: upMs, health, stop, exited, tail: out.slice(-3000) },
);
process.exit(0);
