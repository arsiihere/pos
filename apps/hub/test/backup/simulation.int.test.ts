/// <reference types="node" />
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackupLedger, runBackup } from '../../src/backup/nightly';
import { pairTimeOf } from '../../src/backup/schedule';
import { createBackupScheduler } from '../../src/backup/service';
import { verifyBackup } from '../../src/backup/verify';
import { FakeHost } from '../../src/host/fake';
import { createTestHub, type TestHub } from '../helpers/test-hub';

// 10 v0.20 T13 (HA16-2 scenario B, HA17-4, HA17-8, HA18-4): the schedule as a pure simulation over an injected clock,
// with the real run (pair, encryption, verify, events, pruning) on a test hub. The PC is switched on 15 min before
// opening and off 20 min after the day close (owner 2026-12-18); every power-on is a new scheduler (boot step 8).
// Opening hours 12–23; the day is opened right after the boot check; no 30-min pause while open.
const H = 3_600_000;
const MIN = 60_000;
const KEY = Buffer.alloc(32, 1);
const DAY0 = new Date('2027-01-01T00:00:00').getTime();
const hubs: TestHub[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const h of hubs.splice(0)) await h.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

interface Sim {
  h: TestHub;
  host: FakeHost;
  backupDir: string;
  usbRoot: string;
  runs: Array<{ at: number }>;
  dayOpen: boolean;
  lastPerson: number;
}

async function setup(): Promise<Sim> {
  const backupDir = join(mkdtempSync(join(tmpdir(), 'pos-sim-')), 'backups');
  const usbRoot = mkdtempSync(join(tmpdir(), 'pos-sim-usb-'));
  dirs.push(join(backupDir, '..'), usbRoot);
  const host = new FakeHost({ ipv4: ['192.168.10.2'], backupVolume: usbRoot });
  const h = await createTestHub({ config: { backup_dir: backupDir }, host });
  hubs.push(h);
  h.clock.set(DAY0);
  const sim: Sim = { h, host, backupDir, usbRoot, runs: [], dayOpen: false, lastPerson: DAY0 - 24 * H };
  append(sim, 'HubStarted', { hub_down_at: null, hub_up_at: DAY0, events_replayed: 0, missed_fires: 0, boot_ms: 1 }); // a real hub has HubProvisioned
  return sim;
}

function append(sim: Sim, event_type: string, payload: Record<string, unknown>): void {
  sim.h.deps.writer.run((tx) => {
    tx.append([{ stream_type: 'hub', stream_id: 'branch-1', event_type, schema_version: event_type === 'BusinessDayOpened' ? 2 : 1, payload, occurred_at: sim.h.clock.branchNow(), actor_id: 'S_MGR', device_id: 'D1' }]);
  });
  sim.lastPerson = sim.h.clock.branchNow();
}

/** One power-on: boot check, then a tick every 10 min until the PC goes off; `close` closes the day at 23:00. */
async function day(sim: Sim, d: number, o: { close: boolean; usb: (now: number) => boolean; bootAt?: [number, number] }): Promise<void> {
  const clock = sim.h.clock;
  const t = (hh: number, mm: number): number => DAY0 + d * 24 * H + hh * H + mm * MIN;
  const boot = o.bootAt === undefined ? t(11, 45) : t(...o.bootAt);
  clock.set(boot);
  const ledger = createBackupLedger(sim.h.deps.db, sim.h.deps.writer, 'branch-1');
  const s = createBackupScheduler({
    ledger,
    now: () => clock.branchNow(),
    maintenanceHour: () => 4,
    openingHours: () => ({ opens: 12, closes: 23 }),
    // A15b: idle < 30 → no; no day open → ok; else day_open (maintenance hour is when the PC is off)
    quietOk: () => clock.branchNow() - sim.lastPerson >= 30 * MIN && !sim.dayOpen,
    probeUsb: () => sim.host.findBackupVolume().then((v) => v !== null),
    run: (plan) => {
      sim.runs.push({ at: clock.branchNow() });
      return runBackup(
        {
          db: sim.h.deps.db,
          writer: sim.h.deps.writer,
          clock,
          config: sim.h.deps.config,
          host: sim.host,
          branchId: 'branch-1',
          ledger,
          iv: () => sim.h.deps.secrets.bytes(12),
          verify: (file, minSeq) => verifyBackup({ file, key: KEY, dataDir: sim.h.deps.config.data_dir, minSeq, now: clock.branchNow() }),
          sleep: async () => undefined,
        },
        plan,
      );
    },
  });
  const usbAt = (): void => {
    sim.host.backupVolume = o.usb(clock.branchNow()) ? sim.usbRoot : null;
  };
  usbAt();
  await s.tick({ atBoot: true });
  if (!sim.dayOpen) {
    clock.set(boot + MIN);
    const date = new Date(clock.branchNow());
    append(sim, 'BusinessDayOpened', { business_date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`, stock_units: {}, draws: {} });
    sim.dayOpen = true;
  }
  for (let now = boot + 10 * MIN; now < t(23, 0); now += 10 * MIN) {
    clock.set(now);
    sim.lastPerson = now; // a working restaurant: never 30 idle minutes
    usbAt();
    await s.tick();
  }
  clock.set(t(23, 0));
  if (o.close) {
    append(sim, 'BusinessDayClosed', {});
    sim.dayOpen = false;
    await s.dayClosed();
  }
  for (const mm of [10, 20]) {
    clock.set(t(23, mm));
    await s.tick();
  }
  await s.idle();
}

const completed = (sim: Sim, destination: 'local' | 'usb'): PosEvent[] =>
  sim.h.published.flat().filter((e) => e.event_type === 'BackupCompleted' && (e.payload as { destination: string }).destination === destination);

describe('[10 T13] 60-day schedule simulation', () => {
  it('scenario B + HA17-4: a backup every day; USB missing from day 10 → ≤ 4 runs a day, kept local pairs span ≥ 5 business days; the stick returns → the newest local pair is copied', async () => {
    const sim = await setup();
    const returns = DAY0 + 55 * 24 * H + 15 * H; // day 55, 15:00
    const usb = (now: number): boolean => now < DAY0 + 10 * 24 * H || now >= returns;
    for (let d = 0; d < 60; d += 1) await day(sim, d, { close: true, usb });
    // a backup every day, right after the close
    const local = completed(sim, 'local').map((e) => pairTimeOf((e.payload as { file: string }).file)!);
    for (let d = 0; d < 60; d += 1) expect(local.some((t) => t >= DAY0 + d * 24 * H && t < DAY0 + (d + 1) * 24 * H), `day ${d}`).toBe(true);
    // ≤ 4 runs per calendar day
    const perDay = new Map<number, number>();
    for (const r of sim.runs) perDay.set(Math.floor((r.at - DAY0) / (24 * H)), (perDay.get(Math.floor((r.at - DAY0) / (24 * H))) ?? 0) + 1);
    expect(Math.max(...perDay.values())).toBeLessThanOrEqual(4);
    // the local pairs kept span ≥ 5 business days (7 here: one per closed day)
    const kept = readdirSync(sim.backupDir).filter((f) => f.endsWith('.sqlite.enc'));
    const keptDays = new Set(kept.map((f) => new Date(pairTimeOf(f)!).toDateString()));
    expect(keptDays.size).toBeGreaterThanOrEqual(5);
    expect(kept.length).toBe(readdirSync(sim.backupDir).filter((f) => f.endsWith('.config.enc')).length);
    // the stick came back on day 55 at 15:00: within the hour the newest local pair (day 54's close) is copied
    const back = completed(sim, 'usb').find((e) => e.recorded_at >= returns)!;
    expect(back.recorded_at - returns).toBeLessThanOrEqual(H);
    const newestLocalThen = completed(sim, 'local').filter((e) => e.recorded_at <= back.recorded_at).at(-1)!;
    expect((back.payload as { file: string }).file).toBe((newestLocalThen.payload as { file: string }).file);
  }, 120_000);

  it('HA17-8 + HA18-4: a day never closed → a backup at each boot, gaps ≤ 24 h + the closed hours; 10 open days → 7 pairs kept, the oldest 6 days old', async () => {
    const sim = await setup();
    for (let d = 0; d < 10; d += 1) await day(sim, d, { close: false, usb: () => true });
    const times = completed(sim, 'local').map((e) => pairTimeOf((e.payload as { file: string }).file)!);
    expect(times).toHaveLength(10);
    for (let i = 1; i < times.length; i += 1) expect(times[i]! - times[i - 1]!).toBeLessThanOrEqual(24 * H + 13 * H);
    const kept = readdirSync(sim.backupDir).filter((f) => f.endsWith('.sqlite.enc')).map((f) => pairTimeOf(f)!).sort((a, b) => a - b);
    expect(kept).toHaveLength(7);
    expect(new Date(kept[0]!).getDate()).toBe(new Date(DAY0 + 3 * 24 * H).getDate()); // day 9 − 6
    expect(readdirSync(join(sim.usbRoot, 'pos-backups')).filter((f) => f.endsWith('.sqlite.enc'))).toHaveLength(7);
  }, 120_000);

  it('BR-1 (A22a): a day never closed + a mid-day catch-up (the PC on at 18:00 one day) → a backup at the next boot all the same; gaps ≤ 24 h + the closed hours', async () => {
    const sim = await setup();
    for (let d = 0; d < 10; d += 1) await day(sim, d, { close: false, usb: () => true, ...(d === 3 ? { bootAt: [18, 0] as [number, number] } : {}) });
    const times = completed(sim, 'local').map((e) => pairTimeOf((e.payload as { file: string }).file)!);
    expect(times.some((t) => t === DAY0 + 3 * 24 * H + 18 * H)).toBe(true); // the mid-day catch-up ran
    expect(times.some((t) => t >= DAY0 + 4 * 24 * H && t < DAY0 + 5 * 24 * H), 'day 4 boot').toBe(true);
    for (let i = 1; i < times.length; i += 1) expect(times[i]! - times[i - 1]!, `gap ${i}`).toBeLessThanOrEqual(24 * H + 13 * H);
  }, 120_000);
});
