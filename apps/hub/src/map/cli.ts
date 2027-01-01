/// <reference types="node" />
import { copyFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { loadHubConfig } from '../config/load.js';
import { mapDir, mapPath } from './file.js';

const USAGE = 'usage: map install <file>';

/** 12r v0.10 MP-2: puts the city map in place; the running hub serves it from the next request. No database is opened. */
export async function runMap(o: { configPath: string; args: string[]; out: NodeJS.WritableStream }): Promise<void> {
  const [command, source, ...rest] = o.args;
  if (command !== 'install' || source === undefined || rest.length > 0) throw new Error(USAGE);
  const dataDir = loadHubConfig(o.configPath).data_dir;
  const size = await checkPmtiles(source);
  mkdirSync(mapDir(dataDir), { recursive: true });
  const final = mapPath(dataDir);
  const temp = `${final}.tmp`;
  try {
    copyFileSync(source, temp);
    // on the disk before it takes the old map's place
    const file = await open(temp, 'r+');
    try {
      await file.sync();
    } finally {
      await file.close();
    }
    renameSync(temp, final);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
  o.out.write(`map install: ${final}, ${size} bytes\n`);
}

/** A PMTiles archive starts with its name and one byte of version. Returns the file's size. */
async function checkPmtiles(path: string): Promise<number> {
  const file = await open(path, 'r');
  try {
    const head = Buffer.alloc(8);
    const { bytesRead } = await file.read(head, 0, 8, 0);
    if (bytesRead < 8 || head.toString('latin1', 0, 7) !== 'PMTiles') throw new Error(`${path} is not a PMTiles file`);
    if (head[7] !== 3) throw new Error(`${path} is PMTiles version ${head[7]}; version 3 is needed`);
    return (await file.stat()).size;
  } finally {
    await file.close();
  }
}
