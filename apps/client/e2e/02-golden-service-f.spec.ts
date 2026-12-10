import { expect, test } from '@playwright/test';
import { openSession, pairDevice } from '../../hub/test/helpers/test-hub';
import { itemId, PEOPLE, STATIONS } from './02-dine-fixture';
import { goldenService, g, Person, tickets, sana, kashif, minutes, closeTheDay } from './02-golden-service-shared';
// THE GOLDEN SERVICE · chunk f: golden 28, then golden 27 (it closes the business day: always the LAST step of its chunk). The story, the rules and every helper are 02-golden-service-shared.ts's.
// ⚠️ owner 2026-12-09 (CI speed): the one long golden service file is split into chunks (02-golden-service-a … -f) that run
// in parallel CI shards. Each chunk boots its OWN fresh dine-in hub (goldenService()): no chunk reads another's state or
// depends on file order. Every test, assertion and title is the golden service's, unchanged.
// HOW TO ADD A GOLDEN STEP: append it to the last chunk while that chunk runs under ~3 min on CI (tools/ci/e2e-timings.json,
// tablet-landscape); when it is full, start the next letter (this header + goldenService()) and add the file to
// tools/ci/e2e-timings.json after its first CI run (02-golden is in the lane set of tools/ci/e2e-shard.mjs). A step that
// needs an earlier step's state goes into that step's chunk, or builds the state itself through the screens / commands
// (never written to the DB). New helpers go into 02-golden-service-shared.ts.
// FAIL FIRST (the golden day's QA process): a QA round's new steps take its flag, as the golden day's (GD_QA16_FAIL_FIRST,
// GD_QA17_FAIL_FIRST): `const QA18_FAIL_FIRST = process.env['GD_QA18_FAIL_FIRST'] === '1';` in the chunk and
// `test.fail(QA18_FAIL_FIRST, '<ids>: fails on the base (fail first)')` as the step's first line; the plain run is the gate.

goldenService();
/** this chunk's own order numbers (its hub is its own) */
let seq = 0;

const QA18_FAIL_FIRST = process.env['GD_QA18_FAIL_FIRST'] === '1';

// ⚠️ QA18-23 (MAJOR) / QA18-13 (MINOR), 03a v1.2.20 FB-1 / FB-2 / EF-1 (owner rulings 10 Dec 2026): a paid takeaway's
// line fires at least its cook time before the ready-by it was promised — a Garlic Naan on an idle Tandoor, and a Daal
// Mash while the Handi overruns with a queue behind it; a Karahi slot freed early fills from the queue at once and the Karahi's
// wait (the menu tiles' "~N min") drops on the next pass, with no send. Everything it makes is done and served at its end.
test('[golden service 28 · QA18-23, QA18-13] a paid takeaway fires its cook time before its ready-by, on an idle Tandoor or behind an overrunning Handi; a Karahi freed early fills from the queue and its wait drops with no send', async ({ request }) => {
  test.fail(QA18_FAIL_FIRST, 'QA18-23, QA18-13: fails on the base (fail first)');
  const takeaway = async (name: string, items: Array<[string, number]>): Promise<{ order_id: string; ids: string[] }> => {
    seq += 1;
    const order_id = `GS-QA18-${name}-${process.pid}-${seq}`;
    const lines = items.map(([n, quantity], i) => ({ order_item_id: `${order_id}-${i}`, item_id: itemId(n), quantity }));
    const placed = await sana.command(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: name }, lines });
    expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    return { order_id, ids: lines.map((l) => l.order_item_id) };
  };
  const pay = async (order_id: string): Promise<void> => {
    const ref = `order_id=${encodeURIComponent(order_id)}`;
    const v = await sana.query<{ splits: Array<{ split_no: number; state: string }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?${ref}`);
    const due = v.totals_by_mode.find((x) => x.mode_id === 'cash')!.total_minor;
    const split_no = v.splits.find((x) => x.state === 'open')!.split_no;
    expect((await sana.command(request, 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due })).status).toBe(200);
    const after = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?${ref}`);
    const closed = await sana.command(request, 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: after.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  };
  const line = (id: string) => g.state().lines[id]!;
  // the latest fire that still lands by the promise: P − carry − cook − prep
  const latestFire = (id: string): number => g.state().orders[line(id).order_id]!.promise_ms! - line(id).carry_ms - line(id).cook_ms - line(id).prep_ms;
  const tap = async (type: 'StartItem' | 'DoneItem', id: string): Promise<void> => {
    const r = await kashif.command(request, type, { order_item_id: id, ...(type === 'DoneItem' ? { confirm: true } : {}) });
    expect(r.status, `${type} ${id}: ${JSON.stringify(r.body)}`).toBe(200);
  };
  const finish = async (ids: string[]): Promise<void> => {
    for (const id of ids) {
      // a queued line fires as soon as a unit frees (EF-1): the next pass after the Done before it
      await expect.poll(() => line(id).fired_at !== null || line(id).stage !== 'added', { timeout: 15_000, message: `${id} fires before its Start` }).toBe(true);
      if (line(id).stage === 'added') await tap('StartItem', id);
      if (line(id).stage === 'cooking') await tap('DoneItem', id);
    }
    const byOrder = new Map<string, string[]>();
    for (const id of ids) byOrder.set(line(id).order_id, [...(byOrder.get(line(id).order_id) ?? []), id]);
    const served = await kashif.command(request, 'MarkServed', { lines: [...byOrder].map(([order_id, order_item_ids]) => ({ order_id, order_item_ids })) });
    expect(served.status, JSON.stringify(served.body)).toBe(200);
  };
  const untilFired = async (id: string): Promise<void> => {
    const P = g.state().orders[line(id).order_id]!.promise_ms!;
    while (line(id).fired_at === null && g.now() < P) {
      expect.soft(line(id).fire_ms!, `QA18-23: ${id} planned by P − cook at ${new Date(g.now()).toISOString()}`).toBeLessThanOrEqual(latestFire(id));
      await minutes(1);
    }
    await expect.poll(() => line(id).fired_at, { timeout: 15_000, message: `QA18-23: ${id} fires` }).not.toBeNull();
    expect(line(id).fired_at!, `QA18-23: ${id} fires at least its cook time before its ready-by`).toBeLessThanOrEqual(latestFire(id));
  };

  // 1. An idle Tandoor: Token "T6" — 3 × Garlic Naan, paid at once.
  const t6 = await takeaway('T6', [['Garlic Naan', 3]]);
  await pay(t6.order_id);
  await untilFired(t6.ids[0]!);
  await finish(t6.ids);

  // 2. The Handi (no screen: its tickets print, the Pass taps Start / Done) overruns: four Chicken Handi are started and
  //    never Done (they cook past their time), four more queue behind them, then a paid Daal Mash takeaway. Before 03a
  //    v1.2.20 the overrun cascade (F §4.7 D42) slid its fire with the clock past its ready-by (QA18-23's Token 5 / 6).
  const hs: Array<{ order_id: string; ids: string[] }> = [];
  for (let i = 0; i < 8; i += 1) hs.push(await takeaway(`H${i}`, [['Chicken Handi', 1]]));
  await minutes(1);
  const handiCooking = hs.filter((h) => line(h.ids[0]!).fired_at !== null);
  expect(handiCooking, 'four Handi slots: four fire').toHaveLength(4);
  for (const h of handiCooking) await tap('StartItem', h.ids[0]!);
  const t5 = await takeaway('T5', [['Daal Mash', 1]]);
  await pay(t5.order_id);
  await untilFired(t5.ids[0]!);
  await finish([...hs.flatMap((h) => h.ids), ...t5.ids]);

  // 3. QA18-13: the Karahi's four slots cook and four more karahis queue behind them (booked for when the slots free);
  //    two finish early → two of the queue fire at once, one per free slot, in queue order, and the Karahi's wait (the
  //    menu tiles) drops on the next pass — no send in between. Before 03a v1.2.20 a station not completely empty filled
  //    nothing and the queue kept its bookings until the next send.
  const ks: Array<{ order_id: string; ids: string[] }> = [];
  for (let i = 0; i < 8; i += 1) ks.push(await takeaway(`K${i}`, [['Chicken Karahi — Half', 1]]));
  await minutes(1);
  const cooking = ks.filter((k) => line(k.ids[0]!).fired_at !== null);
  expect(cooking, 'four slots: four karahis fire').toHaveLength(4);
  for (const k of cooking) await tap('StartItem', k.ids[0]!);
  const queued = ks.filter((k) => line(k.ids[0]!).fired_at === null);
  const karahiWait = async (): Promise<number> => (await sana.query<{ stations: Array<{ station_id: string; wait_ms: number }> }>(request, 'stations-live')).stations.find((s) => s.station_id === STATIONS.karahi.station_id)!.wait_ms;
  await minutes(4);
  const before = await karahiWait();
  for (const k of cooking.slice(0, 2)) await tap('DoneItem', k.ids[0]!);
  await expect.poll(() => queued.filter((k) => line(k.ids[0]!).fired_at !== null).map((k) => k.order_id), { timeout: 15_000, message: 'EF-1: the first two of the queue fire as soon as two slots free' }).toEqual(queued.slice(0, 2).map((k) => k.order_id));
  const after = await karahiWait();
  expect(after, `QA18-13: the Karahi's wait drops with no send (was ${before / 60_000} min)`).toBeLessThan(before);
  await finish(ks.flatMap((k) => k.ids));
});

// ⚠️ QA17-19 (MAJOR, lead ruling 9 Dec: no change to the queue maths — prove the carry): a paid takeaway whose fire time
// falls after the day close stays in the kitchen's plan across the close and fires at its due time; its ticket prints.
// LAST: it closes the business day.
test('[golden service 27 · QA17-19] a paid takeaway Mutton Karahi due after the day close: the day closes, the clock moves on, it fires at its due time and its Karahi ticket prints', async ({ request }) => {
  seq += 1;
  const order_id = `GS-TK19-${process.pid}-${seq}`;
  const lines = [{ key: 'M', item_id: itemId('Mutton Karahi — Half'), quantity: 1 }];
  const preview = await sana.query<{ pickup_bounds: { earliest_ms: number; latest_ms: number } | null }>(request, `eta-preview?draft=${encodeURIComponent(JSON.stringify({ order_type: 'takeaway', lines }))}`);
  const bounds = preview.pickup_bounds!;
  // 3 h out: past the Karahi's early fill (max_early_ms 60 min + its 28 min cook), so an idle Karahi can't take it at once
  const pickup_at_ms = Math.min(Math.max(g.now() + 180 * 60_000, bounds.earliest_ms), bounds.latest_ms);
  const placed = await sana.command(request, 'SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: 'Walk-in' }, pickup_at_ms, lines: [{ order_item_id: `${order_id}-M`, item_id: itemId('Mutton Karahi — Half'), quantity: 1 }] });
  expect(placed.status, JSON.stringify(placed.body)).toBe(200);
  const ref = `order_id=${encodeURIComponent(order_id)}`;
  const v = await sana.query<{ splits: Array<{ split_no: number; state: string }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?${ref}`);
  const due = v.totals_by_mode.find((x) => x.mode_id === 'cash')!.total_minor;
  const split_no = v.splits.find((x) => x.state === 'open')!.split_no;
  const paid = await sana.command(request, 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  expect(paid.status, JSON.stringify(paid.body)).toBe(200);
  const after = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?${ref}`);
  const closed = await sana.command(request, 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: after.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  const line = () => g.state().lines[`${order_id}-M`];
  const fire_ms = line()?.fire_ms ?? 0;
  expect(fire_ms - g.now(), `its fire time is well ahead: ${JSON.stringify({ now: g.now(), bounds, pickup_at_ms, line: line() })}`).toBeGreaterThan(20 * 60_000);
  expect.soft(line()?.fired_at ?? null, 'not fired yet').toBeNull();

  // the owner closes the night (a skipped count is the owner's: skip-blind-count)
  const phone = pairDevice(g.hub, { type: 'phone', ownerStaffId: PEOPLE.arsalan.staff_id, name: 'Arsalan phone' });
  const arsalan = new Person('arsalan', { token: phone.token, device_id: phone.deviceId, device_type: 'phone' });
  arsalan.token = openSession(g.hub, { kind: 'staff', staffId: PEOPLE.arsalan.staff_id, deviceId: phone.deviceId }).token;
  await closeTheDay(request, arsalan);
  expect(line(), 'QA17-19: the paid takeaway is kept across the close').toBeDefined();
  expect.soft(line()?.fired_at ?? null, 'still not fired at the close').toBeNull();
  // the close re-plans the kept order (03a Q13): its due time is the plan's after the close, never later than the pickup needs
  const planned = line()?.fire_ms ?? 0;
  expect.soft(planned, 'QA17-19: still planned after the close').toBeGreaterThan(g.now());
  expect.soft(planned, 'QA17-19: never later than before the close').toBeLessThanOrEqual(fire_ms);
  const mark = g.mark();
  while (line()?.fired_at == null && g.now() < planned + 2 * 60_000) await minutes(1);
  await expect.poll(() => line()?.fired_at ?? null, { timeout: 15_000, message: 'QA17-19: it fires at its due time' }).not.toBeNull();
  // by its due time: an idle Karahi may take it earlier (03a early fill, up to max_early_ms), never later
  expect.soft((line()?.fired_at ?? Infinity) - planned, 'QA17-19: fired by its due time (within the tick)').toBeLessThanOrEqual(60_000);
  // this takeaway's own ticket (golden 5's T8 Mutton Karahi, sent at the close, prints its table ticket too)
  await expect.poll(() => tickets(mark, 'karahi').filter((s) => /MUTTON KARAHI/.test(s.text) && !/^\s*TABLE /m.test(s.text)).length, { timeout: 15_000, message: 'QA17-19: its Karahi ticket prints' }).toBe(1);
});
