// 10 T23 (A23, A23a; 03c v1.0.38 P-1): POST /admin/commands/print-key-card sends the key card straight to an active LAN
// printer over 03c's LAN transport (status read after, as the test print); nothing is written to print_jobs or any
// table; a send failure → 409 KEY_CARD_NOT_PRINTED. POST /admin/commands/confirm-key-card { last4 }: a match writes
// `key_card_printed_at` through the config writer (A9a); no match → 409 KEY_CARD_MISMATCH. The key never reaches a log.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatKeyCode, keyCodeGroups, keyCodeLast4 } from '../../src/backup/key-code';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { append as kdsAppend } from '../kds/fixtures';
import { STATUS, fakeLanPrinter, type FakeLanPrinter } from '../print/fixtures';

let hub: TestHub;
let device: { deviceId: string; token: string };
let admin: { token: string };
let noDevices: { token: string };
let configPath: string;
const cleanups: Array<() => Promise<void> | void> = [];

beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
  const directory = await aDirectory();
  directory.staff.push({ ...directory.staff.find((s) => s.staff_id === 'S_MGR')!, staff_id: 'S_NODEV', display_name: 'No devices', denied_permissions: ['manage-devices'] });
  await seedDirectory(hub, directory);
  device = pairDevice(hub, { type: 'tablet' });
  admin = openSession(hub, { kind: 'admin', staffId: 'S_MGR', deviceId: device.deviceId });
  noDevices = openSession(hub, { kind: 'admin', staffId: 'S_NODEV', deviceId: device.deviceId });
  const dir = mkdtempSync(join(tmpdir(), 'pos-keycard-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  configPath = join(dir, 'config.json');
  writeFileSync(configPath, JSON.stringify(hub.deps.config));
  hub.deps.configPath = configPath;
});
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  swapBranchConfig(null);
  await hub.close();
});

const KEY = (): Buffer => Buffer.from(hub.deps.config.backup_encryption_key!, 'base64');
const branch = (): string => hub.deps.config.provisioned!.branch_id;
function printer(printer_id: string, connection: 'lan' | 'usb', address: string, archived = false): void {
  kdsAppend(hub, [{ stream_type: 'hub', stream_id: branch(), event_type: 'PrinterSaved', payload: { printer_id, name: `Desk ${printer_id}`, connection, address, paper_width_mm: 80, archived } }], {
    actor: null,
  });
}
async function lan(status: number | null = STATUS.online): Promise<FakeLanPrinter> {
  const p = await fakeLanPrinter({ status });
  cleanups.push(() => p.close());
  return p;
}
/** an address where nothing listens (connection refused) */
async function deadAddress(): Promise<string> {
  const s = createServer();
  await new Promise<void>((resolve) => s.listen(0, '127.0.0.1', resolve));
  const port = (s.address() as { port: number }).port;
  await new Promise<void>((resolve) => s.close(() => resolve()));
  return `127.0.0.1:${port}`;
}
type Answer = { status: number; body: { data?: Record<string, unknown>; error?: { code: string; details?: Record<string, unknown> } } };
async function print(printer_id: unknown, session = admin): Promise<Answer> {
  const r = await hub.app.inject({ method: 'POST', url: '/admin/commands/print-key-card', headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token }, payload: { printer_id } });
  return { status: r.statusCode, body: r.json() };
}
let n = 0;
async function confirm(last4: string, session = admin, staffId = 'S_MGR'): Promise<Answer> {
  hub.clock.advance(1_000);
  const r = await hub.app.inject({
    method: 'POST',
    url: '/admin/commands/confirm-key-card',
    headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token },
    payload: { command_id: `cmd-kc-${++n}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'ConfirmKeyCard', payload: { last4 }, occurred_at: hub.clock.branchNow(), actor_id: staffId, device_id: device.deviceId },
  });
  return { status: r.statusCode, body: r.json() };
}
/** every row of every table, to prove a call wrote nothing */
function everyTable(): string {
  const tables = hub.deps.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).pluck().all() as string[];
  return JSON.stringify(tables.map((t) => [t, hub.deps.db.prepare(`SELECT * FROM "${t}"`).all()]));
}

describe('[10 T23, A23; 03c P-1] POST /admin/commands/print-key-card', () => {
  it('sends the card directly to the LAN printer, reads its status after, and writes no row in any table', async () => {
    const p = await lan();
    printer('PR1', 'lan', p.address);
    const before = everyTable();
    const r = await print('PR1');
    expect(r).toEqual({ status: 200, body: { data: { printed: true, status: 'clean' } } });
    const bytes = p.received().toString('latin1');
    expect(bytes).toContain('BACKUP KEY CARD');
    expect(bytes).toContain(hub.deps.config.provisioned!.branch_name);
    expect(bytes).toContain(new Date(hub.clock.branchNow() - new Date(hub.clock.branchNow()).getTimezoneOffset() * 60_000).toISOString().slice(0, 10));
    for (const g of keyCodeGroups(KEY())) expect(bytes).toContain(g);
    expect(bytes).toContain(formatKeyCode(KEY())); // the QR payload
    expect(bytes).toContain('\x10\x04\x01'); // the status read after the send
    expect(everyTable()).toBe(before);
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM print_jobs').pluck().get()).toBe(0);
  });

  it('a send failure → 409 KEY_CARD_NOT_PRINTED, nothing written', async () => {
    printer('PR1', 'lan', await deadAddress());
    const before = everyTable();
    const r = await print('PR1');
    expect(r.status).toBe(409);
    expect(r.body.error?.code).toBe('KEY_CARD_NOT_PRINTED');
    expect(r.body.error?.details).toMatchObject({ printer_id: 'PR1', error: expect.stringMatching(/^connect_failed/) });
    expect(everyTable()).toBe(before);
  });

  it('only an active LAN printer: unknown or archived → 404 PRINTER_NOT_FOUND; a USB printer → 400 VALIDATION_FAILED', async () => {
    const p = await lan();
    printer('OLD', 'lan', p.address, true);
    printer('USB1', 'usb', '/dev/usb/lp0');
    expect((await print('NOPE')).body.error?.code).toBe('PRINTER_NOT_FOUND');
    expect((await print('OLD')).body.error?.code).toBe('PRINTER_NOT_FOUND');
    const usb = await print('USB1');
    expect(usb.status).toBe(400);
    expect(usb.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'printer_id' } });
    expect((await print(42)).status).toBe(400);
    expect(p.receivedLength()).toBe(0);
  });

  it('needs manage-devices → 403 PERMISSION_DENIED, nothing sent', async () => {
    const p = await lan();
    printer('PR1', 'lan', p.address);
    const r = await print('PR1', noDevices);
    expect(r.status).toBe(403);
    expect(r.body.error?.code).toBe('PERMISSION_DENIED');
    expect(p.receivedLength()).toBe(0);
  });
});

describe('[10 T23, A23] POST /admin/commands/confirm-key-card', () => {
  it('the last 4 characters of the card (any case, O for 0) → key_card_printed_at through the config writer, only that field', async () => {
    const before = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    const r = await confirm(keyCodeLast4(KEY()).toLowerCase().replace(/0/g, 'o'));
    expect(r.status).toBe(200);
    const at = hub.clock.branchNow();
    expect(r.body.data?.result).toEqual({ key_card_printed_at: at });
    expect(JSON.parse(readFileSync(configPath, 'utf8'))).toEqual({ ...before, key_card_printed_at: at });
    expect(hub.deps.config.key_card_printed_at).toBe(at);
  });

  it('no match → 409 KEY_CARD_MISMATCH, the config untouched', async () => {
    const before = readFileSync(configPath, 'utf8');
    const last4 = keyCodeLast4(KEY());
    const wrong = (last4[0] === 'A' ? 'B' : 'A') + last4.slice(1);
    const r = await confirm(wrong);
    expect(r.status).toBe(409);
    expect(r.body.error?.code).toBe('KEY_CARD_MISMATCH');
    expect(readFileSync(configPath, 'utf8')).toBe(before);
    expect(hub.deps.config.key_card_printed_at).toBeUndefined();
  });

  it('needs manage-devices', async () => {
    const r = await confirm(keyCodeLast4(KEY()), noDevices, 'S_NODEV');
    expect(r.status).toBe(403);
    expect(hub.deps.config.key_card_printed_at).toBeUndefined();
  });
});

describe('[10 T23, A23a, §7.2] the key never reaches a log', () => {
  it('print (sent and failed), confirm (match and mismatch): no form of the key in the logs', async () => {
    const p = await lan();
    printer('PR1', 'lan', p.address);
    printer('PR2', 'lan', await deadAddress());
    expect((await print('PR1')).status).toBe(200);
    expect((await print('PR2')).status).toBe(409);
    expect((await confirm('ZZZZ')).status).toBe(409);
    expect((await confirm(keyCodeLast4(KEY()))).status).toBe(200);
    const logs = hub.logs();
    expect(logs).toContain('key_card.printed');
    expect(logs).not.toContain(hub.deps.config.backup_encryption_key!);
    expect(logs).not.toContain(KEY().toString('hex'));
    for (const g of keyCodeGroups(KEY()).slice(0, 13)) expect(logs).not.toContain(g);
  });
});
