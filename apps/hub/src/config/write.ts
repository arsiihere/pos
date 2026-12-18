/// <reference types="node" />
import * as fs from 'node:fs';
import { dirname } from 'node:path';
import { thisHost } from '../host/index.js';
import type { Host } from '../host/types.js';
import type { HubConfig } from './schema.js';

type FsImpl = Pick<typeof fs, 'writeFileSync' | 'fsyncSync' | 'renameSync' | 'openSync' | 'closeSync'>;

const RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RETRY_STEP_MS = 100;
const RETRY_LIMIT_MS = 10_000;

const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

// 10 A9a: temp + fsync + rename + the folder made durable, owner-only; the OS parts go through the Host (A1). A rename
// refused with EPERM / EACCES / EBUSY (antivirus holding the file, HA16-9) is retried every 100 ms for up to 10 s.
export function writeHubConfigAtomic(
  path: string,
  cfg: HubConfig,
  fsImpl?: FsImpl,
  host: Host = thisHost(),
  sleep: (ms: number) => void = sleepSync,
): void {
  writeFileAtomic(path, JSON.stringify(cfg), fsImpl, host, sleep);
}

/** A9a's write for any small file (the config above; the A15e / A6a run files): temp + fsync + rename + fsyncDir */
export function writeFileAtomic(
  path: string,
  text: string,
  fsImpl?: FsImpl,
  host: Pick<Host, 'fsyncDir' | 'secureFile'> = thisHost(),
  sleep: (ms: number) => void = sleepSync,
): void {
  const io = fsImpl ?? fs;
  const tmp = `${path}.tmp`;
  const fd = io.openSync(tmp, 'w', 0o600);
  try {
    io.writeFileSync(fd, text);
    io.fsyncSync(fd);
  } catch (error) {
    io.closeSync(fd);
    remove(tmp);
    throw error;
  }
  io.closeSync(fd);
  host.secureFile(tmp);
  try {
    for (let waited = 0; ; waited += RETRY_STEP_MS) {
      try {
        io.renameSync(tmp, path);
        break;
      } catch (error) {
        if (!RETRY_CODES.has(String((error as { code?: unknown }).code)) || waited >= RETRY_LIMIT_MS) throw error;
        sleep(RETRY_STEP_MS);
      }
    }
  } catch (error) {
    remove(tmp);
    throw error;
  }
  host.fsyncDir(dirname(path));
}

function remove(path: string): void {
  try {
    fs.unlinkSync(path);
  } catch {
    // Temp file was already gone.
  }
}
