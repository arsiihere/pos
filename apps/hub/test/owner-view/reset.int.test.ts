// 07 v0.9.3 §6.2 (C-5, N-2, N-3, Y-2), T26: POST /admin/owner-sync/reset — a dedicated admin route (close-business-day)
// under the FIFO mutex shared with the push: wait ≤ 25 s, await the cloud reset (20 s bound), then one writer.run:
// OwnerSyncReset + owner_sync_state upsert + clear pushed_hash / push_error. Cloud down → 503, nothing changes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnerResetResult, OwnerSyncClient } from '../../src/owner-view/cloud-client';
import { ownerSync, RESET_WAIT_MS } from '../../src/owner-view/sync';
import { aDirectory } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

let hub: TestHub;
let device: { deviceId: string; token: string };
let admin: { token: string };
let noClose: { token: string };
let cloud: { answers: OwnerResetResult[]; calls: number; hold: Promise<void> | null };

function fakeCloud(): OwnerSyncClient {
  return {
    async reset() {
      cloud.calls += 1;
      if (cloud.hold !== null) await cloud.hold;
      return cloud.answers.shift() ?? { kind: 'unavailable' };
    },
    push: async () => ({ kind: 'offline' }),
  };
}

beforeEach(async () => {
  cloud = { answers: [], calls: 0, hold: null };
  hub = await createTestHub({ provisioned: true, ownerSyncClient: fakeCloud() });
  const directory = await aDirectory();
  directory.staff.push({ ...directory.staff.find((s) => s.staff_id === 'S_MGR')!, staff_id: 'S_NOCLOSE', display_name: 'No close', denied_permissions: ['close-business-day'] });
  await seedDirectory(hub, directory);
  device = pairDevice(hub, { type: 'tablet' });
  admin = openSession(hub, { kind: 'admin', staffId: 'S_MGR', deviceId: device.deviceId });
  noClose = openSession(hub, { kind: 'admin', staffId: 'S_NOCLOSE', deviceId: device.deviceId });
});
afterEach(async () => {
  vi.useRealTimers();
  await hub.close();
});

const press = (session: { token: string } = admin) =>
  hub.app.inject({ method: 'POST', url: '/admin/owner-sync/reset', headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token } });
const state = () => hub.deps.db.prepare('SELECT generation, status, status_at, last_ok_at FROM owner_sync_state').all();
const resets = () => hub.deps.db.prepare("SELECT actor_staff_id, detail_json FROM audit_entries WHERE action = 'owner_sync_reset' ORDER BY seq").all() as Array<{ actor_staff_id: string | null; detail_json: string }>;

function ownerDay(id: string): void {
  hub.deps.db
    .prepare(
      `INSERT INTO owner_days (business_day_id, business_date, open_seq, opened_at, closed, schema_version, doc_json, doc_hash, built_seq, built_at, pushed_hash, pushed_at, push_error, push_error_at)
       VALUES (?, '2026-12-01', 1, 1, 1, 1, '{}', 'h1', 1, 1, 'h1', 1, 'DOC_INVALID', 1)`,
    )
    .run(id);
}

describe('[07 §6.2, T26] Reset owner sync', () => {
  it('close-business-day: the cloud generation lands in one transaction (event, state, cleared push columns); audited', async () => {
    ownerDay('BD_1');
    cloud.answers.push({ kind: 'ok', generation: 4 });
    const r = await press();
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ data: { generation: 4 } });
    expect(state()).toEqual([{ generation: 4, status: 'ok', status_at: hub.clock.branchNow(), last_ok_at: null }]);
    expect(hub.deps.db.prepare('SELECT pushed_hash, push_error, push_error_at FROM owner_days').all()).toEqual([{ pushed_hash: null, push_error: null, push_error_at: null }]);
    expect(resets()).toEqual([{ actor_staff_id: 'S_MGR', detail_json: JSON.stringify({ generation: 4, reason: 'admin', envelope_actor_id: 'S_MGR' }) }]);
  });

  it('statements: the single-append pin (24 + its audit row = 25) + the state upsert + the owner_days update = 27', async () => {
    cloud.answers.push({ kind: 'ok', generation: 2 });
    const counter = statementCounter(hub.deps.db);
    await ownerSync(hub.app).reset({ reason: 'admin', actor_id: 'S_MGR', device_id: device.deviceId });
    expect(counter.count).toBe(31); // ⚠️ 15 v0.3 §5: + 1, the `purchase` checkpoint UPDATE; ⚠️ 14 v0.3 §5: + 1, the `suppliers` checkpoint UPDATE; ⚠️ 12 v1.3 §5: + 1, the `delivery` checkpoint UPDATE (00 M48, one per registered projection per append); ⚠️ 13 v1.1 §5: + 1, the `customers` checkpoint UPDATE (00 M48, one per registered projection per append)
  });

  it('without close-business-day → 403 and the cloud is never called', async () => {
    cloud.answers.push({ kind: 'ok', generation: 4 });
    const r = await press(noClose);
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('PERMISSION_DENIED');
    expect(cloud.calls).toBe(0);
    expect(state()).toEqual([]);
  });

  it('cloud unreachable → 503 SERVICE_UNAVAILABLE and nothing changes', async () => {
    ownerDay('BD_1');
    const r = await press();
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe('SERVICE_UNAVAILABLE');
    expect(state()).toEqual([]);
    expect(resets()).toEqual([]);
    expect(hub.deps.db.prepare('SELECT pushed_hash, push_error FROM owner_days').all()).toEqual([{ pushed_hash: 'h1', push_error: 'DOC_INVALID' }]);
  });

  it('a double press makes two resets in order; the hub ends on the last value', async () => {
    cloud.answers.push({ kind: 'ok', generation: 5 }, { kind: 'ok', generation: 6 });
    const [a, b] = await Promise.all([press(), press()]);
    expect([a.json(), b.json()]).toEqual([{ data: { generation: 5 } }, { data: { generation: 6 } }]);
    expect(state()).toMatchObject([{ generation: 6, status: 'ok' }]);
    expect(resets().map((x) => (JSON.parse(x.detail_json) as { generation: number }).generation)).toEqual([5, 6]);
  });

  it('a push holding the mutex past 25 s → the reset answers 503 and changes nothing (fake timers)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let release!: () => void;
    const held = ownerSync(hub.app).mutex.run(60_000, () => new Promise<void>((r) => (release = r)));
    cloud.answers.push({ kind: 'ok', generation: 9 });
    const pending = press();
    await vi.advanceTimersByTimeAsync(RESET_WAIT_MS);
    const r = await pending;
    expect(r.statusCode).toBe(503);
    expect(cloud.calls).toBe(0);
    expect(state()).toEqual([]);
    release();
    await held;
  });

  it('no command route writes a generation: /admin/commands/record-owner-sync-reset → 404', async () => {
    const r = await hub.app.inject({ method: 'POST', url: '/admin/commands/record-owner-sync-reset', headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': admin.token }, payload: { generation: 99 } });
    expect(r.statusCode).toBe(404);
    expect(state()).toEqual([]);
  });

  it('a reset on a row in another status sets status ok and moves status_at; an ok row keeps its status_at', async () => {
    hub.deps.db.prepare("INSERT INTO owner_sync_state (k, generation, status, status_at, last_ok_at) VALUES (1, 2, 'reset_required', 10, 5)").run();
    cloud.answers.push({ kind: 'ok', generation: 3 }, { kind: 'ok', generation: 4 });
    await press();
    expect(state()).toEqual([{ generation: 3, status: 'ok', status_at: hub.clock.branchNow(), last_ok_at: 5 }]);
    hub.deps.db.prepare('UPDATE owner_sync_state SET status_at = 77').run();
    await press();
    expect(state()).toEqual([{ generation: 4, status: 'ok', status_at: 77, last_ok_at: 5 }]);
  });
});
