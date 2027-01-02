import { MANAGER_REQUEST_KINDS } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { billingDayCloseGuard } from '../../src/billing/lanes/day-close';
import { REQUEST_OPEN } from '../../src/delivery/commands/dispatch-trip';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, appendOrder, FX, openSeating, PIN, post, signIn, signInOn, STAFF, VX, type Who } from '../billing/fixtures';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { append, openDay, voidsMenu } from '../voids/fixtures';
import { handOver, kitchen, NOBODY, ok, OWN, PASS, serve, setTakeBack, takeBack, takeBackDirectory, typesOf } from './take-back-fixtures';

// 24 v0.3 T-8, T-10: who may take back, and the OK: given at once, with the own PIN, or asked for.
let hub: TestHub;
let k: ReturnType<typeof kitchen>;
let pass: Who;
let waiter: Who;
let manager: Who;

beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub, await takeBackDirectory());
  openDay(hub, { menu: voidsMenu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  k = kitchen(hub);
  pass = signIn(hub, PASS);
  waiter = signIn(hub, STAFF.orderTaker);
  manager = signIn(hub, STAFF.manager);
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

const set = (rules: Parameters<typeof setTakeBack>[1]) => setTakeBack(hub, rules);
const table = (order_id = 'O1', ids = ['A', 'B']) => {
  openSeating(hub, { table_id: VX.tables.T7, seating_id: `SE_${order_id}` });
  appendOrder(hub, { order_id, order_type: 'dine_in', seating_id: `SE_${order_id}`, placed_by: STAFF.orderTaker, lines: ids.map((id) => ({ order_item_id: id, item_id: FX.naan })) });
};
const giveOut = async (order_id: string, ids: string[]) => {
  ok(await handOver(hub, pass, order_id, ids, waiter));
  ok(await serve(hub, waiter, order_id, ids));
};
const cook = (...ids: string[]) => {
  k.fire(...ids);
  k.start(...ids);
  k.done(...ids);
};
const denied = (r: Awaited<ReturnType<typeof takeBack>>) => [r.status, r.error?.code, (r.error?.details as { reason?: string } | undefined)?.reason];
const requests = () => k.rows(`SELECT alert_id, state, close_reason, values_json, requester_staff_id FROM alerts WHERE kind = 'take_back_request' ORDER BY raised_seq`);
const closedWith = (alert_id: string) => JSON.parse(k.one(`SELECT payload FROM events WHERE event_type = 'AlertClosed' AND json_extract(payload, '$.alert_id') = ?`, alert_id)!['payload'] as string) as { reason: string; note: string | null };
const taken = () => k.rows(`SELECT payload, actor_id FROM events WHERE event_type = 'ItemsTakenBack' ORDER BY seq`).map((r) => ({ ...(JSON.parse(r['payload'] as string) as { ok_by_staff_id: string | null; lines: Array<{ order_item_id: string }> }), by: r['actor_id'] }));
const ask = async (who: Who, ids: string[], order_id = 'O1'): Promise<string> => {
  const r = ok(await takeBack(hub, who, order_id, ids));
  expect(r.result).toMatchObject({ taken_back: [] });
  return r.result!['request_id'] as string;
};

describe('[24 T-8] handover.back_who', () => {
  it('only the roles set, and only who can hand over; a role that is gone falls out, none left = everybody', async () => {
    table();
    cook('A', 'B');
    await giveOut('O1', ['A', 'B']);
    set({ back_who: ['R_NONE', 'R_PASS'] });
    expect(denied(await takeBack(hub, waiter, 'O1', ['A']))).toEqual([403, 'PERMISSION_DENIED', 'not_in_roles']);
    expect((await takeBack(hub, signIn(hub, NOBODY), 'O1', ['A'])).status, 'in the roles, may not hand over').toBe(403);
    expect(ok(await takeBack(hub, pass, 'O1', ['A'])).result).toMatchObject({ taken_back: ['A'] });
    set({ back_who: ['R_NONE', 'R_GONE'] });
    expect(denied(await takeBack(hub, pass, 'O1', ['B']))).toEqual([403, 'PERMISSION_DENIED', 'not_in_roles']);
    set({ back_who: ['R_GONE'] });
    expect(ok(await takeBack(hub, waiter, 'O1', ['B'])).result).toMatchObject({ taken_back: ['B'] });
  });
});

describe('[24 T-10] the OK', () => {
  beforeEach(async () => {
    table();
    cook('A', 'B');
    await giveOut('O1', ['A', 'B']);
    set({ back_ok: 'yes' });
  });

  it('who may give it takes back at once, and it is written down; on a device that is not listed only with the own PIN', async () => {
    expect(ok(await takeBack(hub, manager, 'O1', ['A'])).result).toMatchObject({ taken_back: ['A'], request_id: null });
    expect(taken()).toMatchObject([{ ok_by_staff_id: STAFF.manager, ok_alert_id: null, by: STAFF.manager }]);

    const open = pairDevice(hub, { type: 'cashier_kiosk', profile: { access: 'everyone', screens: ['takeaway', 'dine_in'] } } as never);
    const there = signInOn(hub, STAFF.manager, open);
    const withPin = (pin: string) => post(hub, there, 'take-back', 'TakeBack', { order_id: 'O1', order_item_ids: ['B'], pin });
    const asked = ok(await takeBack(hub, there, 'O1', ['B'])).result!;
    expect([asked['taken_back'], typeof asked['request_id']], 'without the PIN it is asked for').toEqual([[], 'string']);
    expect((await withPin('0000')).status).not.toBe(200);
    expect(taken()).toHaveLength(1);
    const r = ok(await withPin(PIN.b));
    expect([r.result, taken()[1]!.ok_by_staff_id]).toEqual([{ taken_back: ['B'], skipped: [], request_id: null }, STAFF.manager]);
    expect(k.rows(`SELECT event_type, payload FROM events WHERE payload LIKE '%"pin"%' OR payload LIKE '%${PIN.b}"%'`)).toEqual([]);
  });

  it('anybody else asks: nothing changes until the yes, then it is taken back by who asked with the OK of who answered', async () => {
    const was = { rest: k.rest(), line: k.line('A'), stage: k.engine().lines['A']!.stage };
    const id = await ask(waiter, ['A']);
    expect({ rest: k.rest(), line: k.line('A'), stage: k.engine().lines['A']!.stage }).toEqual(was);
    const raised = JSON.parse(k.one(`SELECT payload FROM events WHERE event_type = 'AlertRaised' AND json_extract(payload, '$.alert_id') = ?`, id)!['payload'] as string) as Record<string, unknown>;
    expect(raised).toMatchObject({ details: { item: `1 ${String(k.line('A')['name'])}`, identifier: 'T7' }, request: { right_mode: 'holders', base_permission: 'approve-void', needs_pin: 'always' }, requester_staff_id: STAFF.orderTaker });
    expect((await answer(hub, pass, id, 'approve')).status, 'no right to give it').toBe(403);
    expect((await answer(hub, waiter, id, 'approve')).status, 'not their own').toBe(403);
    ok(await answer(hub, manager, id, 'approve'));
    expect(taken()).toMatchObject([{ ok_alert_id: id, ok_by_staff_id: STAFF.manager, by: STAFF.orderTaker }]);
    expect([k.engine().lines['A']!.stage, k.line('A')['served_at'], k.line('A')['taken_back_by'], k.line('B')['served_at'] === null]).toEqual(['done', null, STAFF.orderTaker, false]);
    expect(requests()).toMatchObject([{ state: 'closed', close_reason: 'answered' }]);
  });

  it('a no and a withdrawal change nothing; it can be asked again', async () => {
    ok(await answer(hub, manager, await ask(waiter, ['A']), 'reject'));
    ok(await answer(hub, waiter, await ask(waiter, ['A']), 'withdraw'));
    expect([taken(), k.line('A')['served_at'] === null]).toEqual([[], false]);
    expect(await ask(waiter, ['A'])).toBeTruthy();
  });

  it('the yes closes the receiver\'s card "Served?" too', async () => {
    table2();
    cook('C');
    ok(await handOver(hub, pass, 'O2', ['C'], waiter));
    const id = await ask(waiter, ['C'], 'O2');
    ok(await answer(hub, manager, id, 'approve'));
    expect(k.one('SELECT open_lines, card_closed_at IS NULL AS open FROM handovers ORDER BY handed_at DESC, rowid DESC LIMIT 1')).toEqual({ open_lines: 0, open: 0 });
  });
  const table2 = () => appendOrder(hub, { order_id: 'O2', order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'C', item_id: FX.naan }] });

  it('one request for each order: the same rows again are the same request; another row makes one with both', async () => {
    const first = await ask(waiter, ['A']);
    expect(await ask(pass, ['A'])).toBe(first);
    const both = await ask(pass, ['B']);
    expect(both).not.toBe(first);
    expect(requests().map((r) => [r['state'], (JSON.parse(r['values_json'] as string) as { rows: Array<{ order_item_id: string }> }).rows.map((x) => x.order_item_id)])).toEqual([['closed', ['A']], ['open', ['A', 'B']]]);
    ok(await answer(hub, manager, both, 'approve'));
    expect(taken()[0]!.lines.length).toBe(2);
  });

  it('a row taken back and given out again meanwhile is skipped at the yes', async () => {
    const id = await ask(waiter, ['A', 'B']);
    ok(await takeBack(hub, manager, 'O1', ['A']));
    hub.clock.advance(1_000);
    await giveOut('O1', ['A']);
    expect(requests()).toMatchObject([{ state: 'open' }]);
    ok(await answer(hub, manager, id, 'approve'));
    expect(taken()[1]!.lines.map((l) => l.order_item_id)).toEqual(['B']);
    expect(k.line('A')['served_at']).not.toBeNull();
  });

  it('the right, the roles, the order and the day answer before anybody is asked', async () => {
    expect((await takeBack(hub, signIn(hub, NOBODY), 'O1', ['A'])).status).toBe(403);
    expect((await takeBack(hub, signIn(hub, OWN), 'O1', ['A'])).status).toBe(403);
    set({ back_ok: 'yes', back_who: ['R_PASS'] });
    expect(denied(await takeBack(hub, waiter, 'O1', ['A']))).toEqual([403, 'PERMISSION_DENIED', 'not_in_roles']);
    set({ back_ok: 'yes' });
    append(hub, [{ stream_type: 'order', stream_id: 'O1', event_type: 'OrderCancelled', payload: { order_id: 'O1' } }]);
    expect((await takeBack(hub, waiter, 'O1', ['A'])).error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { stage: 'cancelled' } });
    expect(requests()).toEqual([]);
  });

  describe('ends by itself', () => {
    it('nothing of it is given out any more', async () => {
      const id = await ask(waiter, ['A']);
      ok(await takeBack(hub, manager, 'O1', ['A', 'B']));
      expect([requests()[0]!['state'], closedWith(id)]).toMatchObject(['closed', { reason: 'obsolete', note: 'not_given_out' }]);
    });
    it('the order is cancelled', async () => {
      const id = await ask(waiter, ['A']);
      append(hub, [{ stream_type: 'order', stream_id: 'O1', event_type: 'OrderCancelled', payload: { order_id: 'O1' } }]);
      expect(closedWith(id)).toMatchObject({ reason: 'obsolete', note: 'order_cancelled' });
    });
    it('the bill is paid: only when that is switched off', async () => {
      const id = await ask(waiter, ['A']);
      const paid = { stream_type: 'order' as const, stream_id: 'O1', event_type: 'OrdersBilled', payload: { order_ids: ['O1'], bill_id: 'BL1' } };
      append(hub, [paid]);
      expect(requests()).toMatchObject([{ state: 'open' }]);
      set({ back_ok: 'yes', back_paid: 'no' });
      append(hub, [paid]); // with the next thing that happens to an order
      expect(closedWith(id)).toMatchObject({ reason: 'obsolete', note: 'bill_paid' });
    });
    it('every other request to a manager still holds up the day close and the rider; this one neither', async () => {
      const id = await ask(waiter, ['A']);
      const db = hub.deps.db;
      // the same open request, as each kind in turn, on the order of a delivery
      db.prepare("INSERT INTO delivery_orders (order_id, bill_key, is_root) VALUES ('O1', 'O1', 1)").run();
      const blocks = (kind: string) => {
        db.prepare('UPDATE alerts SET kind = ? WHERE alert_id = ?').run(kind, id);
        const close = billingDayCloseGuard(db, hub.deps.state.get() as EngineState)?.details as { reason?: string } | undefined;
        return { close: close?.reason === 'requests_open', trip: db.prepare(`SELECT ${REQUEST_OPEN} FROM (SELECT 'O1' AS bill_key) k`).pluck().get() === 1 };
      };
      const through = { close: [] as string[], trip: [] as string[] };
      for (const kind of MANAGER_REQUEST_KINDS) {
        const b = blocks(kind);
        if (!b.close) through.close.push(kind);
        if (!b.trip) through.trip.push(kind);
      }
      // close_without_buyer_id never stopped a rider (12 H4-m11)
      expect(through).toEqual({ close: ['take_back_request'], trip: ['close_without_buyer_id', 'take_back_request'] });
    });
    it('the day is closed: it does not hold up the close', async () => {
      const id = await ask(waiter, ['A']);
      append(hub, [{ stream_type: 'order', stream_id: 'O1', event_type: 'OrdersBilled', payload: { order_ids: ['O1'], bill_id: 'BL1' } }]);
      append(hub, [{ stream_type: 'table', stream_id: VX.tables.T7, event_type: 'TableCleaned', payload: { seating_id: 'SE_O1', table_ids: [VX.tables.T7], reason: 'cleaned', by_staff_id: STAFF.manager } }]);
      hub.clock.advance(6 * 60 * 60_000);
      const r = ok(await post(hub, manager, 'close-business-day', 'CloseBusinessDay', {}));
      expect(typesOf(r)).toContain('BusinessDayClosed');
      expect(closedWith(id)).toMatchObject({ reason: 'obsolete', note: 'day_closed' });
    });
  });
});

describe('[24 T-11] the activity log', () => {
  type Entry = { action: string; actor_name: string | null; approver_name: string | null; table_name: string | null; device_id: string; taken_back: unknown };
  const log = async (): Promise<Entry[]> => {
    const now = hub.clock.branchNow();
    const res = await hub.app.inject({ method: 'GET', url: `/queries/audit-log?from=${now - 86_400_000}&to=${now + 86_400_000}`, headers: { authorization: `Bearer ${manager.token}`, 'x-session-token': manager.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as { data: { entries: Entry[] } }).data.entries;
  };
  const backs = async () => (await log()).filter((e) => e.action === 'item_taken_back');

  it('the dishes, when and to whom they were given out, who took them back, and who said OK; the device that asked', async () => {
    table();
    cook('A', 'B');
    await giveOut('O1', ['A', 'B']);
    set({ back_ok: 'yes' });
    ok(await answer(hub, manager, await ask(waiter, ['A', 'B']), 'approve'));
    const [e, ...more] = await backs();
    expect(more).toEqual([]);
    const given = (taken()[0]!.lines[0] as unknown as { given_at: number }).given_at;
    const name = (id: string) => k.one('SELECT display_name FROM staff_names WHERE staff_id = ?', id)!['display_name'];
    const dish = { name: k.line('A')['name'], units: 1, sale_unit: 'piece', quantity: 1, given_at: given, given_to: name(STAFF.orderTaker) };
    expect(e).toMatchObject({ actor_name: name(STAFF.orderTaker), approver_name: name(STAFF.manager), table_name: 'T7', taken_back: [dish, dish] });
    const asked = k.one(`SELECT device_id FROM events WHERE event_type = 'AlertRaised' AND json_extract(payload, '$.kind') = 'take_back_request'`)!['device_id'];
    expect(e!.device_id).toBe(asked);
    expect((await log()).filter((x) => x.action !== 'item_taken_back').every((x) => x.taken_back === null)).toBe(true);
  });

  it('with no OK needed nobody is named for it', async () => {
    table();
    cook('A');
    await giveOut('O1', ['A']);
    ok(await takeBack(hub, pass, 'O1', ['A']));
    expect(await backs()).toMatchObject([{ actor_name: PASS, approver_name: null, taken_back: [{ units: 1 }] }]);
  });

  it('the count is what was left of the row then: a later void does not rewrite it', async () => {
    openSeating(hub, { table_id: VX.tables.T7, seating_id: 'SE_O1' });
    appendOrder(hub, { order_id: 'O1', order_type: 'dine_in', seating_id: 'SE_O1', placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'A', item_id: FX.naan, quantity: 3 }] });
    cook('A');
    await giveOut('O1', ['A']);
    const cut = () => append(hub, [{ stream_type: 'order', stream_id: 'O1', event_type: 'ItemVoided', payload: { order_item_id: 'A', units: 1 } }], { actor: STAFF.manager });
    cut();
    ok(await takeBack(hub, pass, 'O1', ['A']));
    cut();
    expect(await backs()).toMatchObject([{ taken_back: [{ units: 2 }] }]);
  });
});
