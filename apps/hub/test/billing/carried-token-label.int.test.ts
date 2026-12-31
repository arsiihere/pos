// ⚠️ 05 v1.0.114 TR-1 (QA P9-57), 02b v1.0.75 TR-1: a day closed and started again on the SAME date begins at Token 1 and
// D1 again, so a carried unpaid one and a new one can be open together. On the money side the carried one keeps its date,
// one of the current day has none: the desk's list, the bill, the check bill's paper, a request's identifier.
import type { EngineState } from '@pos/engine';
import type { BranchConfig, DirectoryInput, SnapshotDelivery } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { customerIdentifier } from '../../src/voids/identifier';
import { readOrder } from '../../src/orders/exports';
import { customersDirectory, grant, ok, startCustomers, ulid, type CustomersHub, type Who } from '../customers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { append } from '../kds/fixtures';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';
import { signInOn } from './fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [{ area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 }],
  charge_rules: [],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};
const menu = () => ({ ...fixtureMenu(), delivery: DELIVERY }) as BranchConfig;

let h: CustomersHub;
let desk: Who;
const engine = () => h.hub.deps.state.get() as EngineState;

beforeEach(async () => {
  h = await startCustomers();
  const base = await customersDirectory();
  await seedDirectory(h.hub, {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [...base.roles, { role_id: 'R_DESK', name: 'R_DESK', session_idle_ttl_ms: 3_600_000, permissions: [grant('take-order'), grant('take-payment'), grant('manage-own-shift'), grant('dispatch-delivery')] }],
    staff: [...base.staff, { staff_id: 'S_DESK', display_name: 'Desk', pin_hash: base.staff[0]!.pin_hash, role_ids: ['R_DESK'], denied_permissions: [], lead_staff_id: null, floor_ids: [], is_active: true }],
  } as unknown as DirectoryInput);
  h.hub.deps.deliveryBillingReady = () => true;
  openDay(h.hub, { menu: menu() });
  const counter = pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'delivery'] } });
  const db = h.hub.deps.db;
  db.prepare("INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR1', 'Counter', 'lan', '10.0.0.9', 80, NULL, 0)").run();
  db.prepare("INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('device', ?, 'PR1')").run(counter.deviceId);
  desk = signInOn(h.hub, 'S_DESK', counter) as unknown as Who;
});
afterEach(async () => {
  swapBranchConfig(null);
  await h.hub.close();
});

async function place(type: 'takeaway' | 'delivery', adds_to_order_id?: string): Promise<string> {
  const order_id = ulid();
  h.hub.clock.advance(1_000);
  ok(
    await h.call(desk, 'SubmitOrder', {
      order_id,
      order_type: type,
      ...(adds_to_order_id === undefined ? {} : { adds_to_order_id }),
      ...(type === 'delivery' ? { delivery: { phone: '03001234567', customer_name: 'Ahmed Raza', pay_plan: 'cod', area_id: 'A1', address_text: 'House 5, Street 9' } } : {}),
      lines: [{ order_item_id: `L_${order_id.slice(-10)}`, item_id: FX.naan, quantity: 2 }],
    }),
  );
  return order_id;
}
/** The day closed and started again on the same date, as "Start day again" does it. */
function sameDateAgain(): string {
  const date = engine().business_day!.business_date;
  append(h.hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', payload: {} }]);
  h.hub.clock.advance(60_000);
  openDay(h.hub, { menu: menu() });
  expect(engine().business_day!.business_date).toBe(date);
  h.hub.clock.advance(60_000);
  return date;
}
const list = async () => {
  const r = await h.query(desk, 'open-bills', {});
  expect(r.status).toBe(200);
  const bills = (r.body.data as { bills: Array<{ order_id: string | null; identifier: string }> }).bills;
  return (order_id: string) => bills.find((b) => b.order_id === order_id)?.identifier;
};
const bill = async (order_id: string) => ((await h.query(desk, 'bill', { order_id })).body.data as { identifier: string }).identifier;
/** The check bill's paper as text. */
async function paper(order_id: string): Promise<string> {
  ok(await h.call(desk, 'PrintCheckBill', { bill_ref: { order_id } }));
  const row = h.hub.deps.db.prepare("SELECT payload FROM print_jobs WHERE kind = 'document' ORDER BY created_at DESC, rowid DESC LIMIT 1").get() as { payload: string };
  return (JSON.parse(row.payload) as { doc: { blocks: Array<{ text?: string }> } }).doc.blocks.map((b) => b.text ?? '').join('\n');
}
const requested = (order_id: string) => h.hub.deps.writer.run((tx) => customerIdentifier(engine(), readOrder({ tx } as never, order_id).order)).result;

describe('[05 v1.0.114 TR-1; QA P9-57] a carried unpaid token beside a new one of the same date', () => {
  for (const type of ['takeaway', 'delivery'] as const) {
    it(`${type}: the carried one names its date in the list, on the bill, on the check bill and in a request; the new one does not`, async () => {
      const old = await place(type);
      expect((await list())(old)).not.toMatch(/\d{4}-/);
      const date = sameDateAgain();
      const fresh = await place(type);
      const at = await list();
      expect(at(old)).toMatch(new RegExp(`\\d ${date}$`));
      expect(at(fresh)).toBeDefined();
      expect(at(fresh)).not.toContain(date);
      expect(await bill(old)).toBe(at(old));
      expect(await bill(fresh)).toBe(at(fresh));
      const day = `${Number(date.slice(8))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(date.slice(5, 7)) - 1]}`.toUpperCase();
      // the type line in double size may break between the day and the month
      const line = (text: string) => /(TAKEAWAY|TOKEN|DELIVERY)\b[^\n]*\d(\s+[A-Z]{3}\b)?/.exec(text.toUpperCase())![0].replace(/\s+/g, ' ');
      expect(line(await paper(old))).toContain(day);
      expect(line(await paper(fresh))).not.toContain(day);
      expect(requested(old)).not.toBe(requested(fresh));
      expect(requested(old)!.toUpperCase()).toContain(day);
      expect(requested(fresh)!.toUpperCase()).not.toContain(day);
    });
  }
  it('an addition made today to the carried token is still the carried one', async () => {
    const old = await place('takeaway');
    const date = sameDateAgain();
    const more = await place('takeaway', old);
    expect((await list())(old)).toMatch(new RegExp(`\\d ${date}$`));
    expect(requested(more)).toBe(requested(old));
  });
});
