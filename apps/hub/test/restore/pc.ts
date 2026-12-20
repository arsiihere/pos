/// <reference types="node" />
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatKeyCode } from '../../src/backup/key-code';
import { nextInvoiceNumber } from '../../src/billing/invoice-number';
import { openDb } from '../../src/db/connection';
import { FakeHost } from '../../src/host/fake';
import { boot } from '../../src/lib/boot';
import { encryptFile } from '../../src/lib/crypto-file';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { unreachableOwnerCloud } from '../helpers/stub-owner-cloud';
import { createProvisionedDb } from '../helpers/provisioned-db';
import { decryptFile } from '../../src/lib/crypto-file';
import { copyDbSet, eventsNotIn } from '../../src/restore/inspect';
import { quiet, readService } from './fake-service';

// 10 T14: a test PC (POS_HUB_HOME with config.json, data/, backups/, run/) and the steps the rows are made of.
// Every invoice number sold on any PC of a test goes into one ledger; `ledger.repeats()` must stay empty.

const HUB = fileURLToPath(new URL('../..', import.meta.url));
const CHILD = fileURLToPath(new URL('./restore-child.ts', import.meta.url));
export const BRANCH = 'branch-1';
export const TENANT = 'tenant-a';
export const WALL = 1_762_000_000_000;

export interface Pc {
  root: string;
  home: string;
  configPath: string;
  key: Buffer;
}

export interface Ledger {
  sold: Array<{ pc: string; number: number }>;
  repeats(): number[];
}

export function newLedger(): Ledger {
  const sold: Ledger['sold'] = [];
  return {
    sold,
    repeats() {
      const seen = new Set<number>();
      const twice: number[] = [];
      for (const s of sold) {
        if (seen.has(s.number)) twice.push(s.number);
        seen.add(s.number);
      }
      return twice;
    },
  };
}

const roots: string[] = [];
export function cleanupPcs(): void {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
}

function baseConfig(home: string): Record<string, unknown> {
  return {
    cloud_base_url: 'https://cloud.example',
    http_port: 3000,
    data_dir: join(home, 'data'),
    backup_dir: join(home, 'backups'),
    min_client_version: '1.0.0',
    maintenance_hour: 4,
  };
}

/** a provisioned hub PC: setup's DB (HubProvisioned at seq 1) and config */
export async function provisionedPc(name = 'old'): Promise<Pc> {
  const root = mkdtempSync(join(tmpdir(), `pos-t14-${name}-`));
  roots.push(root);
  const home = join(root, 'home');
  mkdirSync(join(home, 'backups'), { recursive: true });
  const key = randomBytes(32);
  await createProvisionedDb(join(home, 'data'), { tenant_id: TENANT, branch_id: BRANCH, at: WALL - 86_400_000, seq: 1 });
  const configPath = join(home, 'config.json');
  writeFileSync(
    configPath,
    JSON.stringify({
      ...baseConfig(home),
      advertised_host: '192.168.10.2',
      backup_encryption_key: key.toString('base64'),
      provisioned: { tenant_id: TENANT, branch_id: BRANCH, branch_name: 'Main', branch_api_key: 'api-key-1' },
    }),
  );
  return { root, home, configPath, key };
}

/** a new PC after the installer: the seed config only, no DB (A9) */
export function newPc(name = 'new'): Pc {
  const root = mkdtempSync(join(tmpdir(), `pos-t14-${name}-`));
  roots.push(root);
  const home = join(root, 'home');
  mkdirSync(join(home, 'data'), { recursive: true });
  mkdirSync(join(home, 'backups'), { recursive: true });
  const configPath = join(home, 'config.json');
  writeFileSync(configPath, JSON.stringify(baseConfig(home)));
  return { root, home, configPath, key: Buffer.alloc(0) };
}

export function config(pc: Pc): Record<string, unknown> {
  return JSON.parse(readFileSync(pc.configPath, 'utf8')) as Record<string, unknown>;
}

export const liveDir = (pc: Pc): string => String(config(pc).data_dir);

/** boots the PC's hub in this process (real boot) and stops it; throws boot's refusal */
export async function bootOnce(pc: Pc, wall = WALL): Promise<{ held: boolean; events: string[] }> {
  const { isRestoreHeld } = await import('../../src/billing/restore-hold');
  const h = await boot({
    configPath: pc.configPath,
    wallNow: () => wall,
    monoNow: () => 0,
    host: new FakeHost(),
    configClient: stubConfigCloud(),
    cloudClient: offlineCloud(),
    ownerSyncClient: unreachableOwnerCloud(),
    logStream: quiet(),
    requestRestart: () => undefined,
  });
  try {
    const events = h.deps.db.prepare('SELECT event_type FROM events ORDER BY seq').pluck().all() as string[];
    return { held: isRestoreHeld(), events };
  } finally {
    await h.stop();
  }
}

/**
 * sells `n` invoices on the PC's hub: a real boot, then per sale one writer transaction that takes the number from
 * 05's `nextInvoiceNumber` (floors and the A24d hold apply), writes the invoice row and a person event; numbers go to
 * the ledger. Returns the numbers, or 'held' when the hub refused (RESTORE_HOLD).
 */
export async function sell(pc: Pc, ledger: Ledger, n: number, wall = WALL): Promise<number[] | 'held'> {
  const h = await boot({
    configPath: pc.configPath,
    wallNow: () => wall,
    monoNow: () => 0,
    host: new FakeHost(),
    configClient: stubConfigCloud(),
    cloudClient: offlineCloud(),
    ownerSyncClient: unreachableOwnerCloud(),
    logStream: quiet(),
    requestRestart: () => undefined,
  });
  const numbers: number[] = [];
  try {
    const cols = h.deps.db.prepare(`PRAGMA table_info(invoices)`).all() as Array<{ name: string; type: string; notnull: number; dflt_value: unknown }>;
    for (let i = 0; i < n; i += 1) {
      try {
        h.deps.writer.run((tx) => {
          const number = nextInvoiceNumber(tx, 'sale');
          const row: Record<string, unknown> = {};
          for (const c of cols) {
            if (c.notnull === 0 || c.dflt_value !== null) continue;
            row[c.name] = /INT/i.test(c.type) ? 0 : 'x';
          }
          Object.assign(row, { invoice_id: `inv-${pc.root.slice(-6)}-${number}`, series: 'sale', number, invoice_ref: `S${number}-${pc.root.slice(-6)}`, doc_json: '{}' });
          const names = Object.keys(row);
          tx.db.prepare(`INSERT INTO invoices (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((k) => row[k]));
          tx.append([
            {
              stream_type: 'hub',
              stream_id: BRANCH,
              event_type: 'BackupFailed',
              schema_version: 1,
              payload: { destination: 'usb', reason: `t14 sale ${number}` },
              occurred_at: tx.clock.branchNow(),
              actor_id: 'S_CASHIER',
              device_id: 'dev-till',
            },
          ]);
          numbers.push(number);
        });
      } catch (error) {
        if ((error as { code?: string }).code === 'RESTORE_HOLD') return 'held';
        throw error;
      }
    }
  } finally {
    await h.stop();
  }
  for (const number of numbers) ledger.sold.push({ pc: pc.root, number });
  return numbers;
}

/** the nightly pair (A19, A19a): an online copy of the live DB, encrypted with the hub's key; the config fields */
export async function makePair(pc: Pc, stick: string): Promise<{ db: string; config: string }> {
  mkdirSync(stick, { recursive: true });
  const c = config(pc);
  const stem = `pos-${BRANCH}-${readdirSync(stick).length}`;
  const plain = join(pc.root, `plain-${stem}.sqlite`);
  const db = openDb(join(String(c.data_dir), 'hub.sqlite'));
  try {
    await db.backup(plain);
  } finally {
    db.close();
  }
  const out = { db: join(stick, `${stem}.sqlite.enc`), config: join(stick, `${stem}.config.enc`) };
  await encryptFile(plain, out.db, pc.key, randomBytes(12));
  const plainCfg = join(pc.root, `plain-${stem}.json`);
  writeFileSync(
    plainCfg,
    JSON.stringify({ provisioned: c.provisioned, advertised_host: c.advertised_host, guest_network_cidrs: c.guest_network_cidrs, cloud_base_url: c.cloud_base_url, http_port: c.http_port }),
  );
  await encryptFile(plainCfg, out.config, pc.key, randomBytes(12));
  rmSync(plain, { force: true });
  rmSync(plainCfg, { force: true });
  return out;
}

export function keyFile(pc: Pc, key: Buffer): string {
  const p = join(pc.root, `key-${randomBytes(3).toString('hex')}.txt`);
  writeFileSync(p, formatKeyCode(key));
  return p;
}

export interface Run {
  status: number | null;
  signal: NodeJS.Signals | null;
  out: string;
  /** the last JSON line (the result) */
  result: Record<string, unknown> | null;
}

/** `pos-hub restore …` as its own process (a test build: POS_HUB_TEST=1); `cut` kills it with SIGKILL at that checkpoint */
export function restore(pc: Pc, args: string[], o: { cut?: string; nth?: number; answers?: string[]; env?: Record<string, string> } = {}): Run {
  const r: SpawnSyncReturns<string> = spawnSync(process.execPath, ['--import', 'tsx', CHILD, ...args], {
    cwd: HUB,
    env: {
      ...process.env,
      POS_HUB_HOME: pc.home,
      POS_HUB_CONFIG: pc.configPath,
      POS_HUB_TEST: '1', // 10 v0.23 BR-41: `--key-file` only in a test build
      T14_WALL: String(WALL),
      ...(o.cut === undefined ? {} : { T14_CUT: o.cut, T14_CUT_NTH: String(o.nth ?? 1) }),
      ...o.env,
    },
    input: `${(o.answers ?? []).join('\n')}\n`,
    encoding: 'utf8',
    timeout: 180_000,
  });
  const lines = (r.stdout ?? '').trim().split('\n');
  let result: Record<string, unknown> | null = null;
  for (const line of [...lines].reverse()) {
    const at = line.indexOf('{"level"'); // a prompt without a newline may precede it (piped input)
    const l = at < 0 ? '' : line.slice(at);
    if (l.startsWith('{') && l.includes('"msg"')) {
      try {
        result = JSON.parse(l) as Record<string, unknown>;
        break;
      } catch {
        // not JSON
      }
    }
  }
  return { status: r.status, signal: r.signal, out: `${r.stdout ?? ''}${r.stderr ?? ''}`, result };
}

/** every file under `dir` → sha256 (byte-identical checks) */
export function snapshot(dir: string, filter: (rel: string) => boolean = () => true): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else {
        const rel = relative(dir, p);
        if (filter(rel)) out[rel] = createHash('sha256').update(readFileSync(p)).digest('hex');
      }
    }
  };
  walk(dir);
  return out;
}

export const serviceState = (pc: Pc): string => readService(pc.home).state;
export const journalOf = (pc: Pc): Record<string, unknown> | null => {
  const p = join(pc.home, 'run', 'restore-in-progress');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>) : null;
};
export const dataFolders = (pc: Pc): string[] => readdirSync(pc.home).filter((n) => n === 'data' || n.startsWith('data-')).sort();

/** a copy of a whole test PC (its root, with the stick), its config's paths moved to the copy */
export function clonePc(pc: Pc, name = 'clone'): Pc {
  const root = mkdtempSync(join(tmpdir(), `pos-t14-${name}-`));
  roots.push(root);
  cpSync(pc.root, root, { recursive: true });
  const home = join(root, 'home');
  const configPath = join(home, 'config.json');
  if (existsSync(configPath)) {
    const text = readFileSync(configPath, 'utf8');
    if (text.startsWith('{')) writeFileSync(configPath, text.split(pc.root).join(root));
  }
  return { root, home, configPath, key: pc.key };
}

export const moved = (from: Pc, to: Pc, path: string): string => path.split(from.root).join(to.root);

/** S4's count for the live set: its events the backup lacks (read through copies, as the restore does) */
export async function missingCount(pc: Pc, backupEnc: string, key: Buffer): Promise<number> {
  const plain = join(pc.root, 'count-backup.sqlite');
  await decryptFile(backupEnc, plain, key);
  const copy = copyDbSet(liveDir(pc), join(pc.root, 'count-copy'));
  try {
    return eventsNotIn(copy, plain).count;
  } finally {
    rmSync(plain, { force: true });
    rmSync(join(pc.root, 'count-copy'), { recursive: true, force: true });
  }
}

