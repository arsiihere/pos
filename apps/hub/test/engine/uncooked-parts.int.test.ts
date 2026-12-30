// ⚠️ 03a v1.2.28 UP-1 (lead's ruling 30 Dec 2026; found by 02q's load proof): five plates of one dish at a full station,
// the first cooked and served — the other four still cook. Through the staff's real commands and the fires tick: every plate
// fires and prints once, is cooked and served by a tap; the bill charges five and the stock gives five.
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { firesTick } from '../../src/engine-host/fires-tick';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { drawerDevice, FX, signIn, signInOn, STAFF, startBilling, voidsPost, VX, type Who } from '../billing/fixtures';
import { openSession, type TestHub } from '../helpers/test-hub';
import { append, pairKds } from '../kds/fixtures';

let hub: TestHub;
let waiter: Who;
let cook: Who;
const STOCK = 100_000;

const engine = (): EngineState => hub.deps.state.get() as EngineState;
const rows = <T>(sql: string, ...args: unknown[]): T[] => hub.deps.db.prepare(sql).all(...args) as T[];
const payloads = <T>(type: string): T[] => rows<{ payload: string }>('SELECT payload FROM events WHERE event_type = ? ORDER BY seq', type).map((r) => JSON.parse(r.payload) as T);

async function ok(who: Who, path: string, type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await voidsPost(hub, who, path, type, payload);
  expect(r.status, `${type} ${JSON.stringify(r.error)}`).toBe(200);
  return r.result ?? {};
}

/** the hub's tick, each half second for `seconds` */
function tick(seconds: number): void {
  for (let i = 0; i < seconds * 2; i++) {
    hub.clock.advance(500);
    const now = hub.clock.branchNow();
    if (firesTick.due(hub.deps.db, engine(), now)) hub.deps.writer.run((tx) => void tx.append(firesTick.intents(tx, engine(), now)));
  }
}

beforeEach(async () => {
  hub = await startBilling({ stock: { [FX.stock]: STOCK } });
  waiter = signIn(hub, STAFF.orderTaker);
  const screen = pairKds(hub, { stationId: FX.station });
  const session = openSession(hub, { kind: 'station', stationId: FX.station, deviceId: screen.deviceId });
  cook = { staffId: null as unknown as string, deviceId: screen.deviceId, token: screen.token, sessionId: session.sessionId, sessionToken: session.token };
  const branch = hub.deps.config.provisioned!.branch_id;
  append(hub, [
    { stream_type: 'hub', stream_id: branch, event_type: 'PrinterSaved', payload: { printer_id: 'PR1', name: 'Kitchen', connection: 'lan', address: '192.168.1.50:9100', paper_width_mm: 80, archived: false } },
    { stream_type: 'hub', stream_id: branch, event_type: 'StationOutputSet', payload: { station_id: FX.station, mode: 'both', printer_id: 'PR1', show_taker: true, show_order_id: true } },
  ], { actor: null });
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

/** three plates of another table cook at the station of four; then this table orders five plates */
async function fullStation(): Promise<{ seating_id: string; parts: string[] }> {
  const other = await ok(waiter, 'open-table', 'OpenTable', { table_id: VX.tables.T5, party_size: 2 });
  await ok(waiter, 'submit-order', 'SubmitOrder', { order_id: 'OTHER', order_type: 'dine_in', table_id: VX.tables.T5, seating_id: other['seating_id'], lines: [{ order_item_id: 'X', item_id: FX.piece, quantity: 3 }] });
  tick(2);
  const { seating_id } = (await ok(waiter, 'open-table', 'OpenTable', { table_id: VX.tables.T4, party_size: 5 })) as { seating_id: string };
  await ok(waiter, 'submit-order', 'SubmitOrder', { order_id: 'FIVE', order_type: 'dine_in', table_id: VX.tables.T4, seating_id, lines: [{ order_item_id: 'P', item_id: FX.piece, quantity: 5 }] });
  tick(2);
  const parts = Object.values(engine().lines).filter((l) => l.order_id === 'FIVE').map((l) => l.order_item_id);
  expect(parts).toHaveLength(5);
  return { seating_id, parts };
}
const firedOf = (parts: string[]) => payloads<{ order_item_ids: string[] }>('FireDispatched').flatMap((p) => p.order_item_ids).filter((id) => parts.includes(id));
const servedOf = (parts: string[]) => payloads<{ order_item_ids: string[]; source: string }>('ItemServed').flatMap((p) => p.order_item_ids.filter((id) => parts.includes(id)).map((id) => [id, p.source]));
const cookPlate = async (id: string): Promise<void> => {
  await ok(cook, 'start-item', 'StartItem', { order_item_id: id });
  await ok(cook, 'done-item', 'DoneItem', { order_item_id: id, confirm: true });
};

describe('[03a v1.2.28 UP-1] a part that has not fired still cooks when another part of its line is served', () => {
  it('five plates, a full station, one served early: all five fire, print once, are cooked and served by a tap; the bill and the stock count five', async () => {
    const { seating_id, parts } = await fullStation();
    const first = firedOf(parts);
    expect(first, 'one unit is free').toHaveLength(1);
    await cookPlate(first[0]!);
    await ok(waiter, 'mark-served', 'MarkServed', { lines: [{ order_id: 'FIVE', order_item_ids: first }] });
    expect(servedOf(parts)).toEqual([[first[0], 'tap']]);

    for (let i = 0; i < 40 && firedOf(parts).length < 5; i++) {
      tick(60);
      // the other table's plates and this one's leave the fire as they are cooked
      for (const l of Object.values(engine().lines)) if (l.stage === 'added' && l.fired_at !== null) await cookPlate(l.order_item_id);
    }
    expect(servedOf(parts), 'nothing is served by itself').toEqual([[first[0], 'tap']]);
    expect(firedOf(parts).sort(), 'each fires once').toEqual([...parts].sort());
    expect(rows<{ id: string }>("SELECT order_item_id AS id FROM ticket_lines WHERE order_item_id IN (SELECT value FROM json_each(?)) ORDER BY 1", JSON.stringify(parts)).map((r) => r.id), 'each is on one ticket').toEqual([...parts].sort());
    const rest = parts.filter((id) => id !== first[0]);
    await ok(waiter, 'mark-served', 'MarkServed', { lines: [{ order_id: 'FIVE', order_item_ids: rest }] });
    expect(servedOf(parts).map(([, source]) => source)).toEqual(Array(5).fill('tap'));
    tick(60);
    expect(firedOf(parts), 'a served plate never fires again').toHaveLength(5);

    const cashier = signInOn(hub, STAFF.cashier, drawerDevice(hub));
    const bill = await hub.app.inject({ url: `/queries/bill?seating_id=${seating_id}`, headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken } });
    const { lines } = (bill.json() as { data: { lines: Array<{ order_item_id: string; units: number; base_minor: number }> } }).data;
    expect(lines.map((l) => [l.order_item_id, l.units]).sort(), 'the bill charges five').toEqual([...parts].sort().map((id) => [id, 1]));
    expect(new Set(lines.map((l) => l.base_minor)).size, 'at one price').toBe(1);
    // eight plates of 500 g, each taken once, none left waiting
    expect(engine().stock[FX.stock]).toMatchObject({ on_hand: STOCK - 8 * 500, reserved: 0 });
  });
});
