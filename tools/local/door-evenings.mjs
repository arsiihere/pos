#!/usr/bin/env node
// 12r-plan 4.7: many random evenings of door money on the real hub commands (apps/hub/test/delivery/door-evenings.ts).
//   node tools/local/door-evenings.mjs [evenings] [first seed] [seconds of rest between batches]
//   node tools/local/door-evenings.mjs story <seed>      one evening, call by call: what the model said, what the hub said
// Batches of 200, each under the small-run lock, so other work gets its turn between them. Ctrl-C keeps what was printed.
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const BATCH = 200;
const run = (env) =>
  spawnSync('flock', ['/tmp/pos-gate2.lock', 'pnpm', 'vitest', 'run', '--reporter=default', 'apps/hub/test/delivery/door-evenings.int'], { cwd: root, env: { ...process.env, TMPDIR: '/dev/shm', ...env }, encoding: 'utf8', maxBuffer: 1 << 30 });
const say = (s) => process.stdout.write(`${s}\n`);

if (process.argv[2] === 'story') {
  const { stdout } = run({ DOOR_EVENINGS: '1', DOOR_SEED: process.argv[3] ?? '1', DOOR_STORY: '1' });
  say(stdout.split('\n').filter((l) => !l.startsWith('{"level"')).join('\n'));
} else {
  const [n, from, rest] = [Number(process.argv[2] ?? 300), Number(process.argv[3] ?? 1), Number(process.argv[4] ?? 0)];
  let wrong = 0;
  for (let i = 0; i < n; i += BATCH) {
    const { stdout, status } = run({ DOOR_EVENINGS: String(Math.min(BATCH, n - i)), DOOR_SEED: String(from + i) });
    const lines = stdout.split('\n').filter((l) => /^(EVENINGS|WRONG)/.test(l));
    if (lines.length === 0) {
      say(`seeds ${from + i} and on: the run itself failed\n${stdout.slice(-2000)}`);
      process.exit(2);
    }
    if (status !== 0) wrong += 1;
    say(`seeds ${from + i} to ${from + Math.min(n, i + BATCH) - 1}\n  ${lines.join('\n  ')}`);
    if (rest > 0) spawnSync('sleep', [String(rest)]);
  }
  process.exit(wrong > 0 ? 1 : 0);
}
