// 08 v1.4 Part C C8 (Part D Dp-22), §7 Memory / Logging; C§11 task 4 (08c plan k1): test #25, the module-08 CostInputs
// memo (apps/hub/src/inventory/inputs.ts). `buildCostInputs` is spied (the real one runs). A probe bill-close appender
// (05 Q-1 registry) asks the memo for `currentConfigEntry()?.config` as b1's appender will, inside the close.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCostInputs, type CostInputs } from '@pos/domain';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerBillCloseAppender, resetBillCloseAppenders } from '../../src/billing/close-hooks';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { costInputsFor } from '../../src/inventory/inputs';
import { type BootHandle } from '../../src/lib/boot';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { configPoller } from '../../src/sync/config-poller';
import { createLogCapture } from '../helpers/log-capture';
import { stubConfigCloud, type StubConfigCloud } from '../helpers/stub-config-cloud';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { dineInBill, startKit, type Kit } from './fixtures/bills';
import { VX } from '../billing/fixtures';
import { bootProvisioned } from '../helpers/provisioned-db';

vi.mock('@pos/domain', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@pos/domain')>();
  return { ...actual, buildCostInputs: vi.fn(actual.buildCostInputs) };
});
const build = vi.mocked(buildCostInputs);

const BRANCH = 'branch-1';
const CONFIRMED = { tenant_id: 'tenant-a', branch_id: BRANCH, branch_name: 'Main', branch_api_key: 'key-1', confirmed_at: 1 };
const stockItem = (id: string) => ({ stock_item_id: id, kind: 'ingredient', name: `Item ${id}`, code: null, stock_unit: 'g', cost_category: 'meat', is_a_item: false });
/** A snapshot with an `inventory` key: `items` stock items and one malformed element (dropped). */
const withInventory = (config_version: number, items: number) =>
  ({ ...aBranchConfig({ branch_id: BRANCH, config_version }), inventory: { items: [...Array.from({ length: items }, (_, i) => stockItem(`SI${i}`)), { bad: true }], units: [], prices: [], yields: [], recipes: [] } }) as unknown as Record<string, unknown>;

const cleanups: Array<() => unknown> = [];
let kit: Kit | undefined;

beforeEach(() => {
  build.mockClear();
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  resetBillCloseAppenders();
  resetFiscalAdapters();
  swapBranchConfig(null);
  await kit?.hub.close();
  kit = undefined;
  build.mockReset();
  build.mockImplementation((await vi.importActual<typeof import('@pos/domain')>('@pos/domain')).buildCostInputs);
});

/** The `sale_cost.inputs_built` / `inputs_failed` log lines. */
const lines = (text: string, msg: string) =>
  text
    .split('\n')
    .filter((l) => l.includes(`"${msg}"`))
    .map((l) => JSON.parse(l) as Record<string, unknown>);

async function provisionedHub(): Promise<{ hub: TestHub; cloud: StubConfigCloud }> {
  const cloud = stubConfigCloud();
  const hub = await createTestHub({ configClient: cloud, config: { provisioned: { ...CONFIRMED } } });
  cleanups.push(() => hub.close());
  return { hub, cloud };
}

/** As b1's appender will: one memo lookup inside the close, recording the builds it caused. */
function probeCloses(): number[] {
  const builds: number[] = [];
  registerBillCloseAppender(() => {
    const before = build.mock.calls.length;
    costInputsFor(currentConfigEntry()?.config ?? null);
    builds.push(build.mock.calls.length - before);
    return [];
  });
  return builds;
}

describe('[08c C8] CostInputs memo (inventory/inputs.ts)', () => {
  it('[08c #25] warmed in onCommit with the hook\'s next config (after COMMIT, before the poller\'s swap): the first lookup after an apply is a hit — fails if warmed from currentConfigEntry() (T-1); logged once per apply', async () => {
    const { hub, cloud } = await provisionedHub();
    const seen: Array<{ inTransaction: boolean; swapped: unknown }> = [];
    const actual = await vi.importActual<typeof import('@pos/domain')>('@pos/domain');
    build.mockImplementation((source) => {
      seen.push({ inTransaction: hub.deps.db.inTransaction, swapped: branchConfig() });
      return actual.buildCostInputs(source);
    });

    cloud.respondWithSnapshot(withInventory(3, 2));
    expect((await configPoller(hub.app).pollOnce()).outcome).toBe('applied');
    expect(build).toHaveBeenCalledTimes(1);
    expect(build).toHaveBeenCalledWith(branchConfig()!.inventory);
    // after COMMIT, before the poller's own swap (registered after the hooks): prev is still current there
    expect(seen).toEqual([{ inTransaction: false, swapped: null }]);
    const first = build.mock.results[0]!.value as CostInputs;
    expect(first.items.size).toBe(2);
    expect(costInputsFor(currentConfigEntry()!.config)).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);

    // a second apply: warmed with v4's object, while v3 is still current in the callback
    cloud.respondWithSnapshot(withInventory(4, 3));
    expect((await configPoller(hub.app).pollOnce()).outcome).toBe('applied');
    expect(build).toHaveBeenCalledTimes(2);
    expect(seen[1]).toEqual({ inTransaction: false, swapped: expect.objectContaining({ config_version: 3 }) });
    expect(costInputsFor(currentConfigEntry()!.config)).toBe(build.mock.results[1]!.value);
    expect(build).toHaveBeenCalledTimes(2);

    // §7 Logging: once per apply, ids and counts only
    const built = lines(hub.logs(), 'sale_cost.inputs_built');
    expect(built.map((l) => ({ snapshot_hash: l.snapshot_hash, items: l.items, dropped: l.dropped }))).toEqual([
      { snapshot_hash: expect.stringMatching(/^[0-9a-f]{64}$/), items: 2, dropped: 1 },
      { snapshot_hash: currentConfigEntry()!.snapshotHash, items: 3, dropped: 1 },
    ]);
    expect(hub.logs()).not.toContain('Item SI0');
  });

  it('[08c #25] not built inside the first close; two bill closes → no buildCostInputs in either', async () => {
    kit = await startKit(); // openDay applies the menu through the config hooks, then swaps it in (the poller's order)
    expect(build).toHaveBeenCalledTimes(1);
    const builds = probeCloses();
    await dineInBill(kit, { prefix: 'C1', lines: 1 });
    await dineInBill(kit, { prefix: 'C2', lines: 1, table_id: VX.tables.T6 });
    expect(builds).toEqual([0, 0]);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('[08c C8] not configured (no `inventory` key): inputs with no items; no config at all: the same, never cached by null', async () => {
    const { hub, cloud } = await provisionedHub();
    expect(costInputsFor(null).items.size).toBe(0);
    cloud.respondWithSnapshot(aBranchConfig({ branch_id: BRANCH, config_version: 3 }) as unknown as Record<string, unknown>);
    build.mockClear();
    expect((await configPoller(hub.app).pollOnce()).outcome).toBe('applied');
    expect(build).toHaveBeenCalledWith(undefined);
    const inputs = costInputsFor(branchConfig());
    expect(inputs.items.size).toBe(0);
    expect(build).toHaveBeenCalledTimes(1);
    expect(lines(hub.logs(), 'sale_cost.inputs_built').map((l) => [l.items, l.dropped])).toEqual([[0, 0]]);
  });

  it('[08c #25] a buildCostInputs that throws in the warm-up: the apply stays committed, logged, a close answers 200 and builds lazily once (n-3)', async () => {
    const { hub, cloud } = await provisionedHub();
    build.mockImplementationOnce(() => {
      throw new Error('costing bug');
    });
    cloud.respondWithSnapshot(withInventory(3, 2));
    expect((await configPoller(hub.app).pollOnce()).outcome).toBe('applied');
    expect(branchConfig()?.config_version).toBe(3);
    expect(hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'BranchConfigApplied'`).pluck().get()).toBe(1);
    expect(lines(hub.logs(), 'sale_cost.inputs_failed')).toHaveLength(1);
    expect(hub.logs()).not.toContain('config apply failed');
    expect(lines(hub.logs(), 'sale_cost.inputs_built')).toHaveLength(0);
    // the next lookup builds lazily, once
    const lazy = costInputsFor(currentConfigEntry()!.config);
    expect(lazy.items.size).toBe(2);
    expect(costInputsFor(currentConfigEntry()!.config)).toBe(lazy);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('[08c #25] a throwing warm-up on the kit: the apply commits, the first close answers 200 and builds lazily, the second does not', async () => {
    build.mockImplementationOnce(() => {
      throw new Error('costing bug');
    });
    kit = await startKit();
    expect(branchConfig()).not.toBeNull();
    expect(lines(kit.hub.logs(), 'sale_cost.inputs_failed')).toHaveLength(1);
    resetBillCloseAppenders(); // ⚠️ 08c §4.5 Q-2 (run 2 n-11): the probe stands in for b1's lookup, so b1's own is off
    const builds = probeCloses();
    const first = await dineInBill(kit, { prefix: 'L1', lines: 1 });
    expect(first.closes.map((r) => r.status)).toEqual([200]);
    await dineInBill(kit, { prefix: 'L2', lines: 1, table_id: VX.tables.T6 });
    expect(builds).toEqual([1, 0]);
  });
});

describe('[08c C8] CostInputs memo at boot', () => {
  function writeConfig(): { path: string; cleanup: () => void } {
    const dir = mkdtempSync(join(tmpdir(), 'pos-inputs-'));
    const dataDir = join(dir, 'data');
    const backupDir = join(dir, 'backup');
    mkdirSync(dataDir);
    mkdirSync(backupDir);
    const path = join(dir, 'config.json');
    writeFileSync(
      path,
      JSON.stringify({
        cloud_base_url: 'https://cloud.example',
        http_port: 3000,
        data_dir: dataDir,
        backup_dir: backupDir,
        min_client_version: '1.0.0',
        backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
        advertised_host: '192.168.10.2',
        provisioned: { ...CONFIRMED, branch_api_key: 'test-branch-api-key' },
      }),
    );
    return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  }

  it('[08c #25] boot builds once (from the config step 5 swapped in); the first lookup after boot is a hit', async () => {
    registerEngineBootSteps();
    registerRestaurantBootSteps();
    const cfg = writeConfig();
    cleanups.push(cfg.cleanup);
    const start = async (cloud: StubConfigCloud): Promise<{ booted: BootHandle; logs: () => string }> => {
      const capture = createLogCapture();
      const booted = await bootProvisioned({ configPath: cfg.path, wallNow: () => 1_761_000_000_000, monoNow: () => 0, ifaces: ['192.168.10.2'], configClient: cloud, logStream: capture.stream });
      return { booted, logs: capture.text };
    };
    // first boot: no config yet → step 6 polls once → the apply warms the memo (onCommit)
    const cloud = stubConfigCloud();
    cloud.respondWithSnapshot(withInventory(3, 2));
    const one = await start(cloud);
    await configPoller(one.booted.app).pollOnce(); // the step-6 poll (in flight or done)
    expect(branchConfig()?.config_version).toBe(3);
    await one.booted.stop();
    swapBranchConfig(null);

    // second boot: the applied config loaded at step 5 → one build at boot, none at the first lookup
    build.mockClear();
    const two = await start(stubConfigCloud());
    cleanups.push(() => two.booted.stop());
    expect(branchConfig()?.config_version).toBe(3);
    expect(build).toHaveBeenCalledTimes(1);
    expect(costInputsFor(currentConfigEntry()!.config)).toBe(build.mock.results[0]!.value);
    expect(build).toHaveBeenCalledTimes(1);
    const built = lines(two.logs(), 'sale_cost.inputs_built');
    expect(built.map((l) => [l.snapshot_hash, l.items, l.dropped])).toEqual([[currentConfigEntry()!.snapshotHash, 2, 1]]);
  });
});
