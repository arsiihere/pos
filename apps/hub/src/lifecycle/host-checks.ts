/// <reference types="node" />
import type Database from 'better-sqlite3';
import type { HubConfig } from '../config/schema.js';
import type { Host, HostCheck, HostCheckContext } from '../host/types.js';
import type { Clock } from '../lib/clock.js';
import { readFollowUps, type FollowUpRow } from '../restore/follow-ups.js';
import { oldDataFolders, withOldDataSize } from '../host/shared.js';

// 10 §3.8 A30: the host checks — boot + every 10 min, on /setup and admin home, never blocking. The OS part comes from
// `host.hostChecks(ctx)` (A1); the hub part is read here: `advertised_host` (A25), `key_card` (A23),
// `printers_reachable` (A26a), `owner_sync_reset` (A24e follow-up). Other modules add rows through
// `registerHostCheckSource` (the backup's `backup_age_local` / `backup_age_usb`, A22b, v0.22 BR-22; the clock's `clock_skew`, A31). A row no source gave is
// amber "not checked on this host", so the list always carries every A30 id.

/** A30's list, in the order the panels show it */
export const CHECK_IDS = [
  'clock_skew',
  'firewall_rule',
  'network_private',
  'cable_link',
  'backup_volume',
  'backup_age_local',
  'backup_age_usb',
  'pending_reboot',
  'third_party_av',
  'advertised_host',
  'key_card',
  'printers_reachable',
  'owner_sync_reset',
  'disk_encryption',
] as const;

export type CheckId = (typeof CHECK_IDS)[number];

export const NOT_CHECKED = 'not checked on this host';
/** A30: boot + every 10 min */
export const HOST_CHECK_INTERVAL_MS = 10 * 60_000;
/** A23 (HA16-13): thermal paper fades */
export const KEY_CARD_MAX_AGE_MS = 180 * 24 * 60 * 60_000;
/** A23: the `key_card` detail until the card is confirmed; admin home shows its banner on it */
export const KEY_CARD_NOT_PRINTED = 'Backup key card not printed';

/** a source of extra rows (e.g. the backup lane's `backupAgeCheck(...)`, A22b); may throw: its rows turn amber */
export type HostCheckSource = (ctx: HostCheckContext) => HostCheck[] | Promise<HostCheck[]>;

const sources = new Set<HostCheckSource>();

/** the hook for checks built elsewhere (`backup_age` by the backup, `clock_skew` by the clock); returns an unregister */
export function registerHostCheckSource(source: HostCheckSource): () => void {
  sources.add(source);
  return () => {
    sources.delete(source);
  };
}

export interface HostCheckDeps {
  host: Host;
  config: HubConfig;
  db: Database.Database;
  /** the hub clock (A31: the hub's own time) */
  clock: Clock;
  log: { error(obj: object, msg: string): void };
  /** the OS clock (default Date.now) */
  wallNow?: () => number;
  localHour?: (now: number) => number;
  /** A6b: the running build's `COMMITTED.at` (launcher install); null when unknown (dev, launcher not yet built) */
  installedAt?: () => number | null;
  /** BR-32: the hub's home, where the `data*` folders lie (default POS_HUB_HOME, else the host's home) */
  home?: string;
}

export interface HostChecks {
  run(): Promise<HostCheck[]>;
  /** the last run's rows (empty before the first) */
  last(): HostCheck[];
  /** A25: `advertised_host` red two runs in a row → the admin banner */
  advertisedHostMissing(): boolean;
  /** boot + every 10 min; returns the stop */
  start(): () => void;
}

const ORDER = new Map<string, number>(CHECK_IDS.map((id, i) => [id, i]));

export function createHostChecks(deps: HostCheckDeps): HostChecks {
  const wallNow = deps.wallNow ?? Date.now;
  const localHour = deps.localHour ?? ((now: number) => new Date(now).getHours());
  let last: HostCheck[] = [];
  let missingRuns = 0;
  const printers = deps.db.prepare(PRINTERS_SQL);

  async function run(): Promise<HostCheck[]> {
    const now = wallNow();
    const ctx: HostCheckContext = {
      now,
      local_hour: localHour(now),
      http_port: deps.config.http_port,
      advertised_host: deps.config.advertised_host ?? null,
      opening_hours: deps.config.opening_hours ?? null,
      installed_at: deps.installedAt?.() ?? null,
    };
    const rows: HostCheck[] = [];
    const guard = async (ids: readonly string[], read: () => HostCheck[] | Promise<HostCheck[]>): Promise<void> => {
      try {
        rows.push(...(await read()));
      } catch (error) {
        rows.push(...ids.map((id) => ({ id, level: 'amber' as const, detail: `check failed: ${(error as Error).message}` })));
      }
    };
    await guard([], () => deps.host.hostChecks(ctx));
    for (const source of [...sources]) await guard([], () => source(ctx));
    rows.push(advertisedHost(deps.host, ctx.advertised_host));
    rows.push(keyCard(deps.config.key_card_printed_at, deps.clock.branchNow()));
    await guard(['printers_reachable'], () => [printersReachable(printers.all() as PrinterRow[], deps.host.os === 'win32')]);
    await guard(['owner_sync_reset'], () => [ownerSyncReset(readFollowUps(deps.db, deps.config.provisioned?.branch_id ?? '').row)]);
    const byId = new Map<string, HostCheck>();
    for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row);
    for (const id of CHECK_IDS) if (!byId.has(id)) byId.set(id, { id, level: 'amber', detail: NOT_CHECKED });
    // BR-32 (A24-P): the old data folders' total size on the backup_volume row
    await guard([], () => {
      byId.set('backup_volume', withOldDataSize(byId.get('backup_volume')!, oldDataFolders(deps.home ?? process.env.POS_HUB_HOME ?? deps.host.paths.home, deps.config.data_dir)));
      return [];
    });
    const result = [...byId.values()].sort((a, b) => (ORDER.get(a.id) ?? CHECK_IDS.length) - (ORDER.get(b.id) ?? CHECK_IDS.length));
    // A25: two red runs in a row → error log (once, at the second) + admin banner; never rewrites the config
    if (byId.get('advertised_host')?.level === 'red') {
      missingRuns += 1;
      if (missingRuns === 2) deps.log.error({ msg: 'advertised_host_missing', advertised_host: ctx.advertised_host }, 'advertised_host_missing');
    } else missingRuns = 0;
    last = result;
    return result;
  }

  return {
    run,
    // A23: `key_card` is a config read, so a confirm shows at once (not at the next 10-min run)
    last: () => last.map((row) => (row.id === 'key_card' ? keyCard(deps.config.key_card_printed_at, deps.clock.branchNow()) : row)),
    advertisedHostMissing: () => missingRuns >= 2,
    start() {
      const tick = (): void => {
        void run().catch((error: unknown) => deps.log.error({ err: (error as Error).message }, 'host checks failed'));
      };
      tick();
      const timer = setInterval(tick, HOST_CHECK_INTERVAL_MS);
      timer.unref();
      return () => clearInterval(timer);
    },
  };
}

/** A25: `advertised_host` not one of this PC's addresses → red */
export function advertisedHost(host: Pick<Host, 'listOwnIPv4'>, advertised: string | null): HostCheck {
  if (advertised === null) return { id: 'advertised_host', level: 'amber', detail: 'no hub address set yet' };
  const own = host.listOwnIPv4();
  return own.includes(advertised)
    ? { id: 'advertised_host', level: 'green', detail: advertised }
    : { id: 'advertised_host', level: 'red', detail: `${advertised} is not an address of this PC (now: ${own.join(', ') || 'none'})` };
}

/** A23: amber until printed ("Backup key card not printed"), amber again 180 days after `key_card_printed_at` */
export function keyCard(printedAt: number | undefined, now: number): HostCheck {
  if (printedAt === undefined) return { id: 'key_card', level: 'amber', detail: KEY_CARD_NOT_PRINTED };
  if (now - printedAt >= KEY_CARD_MAX_AGE_MS) return { id: 'key_card', level: 'amber', detail: 'print the key card again' };
  return { id: 'key_card', level: 'green', detail: `printed ${new Date(printedAt).toISOString().slice(0, 10)}` };
}

// A26a: active printers with their worker status (03c's printer_runtime). 1 statement.
const PRINTERS_SQL = `SELECT p.name, p.connection, r.last_status, r.last_error
  FROM printers p LEFT JOIN printer_runtime r ON r.printer_id = p.printer_id
 WHERE p.archived_at IS NULL ORDER BY p.name`;

export interface PrinterRow {
  name: string;
  connection: 'lan' | 'usb';
  last_status: string | null;
  last_error: string | null;
}

/**
 * A26a: answered → green; unknown status → amber; failed (offline, a failed send) or a `usb` row on a Windows hub
 * (A3b) → red. The row takes the worst printer and names every one that is not green.
 */
export function printersReachable(rows: readonly PrinterRow[], windows: boolean): HostCheck {
  const red: string[] = [];
  const amber: string[] = [];
  for (const p of rows) {
    if (windows && p.connection === 'usb') red.push(`${p.name} (USB not supported on Windows)`);
    else if (p.last_status === 'offline' || p.last_error !== null) red.push(`${p.name} (not answering)`);
    else if (p.last_status === null || p.last_status === 'unknown') amber.push(`${p.name} (status unknown)`);
  }
  if (red.length > 0) return { id: 'printers_reachable', level: 'red', detail: [...red, ...amber].join('; ') };
  if (amber.length > 0) return { id: 'printers_reachable', level: 'amber', detail: amber.join('; ') };
  return { id: 'printers_reachable', level: 'green', detail: rows.length === 0 ? 'no printers' : `${rows.length} answering` };
}

// A24e2 / HA8-10 (follow-ups derived from events): the reset is due after the newest `RestoreConfirmed` or `HubRestored`
// without a hold (a go-back) until a later `OwnerSyncReset` — restore/follow-ups.ts's read, the one the hub acts on.
/** after a confirmed restore or a go-back, amber until the owner-sync reset is recorded (07's `OwnerSyncReset`) */
export function ownerSyncReset(row: Pick<FollowUpRow, 'due_seq' | 'reset_seq'> | undefined): HostCheck {
  if (row?.due_seq == null) return { id: 'owner_sync_reset', level: 'green', detail: 'no restore' };
  if (row.reset_seq != null && row.reset_seq > row.due_seq) return { id: 'owner_sync_reset', level: 'green', detail: 'reset done after the restore' };
  return { id: 'owner_sync_reset', level: 'amber', detail: 'owner sync reset due after the restore' };
}
