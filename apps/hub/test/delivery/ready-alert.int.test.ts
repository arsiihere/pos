// ⚠️ 12 v1.4 §10 test 13 (ready parts), rows K-1 (03b v1.0.49), D4-M2, D5-M3, D6-M2, H4-m4; §11 task 8: the delivery
// bag's counter Ready. A root and its additions are one bag (token join, bag key `token:delivery:<date>:<token>`): no
// alert while an addition cooks, one alert when all are ready, `counter_screen: 'delivery'`, card `D1`, no charge
// line; it closes at dispatch; takeaway #1 and D1 completing together raise two alerts; the Pass card never lists the
// charge line; a `dispatch-delivery` holder passes the staff filter. Real SubmitOrder / DispatchTrip calls; cooking and
// the Pass's Ready are appended as 03b's events.
import type { EngineState } from '@pos/engine';
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alertDirectoryOf } from '../../src/alerts/raise';
import { pickupOnDineOnly } from '../../src/alerts/targets';
import { readyExcludesStaff } from '../../src/kds/kinds';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { orderMetaOf } from '../../src/ws/point-catch-up';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { append, fireLines } from '../kds/fixtures';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [{ area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 }],
  charge_rules: [],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};

let h: CustomersHub;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [
      ...base.roles,
      role('R_D_DISP', [grant('dispatch-delivery'), grant('take-order'), grant('manage-own-shift'), grant('take-payment')]),
      role('R_D_ONLY', [grant('dispatch-delivery')]),
      role('R_D_RIDER', [grant('deliver-orders')]),
      role('R_D_COOK', [grant('run-pass')]),
    ],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person('S_D_ONLY', 'R_D_ONLY'), person('S_D_RIDER', 'R_D_RIDER'), person('S_D_COOK', 'R_D_COOK')],
  };
}

beforeEach(async () => {
  who = null;
  h = await startCustomers();
  await seedDirectory(h.hub, await directory());
  h.hub.deps.deliveryBillingReady = () => true;
  openDay(h.hub, { menu: { ...fixtureMenu(), delivery: DELIVERY } as BranchConfig });
});
afterEach(async () => {
  swapBranchConfig(null);
  await h.hub.close();
});

const db = () => h.hub.deps.db;
const engine = (): EngineState => h.hub.deps.state.get() as EngineState;
let who: Who | null = null;
const desk = (): Who =>
  (who ??= signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'delivery'] } })) as unknown as Who);
let seq = 0;

async function placed(o: { adds_to?: string; type?: 'delivery' | 'takeaway'; deliver_at_ms?: number } = {}): Promise<{ order_id: string; line: string }> {
  seq += 1;
  const order_id = ulid();
  const line = `RDY${seq}`;
  const lines = [{ order_item_id: line, item_id: FX.naan, quantity: 1 }];
  const payload =
    o.type === 'takeaway'
      ? { order_id, order_type: 'takeaway', lines }
      : o.adds_to === undefined
        ? {
            order_id,
            order_type: 'delivery',
            delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5', ...(o.deliver_at_ms === undefined ? {} : { deliver_at_ms: o.deliver_at_ms }) },
            lines,
          }
        : { order_id, order_type: 'delivery', adds_to_order_id: o.adds_to, lines };
  ok(await h.call(desk(), 'SubmitOrder', payload));
  return { order_id, line };
}

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });

/** the order's engine lines cooked to done (03a / 03b events) */
function cook(order_id: string): void {
  const ids = engine().orders[order_id]!.line_ids;
  fireLines(h.hub, engine().lines[ids[0]!]!.station_id, ids);
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
  append(h.hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: h.hub.clock.branchNow() + 1_000, source: 'tap' })));
}

/** an explicit Ready (a MarkReadyToServe, alert_id set) at every point holding a line of each order, in one transaction */
function ready(...order_ids: string[]): void {
  const drafts = order_ids.flatMap((order_id) => {
    const byPoint = new Map<string, string[]>();
    for (const l of Object.values(engine().lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
    return [...byPoint].map(([point_id, ids]) =>
      on(order_id, 'ReadyToServe', { order_id, point_id, order_item_ids: ids, added_ids: ids, forced_ids: [], table_id: null, alert_id: `AL_PASS_${order_id}` }),
    );
  });
  append(h.hub, drafts.map((d) => ({ ...d, schema_version: 2 })));
}

const counterAlerts = () =>
  db()
    .prepare(
      `SELECT alert_id, state, close_reason, subject_stream_id AS subject, values_json, details_json, display_json FROM alerts
        WHERE kind = 'ready_to_serve' AND json_extract(values_json, '$.counter_screen') IS NOT NULL ORDER BY raised_seq`,
    )
    .all() as Array<{ alert_id: string; state: string; close_reason: string | null; subject: string; values_json: string; details_json: string; display_json: string }>;

describe('[12 test 13, K-1] the delivery bag Ready', () => {
  it('root ready + addition still cooking → no alert; both ready → ONE alert for the key: counter_screen delivery, card D1, no charge line; closes at dispatch', async () => {
    const root = await placed();
    const add = await placed({ adds_to: root.order_id });
    cook(root.order_id);
    ready(root.order_id);
    expect(counterAlerts()).toEqual([]);

    cook(add.order_id);
    ready(add.order_id);
    const raised = counterAlerts();
    expect(raised).toHaveLength(1);
    const [a] = raised;
    expect(a!.subject).toBe(root.order_id); // the bag's oldest member
    expect(JSON.parse(a!.values_json)).toMatchObject({ order_id: root.order_id, counter_screen: 'delivery' });
    expect(JSON.parse(a!.display_json)).toMatchObject({ table_code: 'D1' });
    const details = JSON.parse(a!.details_json) as { identifier: string; lines: Array<{ name: string; quantity: number }> };
    expect(details.identifier).toBe('D1');
    expect(details.lines.map((l) => l.name)).not.toContain('Delivery charge');
    expect(details.lines.reduce((n, l) => n + l.quantity, 0)).toBe(2); // the root's and the addition's naan
    // one epoch per member, the bag key carries the type
    const epochs = db().prepare('SELECT order_id, alert_id, point_id FROM pass_bag_ready ORDER BY order_id').all() as Array<{ order_id: string; alert_id: string; point_id: string }>;
    expect(epochs.map((e) => e.order_id).sort()).toEqual([root.order_id, add.order_id].sort());
    expect(new Set(epochs.map((e) => e.alert_id))).toEqual(new Set([a!.alert_id]));

    // dispatch serves every live line: the alert closes (nothing left to serve)
    ok(await h.call(desk(), 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: 'S_D_RIDER', present: true })); // 12 v1.5 R-1 (12-Q45)
    ok(await h.call(desk(), 'DispatchTrip', { trip_id: ulid(), rider_staff_id: 'S_D_RIDER', order_ids: [root.order_id] }));
    expect(counterAlerts()).toEqual([expect.objectContaining({ alert_id: a!.alert_id, state: 'closed', close_reason: 'done' })]);
    expect(db().prepare('SELECT COUNT(*) FROM pass_bag_ready').pluck().get()).toBe(0);
  });

  it('[D6-M2] takeaway #1 and D1 complete in one transaction → TWO alerts, each card with its own lines', async () => {
    const take = await placed({ type: 'takeaway' });
    const del = await placed();
    expect(db().prepare('SELECT token FROM orders WHERE order_id IN (?, ?)').pluck().all(take.order_id, del.order_id)).toEqual([1, 1]);
    cook(take.order_id);
    cook(del.order_id);
    ready(take.order_id, del.order_id);
    const raised = counterAlerts();
    expect(raised.map((r) => [r.subject, JSON.parse(r.values_json).counter_screen, JSON.parse(r.display_json).table_code]).sort()).toEqual(
      [
        [take.order_id, 'takeaway', '#1'],
        [del.order_id, 'delivery', 'D1'],
      ].sort(),
    );
    for (const r of raised) expect((JSON.parse(r.details_json) as { lines: Array<{ quantity: number }> }).lines.reduce((n, l) => n + l.quantity, 0)).toBe(1);
  });

  it('[H4-m4] the Pass card never lists the charge line (station-less, live, unserved): orderMetaOf skips it', async () => {
    const d = await placed({ deliver_at_ms: h.hub.clock.branchNow() + 7_200_000 });
    expect(engine().orders[d.order_id]!.pickup_at_ms).not.toBeNull();
    const charge = db().prepare("SELECT order_item_id FROM order_lines WHERE order_id = ? AND item_id = 'IT_DELIVERY'").pluck().get(d.order_id);
    expect(charge).toEqual(expect.any(String));
    const meta = orderMetaOf(db(), engine(), [d.order_id], new Map()).get(d.order_id)!;
    expect(meta.no_station_lines).toEqual([]);
  });

  it('[K-1] the counter alert of a delivery reaches dispatch-delivery holders (not only take-order) and never a Cook; a dine-only tablet never gets it', async () => {
    let found: ReturnType<typeof alertDirectoryOf> | null = null;
    h.hub.deps.writer.run((tx) => {
      found = alertDirectoryOf(tx);
    });
    const directory = found!;
    const d = await placed();
    const values = { order_id: d.order_id, point_id: 'P1', table_id: '', window_ms: 60_000, counter_screen: 'delivery' as const };
    expect(readyExcludesStaff(values, 'S_D_ONLY', directory)).toBe(false);
    expect(readyExcludesStaff(values, 'S_D_DISP', directory)).toBe(false);
    expect(readyExcludesStaff(values, 'S_D_COOK', directory)).toBe(true);
    // a takeaway alert keeps its people: a dispatcher without take-order is not one of them
    expect(readyExcludesStaff({ ...values, counter_screen: 'takeaway' }, 'S_D_ONLY', directory)).toBe(true);
    // the per-point Ready of a delivery order reaches nobody (as takeaway, BUG-4)
    const { counter_screen: _c, ...perPoint } = values;
    void _c;
    expect(readyExcludesStaff(perPoint, 'S_D_DISP', directory)).toBe(true);
    const tab = pairDevice(h.hub, { type: 'tablet', name: 'Floor tab', profile: { access: 'everyone', screens: ['dine_in'] } });
    expect(pickupOnDineOnly(values, tab.deviceId)).toBe(true);
  });
});
