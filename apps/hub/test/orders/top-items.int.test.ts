// ⚠️ 02b v1.0.44 DN-B36 (GAPS DN-G28): `GET /queries/top-items` built as §6.18c (v1.0.25) wrote it — tests 65 / 70 and
// DN-B36. Orders are real submit batches (fixtures.appendOrder) on the fixture menu.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { appendOrder, FX, openDay, openSeating } from './fixtures';

let hub: TestHub;
let who: { token: string; sessionToken: string };

beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub, await aDirectory());
  openDay(hub);
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'staff', staffId: 'S_WAIT', deviceId: device.deviceId });
  who = { token: device.token, sessionToken: session.token };
});

afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

async function top(q: string): Promise<{ status: number; items?: Array<{ item_id: string; units: number }>; code?: string }> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/top-items${q}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { data?: { items: Array<{ item_id: string; units: number }> }; error?: { code: string } };
  return { status: res.statusCode, ...(body.data === undefined ? {} : { items: body.data.items }), ...(body.error === undefined ? {} : { code: body.error.code }) };
}

describe('[02b §6.18c, v1.0.44 DN-B36] GET /queries/top-items', () => {
  it('units by item over item lines of the window and type; deals, parts and option children left out; 1 statement', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'N1', item_id: FX.naan, quantity: 4 }, { order_item_id: 'K1', item_id: FX.piece, quantity: 1 }] });
    appendOrder(hub, {
      order_type: 'dine_in',
      seating_id: 'SEAT1',
      lines: [
        { order_item_id: 'N2', item_id: FX.naan, quantity: 2 },
        // a deal (header and parts) is never "top" — its naan part does not count
        { order_item_id: 'D1', deal_id: FX.deal, quantity: 1 },
        { order_item_id: 'D1a', deal_id: FX.deal, deal_part_id: FX.dealParts[0], item_id: FX.piece, parent_order_item_id: 'D1' },
        { order_item_id: 'D1b', deal_id: FX.deal, deal_part_id: FX.dealParts[1], item_id: FX.naan, parent_order_item_id: 'D1' },
      ],
    });
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'T1', item_id: FX.ready, quantity: 9 }] });

    const counter = statementCounter(hub.deps.readDb);
    counter.reset();
    const dine = await top('?order_type=dine_in&minutes=60');
    expect(counter.count).toBe(1);
    expect(dine).toEqual({ status: 200, items: [{ item_id: FX.naan, units: 6 }, { item_id: FX.piece, units: 1 }] });
    // every type: the takeaway water leads
    expect((await top('')).items).toEqual([{ item_id: FX.ready, units: 9 }, { item_id: FX.naan, units: 6 }, { item_id: FX.piece, units: 1 }]);
    // outside the window: nothing
    hub.clock.advance(2 * 60_000);
    expect((await top('?order_type=dine_in&minutes=1')).items).toEqual([]);
    expect((await top('?order_type=dine_in')).items?.[0]).toEqual({ item_id: FX.naan, units: 6 });
  });

  it('bad query → 400 VALIDATION_FAILED', async () => {
    for (const q of ['?minutes=0', '?minutes=241', '?minutes=abc', '?order_type=delivery']) expect(await top(q), q).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
});
