/// <reference types="node" />
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadHubConfig } from '../config/load.js';
import { openDb } from '../db/connection.js';
import { APP_DEVICE, apkDir, apkPath, type ReleaseApp } from './routes.js';

const USAGE =
  'usage: app-release add <apk> --version-code N --version-name X --stage <device_id> [--app staff|rider] | app-release mark-good <version_code> [--app staff|rider]';

// §6.38: the newest 2 good versions are kept, plus the staged one (12r v0.9 row H-3: per app).
const KEEP_GOOD = 2;

/** 00 v1.6 §6.38 (H-5): stages and marks app releases in `app_releases`, `--app` staff (default) or rider; no event, logged here. */
export async function runAppRelease(o: {
  configPath: string;
  args: string[];
  wallNow: () => number;
  out: NodeJS.WritableStream;
}): Promise<void> {
  const config = loadHubConfig(o.configPath);
  const { positionals, values } = parseArgs({
    args: o.args,
    allowPositionals: true,
    options: {
      'version-code': { type: 'string' },
      'version-name': { type: 'string' },
      stage: { type: 'string' },
      app: { type: 'string', default: 'staff' },
    },
  });
  const [command, target, ...rest] = positionals;
  if (rest.length > 0 || target === undefined) throw new Error(USAGE);
  const app = appOf(values.app);
  // 10 A3g: the live DB of a provisioned hub; missing or 0 bytes → db_missing, nothing created
  const db = openDb(join(config.data_dir, 'hub.sqlite'));
  try {
    if (command === 'add') {
      const versionCode = versionCodeOf(values['version-code']);
      const versionName = values['version-name'];
      const stage = values.stage;
      if (versionName === undefined || versionName.length === 0)
        throw new Error(`--version-name is required; ${USAGE}`);
      if (stage === undefined || stage.length === 0) throw new Error(`--stage is required; ${USAGE}`);
      add(db, config.data_dir, {
        app,
        apk: target,
        versionCode,
        versionName,
        stage,
        now: o.wallNow(),
        out: o.out,
      });
      return;
    }
    if (command === 'mark-good') {
      const versionCode = versionCodeOf(target);
      const changed = db
        .prepare('UPDATE app_releases SET staged_device_id = NULL WHERE app = ? AND version_code = ?')
        .run(app, versionCode);
      if (changed.changes === 0) throw new Error(`unknown version_code ${versionCode} of the ${app} app`);
      o.out.write(`app-release mark-good ${versionCode}: released to every ${app === 'staff' ? 'tablet' : 'rider phone'}\n`);
      return;
    }
    throw new Error(USAGE);
  } finally {
    db.close();
  }
}

function add(
  db: ReturnType<typeof openDb>,
  dataDir: string,
  o: {
    app: ReleaseApp;
    apk: string;
    versionCode: number;
    versionName: string;
    stage: string;
    now: number;
    out: NodeJS.WritableStream;
  },
): void {
  const device = db.prepare('SELECT device_type FROM devices WHERE device_id = ? AND revoked_at IS NULL').get(o.stage) as
    | { device_type: string }
    | undefined;
  if (device?.device_type !== APP_DEVICE[o.app]) {
    throw new Error(`--stage ${o.stage} is not a paired ${o.app === 'staff' ? 'tablet' : 'rider phone'}; ${USAGE}`);
  }
  const sha256 = createHash('sha256').update(readFileSync(o.apk)).digest('hex');
  mkdirSync(apkDir(dataDir, o.app), { recursive: true });
  const final = apkPath(dataDir, o.app, o.versionCode);
  const temp = `${final}.tmp`;
  copyFileSync(o.apk, temp);
  let renamed = false;
  let removed: number[];
  try {
    removed = db
      .transaction(() => {
        const exists = db.prepare('SELECT 1 FROM app_releases WHERE app = ? AND version_code = ?').get(o.app, o.versionCode);
        if (exists !== undefined) throw new Error(`version_code ${o.versionCode} already exists`);
        // The file is in place before the row is visible to `latest`.
        renameSync(temp, final);
        renamed = true;
        db.prepare(
          'INSERT INTO app_releases (app, version_code, version_name, sha256, staged_device_id, added_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(o.app, o.versionCode, o.versionName, sha256, o.stage, o.now);
        const rows = db
          .prepare('SELECT version_code, staged_device_id FROM app_releases WHERE app = ? ORDER BY version_code DESC')
          .all(o.app) as Array<{
          version_code: number;
          staged_device_id: string | null;
        }>;
        const keep = new Set<number>([o.versionCode]);
        for (const row of rows.filter((r) => r.staged_device_id === null).slice(0, KEEP_GOOD))
          keep.add(row.version_code);
        const drop = rows.map((r) => r.version_code).filter((code) => !keep.has(code));
        const remove = db.prepare('DELETE FROM app_releases WHERE app = ? AND version_code = ?');
        for (const code of drop) remove.run(o.app, code);
        return drop;
      })
      .immediate();
  } catch (error) {
    rmSync(renamed ? final : temp, { force: true });
    throw error;
  }
  for (const code of removed) rmSync(apkPath(dataDir, o.app, code), { force: true });
  o.out.write(
    `app-release add ${o.versionCode} (${o.versionName}) staged to ${o.stage}; sha256 ${sha256}` +
      (removed.length > 0 ? `; removed ${removed.join(', ')}` : '') +
      '\n',
  );
}

function appOf(raw: string): ReleaseApp {
  if (raw !== 'staff' && raw !== 'rider') throw new Error(`--app must be staff or rider; ${USAGE}`);
  return raw;
}

function versionCodeOf(raw: string | undefined): number {
  const code = raw === undefined || !/^[1-9]\d{0,14}$/.test(raw) ? Number.NaN : Number(raw);
  if (!Number.isSafeInteger(code)) throw new Error(`--version-code must be a positive integer; ${USAGE}`);
  return code;
}

