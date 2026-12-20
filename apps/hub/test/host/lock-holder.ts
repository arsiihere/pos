// 10 A6i (T4 of task 2): a second process for the lock tests. Takes `host.lock(argv[2])` with the Linux host, prints
// `locked` or `busy`, then stays alive until it is killed (the OS frees the lock when the process dies).
import { createLinuxHost } from '../../src/host/linux';

const path = process.argv[2];
if (path === undefined) throw new Error('lock path missing');
const held = await createLinuxHost().lock(path);
process.stdout.write(held === null ? 'busy\n' : 'locked\n');
if (held === null) process.exit(0);
setInterval(() => undefined, 60_000);
