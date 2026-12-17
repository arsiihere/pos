// ⚠️ 01a v2.15 CS-3 (with CS-2; 03a v1.2.18 LN-5; 03b v1.0.26 KQ2-2): the counter switch end to end — owner PATCH in
// the real cloud → the config snapshot → the real hub poller over HTTP applies it → the next Lassi fired at the counter
// is ~~done~~ started at its fire and done by the Pass's Ready tap (⚠️ 03a v1.2.24 LN-10). Control first: unmarked, the same Lassi is not.
import type { AddressInfo } from 'node:net';
import { nextDueAt, type EngineState } from '../../../../packages/engine/src/index';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TICK_MS } from '../../../hub/src/alerts/tick';
import { firesTick } from '../../../hub/src/engine-host/fires-tick';
import { hostFlags } from '../../../hub/src/engine-host/host-flags';
import { readOnlyDb } from '../../../hub/src/engine-host/read-only-tx';
import { branchConfig, swapBranchConfig } from '../../../hub/src/sync/branch-config-holder';
import { httpConfigClient } from '../../../hub/src/sync/config-client';
import { configPoller } from '../../../hub/src/sync/config-poller';
import { appendOrder, openDay } from '../../../hub/test/orders/fixtures';
import { COOK, cookDirectory, pairPassTablet } from '../../../hub/test/kds/fixtures';
import { createTestHub, openSession, seedDirectory, type TestHub } from '../../../hub/test/helpers/test-hub';
import { owner, restaurantFixture, seedMenu } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';

const COUNTER = 'ST-COUNTER';
const LASSI = 'IT-LASSI';

describe('[01a v2.15 CS-2, CS-3] counter switch end to end: cloud → snapshot → hub → a Lassi started at fire, Ready on the Pass', () => {
  let cloud: TestCloud;
  let base: string;
  let hub: TestHub | undefined;

  beforeAll(async () => {
    cloud = await createTestCloud();
    await cloud.app.listen({ host: '127.0.0.1', port: 0 });
    base = `http://127.0.0.1:${(cloud.app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await cloud.close();
  });
  afterEach(async () => {
    swapBranchConfig(null);
    await hub?.close();
    hub = undefined;
  });

  it('control: unmarked, the Lassi fires and waits (not done); owner switches Counter on → the next poll applies is_counter: true → the next Lassi is started at its fire (inferred), the Pass taps Ready (LN-10) and hands it over', async () => {
    const f = await restaurantFixture(cloud);
    await seedMenu(cloud.pool, f);
    const branch = f.branches[0];
    const q = (sql: string, params: unknown[] = []) => cloud.pool.query(sql, [f.tenantId, ...params]);
    // A drinks counter station (slot, unmarked) and a Lassi routed to it.
    const pass = (await q(`SELECT point_id FROM points WHERE tenant_id = $1 AND branch_id = $2 AND name = 'Pass'`, [branch])).rows[0] as { point_id: string };
    await q(
      `INSERT INTO stations (tenant_id, branch_id, station_id, point_id, name, station_type, capacity, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'Counter', 'slot', 6, 0, 0)`,
      [branch, COUNTER, pass.point_id],
    );
    await q(
      `INSERT INTO menu_items (tenant_id, item_id, category_id, name, price_minor, serve_mode, cook_time_ms, created_at, updated_at)
       VALUES ($1, $2, 'CT-1', 'Lassi', 25000, 'immediate', 60000, 0, 0)`,
      [LASSI],
    );
    await q(`INSERT INTO item_routes (tenant_id, branch_id, item_id, station_id, updated_at) VALUES ($1, $2, $3, $4, 0)`, [branch, LASSI, COUNTER]);
    await q(`UPDATE branches SET config_version = config_version + 1 WHERE tenant_id = $1 AND branch_id = $2`, [branch]);

    const h = await createTestHub({
      config: {
        cloud_base_url: base,
        provisioned: { tenant_id: f.tenantId, branch_id: branch, branch_name: 'Branch A', branch_api_key: f.branchKey, confirmed_at: 1 },
      },
      configClient: httpConfigClient(base, f.branchKey),
    });
    hub = h;
    const poller = configPoller(h.app);
    const engine = (): EngineState => h.deps.state.get() as EngineState;
    const counterOf = () => branchConfig()?.stations.find((s) => s.station_id === COUNTER)?.is_counter;

    // The fires tick as the hub runs it (01d tickPass: due on the read-only view, then intents in its own writer.run),
    // the clock moved to the engine's next due instant until the line has fired.
    const fireUntil = (id: string) => {
      for (let i = 0; i < 20 && engine().lines[id]?.fired_at == null; i += 1) {
        const now = h.clock.branchNow();
        const due = nextDueAt(engine(), now);
        if (due !== null && due > now) h.clock.set(due);
        const at = h.clock.branchNow();
        hostFlags.last_pass_ms = at - TICK_MS;
        if (firesTick.due(readOnlyDb(h.deps.db), engine(), at)) h.deps.writer.run((tx) => tx.append(firesTick.intents(tx, engine(), at)));
      }
      expect(engine().lines[id]?.fired_at, `${id} fired`).not.toBeNull();
    };
    const lassiOrder = (order_item_id: string) => appendOrder(h, { order_type: 'takeaway', lines: [{ order_item_id, item_id: LASSI }] }).order_id;

    // (1) control: the snapshot carries the station unmarked; the Lassi fires and is NOT done at its fire.
    expect((await poller.pollOnce()).outcome).toBe('applied');
    expect(counterOf()).toBe(false);
    openDay(h, { menu: branchConfig()! });
    lassiOrder('L1');
    fireUntil('L1');
    expect(engine().lines.L1!.stage).toBe('added');
    expect(engine().lines.L1!.done_at).toBeNull();

    // (2) the owner switches Counter on in the cloud; the hub's next poll applies it.
    const patched = await cloud.app.inject({ method: 'PATCH', url: `/v1/admin/branches/${branch}/stations/${COUNTER}`, ...owner(f), payload: { is_counter: true } });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json().data.station.is_counter).toBe(true);
    // The applied snapshot's hash is branch_config's pointer: config_snapshots is insert-only and keeps the old body too, and an
    // unordered read of it scans the snapshot_hash index (the lowest hash, not the applied one).
    const appliedHash = () => (h.deps.db.prepare('SELECT snapshot_hash FROM branch_config WHERE branch_id = ?').get(branch) as { snapshot_hash: string }).snapshot_hash;
    const hashBefore = appliedHash();
    expect((await poller.pollOnce()).outcome).toBe('applied');
    expect(counterOf()).toBe(true);
    expect(appliedHash()).not.toBe(hashBefore);
    expect(h.deps.db.prepare('SELECT count(*) AS n FROM config_snapshots').get()).toEqual({ n: 2 }); // both bodies kept, the new one applied
    // hub-only: the engine config never carries it (03a engine timing untouched)
    expect(JSON.stringify(engine().config?.stations.find((s: { station_id: string }) => s.station_id === COUNTER))).not.toContain('is_counter');

    // ⚠️ 03a v1.2.24 LN-10 (owner ruling 17; was: started and done at its fire): the next Lassi is started at its fire
    // (inferred), no ItemDone — it waits on the Pass for its Ready tap.
    const order_id = lassiOrder('L2');
    fireUntil('L2');
    const line = engine().lines.L2!;
    expect(line.stage).toBe('cooking');
    expect(line.started_at).toBe(line.fired_at);
    expect(line.done_at).toBeNull();
    const started = h.deps.db
      .prepare(`SELECT json_extract(payload, '$.source') AS source FROM events WHERE event_type = 'ItemStarted' AND json_extract(payload, '$.order_item_id') = 'L2'`)
      .all();
    expect(started).toEqual([{ source: 'inferred' }]);
    expect(h.deps.db.prepare(`SELECT count(*) AS n FROM events WHERE event_type = 'ItemDone'`).get()).toEqual({ n: 0 });

    // A Cook at the Pass (run-pass). The cloud's directory is already applied, so the test directory goes in above its version.
    await seedDirectory(h, await cookDirectory({ directory_version: 1_000_000 }));
    const tablet = pairPassTablet(h, { pointId: pass.point_id });
    const session = openSession(h, { kind: 'staff', staffId: COOK.staff, deviceId: tablet.deviceId });
    const cook = { token: tablet.token, sessionToken: session.token, deviceId: tablet.deviceId };
    // LN-10: the Cook taps Ready on the Lassi — DoneItem, never the early "Done already?" ask
    const tapped = await h.app.inject({
      method: 'POST',
      url: '/commands/done-item',
      headers: { authorization: `Bearer ${cook.token}`, 'x-session-token': cook.sessionToken },
      payload: {
        command_id: 'cmd-done-L2',
        tenant_id: f.tenantId,
        branch_id: branch,
        command_type: 'DoneItem',
        payload: { order_item_id: 'L2' },
        occurred_at: h.clock.branchNow(),
        actor_id: COOK.staff,
        device_id: cook.deviceId,
      },
    });
    expect(tapped.statusCode, tapped.body).toBe(200);
    expect(engine().lines.L2!.stage).toBe('done');
    const ready = await h.app.inject({
      method: 'POST',
      url: '/commands/mark-ready-to-serve',
      headers: { authorization: `Bearer ${cook.token}`, 'x-session-token': cook.sessionToken },
      payload: {
        command_id: 'cmd-ready-L2',
        tenant_id: f.tenantId,
        branch_id: branch,
        command_type: 'MarkReadyToServe',
        payload: { order_id, point_id: pass.point_id },
        occurred_at: h.clock.branchNow(),
        actor_id: COOK.staff,
        device_id: cook.deviceId,
      },
    });
    expect(ready.statusCode, ready.body).toBe(200);
  }, 60_000);
});
