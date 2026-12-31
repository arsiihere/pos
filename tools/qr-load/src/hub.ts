import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { EngineState } from '../../../packages/engine/src/index';
import { screensOffered, type DeviceType } from '../../../packages/domain/src/index';
import { createSession } from '../../../apps/hub/src/auth/session-store';
import { openDb } from '../../../apps/hub/src/db/connection';
import { runMigrations } from '../../../apps/hub/src/db/migrate';
import { registerEngineBootSteps } from '../../../apps/hub/src/engine-host/boot-steps';
import { thisHost } from '../../../apps/hub/src/host/index';
import type { Host } from '../../../apps/hub/src/host/types';
import { appPath } from '../../../apps/hub/src/lib/app-path';
import { boot, type BootHandle } from '../../../apps/hub/src/lib/boot';
import { registerPrintBootSteps } from '../../../apps/hub/src/print/boot';
import { branchConfig } from '../../../apps/hub/src/sync/branch-config-holder';
import { registerRestaurantBootSteps } from '../../../apps/hub/src/sync/boot-steps';
import type { ConfigFetch } from '../../../apps/hub/src/sync/config-client';
import { configPoller } from '../../../apps/hub/src/sync/config-poller';
import { canonicalJson, sha256hex } from '../../../apps/hub/src/lib/hash';
import { LONG_MS, type HubNumbers } from './measure';
import { BRANCH, CODES, demoDirectory, demoFiles, demoSnapshot, PEOPLE, POINT, STATIONS, TENANT, type Media } from './restaurant';
import { now, round, type Login, type Logins, type Ports } from './util';

// 02q T-20: the hub under test: the product's own `boot`, on a new folder, with a demo restaurant. No cloud: the three clients
// are answered here. The host layer is cut off from this PC: no service, no USB drive, no printer, no query of Windows.

const LOCAL = '127.0.0.1';
const wall = (): number => new Date().getTime();

const cutOff = (): Host => {
  const base = thisHost();
  return {
    os: base.os,
    paths: base.paths,
    fsyncDir: (d) => base.fsyncDir(d),
    secureFile: (f) => base.secureFile(f),
    onStop: () => undefined,
    nicKind: async () => () => 'other',
    listOwnIPv4: () => [LOCAL],
    hostChecks: async () => [],
    findBackupVolume: async () => null,
    usbPrinter: { supported: false },
    flushVolume: async () => undefined,
    service: { start: async () => undefined, stop: async () => undefined, state: async () => 'missing' },
    lock: (p, o) => base.lock(p, o),
    isHubOperator: async () => false,
  };
};

async function prepare(folder: string, ports: Ports): Promise<{ configPath: string; media: Media[] }> {
  const data = join(folder, 'data');
  for (const d of [data, join(folder, 'backup'), join(folder, 'run'), join(data, 'media', 'files')]) mkdirSync(d, { recursive: true });
  const media: Media[] = [];
  for (const f of demoFiles()) {
    media.push(f.media);
    writeFileSync(join(data, 'media', 'files', f.media.sha256), f.body);
  }
  const at = wall() - 60_000;
  const db = openDb(join(data, 'hub.sqlite'), { create: true });
  await runMigrations(db, { dir: appPath('db/migrations'), clock: { branchNow: () => at } });
  // as the setup page writes it: the hub never starts on a database without it
  db.prepare(
    `INSERT INTO events (event_id, tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq)
     VALUES ('load-provisioned', ?, ?, 'hub', ?, 'HubProvisioned', 1, ?, ?, ?, NULL, 'hub', 1)`,
  ).run(TENANT, BRANCH, BRANCH, JSON.stringify({ tenant_id: TENANT, branch_id: BRANCH, hub_version: '0.0.0' }), at, at);
  db.close();
  const configPath = join(folder, 'config.json');
  writeFileSync(
    configPath,
    JSON.stringify({
      cloud_base_url: `http://${LOCAL}:9/no-cloud`, http_port: ports.staff, data_dir: data, backup_dir: join(folder, 'backup'), min_client_version: '1.0.0',
      guest: { enabled: true, address: LOCAL, port: ports.door },
      provisioned: { tenant_id: TENANT, branch_id: BRANCH, branch_name: 'Load test', branch_api_key: 'none', confirmed_at: at },
    }),
  );
  return { configPath, media };
}

function login(h: BootHandle, type: DeviceType, name: string, who: { staff_id: string } | { station_id: string }): Login {
  const { deps } = h;
  const device_id = deps.ids.next();
  const token = deps.secrets.token256();
  const staff_id = 'staff_id' in who ? who.staff_id : null;
  const station_id = 'station_id' in who ? who.station_id : null;
  const { result } = deps.writer.run((tx) => {
    tx.db
      .prepare('INSERT INTO devices (device_id, branch_id, token_hash, device_name, device_type, station_id, owner_staff_id, paired_at, paired_by) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)')
      .run(device_id, BRANCH, sha256hex(token), name, type, station_id, tx.clock.branchNow(), PEOPLE.cashier);
    if (staff_id !== null)
      tx.append([
        {
          stream_type: 'hub', stream_id: device_id, event_type: 'DeviceProfileSet', schema_version: 1, occurred_at: tx.clock.branchNow(), actor_id: PEOPLE.cashier, device_id: 'hub-admin',
          payload: { device_id, device_name: name, access: 'listed', staff_ids: [staff_id], screens: [...screensOffered(type)], point_id: POINT, profile_version: 1, cause: 'approved', needs_review: false },
        },
      ]);
    return createSession(tx, { kind: staff_id === null ? 'station' : 'staff', staffId: staff_id, stationId: station_id, deviceId: device_id, idleTtlMs: staff_id === null ? null : 12 * 3_600_000, eventDeviceId: device_id });
  });
  return { device_id, token, session: result.token, staff_id };
}

function meter(h: BootHandle): { reset(): HubNumbers; read(): HubNumbers } {
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  let dishes = 0;
  let slow: HubNumbers['slow'] = [];
  let long: HubNumbers['long'] = [];
  let wrote: string[] = [];
  let writing = 0;
  let biggest: number[] = [];
  h.deps.writer.addAfterCommit((events) => {
    dishes = events.filter((e) => e.event_type === 'ItemAdded').length;
    wrote.push(`${events[0]?.event_type ?? '-'} (${events.length})`);
  });
  const run = h.deps.writer.run.bind(h.deps.writer);
  h.deps.writer.run = (fn) => {
    const at = now();
    dishes = 0;
    const r = run(fn);
    writing += now() - at;
    if (dishes >= 150) biggest.push(round(now() - at));
    return r;
  };
  let last = now();
  const look = (): void => {
    const gap = now() - last;
    const ms = gap - 20;
    // the whole gap, so that one of exactly a second is never missed
    if (gap >= LONG_MS) long.push({ second: Math.max(0, Math.round((last - from.at) / 1000)), ms: round(gap) });
    if (ms > 50 && slow.length < 200) slow.push({ second: Math.round((last - from.at) / 1000), ms: round(ms), writer_ms: round(writing), wrote: wrote.slice(0, 6).join(', ') });
    wrote = [];
    writing = 0;
    last = now();
  };
  setInterval(look, 20).unref();
  const pc = () => cpus().reduce((a, c) => ({ busy: a.busy + c.times.user + c.times.sys + c.times.nice + c.times.irq, all: a.all + Object.values(c.times).reduce((x, y) => x + y, 0) }), { busy: 0, all: 0 });
  let from = { at: now(), own: process.cpuUsage(), pc: pc() };
  const read = (): HubNumbers => {
    // a pause that ends with this question is counted too
    look();
    const own = process.cpuUsage(from.own);
    const all = pc();
    return {
      longest_pause_ms: round(loop.max / 1e6),
      rss_mb: round(process.memoryUsage().rss / 1048576),
      hub_cpu_pct: round(((own.user + own.system) / 1000 / (now() - from.at)) * 100),
      pc_cpu_pct: round(((all.busy - from.pc.busy) / Math.max(1, all.all - from.pc.all)) * 100),
      slow,
      long,
      biggest_cart_ms: biggest,
      dishes_held: Object.keys((h.deps.state.get() as EngineState).lines).length,
    };
  };
  return {
    read,
    /** the numbers until now, and a new count from now on: no pause is lost or told twice */
    reset() {
      const until = read();
      loop.reset();
      biggest = [];
      slow = [];
      long = [];
      from = { at: now(), own: process.cpuUsage(), pc: pc() };
      return until;
    },
  };
}

export async function startHub(folder: string, ports: Ports, rush = false): Promise<{ logins: Logins; sqlite: string; reset(): HubNumbers; read(): HubNumbers; stop(): Promise<void> }> {
  const { configPath, media } = await prepare(folder, ports);
  const monoNow = (): number => Number(process.hrtime.bigint() / 1_000_000n);
  registerEngineBootSteps(monoNow);
  registerRestaurantBootSteps();
  registerPrintBootSteps();
  const snapshot = demoSnapshot(media, rush);
  const answer: ConfigFetch = { kind: 'ok', text: JSON.stringify({ data: { config: { snapshot_hash: sha256hex(canonicalJson(snapshot)), snapshot }, directory: demoDirectory() } }) };
  const h = await boot({
    configPath, wallNow: wall, monoNow, listen: true, host: cutOff(), logStream: createWriteStream(join(folder, 'hub.log')),
    configClient: { fetchConfig: async (q) => (q.config_version === 0 ? answer : { kind: 'not_modified' }), fetchMedia: async () => null },
    cloudClient: { registerHub: () => Promise.reject(new Error('no cloud')), confirmHub: () => Promise.reject(new Error('no cloud')) },
    ownerSyncClient: { reset: async () => ({ kind: 'unavailable' }), push: async () => ({ kind: 'offline' }) },
    requestRestart: () => undefined,
  });
  await configPoller(h.app).pollOnce();
  if (branchConfig()?.items.length !== 150) throw new Error('the demo restaurant was not taken by the hub: see hub.log');
  const { writer, db } = h.deps;
  writer.run((tx) =>
    tx.append(Object.entries(CODES).map(([table_id, code]) => ({ stream_type: 'table' as const, stream_id: table_id, event_type: 'TableQrCodeSet', schema_version: 1, occurred_at: tx.clock.branchNow(), actor_id: PEOPLE.cashier, device_id: 'hub-admin', payload: { table_id, code, by_staff_id: PEOPLE.cashier } }))),
  );
  const logins: Logins = {
    waiters: PEOPLE.waiters.map((staff_id) => login(h, 'tablet', `Tablet ${staff_id}`, { staff_id })),
    cashier: login(h, 'cashier_kiosk', 'Desk', { staff_id: PEOPLE.cashier }),
    pass: login(h, 'tablet', 'Pass', { staff_id: PEOPLE.pass }),
    stations: STATIONS.map((s) => ({ ...login(h, 'kds', s.name, { station_id: s.station_id }), station_id: s.station_id })),
  };
  const door = await fetch(`http://${LOCAL}:${ports.door}/q`).catch(() => null);
  if (door?.status !== 200) throw new Error('the door for the phones did not open: see hub.log');
  const sqlite = `${String(db.pragma('journal_mode', { simple: true }))}, synchronous ${['OFF', 'NORMAL', 'FULL'][db.pragma('synchronous', { simple: true }) as number] ?? '?'}`;
  return { logins, sqlite, ...meter(h), stop: () => h.stop() };
}

