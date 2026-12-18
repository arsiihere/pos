/// <reference types="node" />
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

  it('HA16-1: backup 6 days old, 2 000 sales a day lost, "none found" (second confirmation) → jump 30 000, no number twice', async () => {
    await start();
    await sales(3);
    const backupAt = hub.clock.branchNow();
    lostSales(3, 6 * 2_000);
    restoredBoot({ backup_at: backupAt });
    hub.clock.set(backupAt + 6 * DAY);
    osClock(backupAt + 6 * DAY);
    expect(await holdView()).toMatchObject({ held: true, backup_at: backupAt, age_ms: 6 * DAY, days: 6, jump: 30_000, clock_trusted: true, old_backup: true, second_confirmation: true });
    const without = await confirm(NONE);
    expect([without.status, without.body.error?.code, without.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'old_backup_confirmed', days: 6, jump: 30_000, clock_trusted: true }]);
    expect(isRestoreHeld()).toBe(true);
    const done = await confirm({ ...NONE, old_backup_confirmed: true });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.data!.result).toMatchObject({ jump: 30_000, days: 6, floors: { sale: 3 + 29_999, credit: 29_999 }, next: { sale: 30_003, credit: 30_000 } });
    expect(isRestoreHeld()).toBe(false);
    expect(events('AdvanceInvoiceNumbers')).toEqual([{ reason: 'restore', floors: { sale: 30_002, credit: 29_999 } }]);
    expect(events('RestoreConfirmed')).toEqual([{ by: STAFF.manager, floors: { sale: 30_002, credit: 29_999 }, jump: 30_000 }]);
    expect(await sales(3)).toEqual([30_003, 30_004, 30_005]);
    expect(repeats()).toEqual([]);
    expect(await holdView()).toEqual({ held: false });
  });

  it('HA16-1: backup 4 days old → jump 20 000; paper numbers → floors + jump over the largest', async () => {
    await start();
    await sales(2);
    const backupAt = hub.clock.branchNow();
    lostSales(2, 500);
    osClock(backupAt + 4 * DAY);
    restoredBoot({ backup_at: backupAt, prior: { sale: { max: 40, floor: null }, credit: { max: 3, floor: null }, unread: [] } });
    const done = await confirm({ highest_sale_on_paper: 502, highest_credit_on_paper: null, none_found_confirmed: true, old_backup_confirmed: true });
    expect(done.body.data!.result).toMatchObject({ jump: 20_000, floors: { sale: 502 + 19_999, credit: 3 + 19_999 } });
    expect(await sales(1)).toEqual([20_502]);
    expect(repeats()).toEqual([]);
  });

  it('null only with none_found_confirmed; a huge number needs confirm_large (422 RESTORE_CONFIRMATION_REQUIRED); Confirm twice → 409', async () => {
    await start();
    await sales(1);
    osClock(hub.clock.branchNow());
    restoredBoot({ backup_at: hub.clock.branchNow() - DAY });
    const nulls = await confirm({ highest_sale_on_paper: null, highest_credit_on_paper: null });
    expect([nulls.status, nulls.body.error?.code, nulls.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'none_found_confirmed', days: 2, jump: 10_000, clock_trusted: true }]);
    const huge = await confirm({ highest_sale_on_paper: 1 + 10_001, highest_credit_on_paper: 1 });
    expect([huge.status, huge.body.error?.code, huge.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'confirm_large', days: 2, jump: 10_000, clock_trusted: true }]);
    expect(events('RestoreConfirmed')).toEqual([]);
    const done = await confirm({ highest_sale_on_paper: 10_002, highest_credit_on_paper: 1, confirm_large: true });
    expect(done.body.data!.result).toMatchObject({ jump: 10_000, floors: { sale: 20_001, credit: 10_000 } });
    const again = await confirm({ highest_sale_on_paper: 10_002, highest_credit_on_paper: 1, confirm_large: true });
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
    expect(v).toMatchObject({ held: true, clock_trusted: false, second_confirmation: true, days: 1, jump: 10_000, confirm_at: hub.clock.branchNow() });
    const without = await confirm(NONE);
    expect([without.status, without.body.error?.code, without.body.error?.details]).toEqual([422, 'RESTORE_CONFIRMATION_REQUIRED', { needed: 'old_backup_confirmed', days: 1, jump: 10_000, clock_trusted: false }]);
    expect(isRestoreHeld()).toBe(true);
    // RB-7 / the screen: the manager sets the date right before confirming (the date question), then Confirm
    hub.clock.set(backupAt + 6 * DAY);
    const done = await confirm({ ...NONE, old_backup_confirmed: true });
    expect(done.body.data!.result).toMatchObject({ jump: 30_000 });
    await sales(2);
    expect(repeats()).toEqual([]);
  });

  it('the latest of hub, OS and the last cloud Date: OS behind, an older clock-ok ahead of both → days from clock-ok', async () => {
    await start();
    const backupAt = hub.clock.branchNow();
    hub.clock.set(backupAt + DAY);
    osClock(backupAt, { clockOk: backupAt + 5 * DAY });
    restoredBoot({ backup_at: backupAt });
    expect(await holdView()).toMatchObject({ days: 5, jump: 25_000, clock_trusted: false });
  });

  it('HA10-2 without any sale after the restore: a spare PC with older data (to 10, prior) and the other hub\'s backup (to 13) restored → "none found" → next above 13 + 9 999', async () => {
    // (T15r's 100 / 130 scaled to 10 / 13 sales through the close path)
    await start();
    await sales(13); // the other hub's backup: invoices 1 … 13
    osClock(hub.clock.branchNow());
    restoredBoot({ backup_at: hub.clock.branchNow() - DAY, prior: { sale: { max: 10, floor: null }, credit: { max: null, floor: null }, unread: [] } });
    const done = await confirm(NONE);
    expect(done.body.data!.result).toMatchObject({ floors: { sale: 13 + 9_999, credit: 9_999 } });
    expect(await sales(1)).toEqual([13 + 10_000]);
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
    const firstRun = await sales(3); // 10 002 …
    expect(firstRun[0]).toBe(10_002);
    // that hub is lost; the same backup (to 2) restored again: S4's prior = the lost set's max 10 004 and floor 10 001
    clearRestoreHold();
    restoredBoot({ backup_at: backupAt, restore_id: 'r-2', prior: { sale: { max: 10_004, floor: 10_001 }, credit: { max: null, floor: 9_999 }, unread: [] } });
    ok2(await confirm(NONE));
    expect(await sales(1)).toEqual([10_004 + 10_000]);
    expect(repeats()).toEqual([]);
  });
});

function ok2(r: { status: number; body: unknown }): void {
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}
