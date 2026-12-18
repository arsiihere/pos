/* global process, setInterval, clearInterval, setTimeout */
// 10 §6.4 I-1 / I-2 / I-3 on the Windows installer job: a STAND-IN for the launcher (`launcher.mjs`, plan task 6 /
// 11b), copied into the `--test` package as launcher.mjs so PosHubSetup.iss can be run end to end before the real
// launcher exists. Node builtins only. Every call appends one JSON line to <POS_HUB_HOME>\ci-stub\log.jsonl.
//   run                                  the service: spawns app\<current>\pos-hub.exe hub.mjs run with IPC; on a stop
//                                        signal sends IPC { type: 'stop' } and exits with the hub's code
//   install <package> --seed <json> [--allow-test]
//                                        copies the package to app\<version>\, writes app\current.json, writes
//                                        config.json from the seed only when it is missing (A9)
//   upgrade <package> --ask-dir <dir> [--allow-test]
//                                        asks one `choice` and one `secret` question through the files (I-3), deletes
//                                        the secret answer as soon as it is read, writes result.json
//   cli <args…>                          prints its arguments and environment (pos-hub.cmd, A6h)
// Not the launcher's rules: no lock, no verify, no stop / start, no go-back.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HOME = process.env.POS_HUB_HOME ?? 'C:\\ProgramData\\PosHub';
const CONFIG = process.env.POS_HUB_CONFIG ?? join(HOME, 'config.json');
const [mode, ...rest] = process.argv.slice(2);
const ms = () => Number(process.hrtime.bigint() / 1_000_000n);
const safe = (fn) => {
  try {
    return fn();
  } catch (error) {
    return `error: ${error.message}`;
  }
};
const log = (event, data = {}) => {
  try {
    mkdirSync(join(HOME, 'ci-stub'), { recursive: true });
    appendFileSync(join(HOME, 'ci-stub', 'log.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, mode, event, ...data })}\n`);
  } catch (error) {
    process.stderr.write(`stub log: ${error.message}\n`);
  }
};
const writeAtomic = (file, value) => {
  writeFileSync(`${file}.tmp`, typeof value === 'string' ? value : JSON.stringify(value));
  renameSync(`${file}.tmp`, file);
};
const flag = (name) => {
  const i = rest.indexOf(name);
  return i < 0 ? undefined : rest[i + 1];
};
const sleep = (t) => new Promise((resolve) => setTimeout(resolve, t));

if (mode === 'run') {
  const current = JSON.parse(readFileSync(join(HOME, 'app', 'current.json'), 'utf8'));
  const dir = join(HOME, 'app', current.version);
  writeAtomic(join(HOME, 'run', 'launcher.json'), { version: 'stub', pid: process.pid });
  log('start', { whoami: safe(() => execFileSync('whoami', { encoding: 'utf8' }).trim()), version: current.version, config: CONFIG });
  const child = spawn(join(dir, 'pos-hub.exe'), [join(dir, 'hub.mjs'), 'run'], { env: process.env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  writeAtomic(join(HOME, 'run', 'child.json'), { launcher_pid: process.pid, pid: child.pid, version: current.version, started_at: new Date().toISOString() });
  let tail = '';
  child.stdout.on('data', (d) => (tail = (tail + d.toString()).slice(-3000)));
  child.stderr.on('data', (d) => (tail = (tail + d.toString()).slice(-3000)));
  let stopping = false;
  child.on('exit', (code, signal) => {
    log('hub-exit', { code, signal, stopping, tail: tail.slice(-1500) });
    process.exit(stopping ? (code ?? 1) : 1);
  });
  const stop = (what) => {
    log('stop-seen', { what });
    if (stopping) return;
    stopping = true;
    safe(() => child.send({ type: 'stop' }));
  };
  for (const signal of ['SIGINT', 'SIGBREAK', 'SIGTERM']) process.on(signal, () => stop(signal));
  setInterval(() => {}, 60_000);
} else if (mode === 'install') {
  const [pkg] = rest;
  const seed = JSON.parse(flag('--seed') ?? '{}');
  const manifest = JSON.parse(readFileSync(join(pkg, 'manifest.json'), 'utf8'));
  const target = join(HOME, 'app', manifest.version);
  cpSync(pkg, target, { recursive: true });
  writeAtomic(join(HOME, 'app', 'current.json'), { version: manifest.version });
  for (const d of ['data', 'backups', 'run', 'logs']) mkdirSync(join(HOME, d), { recursive: true });
  const hadConfig = existsSync(CONFIG);
  if (!hadConfig) {
    writeAtomic(CONFIG, JSON.stringify({
      cloud_base_url: 'https://pos.linecard.co',
      http_port: 3000,
      data_dir: join(HOME, 'data'),
      backup_dir: join(HOME, 'backups'),
      min_client_version: manifest.min_client_version,
      cors_origins: ['http://localhost'],
      ...seed,
    }, null, 2));
  }
  log('install', { argv: process.argv.slice(2), seed, had_config: hadConfig, allow_test: rest.includes('--allow-test'), version: manifest.version });
} else if (mode === 'upgrade') {
  const [pkg] = rest;
  const dir = flag('--ask-dir');
  const acl = safe(() => execFileSync('icacls.exe', [dir], { encoding: 'utf8' }));
  const id = `stub-upgrade-${process.pid}`;
  const alive = setInterval(() => writeFileSync(join(dir, 'launcher-alive'), String(ms())), 1000);
  writeFileSync(join(dir, 'launcher-alive'), String(ms()));
  const aliveSeen = new Set();
  const ask = async (q) => {
    writeAtomic(join(dir, `question-${q.n}.json`), { id, ...q });
    const file = join(dir, `answer-${q.n}.json`);
    let last = ms();
    for (;;) {
      const a = safe(() => readFileSync(join(dir, 'alive'), 'utf8'));
      if (!aliveSeen.has(a)) {
        aliveSeen.add(a);
        last = ms();
      }
      if (existsSync(file)) {
        const answer = safe(() => JSON.parse(readFileSync(file, 'utf8')));
        if (answer?.id === id) {
          if (q.type === 'secret') unlinkSync(file); // I-3: deleted as soon as it is read
          return { answer, deleted: !existsSync(file) };
        }
      }
      if (ms() - last > 60_000) return { answer: null, deleted: null }; // no change of `alive` for 60 s
      await sleep(100);
    }
  };
  const q1 = await ask({ n: 1, type: 'choice', text: 'Stub: install this test build?', choices: ['yes', 'no'], default: 'no' });
  const q2 = await ask({ n: 2, type: 'secret', text: 'Stub: type the backup key' });
  const ok = q1.answer?.value === 'yes' && typeof q2.answer?.value === 'string';
  log('upgrade', {
    argv: process.argv.slice(2),
    package: pkg,
    ask_dir_acl: acl,
    q1: q1.answer,
    q2_sha256: q2.answer ? createHash('sha256').update(q2.answer.value).digest('hex') : null,
    q2_n: q2.answer?.n ?? null,
    q2_id_repeated: q2.answer?.id === id,
    q2_deleted_after_read: q2.deleted,
    alive_values_seen: aliveSeen.size,
    allow_test: rest.includes('--allow-test'),
  });
  clearInterval(alive);
  writeAtomic(join(dir, 'result.json'), { ok, message: ok ? 'stub upgrade: both answers received' : 'stub upgrade: an answer is missing' });
} else if (mode === 'cli') {
  process.stdout.write(`${JSON.stringify({ mode, args: rest, POS_HUB_HOME: process.env.POS_HUB_HOME ?? null, POS_HUB_CONFIG: process.env.POS_HUB_CONFIG ?? null })}\n`);
} else {
  log('unknown', { argv: process.argv.slice(2) });
  process.exit(2);
}
