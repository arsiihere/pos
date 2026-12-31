// 12r v0.12 §3.1a SW-2, SW-4 (QA R-89): what a rider's phone gets and may send while the rider app is off. The switch is put
// by the hub's own config apply (BranchConfigApplied and its snapshot), so the hub knows it as in the restaurant.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MyTrips } from '../../src/delivery/queries/my-trips';
import type { Reply, Who } from '../customers/fixtures';
import { PIN } from '../helpers/fixtures';
import { applyRiderApp, pinIn } from '../helpers/rider-device';
import { BILAL, JC, ok, OWAIS, startDoor, ulid, type Bag, type DoorHub } from './door-fixtures';

let d: DoorHub;
beforeEach(async () => {
  d = await startDoor();
  await app(true);
  await d.shift();
});
afterEach(() => d.stop());

const app = (on: boolean | undefined) => applyRiderApp(d.h.hub, on);
const onPhone = async (who: Who = d.phone()) => ((await d.h.query(who, 'my-trips', {})).body.data as MyTrips).trips.flatMap((t) => t.stops.map((s) => s.order_id));
const events = () => d.db().prepare('SELECT COUNT(*) FROM events').pluck().get() as number;
const OFF = { status: 409, error: { code: 'RIDER_APP_OFF' } };
/** each of his three taps is refused, and nothing is written */
async function noTapCounts(b: Bag, who: Who = d.phone()): Promise<void> {
  const before = events();
  for (const r of [await d.done(b, who, { rider_said: 'cash' }), await d.back(b, who), await d.tap(b, { who })] as Reply[]) expect(r).toMatchObject(OFF);
  expect(events()).toBe(before);
}
/** the hub's tables made again from its events */
function rebuild(): void {
  const { hub } = d.h;
  // no checkpoint = catchUp resets the tables and folds every event again
  for (const name of ['branch_config', 'delivery']) expect(d.db().prepare('DELETE FROM projection_checkpoints WHERE projection = ?').run(name).changes).toBe(1);
  const { replayed } = hub.deps.projections.catchUp(d.db(), 'branch-1');
  expect(replayed['branch_config']).toBeGreaterThan(0);
  expect(replayed['delivery']).toBeGreaterThan(0);
}

describe('[12r SW-2, QA R-89] a phone that is still signed in, a trip that left after the switch went off', () => {
  it.each([false, undefined])('%s: the trip is not on it, no tap counts, the settle and its events are as before the module', async (off) => {
    d.phone();
    await app(off);
    const [a, b] = [await d.out(), await d.out()];
    expect(await onPhone()).toEqual([]);
    await noTapCounts(a);
    expect(d.key(a.order_id)).toMatchObject({ state: 'out', bag: null });
    // the counter: no bag question, nothing asked about a phone, the settle of 12 v1.7
    ok(await d.back(b));
    expect(d.key(b.order_id)['state']).toBe('came_back');
    expect(d.key(b.order_id)['bag']).not.toBe('waiting');
    ok(await d.done(a));
    const rider = ((await d.h.query(d.counter(), 'rider-cash', { rider_staff_id: OWAIS })).body.data as { riders: Array<Record<string, unknown>> }).riders[0]!;
    expect(rider).toMatchObject({ phone_has_trip: false });
    const cash = d.price(a.order_id, 'cash');
    const settled = ok(await d.settle([a.order_id], cash)).events.find((e) => e.event_type === 'RiderSettled')!.payload as Record<string, unknown>;
    for (const key of ['orders', 'door_payments', 'said_order_ids', 'extra_for', 'extra_used']) expect(settled).not.toHaveProperty(key);
    expect(d.expected()).toBe(cash);
  });

  it('on again: the trip is on the phone, and his tap counts; off once more: away again', async () => {
    d.phone();
    await app(false);
    const b = await d.out();
    await app(true);
    expect(await onPhone()).toEqual([b.order_id]);
    await app(false);
    expect(await onPhone()).toEqual([]);
    await noTapCounts(b);
    await app(true);
    ok(await d.done(b, d.phone(), { rider_said: 'cash' }));
  });
});

describe('[12r SW-4, QA R-89] a trip that left while it was on', () => {
  it('stays on the phone beside a newer one that does not, also after a rebuild; each tap counts; settled, it is gone', async () => {
    const [cash, wallet] = [await d.out(), await d.out()];
    await app(false);
    const later = await d.out();
    // ten newer trips never push the old one out of the answer
    for (let i = 0; i < 10; i++) await d.out();
    for (const step of ['live', 'rebuilt']) {
      if (step === 'rebuilt') rebuild();
      expect((await onPhone()).sort(), step).toEqual([cash.order_id, wallet.order_id].sort());
      await noTapCounts(later);
    }
    ok(await d.done(cash, d.phone(), { rider_said: 'cash' }));
    const id = ulid();
    ok(await d.tap(wallet, { id }));
    ok(await d.done(wallet, d.phone()));
    ok(await d.settle([cash.order_id, wallet.order_id], d.price(cash.order_id, 'cash'), { door_paid: [{ order_id: wallet.order_id, mode_id: JC, reference: 'W1', door_payment_id: id }], door_payments_seen: [id] }));
    expect(await onPhone()).toEqual([]);
  });

  it('only a rider with such an order signs in; done at the counter, he does not any more', async () => {
    const b = await d.out(OWAIS);
    const [owais, bilal] = [d.phone(OWAIS), d.phone(BILAL)];
    await app(false);
    await d.out(BILAL); // left after the switch
    const signIn = async (w: Who) => {
      const r = await pinIn(d.h.hub, w.token, w.staffId, PIN.a);
      return r.statusCode === 200 ? 'in' : ((r.json() as { error: { code: string } }).error.code);
    };
    expect([await signIn(owais), await signIn(bilal)]).toEqual(['in', 'RIDER_APP_OFF']);
    ok(await d.back(b, d.counter()));
    expect(await signIn(owais)).toBe('RIDER_APP_OFF');
    await app(true);
    expect([await signIn(owais), await signIn(bilal)]).toEqual(['in', 'in']);
  });

  it('a Came back he tapped keeps its order on the phone, and him able to sign in, until the counter has answered for the bag', async () => {
    const b = await d.out();
    ok(await d.back(b, d.phone()));
    await app(false);
    expect(await onPhone()).toEqual([b.order_id]);
    expect((await pinIn(d.h.hub, d.phone().token, OWAIS, PIN.a)).statusCode).toBe(200);
  });
});
