/* global process */
// 10 §11 spike S2, A9a on NTFS: write + fsync + rename in a ProgramData folder (20 rounds), a rename onto an existing
// file, and what opening a folder for fsync does on Windows (host.fsyncDir is a no-op there).
//   node fsync.mjs <dir>
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { ms, report } from './lib.mjs';

const [dir] = process.argv.slice(2);
const data = {};
try {
  mkdirSync(dir, { recursive: true });
  const target = join(dir, 'config.json');
  const times = [];
  for (let i = 0; i < 20; i++) {
    const t = ms();
    const tmp = `${target}.tmp`;
    const fd = openSync(tmp, 'w');
    writeSync(fd, JSON.stringify({ round: i, pad: 'x'.repeat(2000) }));
    fsyncSync(fd);
    closeSync(fd);
    renameSync(tmp, target); // onto the existing file from round 1 on
    times.push(ms() - t);
  }
  data.rounds_ms = times;
  data.max_ms = Math.max(...times);
  data.read_back_round = JSON.parse(readFileSync(target, 'utf8')).round;
  try {
    const fd = openSync(dir, 'r');
    try {
      fsyncSync(fd);
      data.dir_fsync = 'ok';
    } catch (error) {
      data.dir_fsync = `fsync: ${error.code}`;
    }
    closeSync(fd);
  } catch (error) {
    data.dir_fsync = `open: ${error.code}`;
  }
  // rename onto a file another handle holds open (A24 step 2 makes this moot; record)
  const held = join(dir, 'held.sqlite');
  const hfd = openSync(held, 'w');
  writeSync(hfd, 'x');
  const tmp2 = `${held}.new`;
  const fd2 = openSync(tmp2, 'w');
  closeSync(fd2);
  try {
    renameSync(tmp2, held);
    data.rename_onto_open = 'succeeded';
  } catch (error) {
    data.rename_onto_open = `refused ${error.code}`;
  }
  closeSync(hfd);
  rmSync(dir, { recursive: true, force: true });
  const pass = data.read_back_round === 19;
  report('S2-fsync', pass ? 'PASS' : 'FAIL', `20x write+fsync+rename in ${dir}: max ${data.max_ms} ms; folder fsync: ${data.dir_fsync}; rename onto an open file: ${data.rename_onto_open}`, data);
} catch (error) {
  report('S2-fsync', 'FAIL', `error: ${error.message}`, data);
}
