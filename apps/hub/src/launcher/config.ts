/// <reference types="node" />
import { mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeFileAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';
import type { Log } from './runfiles.js';

// 10 §3.3 A9 / A9a / A9c: the launcher's side of the one config writer (`writeFileAtomic`, shared with the hub's
// config/write.ts: temp + fsync + rename + fsyncDir + owner-only, EPERM / EACCES / EBUSY retried 10 s).
// - `seedConfig` (install --seed): writes config.json only when it is missing; "missing" = absent, or unparseable and
//   without a `provisioned` block (then moved to `config.json.bad`). Installers never write advertised_host,
//   guest_network_cidrs or provisioned. v0.22 BR-28: never when a `data*` folder other than `<home>/data` exists
//   (it may be the live set of an earlier restore): `config_missing_with_data`, nothing written; RB-7 §8 is the way back.
// - `launcher config --set <json>` ("Change settings", A9c): maintenance_hour and opening_hours, nothing else.
// Node builtins only (no zod in the launcher, A6a): the checks are by hand.

export interface ConfigCtx {
  home: string;
  configPath: string;
  host: Pick<Host, 'fsyncDir' | 'secureFile'>;
  now: () => number;
  log: Log;
  /** a line for the person (stderr) */
  write: (text: string) => void;
  sleep?: (ms: number) => void;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isHour = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23;

/** A9c settings and the seed fields the installer page (or a test install) may give; each checked */
const FIELD_CHECKS: Record<string, (v: unknown) => boolean> = {
  maintenance_hour: isHour,
  opening_hours: (v) => isObj(v) && isHour(v.opens) && isHour(v.closes) && Object.keys(v).length === 2,
  http_port: (v) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 65_536,
  cloud_base_url: (v) => typeof v === 'string' && v.length > 0,
  data_dir: (v) => typeof v === 'string' && v.length > 0,
  backup_dir: (v) => typeof v === 'string' && v.length > 0,
};
const SEED_FIELDS = Object.keys(FIELD_CHECKS);
const SETTINGS_FIELDS = ['maintenance_hour', 'opening_hours'];

function checkFields(input: Obj, allowed: readonly string[]): void {
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.includes(key)) throw new Error(`config: ${key} cannot be set here`);
    if (!FIELD_CHECKS[key]!(value)) throw new Error(`config: ${key} is not valid`);
  }
}

function write(ctx: ConfigCtx, cfg: Obj): void {
  writeFileAtomic(ctx.configPath, JSON.stringify(cfg), undefined, ctx.host, ctx.sleep);
}

/** BR-28: the directories named `data*` under home other than `data` itself */
function otherDataFolders(home: string): string[] {
  let entries;
  try {
    entries = readdirSync(home, { withFileTypes: true });
  } catch (error) {
    if ((error as { code?: unknown }).code === 'ENOENT') return [];
    throw error;
  }
  return entries.filter((e) => e.isDirectory() && e.name.startsWith('data') && e.name !== 'data').map((e) => e.name).sort();
}

/** A9: the seed when config.json is missing; 'kept' leaves an existing (or unreadable provisioned) config untouched */
export function seedConfig(ctx: ConfigCtx, input: Obj, minClientVersion: string): 'seeded' | 'kept' {
  checkFields(input, SEED_FIELDS);
  let text: string | null;
  try {
    text = readFileSync(ctx.configPath, 'utf8');
  } catch (error) {
    if ((error as { code?: unknown }).code !== 'ENOENT') throw error;
    text = null;
  }
  if (text !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (isObj(parsed) || /"provisioned"\s*:/.test(text)) return 'kept';
  }
  const others = otherDataFolders(ctx.home);
  if (others.length > 0) {
    ctx.log({ level: 50, time: ctx.now(), msg: 'config_missing_with_data', folders: others });
    throw new Error(
      `config_missing_with_data: config.json is missing or empty but ${others.join(', ')} exists in ${ctx.home}; ` +
        'no new config is written (it would point at an older data folder). Call support: RB-7 §8: pos-hub support use-folder <data folder> <db.enc> <config.enc>.',
    );
  }
  if (text !== null) {
    renameSync(ctx.configPath, `${ctx.configPath}.bad`);
    ctx.log({ level: 40, time: ctx.now(), msg: 'config_unreadable_moved', path: `${ctx.configPath}.bad` });
  }
  const cfg = {
    cloud_base_url: 'https://pos.linecard.co',
    http_port: 3000,
    data_dir: join(ctx.home, 'data'),
    backup_dir: join(ctx.home, 'backups'),
    maintenance_hour: 4,
    ...input,
    cors_origins: ['http://localhost'],
    min_client_version: minClientVersion,
  };
  // the folders the seed names exist before the hub's setup phase creates its DB there
  mkdirSync(cfg.data_dir as string, { recursive: true });
  mkdirSync(cfg.backup_dir as string, { recursive: true });
  write(ctx, cfg);
  return 'seeded';
}

/** A9c "Change settings": maintenance_hour and opening_hours into the existing config; throws when it is unreadable */
export function applySettings(ctx: ConfigCtx, input: Obj): void {
  checkFields(input, SETTINGS_FIELDS);
  const cfg: unknown = JSON.parse(readFileSync(ctx.configPath, 'utf8'));
  if (!isObj(cfg)) throw new Error('config: config.json is not an object');
  write(ctx, { ...cfg, ...input });
}

/** `launcher config --set <json>`: exit 0 written; 2 refused (nothing written) */
export function configMode(ctx: ConfigCtx, args: readonly string[]): number {
  if (args.length !== 2 || args[0] !== '--set') {
    ctx.write('usage: launcher config --set \'{"maintenance_hour": <0-23>, "opening_hours": {"opens": <h>, "closes": <h>}}\'\n');
    return 2;
  }
  let input: unknown;
  try {
    input = JSON.parse(args[1]!);
  } catch {
    input = undefined;
  }
  if (!isObj(input)) {
    ctx.write('config: --set needs a JSON object\n');
    return 2;
  }
  try {
    applySettings(ctx, input);
  } catch (error) {
    ctx.write(`${(error as Error).message} (${dirname(ctx.configPath)})\n`);
    return 2;
  }
  ctx.log({ level: 30, time: ctx.now(), msg: 'config_settings_written', fields: Object.keys(input) });
  return 0;
}
