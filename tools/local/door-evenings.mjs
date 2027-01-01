#!/usr/bin/env node
// 12r-plan 4.7: many random evenings of door money on the real hub commands (apps/hub/test/delivery/door-evenings.ts).
//   node tools/local/door-evenings.mjs [evenings] [first seed] [seconds of rest between turns] [side by side, 1]
//   node tools/local/door-evenings.mjs story <seed>      one evening, call by call: what the model said, what the hub said
// Batches of 200; each turn (one batch, or as many as go side by side: every seed is an evening of its own) under the small-run lock, so
// other work gets its turn between them. Ctrl-C keeps what was printed. Exit 1 = a wrong evening, 2 = a run that failed or played nothing.
import { spawn, spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = fileURLToPath(new URL('../..', import.meta.url));
const BATCH = 200;
const say = (s) => process.stdout.write(`${s}\n`);
const locked = (...args) => spawnSync('flock', ['/tmp/pos-gate2.lock', ...args], { cwd: root, stdio: 'inherit' }).status;
const play = (env) =>
  new Promise((done) => {
    const c = spawn('pnpm', ['vitest', 'run', '--reporter=default', 'apps/hub/test/delivery/door-evenings.int'], { cwd: root, env: { ...process.env, TMPDIR: '/dev/shm', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let [stdout, stderr] = ['', ''];
    c.stdout.setEncoding('utf8').on('data', (x) => (stdout += x));
    c.stderr.setEncoding('utf8').on('data', (x) => (stderr += x));
    c.on('close', (status) => done({ stdout, stderr, status }));
  });

const [what, ...rest] = process.argv.slice(2);
if (what === 'story') process.exit(locked(process.execPath, self, '_story', rest[0] ?? '1'));
else if (what === '_story') {
  const { stdout } = await play({ DOOR_EVENINGS: '1', DOOR_SEED: rest[0], DOOR_STORY: '1' });
  say(stdout.split('\n').filter((l) => !l.startsWith('{"level"')).join('\n'));
} else if (what === '_turn') {
  // the lock is held by the caller; each batch is `from:n`
  const ends = await Promise.all(
    rest.map(async (x) => {
      const [from, n] = x.split(':').map(Number);
      const { stdout, stderr, status } = await play({ DOOR_EVENINGS: String(n), DOOR_SEED: String(from) });
      const lines = stdout.split('\n').filter((l) => /^(EVENINGS|WRONG)/.test(l));
      if (!lines.some((l) => l.startsWith('EVENINGS')) || (status !== 0 && !lines.some((l) => l.startsWith('WRONG')))) {
        say(`seeds ${from} and on: the run itself failed\n${stdout.slice(-2000)}\n${stderr.slice(-1000)}`);
        return 2;
      }
      say(`seeds ${from} to ${from + n - 1}\n  ${lines.join('\n  ')}`);
      return status === 0 ? 0 : 1;
    }),
  );
  process.exit(Math.max(...ends));
} else {
  const [n, from, pause, side] = [Number(what ?? 300), Number(rest[0] ?? 1), Number(rest[1] ?? 0), Math.max(1, Number(rest[2] ?? 1))];
  let wrong = false;
  for (let i = 0; i < n; i += BATCH * side) {
    const turn = Array.from({ length: side }, (_, k) => i + k * BATCH).filter((at) => at < n).map((at) => `${from + at}:${Math.min(BATCH, n - at)}`);
    const status = locked(process.execPath, self, '_turn', ...turn);
    if (status !== 0 && status !== 1) process.exit(2);
    wrong ||= status === 1;
    if (pause > 0) spawnSync('sleep', [String(pause)]);
  }
  process.exit(wrong ? 1 : 0);
}
