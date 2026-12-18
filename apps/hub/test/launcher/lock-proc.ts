// 10 A6i (T14's A6i rows): one process taking the operator lock through the launcher's lock.ts with the Linux host.
// Bundled by lock.test.ts with esbuild (a plain node start per process). argv: <run dir> [token]
// Prints `locked <token>`, `passed`, or `busy <message>`; a holder stays alive until it is killed.
import { randomBytes } from 'node:crypto';
import { createLinuxHost } from '../../src/host/linux';
import { takeOperatorLock } from '../../src/launcher/lock';

const [runDir, token] = process.argv.slice(2);
if (runDir === undefined) throw new Error('run dir missing');
const result = await takeOperatorLock(
  {
    runDir,
    host: createLinuxHost(),
    now: () => new Date().getTime(),
    log: () => undefined,
    pid: process.pid,
    newToken: () => randomBytes(16).toString('hex'),
  },
  { kind: 'test', command: 'lock-proc', token },
);
if (!result.ok) {
  process.stdout.write(`busy ${result.message}\n`);
  process.exit(0);
}
process.stdout.write(result.passed ? 'passed\n' : `locked ${result.token}\n`);
if (result.passed) process.exit(0);
setInterval(() => undefined, 60_000);
