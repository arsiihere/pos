// ⚠️ QA17-19 (lead ruling 9 Dec, lane dine-qa17-fix): a paid takeaway queued behind a full station (Token 7: 2 Mutton
// Karahi Full behind four cooking karahis, fire time after the day close) is never lost across the close. The real
// CloseBusinessDay closes the day before its fire time; the order stays in the engine (03a §3.3 Q13: an order with an
// unserved line is kept over the close); the clock moves on and the fires tick fires it at its due time, and the
// kitchen_tickets projection queues its kitchen print job (a printer-only station: 03c §3.3). No fix to the queue maths
// (lead: the late, not-done line keeps its slot).
import type { EngineState } from '@pos/engine';
import type { PosEvent } from '@pos/events';
import { aBranchConfigItemStock, aFireDispatched, anEngineConfigApplied } from '@pos/events/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { performance } from 'node:perf_hooks';
import { startTickLoop, TICK_MS } from '../../src/alerts/tick';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { draftOf, fakeSubmit, fakeTap, type FakeOrder } from './fakes';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;
const HOUR = 60 * MIN;
const COOK = 20 * MIN;

describe('[QA17-19] a paid takeaway whose fire time is after the day close', () => {
  let hub: TestHub | null = null;
  let stop: () => void = () => undefined;

  afterEach(async () => {
    stop();
    stop = () => undefined;
    vi.useRealTimers();
    swapBranchConfig(null);
    resetHostFlags();
    if (hub !== null) await hub.close();
    hub = null;
  });

  it('[QA17-19] Token 7 queued behind a full Karahi: the day closes before its fire time; it stays, fires at its due time and its kitchen ticket is queued', async () => {
    resetHostFlags();
    const h = await createTestHub();
    hub = h;
    h.clock.set(new Date(2026, 11, 8, 23, 0).getTime());
    const directory = await aDirectory();
    for (const role of directory.roles) role.session_idle_ttl_ms = 7 * 24 * HOUR;
    await seedDirectory(h, directory);
    const config = aBranchConfigItemStock();
    swapBranchConfig({ config, snapshotHash: 'h'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 2, appliedAt: 0 });
    const device = pairDevice(h, { type: 'tablet' });
    const admin = { device, session: openSession(h, { kind: 'admin', staffId: 'S_MGR', deviceId: device.deviceId }) };
    const engine = (): EngineState => h.deps.state.get();
    const append = (events: PosEvent[]): PosEvent[] => h.deps.writer.run((tx) => tx.append(events.map((e) => draftOf(e, tx.clock.branchNow())))).appended;
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    stop = startTickLoop(h.deps, { error: vi.fn() });
    const pass = async (at: number): Promise<void> => {
      h.clock.set(at);
      await vi.advanceTimersByTimeAsync(TICK_MS);
      await new Promise<void>((resolve) => setImmediate(resolve));
    };

    expect((await post(h, admin, 'open-business-day', 'OpenBusinessDay', 'cmd-open')).statusCode).toBe(200);
    h.clock.advance(5 * HOUR + 30 * MIN); // 4:30 AM: the rush's end (a close needs the day open a while)
    append([anEngineConfigApplied()]);
    // S1 prints (a printer-only station: Tandoor, BBQ, Handi; the Karahi of QA17-19 is the same rule)
    const hubEvent = (event_type: string, payload: Record<string, unknown>) =>
      append([{ event_id: `E-${event_type}`, stream_type: 'hub', stream_id: 'branch-1', event_type, schema_version: 1, payload } as unknown as PosEvent]);
    hubEvent('PrinterSaved', { printer_id: 'PR1', name: 'Kitchen printer', connection: 'lan', address: '192.168.1.50:9100', paper_width_mm: 80, archived: false });
    hubEvent('StationOutputSet', { station_id: 'S1', mode: 'printer', printer_id: 'PR1', show_taker: true, show_order_id: true });

    // four karahis cooking: S1 (capacity 4) is full for COOK
    const karahi = { item_id: 'I2', cook_time_ms: COOK, serve_mode: 'sync' as const };
    for (const n of [1, 2, 3, 4]) {
      const o: FakeOrder = { order_id: `B${n}`, order: { order_type: 'takeaway', table_id: null, table_key: `takeaway:B${n}`, follow_up: false, pickup_at_ms: null }, lines: [{ order_item_id: `B${n}L`, item: karahi }] };
      fakeSubmit(h.deps, o);
      append([aFireDispatched({ stream_id: 'S1', payload: { station_id: 'S1', order_item_ids: [`B${n}L`], load_id: null, due_at: h.clock.branchNow(), reason: 'scheduled' } })]);
      fakeTap(h.deps, 'start', `B${n}L`);
    }
    // Token 7: two karahis, queued until two slots free up (the station's queue maths, unchanged)
    const t7: FakeOrder = {
      order_id: 'T7',
      order: { order_type: 'takeaway', table_id: null, table_key: 'takeaway:T7', follow_up: false, pickup_at_ms: null },
      lines: [
        { order_item_id: 'T7A', item: karahi },
        { order_item_id: 'T7B', item: karahi },
      ],
    };
    fakeSubmit(h.deps, t7);
    const fireAt = Math.max(engine().lines['T7A']!.fire_ms!, engine().lines['T7B']!.fire_ms!);
    expect(fireAt).toBeGreaterThan(h.clock.branchNow() + 10 * MIN);
    expect(engine().lines['T7A']!.fired_at).toBeNull();

    // the day closes 4 minutes later, before Token 7's fire time
    h.clock.advance(4 * MIN);
    const closed = await post(h, admin, 'close-business-day', 'CloseBusinessDay', 'cmd-close');
    expect(closed.statusCode, closed.body).toBe(200);
    expect(engine().business_day?.closed_at).not.toBeNull();
    expect(engine().orders['T7']).toBeDefined(); // kept over the close (03a §3.3 Q13)
    const jobsOf = () => h.deps.db.prepare(`SELECT kind FROM print_jobs WHERE order_id = 'T7'`).pluck().all();
    expect(jobsOf()).toEqual([]);

    // the clock moves on: nothing before its due time; at it, both lines fire and the kitchen ticket is queued
    await pass(engine().lines['T7A']!.fire_ms! - MIN);
    expect(engine().lines['T7A']!.fired_at).toBeNull();
    const due = Math.max(engine().lines['T7A']!.fire_ms!, engine().lines['T7B']!.fire_ms!);
    await pass(due + TICK_MS);
    expect(engine().lines['T7A']!.fired_at).not.toBeNull();
    expect(engine().lines['T7B']!.fired_at).not.toBeNull();
    expect(engine().lines['T7A']!.fired_at!).toBeLessThanOrEqual(due + TICK_MS);
    expect(jobsOf()).toEqual(['kitchen']);
  });
});

function post(hub: TestHub, admin: { device: { deviceId: string; token: string }; session: { token: string } }, name: string, commandType: string, commandId: string) {
  return hub.app.inject({
    method: 'POST',
    url: `/admin/commands/${name}`,
    headers: { authorization: `Bearer ${admin.device.token}`, 'x-admin-session': admin.session.token },
    payload: { command_id: commandId, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: commandType, payload: {}, occurred_at: hub.clock.branchNow(), actor_id: 'S_MGR', device_id: admin.device.deviceId },
  });
}
