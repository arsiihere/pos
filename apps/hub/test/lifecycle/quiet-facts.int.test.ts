// 10 T21 (A15a–A15c): the person-event rule, its boot query (index lookup), a carried order, 05's predicates reused,
// and `/health.quiet` once provisioned.
import { aShiftOpened } from '@pos/events/testing';
import type { PosEvent } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { createQuiet, PERSON_EVENT_SQL } from '../../src/lifecycle/quiet';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { append, appendOrder, FX, openDay } from '../kds/fixtures';

const MIN = 60_000;
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
  swapBranchConfig(null);
});

async function hub(): Promise<TestHub> {
  const h = await createTestHub({ provisioned: true });
  cleanups.push(() => h.close());
  return h;
}

function quietOf(h: TestHub, localHour = 4) {
  return createQuiet({ db: h.deps.db, branchId: 'branch-1', clock: h.deps.clock, state: h.deps.state, maintenanceHour: () => 4, localHour: () => localHour });
}

const hubEvent = (h: TestHub, o: { actor?: string | null; device?: string }): PosEvent[] =>
  append(h, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'HubStarted', payload: { hub_down_at: null, hub_up_at: h.clock.branchNow(), events_replayed: 0, missed_fires: 0, boot_ms: 1 } }], o);

describe('[10 T21, A15a] person events', () => {
  it('the boot query is an index lookup on events_branch_seq', async () => {
    const h = await hub();
    const plan = h.deps.db.prepare(`EXPLAIN QUERY PLAN ${PERSON_EVENT_SQL}`).all('branch-1') as Array<{ detail: string }>;
    expect(plan.map((r) => r.detail).join(' ')).toMatch(/SEARCH events USING (INDEX|COVERING INDEX) events_branch_seq/);
  });

  it('device_id <> hub OR actor_id IS NOT NULL is a person event; a hub event with no actor is not — in memory and at boot', async () => {
    const h = await hub();
    const q = quietOf(h);
    const person = hubEvent(h, { actor: null, device: 'D_TABLET' });
    q.note(person);
    const personAt = person[0]!.recorded_at;
    h.clock.advance(40 * MIN);
    q.note(hubEvent(h, { actor: null, device: 'hub' }));
    expect(q.read()).toMatchObject({ idle_minutes: 40 });
    expect(quietOf(h).read()).toMatchObject({ idle_minutes: 40 }); // a new hub reads the same at boot
    const actorOnHub = hubEvent(h, { actor: 'S_MGR', device: 'hub' });
    q.note(actorOnHub);
    expect(q.read()).toMatchObject({ ok: false, reason: 'recent_activity', idle_minutes: 0 });
    expect(quietOf(h).read().idle_minutes).toBe(0);
    expect(actorOnHub[0]!.recorded_at).toBeGreaterThan(personAt);
  });
});

describe('[10 T21, A15b] facts: 05 UNBILLED and OPEN_SHIFTS, a carried order', () => {
  it('an open order or shift in the maintenance hour → open_items; a carried order does not count; outside it → day_open', async () => {
    const h = await hub();
    openDay(h);
    const { order_id } = appendOrder(h, { order_type: 'takeaway', lines: [{ order_item_id: 'N1', item_id: FX.naan }] });
    h.clock.advance(31 * MIN);
    expect(quietOf(h).read()).toMatchObject({ ok: false, reason: 'open_items' });
    expect(quietOf(h, 15).read()).toMatchObject({ ok: false, reason: 'day_open' });
    h.deps.db.prepare('UPDATE orders SET carried_over = 1 WHERE order_id = ?').run(order_id);
    expect(quietOf(h).read()).toMatchObject({ ok: true, reason: 'ok' });
    const shift = aShiftOpened();
    append(h, [{ stream_type: shift.stream_type, stream_id: 'SH1', event_type: shift.event_type, payload: { ...shift.payload, shift_id: 'SH1', staff_id: 'S_CASH', drawer_device_id: null } }], { actor: null, device: 'hub' });
    h.clock.advance(31 * MIN);
    expect(quietOf(h).read()).toMatchObject({ ok: false, reason: 'open_items' });
    expect(quietOf(h).ok()).toBe(false);
  });

  it('no business day open → ok (carried orders are parked overnight)', async () => {
    const h = await hub();
    h.clock.advance(31 * MIN);
    expect(quietOf(h, 15).read()).toMatchObject({ ok: true, reason: 'ok' });
  });
});
