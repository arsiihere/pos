/// <reference types="node" />
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SnapshotBillingSchema, type BranchConfig, type RestorePrior, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { isRestoreHeld } from '../../src/billing/restore-hold';
import { clearRestoreHold, loadRestoreHold } from '../../src/restore/hold';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { endSessionNow, openSession, pairDevice, type TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import { drawerDevice, FX, post, signInOn, STAFF, startBilling, takeawayOrder, VX, voidsPost, type Reply, type Who } from '../billing/fixtures';
import { hubRestored, PRIOR } from './t15r';

// 10 v0.20 A24d, A24e, §4.2, §9, T15r: the hold and the Confirm on a hub, sales through 05's real close path
// (AddPayment + CloseSplit). Every number any hub of a row sold goes into `sold`; no number may appear twice.
// The "restore" of these rows: the hub's DB is the restored one (it holds the sales up to the backup); the old hub's
// sales after the backup are numbered as 05 numbers them (B13: gap-free from the backup's highest), so they are
// written into `sold` without being in this DB, as a lost disk loses them. A `HubRestored { hold: true }` then
// `loadRestoreHold` = A24c + A24d at boot.

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 19, 9, 0, 0);
let hub: TestHub;
let desk: Who;
let deskDevice: { deviceId: string; token: string };
let adminDevice: { deviceId: string; token: string };
let adminSession: string | null = null;
let home: string;
let sold: number[];
let seat = 0;

function billingDoc(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  return SnapshotBillingSchema.parse({ ...pk.settings, payment_modes: [pk.settings.payment_modes[0]!], jurisdiction: pk.jurisdiction, tax_profiles: [] });
}
const menu = (): BranchConfig => ({ ...voidsMenu(), billing: billingDoc() });

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'pos-t15r-'));
  mkdirSync(join(home, 'run'));
  vi.stubEnv('POS_HUB_HOME', home);
  sold = [];
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  clearRestoreHold();
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
  rmSync(home, { recursive: true, force: true });
});

async function start(): Promise<void> {
  hub = await startBilling({ open: false });
  hub.clock.set(T0);
  openDay(hub, { menu: menu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  deskDevice = drawerDevice(hub, 'Counter 1');
  desk = signInOn(hub, STAFF.manager, deskDevice);
  ok(await post(hub, desk, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  adminDevice = pairDevice(hub, { type: 'tablet' });
  adminSession = null;
}

/** an admin session now (the rows move the clock by days) */
function adminNow(): { token: string; session: string; deviceId: string } {
  if (adminSession !== null) endSessionNow(hub, adminSession);
  const s = openSession(hub, { kind: 'admin', staffId: STAFF.manager, deviceId: adminDevice.deviceId });
  adminSession = s.sessionId;
  return { token: adminDevice.token, session: s.token, deviceId: adminDevice.deviceId };
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

/** one dine-in sale through AddPayment + CloseSplit; its invoice number (or the refusal) */
async function sale(): Promise<number | Reply> {
  seat += 1;
  endSessionNow(hub, desk.sessionId);
  desk = signInOn(hub, STAFF.manager, deskDevice); // a fresh session: the rows move the clock by days
  const { order_id } = takeawayOrder(hub, { prefix: `S${seat}` });
  const view = await hub.app.inject({ method: 'GET', url: `/queries/bill?order_id=${order_id}`, headers: { authorization: `Bearer ${desk.token}`, 'x-session-token': desk.sessionToken } });
  const total = (view.json() as { data: { totals_by_mode: Array<{ mode_id: string; total_minor: number }> } }).data.totals_by_mode.find((m) => m.mode_id === 'cash')!.total_minor;
  const paid = ok(await voidsPost(hub, desk, 'add-payment', 'AddPayment', { bill_ref: { order_id }, split_no: 1, direction: 'in', mode_id: 'cash', amount_minor: total, expected_due_minor: total }));
  const closed = await voidsPost(hub, desk, 'close-split', 'CloseSplit', { bill_ref: { bill_id: paid.result!['bill_id'] as string }, split_no: 1, expected_total_minor: total });
  if (closed.status !== 200) return closed;
  const n = hub.deps.db.prepare('SELECT number FROM invoices WHERE invoice_id = ?').pluck().get(closed.result!['invoice_id']) as number;
  sold.push(n);
  return n;
}

async function sales(n: number): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const r = await sale();
    expect(typeof r, JSON.stringify(r)).toBe('number');
    out.push(r as number);
  }
  return out;
}

/** the old hub's sales after the backup, lost with its disk: B13 numbers them on from the backup's highest */
function lostSales(from: number, n: number): void {
  for (let i = 1; i <= n; i += 1) sold.push(from + i);
}

function repeats(): number[] {
  const seen = new Set<number>();
  return sold.filter((n) => (seen.has(n) ? true : (seen.add(n), false)));
}

/** A24c + A24d: the restored hub's first boot */
function restoredBoot(o: { backup_at: number; prior?: RestorePrior; restore_id?: string }): void {
  hubRestored(hub, { backup_at: o.backup_at, prior: o.prior ?? PRIOR, restore_id: o.restore_id });
  loadRestoreHold(hub.deps.db, 'branch-1');
}

let cmd = 0;
async function confirm(payload: Record<string, unknown>): Promise<{ status: number; body: { data?: { result: Record<string, unknown> }; error?: { code: string; details: Record<string, unknown> } } }> {
  cmd += 1;
  const admin = adminNow();
  const res = await hub.app.inject({
    method: 'POST',
    url: '/admin/commands/confirm-restore',
    headers: { authorization: `Bearer ${admin.token}`, 'x-admin-session': admin.session },
    payload: { command_id: `confirm-${cmd}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'ConfirmRestore', payload, occurred_at: hub.clock.branchNow(), actor_id: STAFF.manager, device_id: admin.deviceId },
  });
  return { status: res.statusCode, body: res.json() };
}

async function holdView(): Promise<Record<string, unknown>> {
  const admin = adminNow();
  const res = await hub.app.inject({ method: 'GET', url: '/admin/queries/restore-hold', headers: { authorization: `Bearer ${admin.token}`, 'x-admin-session': admin.session } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: Record<string, unknown> }).data;
}

const NONE = { highest_sale_on_paper: null, highest_credit_on_paper: null, none_found_confirmed: true };
/** the OS clock (Date.now) and a fresh cloud Date in run/clock-ok */
function osClock(at: number, o: { clockOk?: number | null } = {}): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);
  const ok = o.clockOk === undefined ? at - 60_000 : o.clockOk;
  if (ok !== null) writeFileSync(join(home, 'run', 'clock-ok'), JSON.stringify({ at: ok }));
}
const events = (type: string) => hub.deps.db.prepare('SELECT payload FROM events WHERE event_type = ? ORDER BY seq').pluck().all(type).map((p) => JSON.parse(p as string) as Record<string, unknown>);

describe('[10 A24d T15r] while held: sales refused through the real close path', () => {
  it('held → CloseSplit 409 RESTORE_HOLD, no invoice', async () => {
    await start();
    await sales(2);
    restoredBoot({ backup_at: hub.clock.branchNow() });
    expect(isRestoreHeld()).toBe(true);
    const r = (await sale()) as Reply;
    expect([r.status, r.error?.code]).toEqual([409, 'RESTORE_HOLD']);
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM invoices').pluck().get()).toBe(2);
  });
});

describe('[10 A24e T15r] Confirm', () => {
  it('not held → 409 RESTORE_NOT_HELD; nothing written', async () => {
    await start();
    osClock(T0);
    const r = await confirm(NONE);
    expect([r.status, r.body.error?.code]).toEqual([409, 'RESTORE_NOT_HELD']);
    expect(events('RestoreConfirmed')).toEqual([]);
  });

  it('HA16-1: backup 6 days old, 2 000 sales a day lost, "none found" (second confirmation) → jump 64 560 (v0.22 BR-18: 30 000 + 4 × 8 640 minutes), no number twice', async () => {
    await start();
    await sales(3);
    const backupAt = hub.clock.branchNow();
    lostSales(3, 6 * 2_000);
    restoredBoot({ backup_at: backupAt });
    hub.clock.set(backupAt + 6 * DAY);
    osClock(backupAt + 6 * DAY);
    expect(await holdView()).toMatchObject({ held: true, backup_at: backupAt, age_ms: 6 * DAY, days: 6, jump: 64_560, clock_trusted: true, old_backup: true, second_confirmation: true });
    const without = await confirm(NONE);
    expect([without.status, without.body.error?.code, without.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'old_backup_confirmed', days: 6, jump: 64_560, clock_trusted: true }]);
    expect(isRestoreHeld()).toBe(true);
    const done = await confirm({ ...NONE, old_backup_confirmed: true });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data!.result).toMatchObject({ jump: 64_560, days: 6, floors: { sale: 3 + 64_559, credit: 64_559 }, next: { sale: 64_563, credit: 64_560 } });
    expect(isRestoreHeld()).toBe(false);
    expect(events('AdvanceInvoiceNumbers')).toEqual([{ reason: 'restore', floors: { sale: 64_562, credit: 64_559 } }]);
    expect(events('RestoreConfirmed')).toEqual([{ by: STAFF.manager, floors: { sale: 64_562, credit: 64_559 }, jump: 64_560 }]);
    expect(await sales(3)).toEqual([64_563, 64_564, 64_565]);
    expect(repeats()).toEqual([]);
    expect(await holdView()).toEqual({ held: false });
  });

  it('HA16-1: backup 4 days old → jump 43 040 (v0.22 BR-18: 20 000 + 4 × 5 760 minutes); paper numbers → floors + jump over the largest', async () => {
    await start();
    await sales(2);
    const backupAt = hub.clock.branchNow();
    lostSales(2, 500);
    osClock(backupAt + 4 * DAY);
    restoredBoot({ backup_at: backupAt, prior: { sale: { max: 40, floor: null }, credit: { max: 3, floor: null }, unread: [] } });
    const done = await confirm({ highest_sale_on_paper: 502, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: true });
    expect(done.body.data!.result).toMatchObject({ jump: 43_040, floors: { sale: 502 + 43_039, credit: 3 + 43_039 } });
    expect(await sales(1)).toEqual([43_542]);
    expect(repeats()).toEqual([]);
  });

  it('null only with none_found_confirmed; a huge number needs confirm_large (422 RESTORE_CONFIRMATION_REQUIRED); Confirm twice → 409', async () => {
    await start();
    await sales(1);
    osClock(hub.clock.branchNow());
    restoredBoot({ backup_at: hub.clock.branchNow() - DAY });
    const nulls = await confirm({ highest_sale_on_paper: null, highest_credit_on_paper: null });
    expect([nulls.status, nulls.body.error?.code, nulls.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'none_found_confirmed', days: 2, jump: 15_764, clock_trusted: true }]);
    const huge = await confirm({ highest_sale_on_paper: 1 + 15_765, highest_credit_on_paper: 1 }); // BR-18: jump 10 000 + 4 × 1 441
    expect([huge.status, huge.body.error?.code, huge.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'confirm_large', days: 2, jump: 15_764, clock_trusted: true }]);
    expect(events('RestoreConfirmed')).toEqual([]);
    const done = await confirm({ highest_sale_on_paper: 15_767, highest_credit_on_paper: 1, confirm_large: true });
    expect(done.body.data!.result).toMatchObject({ jump: 15_764, floors: { sale: 15_767 + 15_763, credit: 1 + 15_763 } });
    const again = await confirm({ highest_sale_on_paper: 15_767, highest_credit_on_paper: 1, confirm_large: true });
    expect([again.status, again.body.error?.code]).toEqual([409, 'RESTORE_NOT_HELD']);
    expect(events('RestoreConfirmed')).toHaveLength(1);
  });

  it('10 v0.21 §9: one code per call, the first missing confirmation in order; a malformed payload stays 400 VALIDATION_FAILED', async () => {
    await start();
    await sales(1);
    const backupAt = hub.clock.branchNow();
    osClock(backupAt + 4 * DAY);
    restoredBoot({ backup_at: backupAt });
    const all = { highest_sale_on_paper: null, highest_credit_on_paper: 50_000 };
    const needed = async (p: Record<string, unknown>) => {
      const r = await confirm(p);
      return [r.status, r.body.error?.code, r.body.error?.details['needed']];
    };
    expect(await needed(all)).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', 'none_found_confirmed']);
    expect(await needed({ ...all, none_found_confirmed: true })).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', 'old_backup_confirmed']);
    expect(await needed({ ...all, none_found_confirmed: true, old_backup_confirmed: true })).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', 'confirm_large']);
    const bad = await confirm({ highest_sale_on_paper: 'twelve', highest_credit_on_paper: null, none_found_confirmed: true });
    expect([bad.status, bad.body.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(isRestoreHeld()).toBe(true);
    expect(events('RestoreConfirmed')).toEqual([]);
    ok2(await confirm({ ...all, none_found_confirmed: true, old_backup_confirmed: true, confirm_large: true }));
  });

  it('HA17-6: backup 6 days old, the new PC\'s clock in 2020, no internet → date question + second confirmation; jump from the latest clock', async () => {
    await start();
    await sales(2);
    const backupAt = hub.clock.branchNow();
    lostSales(2, 6 * 2_000);
    // the restored hub's clock starts at max(OS 2020, last event + 1) → just after the backup; the OS says 2020
    hub.clock.set(backupAt + 60_000);
    osClock(Date.UTC(2020, 0, 1), { clockOk: null });
    restoredBoot({ backup_at: backupAt });
    const v = await holdView();
    expect(v).toMatchObject({ held: true, clock_trusted: false, second_confirmation: true, days: 1, jump: 60_008, confirm_at: hub.clock.branchNow() }); // BR-18: 10 000 + 4 × 2 minutes; v0.23 BR-34: + 50 000 (the screen names it)
    const without = await confirm(NONE);
    expect([without.status, without.body.error?.code, without.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'old_backup_confirmed', days: 1, jump: 60_008, clock_trusted: false }]);
    expect(isRestoreHeld()).toBe(true);
    // RB-7 / the screen: the manager sets the date right before confirming (the date question), then Confirm
    hub.clock.set(backupAt + 6 * DAY);
    const done = await confirm({ ...NONE, old_backup_confirmed: true });
    expect(done.body.data!.result).toMatchObject({ jump: 114_560 }); // v0.22 BR-18: 30 000 + 4 × 8 640 minutes; v0.23 BR-34: still no clock-ok → + 50 000
    await sales(2);
    expect(repeats()).toEqual([]);
  });

  it('the latest of hub, OS and the last cloud Date: OS behind, an older clock-ok ahead of both → days from clock-ok', async () => {
    await start();
    const backupAt = hub.clock.branchNow();
    hub.clock.set(backupAt + DAY);
    osClock(backupAt, { clockOk: backupAt + 5 * DAY });
    restoredBoot({ backup_at: backupAt });
    expect(await holdView()).toMatchObject({ days: 5, jump: 103_800, clock_trusted: false }); // v0.22 BR-18: 25 000 + 4 × 7 200 minutes; v0.23 BR-34: + 50 000
  });

  it('v0.23 BR-34: the minutes also count from the newest `at` of restores.json (this PC\'s clock went back after an earlier Confirm)', async () => {
    await start();
    const backupAt = hub.clock.branchNow();
    writeFileSync(join(home, 'restores.json'), JSON.stringify([{ restore_id: 'r-0', backup_at: backupAt, floors: { sale: 1, credit: 1 }, at: backupAt + 2 * DAY }]));
    osClock(backupAt + 60_000);
    restoredBoot({ backup_at: backupAt });
    expect(await holdView()).toMatchObject({ days: 2, jump: 10_000 + 4 * 2_880, clock_trusted: true, confirm_at: backupAt + 2 * DAY });
  });

  it('HA10-2 without any sale after the restore: a spare PC with older data (to 10, prior) and the other hub\'s backup (to 13) restored → "none found" → next above 13 + the jump', async () => {
    // (T15r's 100 / 130 scaled to 10 / 13 sales through the close path)
    await start();
    await sales(13); // the other hub's backup: invoices 1 … 13
    osClock(hub.clock.branchNow());
    restoredBoot({ backup_at: hub.clock.branchNow() - DAY, prior: { sale: { max: 10, floor: null }, credit: { max: null, floor: null }, unread: [] } });
    const done = await confirm(NONE);
    expect(done.body.data!.result).toMatchObject({ jump: 15_764, floors: { sale: 13 + 15_763, credit: 15_763 } }); // BR-18: 10 000 + 4 × 1 441
    expect(await sales(1)).toEqual([13 + 15_764]);
    expect(repeats()).toEqual([]);
  });

  it('the same backup restored twice with "none found": the second hold\'s prior carries the first Confirm\'s floor → numbers stay unique', async () => {
    await start();
    await sales(2);
    const backupAt = hub.clock.branchNow();
    osClock(backupAt + DAY);
    hub.clock.set(backupAt + DAY);
    restoredBoot({ backup_at: backupAt, restore_id: 'r-1' });
    ok2(await confirm(NONE));
    const firstRun = await sales(3); // 2 + 15 764 (BR-18: 10 000 + 4 × 1 441) …
    expect(firstRun).toEqual([15_766, 15_767, 15_768]);
    // that hub is lost; the same backup (to 2) restored again: S4's prior = the lost set's max 15 768 and floor 15 765
    clearRestoreHold();
    restoredBoot({ backup_at: backupAt, restore_id: 'r-2', prior: { sale: { max: 15_768, floor: 15_765 }, credit: { max: null, floor: 15_763 }, unread: [] } });
    const second = await confirm(NONE);
    ok2(second);
    const jump = second.body.data!.result['jump'] as number;
    expect(jump).toBeGreaterThanOrEqual(15_764);
    expect(await sales(1)).toEqual([15_768 + jump]);
    expect(repeats()).toEqual([]);
  });
});

describe('[10 v0.22 BR-18 T15r] the PC restore record <home>/restores.json', () => {
  const record = (): unknown => JSON.parse(readFileSync(join(home, 'restores.json'), 'utf8'));

  it('Confirm appends { restore_id, backup_at, floors, at } in <home>, never in the data folder; each Confirm adds one', async () => {
    await start();
    await sales(2);
    const backupAt = hub.clock.branchNow();
    hub.clock.set(backupAt + DAY);
    osClock(backupAt + DAY);
    restoredBoot({ backup_at: backupAt, restore_id: 'r-1' });
    ok2(await confirm(NONE));
    expect(record()).toEqual([{ restore_id: 'r-1', backup_at: backupAt, floors: { sale: 2 + 15_763, credit: 15_763 }, at: expect.any(Number) }]); // BR-18: jump 10 000 + 4 × 1 441
    expect((record() as Array<{ at: number }>)[0]!.at).toBeGreaterThanOrEqual(backupAt + DAY);
    expect(existsSync(join(hub.deps.config.data_dir, 'restores.json'))).toBe(false);
    clearRestoreHold();
    restoredBoot({ backup_at: backupAt, restore_id: 'r-2' });
    const second = await confirm(NONE);
    ok2(second);
    expect(record()).toHaveLength(2);
    expect((record() as Array<{ restore_id: string; floors: { sale: number } }>)[1]).toMatchObject({ restore_id: 'r-2', floors: { sale: 15_765 + (second.body.data!.result['jump'] as number) - 1 } });
  });

  it('a recorded floor above everything the DB and prior know → the floor is a whole jump above it', async () => {
    await start();
    await sales(1);
    const backupAt = hub.clock.branchNow();
    writeFileSync(join(home, 'restores.json'), JSON.stringify([{ restore_id: 'r-0', backup_at: backupAt, floors: { sale: 70_000, credit: 5 }, at: backupAt }]));
    osClock(backupAt + 60_000);
    restoredBoot({ backup_at: backupAt, restore_id: 'r-1' });
    const done = await confirm(NONE);
    expect(done.body.data!.result).toMatchObject({ jump: 10_004, floors: { sale: 70_000 + 10_003, credit: 5 + 10_003 } }); // BR-18: 1 minute
    expect(await sales(1)).toEqual([80_004]);
  });

  it('a damaged record → 422 confirm_large; with it: renamed .bad-<time>, its parsable floors still count, a new record written', async () => {
    await start();
    await sales(1);
    const backupAt = hub.clock.branchNow();
    writeFileSync(join(home, 'restores.json'), '[{"restore_id":"r-0","backup_at":1,"floors":{"sale":70000,"credit":5},"at":1},{"restore_id":"r-x","floo');
    osClock(backupAt + 60_000);
    restoredBoot({ backup_at: backupAt, restore_id: 'r-1' });
    const without = await confirm(NONE);
    expect([without.status, without.body.error?.code, without.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'confirm_large', days: 1, jump: 10_004, clock_trusted: true, record_damaged: true }]); // v0.23 BR-40
    expect(readdirSync(home).filter((n) => n.startsWith('restores.json.bad-'))).toEqual([]); // a refusal changes nothing
    const done = await confirm({ ...NONE, confirm_large: true });
    expect(done.body.data!.result).toMatchObject({ floors: { sale: 70_000 + 10_003, credit: 5 + 10_003 } });
    expect(readdirSync(home).filter((n) => n.startsWith('restores.json.bad-'))).toHaveLength(1);
    expect(record()).toEqual([{ restore_id: 'r-1', backup_at: backupAt, floors: { sale: 80_003, credit: 10_008 }, at: expect.any(Number) }]);
  });
});

function ok2(r: { status: number; body: unknown }): void {
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}
