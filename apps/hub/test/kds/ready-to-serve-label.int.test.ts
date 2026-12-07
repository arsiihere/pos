import type { EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, openDay, openSeating, signInCook } from './fixtures';

// ⚠️ 01d v1.3.25 DN-16 (a) (desk lead D4): a dine-in Ready names its table. The name is already on the alert (03b
// v1.0.23 KQ1-5): `values.table_label` and the card's `details.identifier` (the 03b identifier, a merged seating
// "T5 + T6"), which the waiter phone's Food ready row reads. No hub change: this test proves the label the phone gets.

let hub: TestHub;
const POINT = 'P1';
const engine = (): EngineState => hub.deps.state.get() as EngineState;

beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
});

afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

function withTableNames(names: Record<string, string>): void {
  const c = branchConfig()!;
  const next: BranchConfig = { ...c, floors: c.floors.map((f) => ({ ...f, tables: f.tables.map((t) => (names[t.table_id] === undefined ? t : { ...t, name: names[t.table_id]! })) })) };
  swapBranchConfig({ config: next, snapshotHash: 'a'.repeat(64), configVersion: next.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
}

function cook(order_id: string, ids: string[]): void {
  const station_id = engine().lines[ids[0]!]!.station_id;
  fireLines(hub, station_id, ids);
  const on = (event_type: string, at: string) => ids.map((order_item_id) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload: { order_item_id, [at]: hub.clock.branchNow() + 1_000, source: 'tap' } }));
  append(hub, on('ItemStarted', 'started_at'));
  append(hub, on('ItemDone', 'done_at'));
}

async function ready(order_id: string): Promise<string> {
  const c = await signInCook(hub, { pointId: POINT });
  const res = await hub.app.inject({
    method: 'POST',
    url: '/commands/mark-ready-to-serve',
    headers: { authorization: `Bearer ${c.token}`, 'x-session-token': c.sessionToken },
    payload: {
      command_id: `cmd-${order_id}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: 'MarkReadyToServe',
      payload: { order_id, point_id: POINT },
      occurred_at: hub.clock.branchNow(),
      actor_id: 'S_COOK',
      device_id: c.deviceId,
    },
  });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: { result: { alert_id: string } } }).data.result.alert_id;
}

function label(alert_id: string): { table_label: unknown; identifier: unknown; quantity: number } {
  const row = hub.deps.db.prepare('SELECT values_json, details_json FROM alerts WHERE alert_id = ?').get(alert_id) as { values_json: string; details_json: string };
  const details = JSON.parse(row.details_json) as { identifier: string; lines: Array<{ quantity: number }> };
  return { table_label: (JSON.parse(row.values_json) as { table_label: unknown }).table_label, identifier: details.identifier, quantity: details.lines.reduce((n, l) => n + l.quantity, 0) };
}

describe('[01d v1.3.25 DN-16 (a)] ready_to_serve names its table', () => {
  it('one table "G2": values.table_label and the card identifier read "G2"; Σ details.lines quantity = the dishes', async () => {
    openDay(hub);
    withTableNames({ [FX.table]: 'G2' });
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: ['L1', 'L2', 'L3'].map((order_item_id) => ({ order_item_id, item_id: FX.naan })) }).order_id;
    cook(order_id, ['L1', 'L2', 'L3']);
    expect(label(await ready(order_id))).toEqual({ table_label: 'G2', identifier: 'G2', quantity: 3 });
  });

  it('a merged seating of tables "5" and "6": the label reads "T5 + T6", primary first', async () => {
    openDay(hub);
    withTableNames({ [FX.table]: '5', [FX.zoneTable]: '6' });
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    append(hub, [
      {
        stream_type: 'table',
        stream_id: FX.table,
        event_type: 'TablesMerged',
        payload: { into_seating_id: 'SEAT1', into_table_id: FX.table, table_ids: [FX.zoneTable], absorbed_seating_id: null, order_ids: [], by_staff_id: 'S_WAIT' },
      },
    ]);
    const order_id = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'L1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['L1']);
    expect(label(await ready(order_id))).toEqual({ table_label: 'T5 + T6', identifier: 'T5 + T6', quantity: 1 });
  });
});
