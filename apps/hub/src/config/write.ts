/// <reference types="node" />
import * as fs from 'node:fs';
import { dirname } from 'node:path';
import { thisHost } from '../host/index.js';
import type { Host } from '../host/types.js';
import type { HubConfig } from './schema.js';

type FsImpl = Pick<typeof fs, 'writeFileSync' | 'fsyncSync' | 'renameSync' | 'openSync' | 'closeSync'>;

// 10 A9a: temp + fsync + rename + the folder made durable, owner-only; the OS parts go through the Host (A1).
export function writeHubConfigAtomic(path: string, cfg: HubConfig, fsImpl?: FsImpl, host: Host = thisHost()): void {
  const io = fsImpl ?? fs;
  const tmp = `${path}.tmp`;
  const fd = io.openSync(tmp, 'w', 0o600);
  try {
    io.writeFileSync(fd, JSON.stringify(cfg));
    io.fsyncSync(fd);
  } catch (error) {
    io.closeSync(fd);
    remove(tmp);
    throw error;
  }
  io.closeSync(fd);
  host.secureFile(tmp);
  try {
    io.renameSync(tmp, path);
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
