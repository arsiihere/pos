import { expect, test, type APIRequestContext, type Browser, type Page, type Route } from '@playwright/test';
import { openSession, pairDevice } from '../../hub/test/helpers/test-hub';
import { bootDineHub, floorOf, itemId, PEOPLE, STATIONS, tableId, type DineDevice, type DineHub, type StationKey, type Who } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { notPrintedLinesFailed, printedLinesAcked } from '../../hub/src/ws/print-catch-up';

// ⚠️ 02a v1.1.13 · 03a v1.2.16 · 03b v1.0.23 · 03c v1.0.19 — THE GOLDEN SERVICE (docs/reviews/02-dinein-qa1.md, process
// (1), binding): a dinner service on a dine-in hub shaped like the qa-local kit's dinein scenario (02-dine-fixture.ts),
// played through the screens (tablets, kitchen screens, the Pass, the counter) wherever the current UI offers the step.
// Every tablet / floor / order-screen locator lives in helpers/dine-ui.ts. The expected texts are kept HERE (EXPECT) and
// every kitchen screen, Pass, ticket text and hub state is asserted against them.

test.describe.configure({ mode: 'default' });
test.use({ actionTimeout: 15_000 });
test.setTimeout(300_000);

/** what the paper, the kitchen screens and the Pass must say (and never say) */
const EXPECT = {
  /** D1-27: a modifier / note line starts with "- " (never "?" or "»") */
  /** "- " then the text; an option of a multi-unit line reads "- 2 x Extra chutney" (03c SL-8) */
  modLine: (text: string) => new RegExp(`^- (\\d+ x )?${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'),
  badBullets: /^\s*[?»•]/m,
  /** D1-1: a split line's progress on the Pass */
  ofDone: (done: number, all: number) => `${done} of ${all} done`,
  /** D1-3: a held round fired by payment */
  paid: 'PAID',
  /** D1-2 */
  paidFoodComing: 'Paid · food coming',
  // ⚠️ 02a v1.1.18 DN-49 (QA12-1 (4)): the CleanWarn asks; Clean anyway keeps the food on the Pass
  notServed: (n: number) => `${n} ${n === 1 ? 'dish' : 'dishes'} not served yet. Clean anyway?`,
  cleared: '· table cleared: pack or hand over',
  /** D1-4 */
  moved: (item: string, from: string, to: string) => `MOVED  ${item}  ${from} -> ${to}`,
  /** D1-9 */
  weighFirst: 'Weigh first',
};

let g: DineHub;
let seq = 0;

interface Reply {
  status: number;
  body: { data?: { result?: Record<string, unknown> } & Record<string, unknown>; error?: { code: string; details?: Record<string, unknown> } };
}

/** a person's own session on their own device (for hub reads; the steps themselves go through the screens) */
class Person {
  token = '';
  constructor(
    readonly who: Who,
    readonly device: DineDevice,
  ) {}
  get staff_id(): string {
    return PEOPLE[this.who].staff_id;
  }
  private headers() {
    return { Authorization: `Bearer ${this.device.token}`, 'X-Session-Token': this.token };
  }
  async command(request: APIRequestContext, type: string, payload: Record<string, unknown>): Promise<Reply> {
    seq += 1;
    const kebab = type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    const res = await request.post(`${g.baseURL}/commands/${kebab}`, {
      headers: this.headers(),
      data: {
        command_id: `golden-svc-${process.pid}-${seq}`,
        tenant_id: g.tenant_id,
        branch_id: g.branch_id,
        command_type: type,
        payload,
        // eslint-disable-next-line no-restricted-syntax -- the e2e client has no Clock; the hub stamps its own time
        occurred_at: Date.now(),
        actor_id: this.staff_id,
        device_id: this.device.device_id,
      },
    });
    return { status: res.status(), body: (await res.json()) as Reply['body'] };
  }
  async query<T>(request: APIRequestContext, path: string): Promise<T> {
    const res = await request.get(`${g.baseURL}/queries/${path}`, { headers: this.headers() });
    expect(res.status(), `${path} (${this.who}): ${await res.text()}`).toBe(200);
    return ((await res.json()) as { data: T }).data;
  }
}

// ------------------------------------------------------------------------------------------------ hub reads

interface Tile {
  table_id: string;
  name: string;
  state: string;
  seating_id: string | null;
  food_pending?: boolean;
  unserved_count?: number;
  bill_requested_at?: number | null;
  ready_units?: number;
  counter_ready_units?: number;
  refunded?: true;
  held_orders?: number;
  lock?: unknown;
  /** ⚠️ 02a v1.1.25 DN-78: a FREE table's "ordering" presence */
  ordering?: { staff_id: string; name: string | null; mine: boolean } | null;
}
async function tileOf(request: APIRequestContext, p: Person, table: string): Promise<Tile> {
  const body = await p.query<{ floors: Array<{ zones: Array<{ tables: Tile[] }> }> }>(request, 'table-map');
  const t = body.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.name === table);
  expect(t, `table ${table} on the map`).toBeDefined();
  return t!;
}

/** ⚠️ 05 v1.0.72 QA14-12: `p` pays the table's whole bill in cash at the hub (AddPayment + CloseSplit), no counter screen */
async function payAtHub(request: APIRequestContext, p: Person, table: string): Promise<void> {
  const seating_id = (await tileOf(request, p, table)).seating_id!;
  const v = await p.query<{ splits: Array<{ split_no: number; state: string; totals: { as_paid: { total_minor: number } } }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?seating_id=${seating_id}`);
  const due = v.totals_by_mode.find((t) => t.mode_id === 'cash')!.total_minor;
  const split_no = v.splits.find((x) => x.state === 'open')!.split_no;
  const bill_ref = { seating_id };
  const paid = await p.command(request, 'AddPayment', { bill_ref, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  expect(paid.status, `AddPayment ${table}: ${JSON.stringify(paid.body)}`).toBe(200);
  const after = await p.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?seating_id=${seating_id}`);
  const total = after.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor;
  const closed = await p.command(request, 'CloseSplit', { bill_ref, split_no, expected_total_minor: total });
  expect(closed.status, `CloseSplit ${table}: ${JSON.stringify(closed.body)}`).toBe(200);
}

/** the kitchen tickets printed since `mark`, for one station */
const tickets = (mark: number, station: StationKey) => g.slips(mark).filter((s) => s.station_id === STATIONS[station].station_id && (s.kind === 'kitchen' || s.kind === 'reprint'));

// ------------------------------------------------------------------------------------------------ screens

let bilal: Person;
let owais: Person;
let sana: Person;
let kashif: Person;
let screens: Record<string, ui.Screen> = {};

async function staffScreen(browser: Browser, key: string, p: Person, o: { phone?: boolean; viewport?: { width: number; height: number } } = {}): Promise<ui.Screen> {
  const s = await ui.screenOn(browser, g.baseURL, p.device, { viewport: o.viewport ?? (o.phone === true ? { width: 390, height: 844 } : { width: 1280, height: 800 }) });
  p.token = await ui.signIn(s.page, PEOPLE[p.who].name, PEOPLE[p.who].pin, o.phone === true);
  screens[key] = s;
  return s;
}
async function kitchen(browser: Browser, station: Exclude<StationKey, 'counter' | 'handi'>): Promise<ui.Screen> {
  const s = await ui.screenOn(browser, g.baseURL, g.kds[station], { path: '/kds/' });
  screens[`kds:${station}`] = s;
  return s;
}

/** Imran (manager) on his phone: one session on that device for the whole service (golden 7, golden 14) */
let imranP: Person | undefined;
function imranOnPhone(): Person {
  if (imranP === undefined) {
    imranP = new Person('imran', g.imranPhone);
    imranP.token = openSession(g.hub, { kind: 'staff', staffId: PEOPLE.imran.staff_id, deviceId: g.imranPhone.device_id }).token;
  }
  return imranP;
}

/** the hub's clock moves on; the screens see it at the next tick */
async function minutes(n: number): Promise<void> {
  g.minutes(n);
  await new Promise((r) => setTimeout(r, 1_200));
}

test.beforeAll(async ({ browser, request }, info) => {
  if (info.project.name !== 'tablet-landscape') return;
  g = await bootDineHub();
  bilal = new Person('bilal', g.tablet1);
  owais = new Person('owais', g.tablet2);
  sana = new Person('sana', g.counter1);
  kashif = new Person('kashif', g.pass);
  await staffScreen(browser, 'tablet1', bilal);
  await staffScreen(browser, 'tablet2', owais);
  await staffScreen(browser, 'pass', kashif);
  await staffScreen(browser, 'counter1', sana, { viewport: { width: 1920, height: 1080 } });
  await sana.command(request, 'OpenShift', { float_minor: 5_000_00, as_drawer: true });
  for (const k of ['karahi', 'bbq', 'tandoor', 'drinks'] as const) await kitchen(browser, k);
});

test.afterAll(async () => {
  for (const s of Object.values(screens)) await s.context.close().catch(() => undefined);
  screens = {};
  await g?.close();
});

test.beforeEach(({ request }, info) => {
  void request;
  test.skip(info.project.name !== 'tablet-landscape', 'the golden service runs once, on the landscape tablet project');
});

// ------------------------------------------------------------------------------------------------ 1. the golden order

test('[golden service 1 · D1-1, D1-12, D1-13, D1-17, D1-19, D1-27] T7: modifiers, multi-qty and notes → every unit cooked → Pass → Served; the tickets print "-" bullets and one ready time', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const mark = g.mark();
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Karahi — Half', 1, { options: ['Hot'], note: 'less oil, no ginger' });
  await ui.addItem(t1, 'Malai Boti', 2, { options: ['Extra chutney'] });
  await ui.addItem(t1, 'Naan', 4, { options: ['Add butter'] });
  await ui.addItem(t1, 'Fresh Lime', 2);
  await ui.addItem(t1, 'Raita', 1);
  await ui.orderNote(t1, 'Guest allergic to peanuts');
  await ui.send(t1);
  await minutes(1);

  // the karahi fires at once (the longest cook); the rest later, "food together"
  const karahi = tickets(mark, 'karahi');
  expect.soft(karahi.length, 'one Karahi ticket').toBe(1);
  expect.soft(karahi[0]!.text).toMatch(EXPECT.modLine('Hot'));
  expect.soft(karahi[0]!.text).toMatch(EXPECT.modLine('NOTE: less oil, no ginger'));
  expect.soft(karahi[0]!.text).toContain('Guest allergic to peanuts');
  expect.soft(karahi[0]!.text, 'D1-27: no "?" / "»" bullet').not.toMatch(EXPECT.badBullets);
  await ui.cook(screens['kds:karahi']!.page, 'T7', 'Chicken Karahi');

  // the rest fires as the karahi's end comes near; every unit is cooked on its station
  for (let i = 0; i < 18; i += 1) await minutes(1);
  await ui.cook(screens['kds:bbq']!.page, 'T7', 'Malai Boti');
  await ui.cook(screens['kds:tandoor']!.page, 'T7', 'Naan');
  await ui.cook(screens['kds:drinks']!.page, 'T7', 'Fresh Lime');
  for (const st of ['bbq', 'tandoor', 'drinks'] as const) {
    const t = tickets(mark, st);
    expect.soft(t.length, `one ${st} ticket`).toBe(1);
    expect.soft(t[0]!.text, `D1-27 ${st}`).not.toMatch(EXPECT.badBullets);
  }
  expect.soft(tickets(mark, 'bbq')[0]!.text).toMatch(EXPECT.modLine('Extra chutney'));
  expect.soft(tickets(mark, 'tandoor')[0]!.text).toMatch(EXPECT.modLine('Add butter'));
  // D1-17: one ready time on every ticket of the round
  const readyBy = [...new Set((['karahi', 'bbq', 'tandoor', 'drinks'] as const).map((st) => /READY BY\s+(\S+ [AP]M)/.exec(tickets(mark, st)[0]!.text)?.[1] ?? 'none'))];
  expect.soft(readyBy.length, `D1-17: one READY BY on every ticket (${readyBy.join(', ')})`).toBe(1);

  // D1-19: the counter's Raita (no screen, no printer) is done the moment it fires (03a EQ1-7): never in the kitchen,
  // never late, never blocking Ready. (The tablet's "sent to kitchen" text is 02b's read model: not this lane.)
  const view = await bilal.query<{ orders: Array<{ lines: Array<{ name: string; order_item_id: string }> }> }>(request, `seating-orders?seating_id=${encodeURIComponent((await tileOf(request, bilal, 'T7')).seating_id!)}`);
  const raita = view.orders.flatMap((o) => o.lines).find((l) => l.name === 'Raita');
  expect.soft(g.state().lines[raita?.order_item_id ?? '']?.stage, 'D1-19: Raita done at fire').toMatch(/^(done|served)$/);

  // the Pass: every fired line done → Ready to serve; all four naans on one row
  const pass = screens['pass']!.page;
  const card = ui.passCard(pass, 'T7');
  await expect(card).toContainText(/4\s*×\s*Naan/); // ⚠️ 03b v1.0.26 KQ2-4 (QA2 D2-41 / D2-33): the quantity on the name line with "×"
  await ui.passReady(pass, 'T7');
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.markServed(t1, 'Naan');

  // Ask for bill on the tablet; pay at Counter 1 (cash, exact); then Mark clean → Free
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'T7');
  expect.soft((await tileOf(request, bilal, 'T7')).food_pending, 'every item served: no food pending').toBe(false);
  await ui.openTable(t1, 'T7', floorOf('T7'));
  // ⚠️ 02a v1.1.17 DN-46 (lead 2026-12-07): the open sheet turns To clean at the BillClosed frame and then stays put —
  // the same Mark clean button, no More slot, for 5 s
  const paidSheet = ui.sheet(t1);
  const markBtn = paidSheet.getByRole('button', { name: /^Mark clean/ });
  await expect(markBtn).toBeVisible({ timeout: 10_000 });
  const handle = await markBtn.elementHandle();
  await t1.waitForTimeout(5_000);
  expect(await handle!.evaluate((el) => el.isConnected), 'DN-46: the paid sheet never re-mounts').toBe(true);
  await expect(paidSheet.locator('button[data-slot="more"]')).toHaveCount(0);
  await ui.markClean(t1);
  expect.soft((await tileOf(request, bilal, 'T7')).state).toBe('FREE');

  // D1-1: nothing of T7 fires or prints again
  const after = g.mark();
  await minutes(30);
  expect.soft(g.slips(after).filter((s) => s.kind !== 'document'), 'D1-1: no ticket after Served').toEqual([]);
  for (const id of Object.keys(g.state().lines)) {
    const l = g.state().lines[id]!;
    if (l.order_id.length > 0 && ['added', 'cooking'].includes(l.stage)) expect.soft(l.stage, `D1-1: line ${id} left in the kitchen`).toBe('served');
  }
});

// ------------------------------------------------------------------------------------------------ 2. Hold → Paid

test('[golden service 2 · D1-2, D1-3] T12: a held round fired by payment reaches its station LIVE marked PAID; the paid table shows "Paid · 3 coming" and Mark clean warns while food is in the kitchen (Cancel sends nothing)', async ({ request }) => {
  const t2 = screens['tablet2']!.page;
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Chicken Tikka', 1);
  await ui.send(t2);
  await ui.cook(screens['kds:bbq']!.page, 'T12', 'Chicken Tikka');
  await ui.passReady(screens['pass']!.page, 'T12');
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markServed(t2, 'Chicken Tikka');
  // round 2 is held on the bill
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Seekh Kabab ×6', 1);
  await ui.addItem(t2, 'Roghni Naan', 2);
  await ui.hold(t2);
  await ui.dismiss(t2);
  const mark = g.mark();
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.askForBill(t2);
  // ⚠️ 05 v1.0.72 QA14-12 (owner ruling A): the counter's pay screen now asks first (Send now / Remove from bill; golden day
  // steps 14 + 38). This step proves the hub's own net, unchanged: a bill paid with a held round fires it marked PAID (D1-3,
  // QA12-6), so Sana pays T12 straight at the hub, the way a queued pay from a counter arrives.
  await payAtHub(request, sana, 'T12');
  await minutes(1);

  // D1-3: the held round reaches the BBQ and Tandoor screens live, marked PAID; so does the Pass
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab'), 'D1-3: held Seekh Kabab live on BBQ').toBeVisible();
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab'), 'D1-3: marked PAID').toContainText(EXPECT.paid);
  await expect.soft(ui.kdsRow(screens['kds:tandoor']!.page, 'T12', 'Roghni Naan'), 'D1-3: marked PAID').toContainText(EXPECT.paid);
  await expect.soft(ui.passCard(screens['pass']!.page, 'T12').last(), 'D1-3: the Pass shows PAID').toContainText(EXPECT.paid);
  expect.soft(tickets(mark, 'bbq').length, 'the held round prints at BBQ').toBeGreaterThan(0);

  // D1-2: paid is not free; the tile says food is coming; Mark clean is refused with the count
  const tile = await tileOf(request, owais, 'T12');
  expect.soft(tile.state, 'D1-2: a paid table with food in the kitchen is not free').not.toBe('FREE');
  expect.soft(tile.food_pending, `D1-2: ${EXPECT.paidFoodComing}`).toBe(true);
  expect.soft(tile.unserved_count, 'D1-2: Seekh Kabab + 2 Roghni Naan unserved').toBe(3);
  // ⚠️ 02a v1.1.16 DN-27 / v1.1.18 DN-49 (frame CleanWarn): Mark clean on Owais's tablet; the hub's refusal is shown
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await expect.soft(ui.sheet(t2).locator('.tv__m .st'), 'QA12-1: the sheet says Paid · 3 coming').toHaveText('Paid · 3 coming');
  // ⚠️ 02b v1.0.46 DN-B49 / 02a v1.1.18 DN-50 (QA12-6): the held round Paid fired is never silent
  await expect.soft(ui.sheet(t2).locator('[data-paid-sent]'), 'QA12-6: the sheet says the held round went with Paid').toHaveText('Held items sent: bill paid');
  await expect.soft(ui.sheet(t2).locator('[data-held-sent]').first(), 'QA12-6: its chip reads Sent').toHaveText('Sent');
  const answer = t2.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/clean-table'));
  await ui.markClean(t2);
  const reply = await answer;
  const refused = { status: reply.status(), body: (await reply.json()) as Reply['body'] };
  expect.soft(refused.status, 'D1-2: clean with food pending → 409').toBe(409);
  expect.soft(refused.body.error?.code).toBe('TABLE_HAS_UNSERVED');
  expect.soft(refused.body.error?.details?.['count']).toBe(3);
  const warn = ui.frame(t2, 'CleanWarn');
  await expect.soft(warn.locator('.dn-sh__t b'), 'D1-2: the CleanWarn sheet').toHaveText('Clean T12?');
  await expect.soft(warn.locator('[role="alert"] b'), `DN-49: ${EXPECT.notServed(3)}`).toHaveText(EXPECT.notServed(3));
  await expect.soft(warn.locator('[role="alert"] small'), 'D1-2: the refusal names what is in the kitchen').toContainText('Seekh Kabab');
  await expect.soft(warn.locator('[role="alert"] small')).toContainText('Roghni Naan');
  await expect.soft(warn.locator('[data-clean-stay]')).toHaveText(`They stay on the Pass as T12 ${EXPECT.cleared}.`);
  await warn.locator('.dn-sh__f button', { hasText: /^Cancel$/ }).click();
  await expect(warn).toHaveCount(0);
  expect.soft((await tileOf(request, owais, 'T12')).state, 'DN-49: Cancel sends nothing; still not free').not.toBe('FREE');

  // the kitchen finishes; served; then clean frees it
  await ui.cook(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab');
  await ui.cook(screens['kds:tandoor']!.page, 'T12', 'Roghni Naan');
  await ui.passReady(screens['pass']!.page, 'T12');
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markServed(t2, 'Seekh Kabab ×6'); // "Mark 2 served": the round's two ready lines
  expect.soft((await tileOf(request, owais, 'T12')).food_pending, 'all served: no food pending').toBe(false);
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markClean(t2);
  expect.soft((await tileOf(request, owais, 'T12')).state).toBe('FREE');
});

// ------------------------------------------------------------------------------------------------ 3. merge → split back, move

test('[golden service 3 · D1-4] T2 + T1 joined, split back ticking both of T1\'s rounds (all move); a moved party\'s KDS label follows and the station prints MOVED', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T1', floorOf('T1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Malai Boti', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T1', floorOf('T1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Mint Margarita', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.joinTable(t1, 'T1');
  await ui.dismiss(t1);
  // split back: tick T1's two rounds (rounds 2 and 3 of the joined party)
  await ui.openTable(t1, 'T2', floorOf('T2'));
  const said = await ui.splitTo(t1, 'T1', [2, 3]);
  await ui.dismiss(t1);
  const t1Tile = await tileOf(request, bilal, 'T1');
  const orders = t1Tile.seating_id === null ? [] : (await bilal.query<{ orders: unknown[] }>(request, `seating-orders?seating_id=${encodeURIComponent(t1Tile.seating_id)}`)).orders;
  expect.soft(orders.length, `D1-4: both ticked rounds moved back to T1 (said: ${said})`).toBe(2);
  // the BBQ screen labels the Malai Boti with T1 again
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T1', 'Malai Boti'), 'D1-4: the KDS label follows the split').toBeVisible();
  // ⚠️ 02a v1.1.16 DN-30 (D1-4, TQ1-6): T2's Split now offers T1 back as a split-off seating ("split off · 2 orders")
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.more(t1, 'split');
  const back = t1.locator('.dlg[role="dialog"] .mt[data-split-off]');
  await expect.soft(back, 'DN-30: the split-off seating is a Split target').toHaveCount(1);
  await expect.soft(back.locator('b')).toHaveText('T1');
  await expect.soft(back.locator('small')).toHaveText('split off · 2 orders');
  await t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'Cancel' }).click();
  await expect(t1.locator('.dlg[role="dialog"]')).toHaveCount(0);

  // move: T2 → T5 with the Chicken Tikka cooking; the BBQ label follows at once and the station prints MOVED
  await ui.startCooking(screens['kds:bbq']!.page, 'T2', 'Chicken Tikka');
  const mark = g.mark();
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.moveParty(t1, 'T5');
  await minutes(1);
  const moved = g.slips(mark).filter((s) => s.station_id === STATIONS.bbq.station_id);
  expect.soft(moved.map((s) => s.text).join('\n'), 'D1-4: the station prints MOVED').toContain(EXPECT.moved('Chicken Tikka', 'T2', 'T5'));
  await expect.soft(screens['pass']!.page.locator('article.pc', { hasText: 'Chicken Tikka' }).first(), 'D1-4: the Pass label follows').toContainText('T5');
});

// ------------------------------------------------------------------------------------------------ 4. a weighed item

test('[golden service 4 · D1-9] T11: a fish added "Weigh later" shows "Weigh first" on the KDS and ticket; Served is refused until weighed; weighing reprints the line', async ({ request }) => {
  const t2 = screens['tablet2']!.page;
  const mark = g.mark();
  await ui.openTable(t2, 'T11', floorOf('T11'));
  await ui.startRound(t2);
  await ui.addWeighLater(t2, 'Fish (per kg)');
  await ui.send(t2);
  await minutes(1);
  const t = tickets(mark, 'bbq');
  expect.soft(t.map((x) => x.text).join('\n'), 'D1-9: the ticket says Weigh first').toContain(EXPECT.weighFirst);
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T11', 'Fish'), 'D1-9: the KDS says Weigh first').toContainText(EXPECT.weighFirst);
  const t11 = await tileOf(request, owais, 'T11');
  const fishView = await owais.query<{ orders: Array<{ order_id: string; lines: Array<{ name: string; order_item_id: string }> }> }>(request, `seating-orders?seating_id=${encodeURIComponent(t11.seating_id!)}`);
  const fishOrder = fishView.orders.find((o) => o.lines.some((l) => l.name === 'Fish (per kg)'))!;
  const line = { line_id: fishOrder.lines.find((l) => l.name === 'Fish (per kg)')!.order_item_id };
  // Served is refused while the weight is pending
  const early = await owais.command(request, 'MarkServed', { lines: [{ order_id: fishOrder.order_id, order_item_ids: [line.line_id] }] });
  expect.soft(early.status, `D1-9: Served refused until weighed (${JSON.stringify(early.body.error)})`).toBe(409);
  // the counter weighs it (the cashier holds set-line-weight; 02b §3.6) → the station reprints the line with the weight
  const reprint = g.mark();
  const w = await sana.command(request, 'SetLineWeight', { order_item_id: line!.line_id, quantity: 1_250 });
  expect(w.status, JSON.stringify(w.body)).toBe(200);
  await minutes(1);
  expect.soft(g.slips(reprint).filter((x) => x.station_id === STATIONS.bbq.station_id).map((x) => x.text).join('\n'), 'D1-9: the WEIGHED slip with the weight').toMatch(/1\.25\s*kg|1250\s*g/);
  await expect.soft(ui.kdsRow(screens['kds:bbq']!.page, 'T11', 'Fish'), 'D1-9: Weigh first gone').not.toContainText(EXPECT.weighFirst);
});

// ------------------------------------------------------------------------------------------------ 5. running late

test('[golden service 5 · D1-5, D1-11, D1-19] T8: running late only for a FIRED line past its target, naming the table, to the holder; never for a held round or a counter item', async ({ request }) => {
  const t2 = screens['tablet2']!.page;
  const since = g.now();
  await ui.openTable(t2, 'T8', floorOf('T8'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Chicken Wings ×6', 1);
  await ui.addItem(t2, 'Kheer', 1);
  await ui.send(t2);
  // a held round on the same bill: never late
  await ui.openTable(t2, 'T8', floorOf('T8'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Mutton Karahi — Half', 1);
  await ui.hold(t2);
  await ui.dismiss(t2);
  for (let i = 0; i < 25; i += 1) await minutes(1);
  // T8's slips only: the tables of the earlier scenarios may run late on their own (T1's split-back food is fired)
  const key = `dine_in:${(await tileOf(request, owais, 'T8')).seating_id}`;
  const t8Slips = (from: number) => g.alerts(from).filter((a) => a.kind === 'slip_warning' && a.values['table_key'] === key);
  const late = t8Slips(since);
  expect.soft(late.length, 'D1-5: the wings (fired, not done) run late').toBeGreaterThan(0);
  for (const a of late) {
    expect.soft(a.staff, 'D1-5: to the holder (Owais)').toContain(owais.staff_id);
    expect.soft(a.values['table_label'], 'D1-11: the alert names the table').toBe('T8');
  }
  // cooked → no new late alert; the held karahi and the Kheer never raise one
  await ui.cook(screens['kds:bbq']!.page, 'T8', 'Chicken Wings');
  const after = g.now();
  for (let i = 0; i < 25; i += 1) await minutes(1);
  expect.soft(t8Slips(after), 'D1-5: nothing late once the fired line is done').toEqual([]);
});

// ------------------------------------------------------------------------------------------------ 6. Call waiter across teams

test('[golden service 6 · D1-41, D1-11] T9 (Owais\'s): Call waiter from Bilal\'s tablet reaches the holder; the alert names the table', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  await ui.openTable(t2, 'T9', floorOf('T9'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Fresh Lime', 1);
  await ui.send(t2);
  const since = g.now();
  await ui.openTable(t1, 'T9', floorOf('T9'));
  const toast = await ui.callWaiter(t1);
  await ui.dismiss(t1);
  const calls = g.alerts(since).filter((a) => a.kind === 'call_waiter');
  expect.soft(calls.length, `one call (${toast})`).toBe(1);
  expect.soft(calls[0]?.staff, 'D1-41: to the holder').toContain(owais.staff_id);
  expect.soft(calls[0]?.values['table_label'], 'D1-11: names the table').toBe('T9');
  void request;
});

// ------------------------------------------------------------------------------------------------ 7. another waiter's locked table

test('[golden service 7 · D1-8] T3 (Bilal\'s, seated, locked): Owais cannot clean it; a manager with force-release-table-lock can', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  await ui.openTable(t1, 'T3', floorOf('T3'));
  // ⚠️ 02a v1.1.14 DN-6: Take order books nothing until the first Send; Seat now seats T3 with no order
  await ui.seatOnly(t1);
  const tile = await tileOf(request, owais, 'T3');
  expect(tile.seating_id, 'T3 is seated').not.toBeNull();
  // ⚠️ 02a v1.1.16 DN-23: on Owais's tablet Guests left is greyed "Bilal's table" — a tap says why and sends nothing
  await ui.openTable(t2, 'T3', floorOf('T3'));
  let cleans = 0;
  const count = (r: { method(): string; url(): string }) => {
    if (r.method() === 'POST' && r.url().endsWith('/commands/clean-table')) cleans += 1;
  };
  t2.on('request', count);
  const row = await ui.moreRow(t2, 'guests_left');
  await expect.soft(row, 'D1-8: greyed on another\'s table').toHaveAttribute('aria-disabled', 'true');
  await expect.soft(row.locator('small')).toHaveText('Bilal’s table');
  await row.click({ force: true }); // aria-disabled: a tap still says why
  await expect.soft(t2.locator('.toast, [role="status"]', { hasText: 'Bilal’s table' }).first(), 'D1-8: the tap says why').toBeVisible();
  await t2.waitForTimeout(800);
  t2.off('request', count);
  expect.soft(cleans, 'D1-8: nothing sent from the greyed row').toBe(0);
  await ui.dismiss(t2);
  // the hub refuses it all the same (a stale screen, another client)
  const r = await owais.command(request, 'CleanTable', { table_id: tile.table_id, seating_id: tile.seating_id });
  expect.soft(r.status, 'D1-8: refused').toBe(409);
  expect.soft(r.body.error?.code).toBe('TABLE_NOT_YOURS');
  expect.soft((await tileOf(request, owais, 'T3')).state, 'D1-8: still seated').toBe('SEATED');

  // ⚠️ 02a v1.1.16 DN-27 (review H-11): Imran (manager) is ordering at T3 on his phone; Bilal's Guests left → Clean anyway
  // → 409 TABLE_NOT_YOURS { locked_by Imran } → the plain message by the refusal's ids; nothing else changes
  // ⚠️ 02a v1.1.22 DN-71 (QA16-14): Seat now gave Bilal's lock back at once — nobody is ordering, nothing to let go of
  await expect.poll(async () => (await tileOf(request, owais, 'T3')).lock ?? null, { message: 'DN-71: Seat now holds no lock' }).toBeNull();
  const imran = imranOnPhone();
  await expect.poll(async () => (await imran.command(request, 'OpenTable', { table_id: tile.table_id, seating_id: tile.seating_id })).status, { message: 'Imran takes the free lock' }).toBe(200);
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T3'));
  await expect(t1.locator('section.tv[role="dialog"]')).toHaveCount(0);
  await ui.openTable(t1, 'T3', floorOf('T3'));
  await expect(t1.locator('section.tv[role="dialog"]')).toContainText('Imran');
  const answer = t1.waitForResponse((x) => x.request().method() === 'POST' && x.url().endsWith('/commands/clean-table'));
  await ui.markClean(t1);
  const reply = await answer;
  expect.soft(reply.status(), 'D1-8: the holder under another\'s lock → refused').toBe(409);
  const err = ((await reply.json()) as Reply['body']).error;
  expect.soft(err?.code).toBe('TABLE_NOT_YOURS');
  expect.soft(err?.details?.['locked_by_staff_id']).toBe(PEOPLE.imran.staff_id);
  const msg = t1.locator('.dlg[role="dialog"] [data-not-yours]');
  await expect.soft(msg, 'D1-8: TABLE_NOT_YOURS named by the refusal\'s ids').toHaveText('Imran is ordering at T3 — ask Imran or a manager.');
  await t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'OK' }).click();
  await expect(msg).toHaveCount(0);
  expect.soft((await tileOf(request, owais, 'T3')).state, 'D1-8: still seated').toBe('SEATED');
});

// ------------------------------------------------------------------------------------------------ 8. the ask lives on the bill

/** the tile on the floor map shows "Bill asked" (or not) — the screen, not only the hub */
async function tileSaysAsked(page: import('@playwright/test').Page, table_id: string, floor_id: string): Promise<boolean> {
  await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor_id);
  const tileBtn = page.locator(`button[data-table="${table_id}"]`).filter({ visible: true }).first();
  await expect(tileBtn).toBeVisible();
  await page.waitForTimeout(1_200); // the floor's next read
  return /Bill asked/.test(await tileBtn.innerText());
}
async function askedOnDesk(request: APIRequestContext, identifier: string): Promise<number | null | undefined> {
  const body = await sana.query<{ bills: Array<{ identifier: string; asked_at: number | null }> }>(request, 'open-bills');
  return body.bills.find((b) => b.identifier === identifier)?.asked_at;
}

test('[golden service 8 · QA2 D2-2 / D2-17 / D2-12, 02a v1.1.17 DN-31, DN-5] the ask lives on the bill: an unpaid ask survives a round and a join and Paid clears it (T4 + T6); a new bill after Paid is never born asked (T10)', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;

  // case B (DN-5 stays): T4 asks; a new round and a join keep the ask; Paid ends it
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.askForBill(t1);
  const t4 = await tileOf(request, bilal, 'T4');
  expect.soft(t4.bill_requested_at, 'T4 asked').not.toBeNull();
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Roghni Naan', 1);
  await ui.send(t1);
  expect.soft((await tileOf(request, bilal, 'T4')).bill_requested_at, 'DN-5: an unpaid ask survives a new round').not.toBeNull();
  await ui.openTable(t1, 'T4', floorOf('T4'));
  await ui.joinTable(t1, 'T6');
  expect.soft((await tileOf(request, bilal, 'T4')).bill_requested_at, 'DN-5: an unpaid ask survives a join').not.toBeNull();
  expect.soft(await tileSaysAsked(t1, t4.table_id, floorOf('T4')), 'the tile says Bill asked').toBe(true);
  expect.soft(await askedOnDesk(request, 'T4 + T6'), 'Waiting to pay lists the asked bill').not.toBeNull();
  await ui.payAtCounter(screens['counter1']!.page, 'T4 \\+ T6'); // the helper reads the name as a regex
  await minutes(1);
  expect.soft((await tileOf(request, bilal, 'T4')).bill_requested_at, 'D2-2: Paid clears the ask').toBeNull();
  expect.soft(await tileSaysAsked(t1, t4.table_id, floorOf('T4')), 'D2-12: a paid tile never shows Bill asked').toBe(false);

  // case A (D2-2 / D2-17): T10 asks, a round is on the order screen while the counter takes the money; "Start a new bill"
  await ui.openTable(t2, 'T10', floorOf('T10'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Chicken Tikka', 1);
  await ui.send(t2);
  await ui.openTable(t2, 'T10', floorOf('T10'));
  await ui.askForBill(t2);
  await ui.openTable(t2, 'T10', floorOf('T10'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Roghni Naan', 1);
  await ui.payAtCounter(screens['counter1']!.page, 'T10');
  await t2.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first().click();
  const notice = t2.locator('[data-held-paid]');
  await expect(notice, 'the round is refused: the bill was paid').toBeVisible({ timeout: 15_000 });
  await notice.getByRole('button', { name: 'Start a new bill' }).click();
  await expect(notice).toHaveCount(0);
  await t2.getByRole('button', { name: /^Done$/ }).first().click({ timeout: 10_000 }).catch(() => undefined);
  await minutes(1);
  const t10 = await tileOf(request, owais, 'T10');
  expect.soft(t10.seating_id, 'the new bill is open on T10').not.toBeNull();
  expect.soft(t10.bill_requested_at, 'D2-2: a new bill is never born asked').toBeNull();
  expect.soft(await tileSaysAsked(t2, t10.table_id, floorOf('T10')), 'D2-17: the new bill\'s tile does not say Bill asked').toBe(false);
  expect.soft(await askedOnDesk(request, 'T10'), 'D2-0b: Waiting to pay never lists a bill nobody asked for').toBeNull();
});

// ------------------------------------------------------------------------------------------------ 9. the bill and the table
// ⚠️ 02a v1.1.18 DN-47 – DN-51, 03b v1.0.27 KQ12-1 (QA12-1 BLOCKER, QA12-4): paying closes the bill, never the table.
test('[golden service 9 · QA12-1, QA12-4, 02a v1.1.18 DN-47 – DN-51] (a) pay while the karahi cooks → "Paid · 1 coming" → Serve → "Paid" → Start a new bill → pay → Mark clean; (b) pay with all served → "Paid" + Mark clean (Family 1 again); (c) Mark clean with 1 unserved → warning → it stays on the Pass, labelled', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  const word = (page: typeof t1) => ui.sheet(page).locator('.tv__m .st');
  const slots = async (page: typeof t1) => ui.sheet(page).locator('[data-slot]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-slot')));

  // (a) Family 1: the karahi cooks while the counter takes the money
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Karahi — Half', 1, { options: ['Hot'] });
  await ui.send(t1);
  await ui.startCooking(screens['kds:karahi']!.page, 'Family 1', 'Chicken Karahi');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'Family 1');
  await minutes(1);
  const a1 = await tileOf(request, bilal, 'Family 1');
  expect.soft(a1.state, '(a) paid is not free').toBe('NEEDS_CLEANING');
  expect.soft(a1.food_pending, '(a) food coming').toBe(true);
  expect.soft(a1.unserved_count, '(a) 1 coming').toBe(1);
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await expect.soft(word(t1), '(a) the sheet says Paid · 1 coming').toHaveText('Paid · 1 coming');
  expect.soft(await slots(t1), '(a) Start a new bill · Serve · Bill · Clean').toEqual(['add', 'serve', 'bill', 'clean']);
  await expect.soft(ui.sheet(t1).locator('button[data-slot="bill"]'), '(a) Bill greyed "Paid"').toHaveAttribute('aria-disabled', 'true');
  await expect.soft(ui.sheet(t1).locator('.tv__main'), '(a) no Mark clean on top while food is coming').toHaveCount(0);
  await expect.soft(ui.sheet(t1).getByText('Chicken Karahi — Half').first(), '(a) the round lines show').toBeVisible();
  // the karahi lands: Serve from the paid sheet
  await ui.cook(screens['kds:karahi']!.page, 'Family 1', 'Chicken Karahi');
  await ui.passReady(screens['pass']!.page, 'Family 1');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  const serve = ui.sheet(t1).locator('button[data-slot="serve"]');
  await expect(serve).not.toHaveAttribute('aria-disabled', 'true', { timeout: 15_000 });
  await ui.sheet(t1).getByRole('button', { name: /^Served all 1 to Family 1/ }).click();
  await expect.soft(word(t1), '(a) served → Paid').toHaveText('Paid', { timeout: 15_000 });
  await expect.soft(ui.sheet(t1).locator('.tv__main'), '(a) Paid: Mark clean on top').toHaveText('Mark clean');
  const a2 = await tileOf(request, bilal, 'Family 1');
  expect.soft([a2.state, a2.food_pending], '(a) Paid, nothing coming, no auto-close').toEqual(['NEEDS_CLEANING', false]);
  // Start a new bill: a drink on the same seating — a new bill, never born asked; the paid bill stays paid
  await ui.sheet(t1).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first().click();
  await expect(t1).toHaveURL(/#\/order\/dine_in\//);
  await ui.addItem(t1, 'Mint Margarita', 1);
  await ui.send(t1);
  await minutes(1);
  const a3 = await tileOf(request, bilal, 'Family 1');
  expect.soft(a3.seating_id, '(a) the same seating').toBe(a1.seating_id);
  expect.soft(a3.state, '(a) the new bill is open').not.toBe('NEEDS_CLEANING');
  expect.soft(a3.bill_requested_at, '(a) the new bill is never born "Bill asked"').toBeNull();
  // the drink comes and is served (a fired, unserved line would read "Paid · 1 coming" again after this bill)
  await ui.cook(screens['kds:drinks']!.page, 'Family 1', 'Mint Margarita');
  await ui.passReady(screens['pass']!.page, 'Family 1');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.sheet(t1).getByRole('button', { name: /^Served all 1 to Family 1/ }).click();
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'Family 1');
  await minutes(1);
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await expect.soft(word(t1), '(a) the second bill paid → Paid').toHaveText('Paid', { timeout: 15_000 });
  await ui.markClean(t1);
  expect.soft((await tileOf(request, bilal, 'Family 1')).state, '(a) Mark clean frees it').toBe('FREE');

  // (b) Family 1 again (free after (a); T3 is still held by golden service 7): everything served, then paid → "Paid" with Mark clean on top
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await ui.cook(screens['kds:bbq']!.page, 'Family 1', 'Chicken Tikka');
  await ui.passReady(screens['pass']!.page, 'Family 1');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.markServed(t1, 'Chicken Tikka');
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, 'Family 1');
  await minutes(1);
  await ui.openTable(t1, 'Family 1', floorOf('Family 1'));
  await expect.soft(word(t1), '(b) Paid').toHaveText('Paid', { timeout: 15_000 });
  await expect.soft(ui.sheet(t1).locator('.tv__main'), '(b) Mark clean is the main action').toHaveText('Mark clean');
  const cleanAnswer = t1.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/clean-table'));
  await ui.markClean(t1);
  expect.soft((await cleanAnswer).status(), '(b) nothing unserved → cleaned at once').toBe(200);
  expect.soft((await tileOf(request, bilal, 'Family 1')).state, '(b) free').toBe('FREE');

  // (c) T12: paid with the Seekh Kabab still on the grill → Mark clean warns; Clean anyway; it stays on the Pass, labelled
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.startRound(t2);
  await ui.addItem(t2, 'Seekh Kabab ×6', 1);
  await ui.send(t2);
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.askForBill(t2);
  await ui.payAtCounter(screens['counter1']!.page, 'T12');
  await minutes(1);
  await ui.openTable(t2, 'T12', floorOf('T12'));
  await ui.markClean(t2);
  const warn = ui.frame(t2, 'CleanWarn');
  await expect.soft(warn.locator('[role="alert"] b'), `(c) ${EXPECT.notServed(1)}`).toHaveText(EXPECT.notServed(1));
  const anyway = t2.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/clean-table'));
  await warn.locator('.dn-sh__f button', { hasText: /^Clean anyway$/ }).click();
  const sentAnyway = await anyway;
  expect.soft(sentAnyway.status(), '(c) Clean anyway is accepted').toBe(200);
  expect.soft((sentAnyway.request().postDataJSON() as { payload: { unserved_ok?: boolean } }).payload.unserved_ok, '(c) with unserved_ok').toBe(true);
  await expect(warn).toHaveCount(0);
  expect.soft((await tileOf(request, owais, 'T12')).state, '(c) the table is free').toBe('FREE');
  const card = ui.passCard(screens['pass']!.page, 'T12').last();
  await expect.soft(card, '(c) the Seekh Kabab stays on the Pass').toContainText('Seekh Kabab');
  await expect.soft(card.locator('[data-cleared]'), '(c) labelled "T12 · table cleared: pack or hand over"').toHaveText(EXPECT.cleared, { timeout: 15_000 });
  // the grill finishes: still handed over from the Pass, still labelled
  await ui.cook(screens['kds:bbq']!.page, 'T12', 'Seekh Kabab');
  await expect.soft(card.locator('[data-cleared]'), '(c) still labelled once ready').toHaveText(EXPECT.cleared);
});

// ⚠️ 03b v1.0.28 KQ13-3 (QA13-3 MAJOR): golden 9 (c) left T12's Seekh Kabab on the Pass, labelled "table cleared"
test('[golden service 10 · QA13-3] the cleared T12\'s food handed over at the Pass is finished by the hand-over: off the Pass, served, nothing waits for a Served on a free table', async () => {
  const pass = screens['pass']!.page;
  const card = ui.passCard(pass, 'T12').last();
  await expect(card).toContainText('Seekh Kabab');
  if (!(await card.locator('.pc__rdy').isVisible())) await ui.passReady(pass, 'T12');
  await card.locator('.btn--hand').click();
  await pass.locator('.rcv', { hasText: 'Bilal' }).click();
  await expect(card, 'QA13-3: the hand-over finishes it — off the Pass').toHaveCount(0, { timeout: 15_000 });
  const kabab = Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.bbq.station_id && g.state().orders[l.order_id]?.table_id === tableId('T12'));
  expect(kabab.length, 'the T12 kabab line').toBeGreaterThan(0);
  expect(kabab.every((l) => l.stage === 'served'), 'QA13-3: served by the hand-over').toBe(true);
});

// ⚠️ 02b v1.0.47 DN-B51, 02a v1.1.19 (QA13-2 MAJOR, lead ruling binding): a tablet send that gets no answer never looks
// lost — after ≤ 10 s "Not sure it was sent · Checking…", a re-check by the same command id, then "Sent" or "Not sent ·
// Send again" (never hidden behind the overlay); never a double order. The tunnel is cut by holding every submit-order
// (no answer at all, as the dropped forward); restored, the first send reaches the hub late and Send again gets its answer.
const ordersOn = (table: string) => Object.values(g.state().orders).filter((o) => o.table_id === tableId(table));
const SUBMIT = '**/commands/submit-order';
async function sendCut(page: Page): Promise<Route[]> {
  const held: Route[] = [];
  await page.route(SUBMIT, (r) => void held.push(r));
  await page.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first().click();
  const d = page.locator('.dlg[role="dialog"]');
  await expect(d, 'QA13-2: after ≤ 10 s the send says it is not sure').toContainText('Not sure it was sent', { timeout: 12_000 });
  await expect(d).toContainText('Checking…');
  return held;
}

test('[golden service 11 · QA13-2, QA13-1, QA14-13] T2: the send cut mid-way → "Not sure it was sent · Checking…" → "Not sent · Send again" → restored → Sent, exactly one order; the Ready-at-once Kheer (a counter item) never waits on the Pass and the tile reads Counter ready, as the sheet — never Food ready, never Drinks (QA15-11)', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  // T2 holds golden 3's order (its party moved to T5): count only the orders this test adds
  const before = ordersOn('T2').length;
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Kheer', 1);
  const held = await sendCut(t1);
  const d = t1.locator('.dlg[role="dialog"]');
  const again = d.getByRole('button', { name: 'Send again' });
  await expect(again, 'QA13-2: ends "Not sent · Send again", on top').toBeVisible({ timeout: 25_000 });
  await expect(d).toContainText('Not sent');
  expect(held.length, 'the send and its re-check went out').toBeGreaterThanOrEqual(1);
  expect(ordersOn('T2').length - before, 'nothing reached the hub yet').toBe(0);
  // restored: the first send reaches the hub late, then Send again (the same command id) gets the stored answer
  await t1.unroute(SUBMIT);
  for (const r of held) await r.continue().catch(() => undefined);
  await again.click();
  await expect(d.locator('h2#send-t'), 'QA13-2: the tablet shows it sent').toHaveText('Sent', { timeout: 15_000 });
  await d.getByRole('button', { name: /^Done$/ }).click();
  expect(ordersOn('T2').length - before, 'QA13-2: exactly one order on the hub').toBe(1);

  // QA13-1: the Kheer (Ready at once) is done at fire — no Pass card, no "Ready to serve" tap
  // ⚠️ 02a v1.1.20 DN-57 (QA14-13 MAJOR): it is the counter's, not the kitchen's — tile and sheet read "Drinks ready",
  // never "Food ready" (the kitchen's food at the Pass only); the hub counts it apart (counter_ready_units)
  await minutes(1);
  await expect.soft(ui.passCard(screens['pass']!.page, 'T2'), 'QA13-1: a Ready-at-once line never waits on the Pass').toHaveCount(0);
  const k = await tileOf(request, bilal, 'T2');
  expect.soft([k.ready_units, k.counter_ready_units], 'QA14-13: the counter\'s ready, never the kitchen\'s').toEqual([0, 1]);
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await expect.soft(ui.sheet(t1).locator('[data-promise]'), 'QA13-1: the sheet reads ready').toHaveAttribute('data-promise', 'ready');
  // ⚠️ 02a v1.1.21 DN-64 (QA15-11): a Kheer (or Raita) is no drink — "Ready at the counter" / "Counter ready"
  await expect.soft(ui.sheet(t1).locator('[data-promise]'), 'QA14-13 / QA15-11: the sheet reads Ready at the counter').toContainText('Ready at the counter');
  await expect.soft(ui.sheet(t1).locator('[data-promise]'), 'QA15-11: never a drink').not.toContainText('Drinks');
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T2'));
  const tile = t1.locator(`button[data-table="${tableId('T2')}"]`);
  await expect.soft(tile, 'QA14-13 / QA15-11: the tile reads Counter ready').toContainText('Counter ready');
  await expect.soft(tile, 'QA15-11: never a drink').not.toContainText('Drinks');
  await expect.soft(tile, 'QA14-13: never "Food ready" for the counter').not.toContainText('Food ready');
  await expect.soft(tile, 'QA13-1: never "Cooking"').not.toContainText('Cooking');
  await ui.openTable(t1, 'T2', floorOf('T2'));
  await ui.sheet(t1).getByRole('button', { name: /^Served all 1 to T2/ }).click();
  await expect.poll(() => (tileOf(request, bilal, 'T2')).then((x) => x.counter_ready_units), { timeout: 15_000 }).toBe(0);
});

test('[golden service 12 · QA13-2, QA14-7] T7: a send cut mid-way, then the tablet reloads — the cart is kept with its command id; reopened it says "1 order not sent · Send / Discard" and sends nothing until Send is tapped, then Sent, exactly one order', async () => {
  const t1 = screens['tablet1']!.page;
  // T7 holds golden 2's orders: count only the orders this test adds
  const before = ordersOn('T7').length;
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Raita', 1);
  const held = await sendCut(t1);
  // the send and its re-check got no answer ("Not sent · Send again"); the device loses both requests (they never
  // reached the hub) and the tablet is reloaded
  await expect(t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'Send again' })).toBeVisible({ timeout: 25_000 });
  for (const r of held) await r.abort('connectionreset').catch(() => undefined);
  await t1.unroute(SUBMIT);
  await t1.reload();
  bilal.token = await ui.signIn(t1, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  expect(ordersOn('T7').length - before, 'nothing reached the hub').toBe(0);
  // ⚠️ 02a v1.1.23 DN-74: nobody has acted since the sign-in, so the app opens the restored unsent order by itself —
  // the test waits for that order screen (never opens the table itself: two navigations raced the leave guard)
  await expect(t1, 'DN-74: no action → the restored order opens by itself').toHaveURL(new RegExp(`#/order/dine_in/${tableId('T7')}\\?`), { timeout: 15_000 });
  // ⚠️ 02b v1.0.48 DN-B53 (QA14-7 MAJOR): the kept cart comes back with its ids and is checked with the hub by them
  // (read only): not on the hub → "1 order not sent · Send / Discard"; nothing is sent without a tap
  const d = t1.locator('.dlg[role="dialog"]');
  const sent = d.locator('h2#send-t', { hasText: /^Sent$/ });
  const unsent = t1.locator('[data-unsent]');
  await expect(unsent, 'QA14-7: the cart is kept across the reload, "1 order not sent"').toContainText('1 order not sent', { timeout: 15_000 });
  await expect(unsent.getByRole('button', { name: 'Discard' })).toBeVisible();
  await minutes(1);
  expect(ordersOn('T7').length - before, 'QA14-7: never sent without a tap').toBe(0);
  await unsent.getByRole('button', { name: /^Send$/ }).click();
  await expect(sent, 'QA13-2: the tablet shows it sent').toBeVisible({ timeout: 15_000 });
  await d.getByRole('button', { name: /^Done$/ }).click();
  expect(ordersOn('T7').length - before, 'QA13-2: exactly one order').toBe(1);
});

// ⚠️ 02a v1.1.23 DN-74 (lead ruling): the person acts after the sign-in, before the app would open the restored unsent
// order — they are never taken away: the floor stays, "<table>'s order isn't sent · Open", the tile "1 order not sent";
// Open goes to the order screen with the kept cart. A kept unsent cart is a FREE table's (02b DN-B53): golden 12 seated T7,
// so this takes a table free by now on Bilal's tablet (as golden 14); Discard leaves it free
test('[golden service 12b · 02a v1.1.23 DN-74] a free table: a send cut, a reload, the floor tapped before the sign-in lands — the floor stays with "<table>\'s order isn\'t sent · Open" and the tile "1 order not sent"; Open opens the kept cart', async ({ request }) => {
  const t1 = screens['tablet1']!.page;
  let table = '';
  for (const x of ['T1', 'T3', 'T4', 'T5', 'T6', 'Family 1']) {
    if ((await tileOf(request, bilal, x)).state !== 'FREE') continue;
    table = x;
    break;
  }
  expect(table, 'a free table on Bilal\'s tablet').not.toBe('');
  const before = ordersOn(table).length;
  await ui.openTable(t1, table, floorOf(table));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Raita', 1);
  const held = await sendCut(t1);
  await expect(t1.locator('.dlg[role="dialog"]').getByRole('button', { name: 'Send again' })).toBeVisible({ timeout: 25_000 });
  for (const r of held) await r.abort('connectionreset').catch(() => undefined);
  await t1.unroute(SUBMIT);
  await t1.reload();
  // the sign-in's session read is held, so the person's tap lands first, deterministically
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const SESSION = '**/queries/session';
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let sessionReads = 0;
  await t1.route(SESSION, async (r) => {
    sessionReads += 1;
    await gate;
    await r.continue();
  });
  bilal.token = await ui.signIn(t1, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  await expect.poll(() => sessionReads, 'the sign-in reads its session').toBeGreaterThan(0);
  await t1.locator('.dn-zone__h').first().click(); // the person taps the floor
  release();
  const notice = t1.locator('[data-kept-unsent]');
  await expect(notice, 'DN-74: acted → the floor says so').toContainText(`${table}'s order isn't sent`, { timeout: 15_000 });
  await expect(t1, 'DN-74: acted → never taken away').toHaveURL(/#\/tables\?floor=/);
  await expect(t1.getByRole('button', { name: new RegExp(`^${table}(,|$)`) }).filter({ visible: true }).first().locator('[data-unsent-tile]')).toHaveText('1 order not sent');
  expect(ordersOn(table).length - before, 'nothing sent without a tap').toBe(0);
  await notice.getByRole('button', { name: 'Open' }).click();
  await expect(t1).toHaveURL(new RegExp(`#/order/dine_in/${tableId(table)}\\?`));
  const unsent = t1.locator('[data-unsent]');
  await expect(unsent, 'the cart is never lost').toContainText('1 order not sent', { timeout: 15_000 });
  await expect(notice).toHaveCount(0);
  await unsent.getByRole('button', { name: 'Discard' }).click();
  await expect(unsent).toHaveCount(0);
  expect(ordersOn(table).length - before, 'Discard sends nothing').toBe(0);
  await t1.unroute(SESSION);
});

test('[golden service 13 · QA13-8] T7: after the tablet prints the check bill, "Add" opens the menu; after a reload too', async () => {
  const t1 = screens['tablet1']!.page;
  const addSlot = () => ui.sheet(t1).locator('[data-slot="add"] .dn-slot__main, button[data-slot="add"]').first();
  await ui.openTable(t1, 'T7', floorOf('T7'));
  const bill = ui.sheet(t1).locator('button[data-slot="bill"]');
  if ((await bill.getAttribute('aria-expanded')) !== 'true') await bill.click();
  const printed = t1.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/print-check-bill'));
  await ui.sheet(t1).locator('[data-print-check]').click();
  expect((await printed).status(), 'the check bill prints').toBe(200);
  await addSlot().click();
  await expect(t1, 'QA13-8: Add opens the menu after a check bill print').toHaveURL(/#\/order\/dine_in\//, { timeout: 10_000 });
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf('T7'));
  await t1.reload();
  bilal.token = await ui.signIn(t1, PEOPLE.bilal.name, PEOPLE.bilal.pin);
  await ui.openTable(t1, 'T7', floorOf('T7'));
  await addSlot().click();
  await expect(t1, 'QA13-8: Add opens the menu after a reload').toHaveURL(/#\/order\/dine_in\//, { timeout: 10_000 });
});

// ⚠️ 03b v1.0.29 KQ14-1, 03c v1.0.26 PQ14-1, 02a v1.1.20 DN-58 (QA14-14 MAJOR, lead ruling binding): a bill paid and then
// returned in full before its food was served — nothing is left to cook: the Pass card and the station's line go, both
// screens say "Refunded · don't cook" (until OK), the station prints REFUNDED - DON'T COOK, and the tablet reads
// "Refunded" (never "Paid · 1 coming").
test('[golden service 14 · QA14-14] a fully refunded bill\'s unserved food: off the Pass and the KDS with "Refunded · don\'t cook", REFUNDED on paper, the tablet reads Refunded', async ({ request }) => {
  const pass = screens['pass']!.page;
  const bbq = screens['kds:bbq']!.page;
  // a table free by now, on the tablet of the waiter whose zone holds it (Bilal: Main / Family, Owais: Upper)
  let table = '';
  for (const x of ['T1', 'T3', 'T4', 'T5', 'T6', 'Family 1', 'T8', 'T9', 'T10', 'T11']) {
    if ((await tileOf(request, bilal, x)).state !== 'FREE') continue;
    table = x;
    break;
  }
  expect(table, 'a free table').not.toBe('');
  const upper = /^T(8|9|10|11)$/.test(table);
  const t1 = screens[upper ? 'tablet2' : 'tablet1']!.page;
  const waiter = upper ? owais : bilal;
  await ui.openTable(t1, table, floorOf(table));
  await ui.startRound(t1);
  await ui.addItem(t1, 'Chicken Tikka', 1);
  await ui.send(t1);
  await minutes(1);
  await expect(ui.passCard(pass, table), 'the Tikka is on the Pass').toHaveCount(1, { timeout: 15_000 });
  // the BBQ cook starts it: fired, its ticket printed
  await ui.startCooking(bbq, table, 'Chicken Tikka');
  await ui.openTable(t1, table, floorOf(table));
  await ui.askForBill(t1);
  await ui.payAtCounter(screens['counter1']!.page, table);
  await minutes(1);
  expect.soft((await tileOf(request, waiter, table)).unserved_count, 'paid with the Tikka still coming').toBe(1);
  // the guests leave unfed: the whole bill comes back (Sana asks, Imran approves)
  const seating_id = (await tileOf(request, waiter, table)).seating_id!;
  const view = await sana.query<{ splits: Array<{ invoice: { invoice_id: string } | null }> }>(request, `bill?seating_id=${seating_id}`);
  const invoice_id = view.splits[0]!.invoice!.invoice_id;
  const mark = g.mark();
  const asked = await sana.command(request, 'ReturnFromInvoice', { invoice_id, lines: 'all', reason_code: 'quality' });
  expect(asked.status, JSON.stringify(asked.body.error)).toBe(200);
  const imran = imranOnPhone();
  const alert_id = (asked.body.data!.result!['pending'] as { alert_id: string }).alert_id;
  const ok = await imran.command(request, 'AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  expect(ok.status, JSON.stringify(ok.body.error)).toBe(200);
  // KQ14-1: off the Pass and the station, each saying so until OK
  await expect.soft(ui.passCard(pass, table), 'QA14-14: off the Pass').toHaveCount(0, { timeout: 15_000 });
  const passNote = pass.locator('[data-refunded]');
  await expect.soft(passNote, 'QA14-14: the Pass says Refunded · don\'t cook').toContainText("Refunded · don't cook");
  await expect.soft(passNote).toContainText('Chicken Tikka');
  const kdsNote = bbq.locator('[data-refunded]');
  await expect.soft(kdsNote, 'QA14-14: the BBQ screen says Refunded · don\'t cook').toContainText("Refunded · don't cook", { timeout: 15_000 });
  await kdsNote.getByRole('button', { name: 'OK' }).click();
  await passNote.getByRole('button', { name: 'OK' }).click();
  await expect.soft(passNote).toHaveCount(0);
  const tikka = Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.bbq.station_id && g.state().orders[l.order_id]?.table_id === tableId(table));
  expect.soft(tikka.length > 0 && tikka.every((l) => l.stage === 'served'), 'QA14-14: closed (served, estimated)').toBe(true);
  // PQ14-1: the station's paper (its ticket printed at fire, the line cooking)
  await expect.poll(() => g.slips(mark).filter((x) => x.station_id === STATIONS.bbq.station_id).map((x) => x.text).join('\n'), { timeout: 15_000 }).toContain("REFUNDED - DON'T COOK");
  // DN-58: the tablet reads Refunded, nothing coming
  const tile = await tileOf(request, waiter, table);
  expect.soft([tile.refunded, tile.unserved_count ?? 0], 'QA14-14: the tile is refunded, nothing coming').toEqual([true, 0]);
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const face = t1.locator(`button[data-table="${tableId(table)}"]`);
  await expect.soft(face, 'QA14-14: the tile reads Refunded').toContainText('Refunded');
  await expect.soft(face, 'QA14-14: never "Paid · 1 coming"').not.toContainText('coming');
  await ui.openTable(t1, table, floorOf(table));
  await expect.soft(ui.sheet(t1).locator('.tv__m .st'), 'QA14-14: the sheet reads Refunded').toHaveText('Refunded');
  await expect.soft(ui.sheet(t1).locator('.tv__m'), 'QA14-20: a paid / refunded sheet never reads "Open N min"').not.toContainText(/Open \d+ min/);
  await ui.markClean(t1);
});

// ------------------------------------------------------------------------------------------------ QA round 15

/** a free table of `tables`, with the tablet and person of its zone (Bilal: Main / Family, Owais: Upper) */
/** every dine-in table of the fixture: earlier steps leave some seated, paid or to clean */
const ANY = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'];
const anyFrom = (first: string[]): string[] => [...first, ...ANY.filter((x) => !first.includes(x))];

async function freeTable(request: APIRequestContext, tables: string[]): Promise<{ table: string; page: Page; waiter: Person }> {
  for (const x of tables) {
    if ((await tileOf(request, bilal, x)).state !== 'FREE') continue;
    const upper = /^T(8|9|10|11|12)$/.test(x);
    return { table: x, page: screens[upper ? 'tablet2' : 'tablet1']!.page, waiter: upper ? owais : bilal };
  }
  // the earlier steps hold every table: free one as a waiter would — a paid table cleaned, else a seated table with no
  // order (Guests left), else a table with everything served paid at the hub and cleaned, else (owed food) paid and
  // cleaned anyway by the manager
  for (const pass of ['paid', 'seated', 'pay', 'owed'] as const) {
    for (const x of tables) {
      const tile = await tileOf(request, bilal, x);
      const upper = /^T(8|9|10|11|12)$/.test(x);
      const waiter = upper ? owais : bilal;
      const page = screens[upper ? 'tablet2' : 'tablet1']!.page;
      const free = (held: boolean) => !held && tile.lock == null;
      // nothing owed to the table (no food coming, no held round), no one ordering at it
      const settled = tile.food_pending !== true && (tile.unserved_count ?? 0) === 0 && free((tile.held_orders ?? 0) > 0);
      const billed = ['ORDERED', 'FOOD_ON_TABLE', 'BILL_REQUESTED'].includes(tile.state);
      if (pass === 'owed') {
        // the last resort, as golden day's manager does: the bill paid at the hub, then Imran's "Clean anyway"
        // (02a v1.1.18 DN-49 `unserved_ok`) for food never marked served
        if (!free((tile.held_orders ?? 0) > 0) || !(billed || tile.state === 'NEEDS_CLEANING')) continue;
        if (billed) await payAtHub(request, sana, x);
        const r = await imranOnPhone().command(request, 'CleanTable', { table_id: tile.table_id, seating_id: tile.seating_id, unserved_ok: true });
        expect(r.status, `${x} cleaned anyway: ${JSON.stringify(r.body)}`).toBe(200);
      } else {
        if (!settled || !(pass === 'paid' ? tile.state === 'NEEDS_CLEANING' : pass === 'seated' ? tile.state === 'SEATED' : billed && tile.state !== 'ORDERED')) continue;
        if (pass === 'pay') await payAtHub(request, sana, x);
        await ui.openTable(page, x, floorOf(x));
        await ui.markClean(page);
      }
      await expect.poll(async () => (await tileOf(request, bilal, x)).state, `${x} cleaned`).toBe('FREE');
      return { table: x, page, waiter };
    }
  }
  throw new Error(`no free table of ${tables.join(', ')}`);
}

/** a free table's sheet: its seat sheet drawn (the sheet's first read may land after it opened) */
async function openFree(page: Page, table: string): Promise<void> {
  await ui.openTable(page, table, floorOf(table));
  await expect(ui.sheet(page).locator('[data-seat-sheet]'), `${table} opens free`).toBeVisible({ timeout: 15_000 });
}

/** the kitchen printer answers for every unacked kitchen job of `table`: acked (printed) or a failed send */
function printerAnswers(table: string, acked: boolean): void {
  const db = g.hub.deps.db;
  const orders = Object.values(g.state().orders).filter((o) => o.table_id === tableId(table)).map((o) => o.order_id);
  const jobs = db
    .prepare(`SELECT job_id, kind, printer_id, station_id, ticket_id FROM print_jobs WHERE kind = 'kitchen' AND acked_at IS NULL AND order_id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(orders)) as Array<{ job_id: string; kind: string; printer_id: string | null; station_id: string; ticket_id: string }>;
  expect(jobs.length, `${table} has a kitchen ticket waiting`).toBeGreaterThan(0);
  for (const j of jobs) {
    const job = { ...j, printer_id: j.printer_id ?? 'PR_KITCHEN' };
    if (acked) {
      db.prepare('UPDATE print_jobs SET acked_at = ? WHERE job_id = ?').run(g.now(), j.job_id);
      printedLinesAcked(db)(job as never, g.now());
    } else {
      db.prepare('UPDATE print_jobs SET attempts = attempts + 1 WHERE job_id = ?').run(j.job_id);
      notPrintedLinesFailed(db)(job as never, g.now());
    }
  }
}

// ⚠️ 03b v1.0.30 KQ15-1 (QA15-5 MAJOR, lead ruling binding): every Pass card shows its print state and a Reprint — a
// card whose only station has no screen (the kit's BBQ / Handi: printer only) too; with the kitchen printer off it warns.
test('[golden service 15 · QA15-5] a Handi-only card (no screen, printer only): "Not printed · Kitchen printer" while the printer is off, "Printed" once it answers, and a Reprint — like a Karahi card', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T8', 'T9', 'T10', 'T11', 'T3', 'T4', 'T5', 'T6']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Handi', 1);
  // the Daal (5 min) fires 10 min after the Handi (15 min): food together, one station, two fires
  await ui.addItem(t, 'Daal Mash', 1);
  await ui.send(t);
  for (let i = 0; i < 11; i += 1) await minutes(1);
  const card = ui.passCard(pass, table);
  await expect(card, 'the Handi is on the Pass').toHaveCount(1, { timeout: 15_000 });
  await expect.poll(() => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE kind = 'kitchen' AND station_id = ?`).pluck().get(STATIONS.handi.station_id), { timeout: 15_000 }).toBeGreaterThan(0);
  printerAnswers(table, false);
  await expect.soft(card.locator('[data-tag]'), 'QA15-5: off → the card warns').toHaveText(['Not printed · Kitchen printer', 'Not printed · Kitchen printer'], { timeout: 15_000 });
  printerAnswers(table, true);
  await expect.soft(card.locator('[data-tag]'), 'QA15-5: back → Printed, live').toHaveText(['Printed', 'Printed'], { timeout: 15_000 });
  await expect.soft(card.getByRole('button', { name: 'Reprint' }), 'QA15-5: a Reprint on the card').toBeVisible({ timeout: 15_000 });
  // the Pass finishes both lines (no screen: its own Start / Done) — they wait at the Pass, done, for the waiter
  const lines = Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.handi.station_id && g.state().orders[l.order_id]?.table_id === tableId(table));
  for (const l of lines) {
    for (const type of ['StartItem', 'DoneItem'] as const) {
      const r = await kashif.command(request, type, { order_item_id: l.order_item_id, ...(type === 'DoneItem' ? { confirm: true } : {}) });
      expect(r.status, `${type}: ${JSON.stringify(r.body.error)}`).toBe(200);
    }
  }
  await expect(card.locator('.stg', { hasText: 'done' })).toHaveCount(2, { timeout: 15_000 });
  // after a reload (the catch-up) the card keeps its state
  await pass.reload();
  kashif.token = await ui.signIn(pass, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect.soft(ui.passCard(pass, table).locator('[data-tag]'), 'QA15-5: Printed after a reload').toHaveText(['Printed', 'Printed'], { timeout: 15_000 });
  await expect.soft(ui.passCard(pass, table).getByRole('button', { name: 'Reprint' }), 'QA15-5: Reprint after a reload').toBeVisible({ timeout: 15_000 });
});

// ⚠️ 03b v1.0.30 KQ15-2 (QA15-3) · ⚠️ 03b v1.0.31 KQ16-1 (QA16-2 MAJOR, owner ruling 9 Dec): a Pass card is "Ready" and
// offers Ready to serve only when EVERY line on it is done; otherwise its button reads "{n} of {all} ready", off (no pick).
test('[golden service 16 · QA15-3, QA16-2] the Fresh Lime done while the Malai Boti cooks: "1 of 2 ready", off, never the Ready pill; the Boti done → Ready to serve → "Ready"', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T3', 'T4', 'T5', 'T6', 'T1', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Malai Boti', 1);
  await ui.addItem(t, 'Fresh Lime', 1);
  await ui.send(t);
  // the Lime (3 min) fires 9 min after the Boti (12 min): food together
  for (let i = 0; i < 10; i += 1) await minutes(1);
  await ui.cook(screens['kds:drinks']!.page, table, 'Fresh Lime');
  const card = ui.passCard(pass, table);
  const btn = card.locator('.pc__f .btn--ready');
  await expect.soft(btn, 'QA16-2: a part reads n of m ready').toHaveText('1 of 2 ready', { timeout: 15_000 });
  await expect.soft(btn, 'QA16-2: Ready to serve is off while the Boti cooks').toBeDisabled();
  await expect.soft(pass.locator('.dlg[role="dialog"]', { hasText: 'What is ready?' }), 'QA16-2: never the pick sheet').toHaveCount(0);
  await expect.soft(card.locator('.rd'), 'QA15-3: never the Ready pill while the Boti cooks').not.toHaveText('Ready');
  // the Boti done → the whole card is ready to serve, then Ready
  await ui.cook(screens['kds:bbq']!.page, table, 'Malai Boti');
  await card.getByRole('button', { name: 'Ready to serve' }).click();
  await expect.soft(card.locator('.rd'), 'every line ready → Ready').toHaveText('Ready', { timeout: 15_000 });
  await expect.soft(card.locator('.pc__rdy')).not.toContainText('of 2 ready');
});

// ⚠️ 02a v1.1.21 DN-63 (QA15-2 MAJOR, lead ruling binding): an offline tablet never shows an occupied table as Free — the
// sheet shows the last known state "as of hh:mm" (the page's map, never the socket's first catch-up) and no Take order.
test('[golden service 17 · QA15-2] the tablet loses the network: T-n seated with food since the tablet connected opens as it last was ("as of"), never "Free · Take order"', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T4', 'T5', 'T6', 'T1', 'T3']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.send(t);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = t.locator(`button[data-table="${tableId(table)}"]`);
  await expect(tile, 'the map has it seated').not.toContainText('Free', { timeout: 15_000 });
  const ctx = screens[t === screens['tablet1']!.page ? 'tablet1' : 'tablet2']!.context;
  await ctx.setOffline(true);
  try {
    await ui.openTable(t, table, floorOf(table));
    const s = ui.sheet(t);
    await expect(s).toBeVisible();
    await expect.soft(s, 'QA15-2: never Free while offline').not.toContainText(/\bFree\b/);
    await expect.soft(s, 'QA15-2: the last known state, as of').toContainText(/as of \d{1,2}:\d{2}/, { timeout: 15_000 });
    await expect.soft(s.getByRole('button', { name: /Take order/ }), 'QA15-2: no Take order on it').toHaveCount(0);
    await expect.soft(s.locator('[data-seat-sheet]'), 'QA15-2: never the free table\'s seat sheet').toHaveCount(0);
  } finally {
    await ctx.setOffline(false);
  }
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
});

// ⚠️ 02b v1.0.49 DN-B56 (QA15-4 MAJOR, lead ruling binding): the counter's "Remove from bill" on a held round (05 QA14-12)
// — the tablet shows the round removed: no "Held", no "Send now".
test('[golden service 18 · QA15-4] the counter removes the held Roghni Naan round at pay: the tablet\'s round reads removed, with no Held and no Send now', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T1', 'T5', 'T6', 'T3', 'T4']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Tikka', 1);
  await ui.send(t);
  // the sheet opened again must read the seated table, never its free seat sheet of a moment ago
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Roghni Naan', 2);
  await ui.hold(t);
  await ui.dismiss(t);
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-send-held]'), 'the held round offers Send now').toHaveCount(1, { timeout: 15_000 });
  // Sana on Counter 1: Cash → "2 items held" → Remove from bill
  const c1 = screens['counter1']!.page;
  await c1.evaluate(() => (window.location.hash = '#/bills'));
  const row = c1.locator('.dk-row').filter({ has: c1.locator('.dk-id', { hasText: new RegExp(`^${table}$`) }) });
  await row.click({ timeout: 15_000 });
  await expect(c1.locator('.dk-bh .dk-id')).toHaveText(new RegExp(`^${table}$`), { timeout: 15_000 });
  await c1.locator('[data-method="cash"]').click();
  const dlg = c1.locator('[data-held-dlg]');
  const removed = c1.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/remove-items'), { timeout: 20_000 });
  await dlg.locator('[data-held-remove]').click();
  expect((await removed).status(), 'Remove from bill').toBe(200);
  await expect(dlg).toHaveCount(0, { timeout: 15_000 });
  await c1.keyboard.press('Escape');
  // the tablet: the round is removed — never Held, never Send now
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  await ui.openTable(t, table, floorOf(table));
  const s = ui.sheet(t);
  await expect.soft(s, 'QA14-12: the waiter is told').toContainText('2 items removed at the counter', { timeout: 15_000 });
  await expect.soft(s.locator('[data-held-round]'), 'QA15-4: no Held round').toHaveCount(0);
  await expect.soft(s.locator('[data-send-held]'), 'QA15-4: no Send now').toHaveCount(0);
  await expect.soft(s.locator('[data-round-removed]'), 'QA15-4: the round reads removed').toContainText('Removed at the counter');
});

// ⚠️ 02a v1.1.21 DN-65 (QA15-18 MINOR): Ask for bill reaches the desk at once — the desk moves the bill to the asked
// list from the socket's BillRequested frame (never the next poll); the tablet's 5 s Undo hold (DN-19c, owner D7) stays.
test('[golden service 19 · QA15-18] Ask for bill: within 2 s of the tablet\'s RequestBill the counter lists the bill as asked', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T5', 'T6', 'T1', 'T3', 'T4']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Raita', 1);
  await ui.send(t);
  const c1 = screens['counter1']!.page;
  await c1.evaluate(() => (window.location.hash = '#/bills'));
  const row = c1.locator('.dk-row').filter({ has: c1.locator('.dk-id', { hasText: new RegExp(`^${table}$`) }) });
  await expect(row, 'the open bill is on the rail, not asked').toHaveClass(/dk-row--quiet/, { timeout: 15_000 });
  await ui.openTable(t, table, floorOf(table));
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/request-bill'), { timeout: 20_000 });
  await ui.askForBill(t);
  expect((await sent).status()).toBe(200);
  await expect.soft(row, 'QA15-18: asked on the desk at once').not.toHaveClass(/dk-row--quiet/, { timeout: 2_000 });
});

/** the Pass card of the table's newest order (a table seated again keeps its older cards on the Pass) */
function newestCard(pass: Page, table: string) {
  const id = Object.values(g.state().orders).filter((o) => o.table_id === tableId(table)).at(-1)!.order_id;
  return pass.locator(`article.pc[data-order="${id}"]`);
}

// ⚠️ 03b v1.0.31 KQ16-1 · 02a v1.1.22 DN-70 (QA16-2 MAJOR, owner ruling 9 Dec): T1 Karahi done + Naan waiting — the Pass
// card is "1 of 2 ready" (HOLD AT PASS kept, Ready to serve off); the tablet serves the Karahi on its own, "1 of 2 ready".
test('[golden service 20 · QA16-2] T-n Karahi done, Naan waiting: the Pass card "1 of 2 ready" with Ready to serve off; the tablet sheet "1 of 2 ready" and the Karahi servable', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T1', 'T3', 'T4', 'T5', 'T6', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.addItem(t, 'Naan', 1);
  await ui.send(t);
  await ui.cook(screens['kds:karahi']!.page, table, 'Chicken Karahi');
  const card = newestCard(pass, table);
  const btn = card.locator('.pc__f .btn--ready');
  await expect.soft(btn, 'QA16-2: "1 of 2 ready"').toHaveText('1 of 2 ready', { timeout: 15_000 });
  await expect.soft(btn, 'QA16-2: Ready to serve off').toBeDisabled();
  await expect.soft(card.locator('.rd'), 'QA16-2: never Ready').not.toHaveText('Ready');
  // the tablet: the Karahi alone is servable, the box says 1 of 2
  await ui.openTable(t, table, floorOf(table));
  const s = ui.sheet(t);
  await expect.soft(s.locator('[data-promise]'), 'QA16-2: the sheet reads 1 of 2 ready').toContainText('1 of 2 ready', { timeout: 15_000 });
  await expect.soft(s.locator('button[data-slot="serve"]'), 'QA16-2: the Karahi can be served').toBeEnabled();
  await ui.dismiss(t);
});

// ⚠️ 03b v1.0.31 KQ16-1 (QA16-2 MAJOR, owner ruling 9 Dec): a takeaway bag is "Bag ready" only when every line is done; a
// customer taking part of it uses "Hand over 1 of 2 · <missing> missing" with a confirm; the missing line stays on the Pass.
test('[golden service 21 · QA16-2] a paid token: the Fresh Lime done, the Malai Boti cooking — no Bag ready ("1 of 2 ready"); "Hand over 1 of 2 · Malai Boti missing" asks, hands over the Lime only, the Boti stays on the Pass', async ({ request }) => {
  const pass = screens['pass']!.page;
  seq += 1;
  const order_id = `GS-TK-${process.pid}-${seq}`;
  const placed = await sana.command(request, 'SubmitOrder', {
    order_id,
    order_type: 'takeaway',
    takeaway: { customer_name: 'Walk-in' },
    lines: [
      { order_item_id: `${order_id}-B`, item_id: itemId('Malai Boti'), quantity: 1 },
      { order_item_id: `${order_id}-L`, item_id: itemId('Fresh Lime'), quantity: 1 },
    ],
  });
  expect(placed.status, JSON.stringify(placed.body)).toBe(200);
  const token = `Token ${String((placed.body.data?.result?.['token'] ?? placed.body.data?.['token']) as number)}`;
  // paid at the hub (cash), so the hand-over is allowed
  const ref = `order_id=${encodeURIComponent(order_id)}`;
  const v = await sana.query<{ splits: Array<{ split_no: number; state: string }>; totals_by_mode: Array<{ mode_id: string; total_minor: number }> }>(request, `bill?${ref}`);
  const due = v.totals_by_mode.find((x) => x.mode_id === 'cash')!.total_minor;
  const split_no = v.splits.find((x) => x.state === 'open')!.split_no;
  const paid = await sana.command(request, 'AddPayment', { bill_ref: { order_id }, split_no, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  expect(paid.status, JSON.stringify(paid.body)).toBe(200);
  const after = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?${ref}`);
  const closed = await sana.command(request, 'CloseSplit', { bill_ref: { order_id }, split_no, expected_total_minor: after.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
  expect(closed.status, JSON.stringify(closed.body)).toBe(200);
  for (let i = 0; i < 10; i += 1) await minutes(1);
  await ui.cook(screens['kds:drinks']!.page, token, 'Fresh Lime');
  const card = pass.locator(`article.pc[data-order="${order_id}"]`);
  const btn = card.locator('.pc__f .btn--ready');
  await expect.soft(btn, 'QA16-2: no Bag ready while the Boti cooks').toHaveText('1 of 2 ready', { timeout: 15_000 });
  await expect.soft(btn).toBeDisabled();
  const part = card.locator('[data-part-handover]');
  await expect(part, 'QA16-2: the part hand-over names what is missing').toHaveText('Hand over 1 of 2 · Malai Boti missing', { timeout: 15_000 });
  await expect(part).toBeEnabled({ timeout: 15_000 });
  await part.click();
  const dlg = pass.getByRole('dialog');
  await expect.soft(dlg, 'QA16-2: a confirm first').toContainText('Malai Boti');
  const served = pass.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/mark-served'), { timeout: 20_000 });
  await dlg.getByRole('button', { name: 'Hand over 1 of 2' }).click();
  expect((await served).status(), 'the Lime handed over').toBe(200);
  // the Boti stays on the Pass for the token, never dropped
  await expect.soft(card.locator('.pl', { hasText: 'Malai Boti' }), 'QA16-2: the missing line stays').toHaveCount(1, { timeout: 15_000 });
  const lime = Object.values(g.state().lines).find((l) => l.order_item_id === `${order_id}-L`);
  expect.soft(lime === undefined || lime.stage === 'served', 'the Lime served').toBe(true);
});

// ⚠️ 02a v1.1.22 DN-69 (QA16-4 MAJOR · QA16-2): after Ask for bill the tile reads "Bill asked", like Needs you and the desk —
// counter items ready never lead the face ("Counter ready · Ready" was QA16's T7, T10, T11, T12, Family 2) nor make it green.
test('[golden service 22 · QA16-4, QA16-2] a Raita ready at the counter: the tile is never green "Ready · 1"; after Ask for bill it reads Bill asked', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T5', 'T6', 'T1', 'T3', 'T4', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Raita', 1);
  await ui.send(t);
  await minutes(1);
  await expect.poll(() => tileOf(request, bilal, table).then((x) => x.counter_ready_units), { timeout: 15_000 }).toBe(1);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = t.locator(`button[data-table="${tableId(table)}"]`);
  await expect.soft(tile, 'QA16-2: counter items alone are never Ready · n').not.toContainText('Ready ·', { timeout: 15_000 });
  await expect.soft(tile, 'QA16-2: never green').not.toHaveClass(/dn-t--ready/);
  await ui.openTable(t, table, floorOf(table));
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/request-bill'), { timeout: 20_000 });
  await ui.askForBill(t);
  expect((await sent).status()).toBe(200);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  await expect.soft(tile, 'QA16-4: the tile reads Bill asked').toContainText('Bill asked', { timeout: 15_000 });
  await expect.soft(tile, 'QA16-4: never Counter ready · Ready').not.toContainText('Counter ready');
});

// ⚠️ 02b v1.0.51 DN-B58 (QA16-7 MAJOR): an offline tablet takes a new round from the floor — Add opens the order screen
// from the map the page last had (never "This table changed": nothing changed), Send queues it, and it is sent once on
// reconnect. The banner's "Send still works" holds.
test('[golden service 23 · QA16-7] the tablet loses the network: T-n › Add opens the order screen (no "This table changed"); the Raita round queues and reaches the hub exactly once when the network is back', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T3', 'T4', 'T5', 'T6', 'T1', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Tikka', 1);
  await ui.send(t);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
  const tile = t.locator(`button[data-table="${tableId(table)}"]`);
  await expect(tile, 'the map has it seated').not.toContainText('Free', { timeout: 15_000 });
  const before = ordersOn(table).length;
  const ctx = screens[t === screens['tablet1']!.page ? 'tablet1' : 'tablet2']!.context;
  await ctx.setOffline(true);
  try {
    await ui.openTable(t, table, floorOf(table));
    await ui.startRound(t);
    await t.waitForTimeout(2_000); // the screen's seating reads fail (offline)
    await expect.soft(t.locator('body'), 'QA16-7: never "This table changed"').not.toContainText('This table changed');
    await ui.addItem(t, 'Raita', 1);
    const sendBtn = t.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first();
    await expect(sendBtn, 'QA16-7: Send works offline').toBeEnabled({ timeout: 15_000 });
    await sendBtn.click();
    await t.getByRole('button', { name: /^Done$/ }).first().click({ timeout: 10_000 }).catch(() => undefined);
    expect(ordersOn(table).length - before, 'nothing reached the hub while offline').toBe(0);
  } finally {
    await ctx.setOffline(false);
  }
  await expect.poll(() => ordersOn(table).length - before, { timeout: 30_000, message: 'QA16-7: the queued round is sent once on reconnect' }).toBe(1);
  await t.waitForTimeout(2_000);
  expect(ordersOn(table).length - before, 'exactly one order').toBe(1);
  await t.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floorOf(table));
});

// ⚠️ 03c v1.0.28 PQ16-1 (QA16-26 MINOR): every Pass line of a printing station shows its print chip — the Tandoor Naan
// (a batch line: no ticket until its load starts) reads the neutral "Prints when started" (lead ruling: never the
// warning style, which stays for a real print failure), the Karahi and Handi "Printed" once on paper
test('[golden service 24 · QA16-26] T-n Karahi + Naan + Handi: the unfired Tandoor Naan reads "Prints when started" (neutral) on the Pass; the printed Karahi and Handi read "Printed"; after a reload too', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T1', 'T3', 'T4', 'T5', 'T6', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.addItem(t, 'Naan', 1);
  await ui.addItem(t, 'Chicken Handi', 1);
  await ui.send(t);
  const card = newestCard(pass, table);
  await expect(card, 'the round is on the Pass').toHaveCount(1, { timeout: 15_000 });
  // this order's own tickets (the table may hold older orders): the Karahi's and the Handi's, at fire
  const order_id = await card.getAttribute('data-order');
  await expect
    .poll(async () => g.hub.deps.db.prepare(`SELECT COUNT(DISTINCT station_id) FROM print_jobs WHERE kind = 'kitchen' AND order_id = ? AND station_id IN (?, ?)`).pluck().get(order_id, STATIONS.karahi.station_id, STATIONS.handi.station_id), { timeout: 15_000 })
    .toBe(2);
  printerAnswers(table, true);
  const chip = (name: string) => card.locator('.pl', { hasText: name }).locator('[data-tag]');
  await expect.soft(chip('Chicken Karahi'), 'QA16-26: the Karahi printed').toHaveText('Printed', { timeout: 15_000 });
  await expect.soft(chip('Chicken Handi'), 'QA16-26: the Handi printed').toHaveText('Printed', { timeout: 15_000 });
  await expect.soft(chip('Naan'), 'QA16-26: the Tandoor Naan has its chip').toHaveText('Prints when started', { timeout: 15_000 });
  await expect.soft(chip('Naan'), 'QA16-26: neutral, never the failure warning').not.toHaveClass(/ptag--warn/);
  await pass.reload();
  kashif.token = await ui.signIn(pass, PEOPLE.kashif.name, PEOPLE.kashif.pin);
  await expect.soft(newestCard(pass, table).locator('.pl', { hasText: 'Naan' }).locator('[data-tag]'), 'QA16-26: after a reload too').toHaveText('Prints when started', { timeout: 15_000 });
});

// ⚠️ 03c v1.0.29 PQ17-1 · 03b v1.0.32 KQ17-1/2 (QA17-3 MAJOR, lead rulings 9 Dec): at a printer-only station (Handi: no
// screen) a line marked done before its ticket printed still prints, marked "DONE AT PASS - CHECK BEFORE MAKING"; the
// Pass asks first ("Not printed yet", Cancel the default) and then shows "Not printed" (warning), never "Prints when started"
test('[golden service 25 · QA17-3] a Handi line done at the Pass before its ticket printed: "Not printed yet" asks (Cancel sends nothing), Mark done anyway → "Not printed"; the paper still prints it marked DONE AT PASS', async ({ request }) => {
  const pass = screens['pass']!.page;
  const { table, page: t } = await freeTable(request, anyFrom(['T3', 'T4', 'T5', 'T6', 'T1', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Handi', 1);
  await ui.send(t);
  const card = newestCard(pass, table);
  await expect(card, 'the Handi is on the Pass').toHaveCount(1, { timeout: 15_000 });
  const order_id = (await card.getAttribute('data-order'))!;
  await expect.poll(() => g.hub.deps.db.prepare(`SELECT COUNT(*) FROM print_jobs WHERE kind = 'kitchen' AND order_id = ? AND station_id = ?`).pluck().get(order_id, STATIONS.handi.station_id), { timeout: 15_000 }).toBe(1);
  const line = card.locator('.pl', { hasText: 'Chicken Handi' });
  const ask = pass.getByRole('dialog', { name: 'Not printed yet' });
  let doneSent = 0;
  const count = (r: { request(): { method(): string }; url(): string }) => {
    if (r.request().method() === 'POST' && r.url().endsWith('/commands/done-item')) doneSent += 1;
  };
  // the Handi has no screen: the Pass starts it (the ticket is still not on paper)
  await line.locator('.btn--start').click();
  await expect.poll(() => Object.values(g.state().lines).find((l) => l.order_id === order_id && l.station_id === STATIONS.handi.station_id)?.stage, { timeout: 15_000 }).toBe('cooking');
  await minutes(2);
  pass.on('response', count);
  try {
    await line.locator('.btn--done').click();
    await expect(ask, 'QA17-3: Done on an unprinted line asks first').toBeVisible({ timeout: 15_000 });
    await expect.soft(ask).toContainText('The cook may not know about this. Mark done anyway?');
    await expect.soft(ask.locator('[data-confirm="cancel"]'), 'QA17-3: Cancel is the default').toBeFocused();
    await ask.locator('[data-confirm="cancel"]').click();
    await expect(ask).toHaveCount(0);
    await pass.waitForTimeout(1_000);
    expect.soft(doneSent, 'QA17-3: Cancel sends nothing').toBe(0);
    await line.locator('.btn--done').click();
    await ask.locator('[data-confirm="ok"]').click();
    // a Done far ahead of the cook time asks the hub's own confirm (KQ2-3): the second tap carries it
    const confirm = line.locator('.btn--confirm');
    if (await confirm.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false)) await confirm.click();
  } finally {
    pass.off('response', count);
  }
  await expect.poll(() => Object.values(g.state().lines).find((l) => l.order_id === order_id && l.station_id === STATIONS.handi.station_id)?.stage, { timeout: 15_000 }).toBe('done');
  const chip = line.locator('[data-tag]');
  await expect.soft(chip, 'QA17-3: a done unprinted line reads Not printed').toHaveText('Not printed', { timeout: 15_000 });
  await expect.soft(chip, 'QA17-3: in the warning style').toHaveClass(/ptag--warn/);
  await expect.soft(card, 'QA17-3: never "Prints when started"').not.toContainText('Prints when started');
  // the worker sends the job now: the paper still carries the line, marked
  const ticket_id = g.hub.deps.db.prepare(`SELECT ticket_id FROM print_jobs WHERE kind = 'kitchen' AND order_id = ? AND station_id = ?`).pluck().get(order_id, STATIONS.handi.station_id) as string;
  const paper = g.paperAtSend(ticket_id);
  expect.soft(paper, 'QA17-3: the done line still prints').toMatch(/1 x CHICKEN HANDI/);
  expect.soft(paper, 'QA17-3: marked for the cook').toContain('DONE AT PASS - CHECK BEFORE MAKING');
});

// QA17-3 (retest, lead 9 Dec): a held Roghni Naan round sent with "Send to kitchen" fires and its Tandoor ticket prints
test('[golden service 26 · QA17-3] a held Roghni Naan round: Send now fires it, the Tandoor screen shows it and its ticket prints', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T4', 'T5', 'T6', 'T1', 'T3', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Tikka', 1);
  await ui.send(t);
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Roghni Naan', 2);
  await ui.hold(t);
  await ui.dismiss(t);
  const mark = g.mark();
  await ui.openTable(t, table, floorOf(table));
  const send = ui.sheet(t).locator('[data-send-held]');
  await expect(send, 'the held round offers Send now').toHaveCount(1, { timeout: 15_000 });
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/send-held-order'), { timeout: 20_000 });
  await send.click();
  expect((await sent).status(), 'SendHeldOrder').toBe(200);
  await ui.dismiss(t);
  // the sent round is planned as any round (it may fire later, to finish with its table's food): the clock moves on
  // until its Roghni Naan fired, then the Tandoor cooks it
  const roghni = () => Object.values(g.state().lines).filter((l) => l.station_id === STATIONS.tandoor.station_id && g.state().orders?.[l.order_id]?.table_id === tableId(table) && g.hub.deps.db.prepare('SELECT name FROM order_lines WHERE order_item_id = ?').pluck().get(l.order_item_id) === 'Roghni Naan');
  await expect.poll(() => roghni().length, { timeout: 15_000 }).toBeGreaterThan(0);
  for (let i = 0; i < 60 && roghni().some((l) => l.fired_at === null); i += 1) await minutes(1);
  expect(roghni().every((l) => l.fired_at !== null), 'QA17-3: the sent round fired').toBe(true);
  await ui.cook(screens['kds:tandoor']!.page, table, 'Roghni Naan');
  await expect.poll(() => tickets(mark, 'tandoor').filter((s) => /ROGHNI NAAN/.test(s.text)).length, { timeout: 15_000, message: 'QA17-3: the held round prints at Tandoor' }).toBeGreaterThan(0);
});

// ⚠️ 02b v1.0.52 DN-B61 (QA17-39 MAJOR, lead ruling 9 Dec; changes 05 v1.0.50 S6): paying does NOT fire lines planned to
// finish together (they keep their fire time); it fires only a round held for payment, and that round goes whole — a bill
// split by item never splits a kitchen ticket (one ticket per round per station)
test('[golden service 28 · QA17-39] T-n Karahi + Naan paid early: the Naan keeps its fire time (no Tandoor ticket at pay); a held Roghni Naan ×3 split 2 + 1 across two bills fires whole with the first payment — one FireDispatched, one Tandoor ticket', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T5', 'T6', 'T1', 'T3', 'T4', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.addItem(t, 'Naan', 2);
  await ui.send(t);
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  await ui.openTable(t, table, floorOf(table));
  await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
  await ui.startRound(t);
  await ui.addItem(t, 'Roghni Naan', 3);
  await ui.hold(t);
  await ui.dismiss(t);
  const orders = () => Object.values(g.state().orders).filter((o) => o.table_id === tableId(table));
  const linesOf = (name: string) => Object.values(g.state().lines).filter((l) => orders().some((o) => o.order_id === l.order_id) && l.station_id === STATIONS.tandoor.station_id && g.hub.deps.db.prepare('SELECT name FROM order_lines WHERE order_item_id = ?').pluck().get(l.order_item_id) === name);
  await expect.poll(() => linesOf('Roghni Naan').length, { timeout: 15_000 }).toBeGreaterThan(0);
  const naan = linesOf('Naan');
  expect(naan.length).toBeGreaterThan(0);
  const planned = naan.map((l) => [l.order_item_id, l.fire_ms] as const);
  expect(naan.every((l) => l.fired_at === null && (l.fire_ms ?? 0) > g.now()), 'the Naan is planned to finish with the Karahi').toBe(true);
  // split by item: the held Roghni Naan 2 + 1 across two bills, the rest on bill 2
  const seating_id = (await tileOf(request, bilal, table)).seating_id!;
  const bill = await sana.query<{ lines: Array<{ order_item_id: string; units: number; closed_units: number }> }>(request, `bill?seating_id=${seating_id}`);
  const all = bill.lines.map((l) => ({ order_item_id: l.order_item_id, units: l.units - l.closed_units })).filter((l) => l.units > 0);
  // the ×3 is three one-unit lines (the round's parts): two on bill 1, the third on bill 2
  const roghni = linesOf('Roghni Naan').map((l) => l.order_item_id).sort();
  expect(roghni).toHaveLength(3);
  const one = new Set(roghni.slice(0, 2));
  const split = await sana.command(request, 'SetSplits', {
    bill_ref: { seating_id },
    mode: 'items',
    splits: [
      { split_no: 1, lines: all.filter((l) => one.has(l.order_item_id)) },
      { split_no: 2, lines: all.filter((l) => !one.has(l.order_item_id)) },
    ],
  });
  expect(split.status, JSON.stringify(split.body.error)).toBe(200);
  const mark = g.mark();
  const before = g.hub.deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'FireDispatched'`).pluck().get() as number;
  const v = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } }; dues?: { cash_due_minor: number } }> }>(request, `bill?seating_id=${seating_id}`);
  const s1 = v.splits.find((x) => x.split_no === 1)!;
  const due = s1.dues?.cash_due_minor ?? s1.totals.as_paid.total_minor;
  const paid = await sana.command(request, 'AddPayment', { bill_ref: { seating_id }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: due, expected_due_minor: due, tendered_minor: due });
  expect(paid.status, JSON.stringify(paid.body.error)).toBe(200);
  const fires = g.hub.deps.db.prepare(`SELECT payload FROM events WHERE event_type = 'FireDispatched' ORDER BY rowid`).pluck().all().slice(before).map((x) => JSON.parse(x as string) as { order_item_ids: string[]; paid?: boolean });
  expect.soft(fires.filter((f) => f.paid === true).length, 'QA17-39: one paid fire, the held round whole').toBe(1);
  expect.soft([...(fires.find((f) => f.paid === true)?.order_item_ids ?? [])].sort(), 'QA17-39: every Roghni Naan unit in it').toEqual(roghni);
  // the Naan planned with the Karahi keeps its fire time: nothing of it fired or printed by the payment
  for (const [id, fire_ms] of planned) {
    expect.soft(g.state().lines[id]?.fired_at ?? null, `QA17-39: ${id} not fired by the payment`).toBeNull();
    expect.soft(g.state().lines[id]?.fire_ms, `QA17-39: ${id} keeps its fire time`).toBe(fire_ms);
  }
  await minutes(1);
  await ui.cook(screens['kds:tandoor']!.page, table, 'Roghni Naan');
  await expect.poll(() => tickets(mark, 'tandoor').filter((s) => /ROGHNI NAAN/.test(s.text)).length, { timeout: 15_000, message: 'QA17-39: one Tandoor ticket for the round' }).toBe(1);
  expect.soft(tickets(mark, 'tandoor').filter((s) => /ROGHNI NAAN/.test(s.text))[0]!.text, 'QA17-39: all three on it').toMatch(/3 x ROGHNI NAAN/);
  expect.soft(tickets(mark, 'tandoor').some((s) => /^\d+ x NAAN/m.test(s.text)), 'QA17-39: no Naan ticket at pay').toBe(false);
  // the table pays bill 2 too and both close, so the business day (golden 27) closes over no half-paid held round
  const v2 = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } }; dues?: { cash_due_minor: number } }> }>(request, `bill?seating_id=${seating_id}`);
  const s2 = v2.splits.find((x) => x.split_no === 2)!;
  const due2 = s2.dues?.cash_due_minor ?? s2.totals.as_paid.total_minor;
  const paid2 = await sana.command(request, 'AddPayment', { bill_ref: { seating_id }, split_no: 2, mode_id: 'cash', direction: 'in', amount_minor: due2, expected_due_minor: due2, tendered_minor: due2 });
  expect(paid2.status, JSON.stringify(paid2.body.error)).toBe(200);
  const v3 = await sana.query<{ splits: Array<{ split_no: number; totals: { as_paid: { total_minor: number } } }> }>(request, `bill?seating_id=${seating_id}`);
  for (const split_no of [1, 2]) {
    const closed = await sana.command(request, 'CloseSplit', { bill_ref: { seating_id }, split_no, expected_total_minor: v3.splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor });
    expect(closed.status, `CloseSplit ${split_no}: ${JSON.stringify(closed.body.error)}`).toBe(200);
  }
});

/** the day closed as the desk does at night: unbilled orders carried, open shifts closed (count skipped), cards settled */
async function closeTheDay(request: APIRequestContext, by: Person): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    const r = await by.command(request, 'CloseBusinessDay', {});
    if (r.status === 200) return;
    const d = r.body.error?.details ?? {};
    const reason = d['reason'];
    if (reason === 'unbilled_orders') {
      const ids = (d['orders'] as Array<{ order_id: string }>).map((o) => o.order_id);
      const c = await by.command(request, 'CarryOverOrders', { order_ids: ids, reason_code: 'customer_will_pay_later' });
      expect(c.status, `CarryOverOrders: ${JSON.stringify(c.body.error)}`).toBe(200);
    } else if (reason === 'held_items') {
      // ⚠️ 05 v1.0.72 QA14-12: a held round left on an open bill (golden 5's T8) — the desk chooses Send now
      for (const o of d['orders'] as Array<{ order_id: string }>) {
        const c = await by.command(request, 'SendHeldOrder', { order_id: o.order_id });
        expect(c.status, `SendHeldOrder: ${JSON.stringify(c.body.error)}`).toBe(200);
      }
    } else if (reason === 'shift_open') {
      const s = await sana.query<{ shift: { shift_id: string } | null } & { shift_id?: string }>(request, 'shift');
      const shift_id = s.shift?.shift_id ?? s.shift_id;
      expect(shift_id, `an open shift: ${JSON.stringify(d)}`).toBeDefined();
      const c = await by.command(request, 'CloseShift', { shift_id, skip_count: true, note: 'golden service: count skipped' });
      expect(c.status, `CloseShift: ${JSON.stringify(c.body.error)}`).toBe(200);
    } else if (reason === 'card_settlement_missing') {
      for (const mode_id of d['mode_ids'] as string[]) {
        const rows = await by.query<Array<{ mode_id: string; pos_total_minor: number }>>(request, 'card-settlement');
        const row = rows.find((x) => x.mode_id === mode_id);
        const c = await by.command(request, 'RecordCardSettlement', { mode_id, typed_total_minor: Math.max(0, row?.pos_total_minor ?? 0) });
        expect(c.status, `RecordCardSettlement: ${JSON.stringify(c.body.error)}`).toBe(200);
      }
    } else throw new Error(`the day close is blocked: ${JSON.stringify(r.body.error)}`);
  }
  throw new Error('the day did not close');
}

// ⚠️ 02b v1.0.52 DN-B61 (QA17-39, lead ruling 9 Dec): only Send now in the desk's pay prompt (`at_pay: true`) fires a held
// round at once, marked PAID; a held round sent from the tablet is planned like any round and the payment leaves it be
test('[golden service 29 · QA17-39] a held Roghni Naan round sent from the tablet keeps its planned fire time through Paid; a held Garlic Naan sent by the pay prompt\'s Send now fires at once — its Tandoor ticket PAID', async ({ request }) => {
  const { table, page: t } = await freeTable(request, anyFrom(['T6', 'T1', 'T3', 'T4', 'T5', 'T9', 'T10', 'T11']));
  await openFree(t, table);
  await ui.startRound(t);
  await ui.addItem(t, 'Chicken Karahi — Half', 1);
  await ui.send(t);
  await expect.poll(async () => (await tileOf(request, bilal, table)).state, { timeout: 15_000 }).not.toBe('FREE');
  const linesOf = (name: string) => Object.values(g.state().lines).filter((l) => g.state().orders?.[l.order_id]?.table_id === tableId(table) && g.hub.deps.db.prepare('SELECT name FROM order_lines WHERE order_item_id = ?').pluck().get(l.order_item_id) === name);
  const holdRound = async (item: string, n: number) => {
    await ui.openTable(t, table, floorOf(table));
    await expect(ui.sheet(t).locator('[data-seat-sheet]'), 'the sheet reads the seated table').toHaveCount(0, { timeout: 15_000 });
    await ui.startRound(t);
    await ui.addItem(t, item, n);
    await ui.hold(t);
    await ui.dismiss(t);
    await expect.poll(() => linesOf(item).length, { timeout: 15_000 }).toBeGreaterThan(0);
  };
  // the tablet's Send now: planned like any round
  await holdRound('Roghni Naan', 2);
  await ui.openTable(t, table, floorOf(table));
  const sent = t.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/commands/send-held-order'), { timeout: 20_000 });
  await ui.sheet(t).locator('[data-send-held]').first().click();
  expect((await sent).status(), 'SendHeldOrder').toBe(200);
  await ui.dismiss(t);
  const planned = linesOf('Roghni Naan').filter((l) => l.fired_at === null).map((l) => [l.order_item_id, l.fire_ms] as const);
  expect(planned.length, 'the tablet-sent round is planned ahead (not fired at the send)').toBeGreaterThan(0);
  // the pay prompt's Send now on the next held round (as the desk sends it): fired at once, PAID on its Tandoor ticket
  await holdRound('Garlic Naan', 1);
  const mark = g.mark();
  const garlic = linesOf('Garlic Naan');
  const atPay = await sana.command(request, 'SendHeldOrder', { order_id: garlic[0]!.order_id, at_pay: true });
  expect(atPay.status, JSON.stringify(atPay.body.error)).toBe(200);
  expect.soft(linesOf('Garlic Naan').every((l) => l.fired_at !== null), 'DN-B61: the pay prompt\'s Send now fires at once').toBe(true);
  await expect.poll(() => tickets(mark, 'tandoor').filter((x) => /GARLIC NAAN/.test(x.text) && x.text.includes(EXPECT.paid)).length, { timeout: 15_000, message: 'DN-B61: its Tandoor ticket says PAID' }).toBe(1);
  // Paid: the tablet-sent Roghni Naan keeps its planned fire time (no Tandoor ticket for it at pay)
  await payAtHub(request, sana, table);
  for (const [id, fire_ms] of planned) {
    expect.soft(g.state().lines[id]?.fired_at ?? null, `QA17-39: ${id} not fired by Paid`).toBeNull();
    expect.soft(g.state().lines[id]?.fire_ms, `QA17-39: ${id} keeps its fire time`).toBe(fire_ms);
  }
  expect.soft(tickets(mark, 'tandoor').some((x) => /ROGHNI NAAN/.test(x.text)), 'QA17-39: no Roghni Naan ticket at pay').toBe(false);
});

// ⚠️ 02a v1.1.25 DN-78 (QA17-7, lead ruling): "<name> ordering" before the first send — the tester's steps. Bilal opens the
// order screen on a free table (nothing sent: no seating, DN-6); Owais's tablet shows "Bilal ordering" on its tile; Owais
// taps it → "Bilal is ordering at T1 · Seat anyway?" with Cancel the default; Cancel → nothing; Seat anyway → the seat
// sheet (never blocked). Bilal leaves the order screen → the label goes on Owais's tablet, live.
test('[golden service 30 · QA17-7] Bilal starts a free table (order screen, nothing sent) → Owais sees "Bilal ordering"; Owais taps it → "Bilal is ordering at <T> · Seat anyway?" (Cancel default); Seat anyway → the seat sheet; Bilal leaves → the label goes', async ({ request }) => {
  const { table } = await freeTable(request, anyFrom(['T1', 'T2', 'T4', 'T5', 'T6', 'T7']));
  const t1 = screens['tablet1']!.page;
  const t2 = screens['tablet2']!.page;
  const floor = floorOf(table);
  await openFree(t1, table);
  await ui.startRound(t1);
  await expect.poll(async () => (await tileOf(request, owais, table)).ordering?.name, 'DN-78: the hub has Bilal ordering at the free table').toBe('Bilal');
  expect((await tileOf(request, owais, table)).state, 'DN-6: nothing seated').toBe('FREE');
  await t2.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor);
  const tileBtn = t2.getByRole('button', { name: new RegExp(`^${table}(,|$)`) }).filter({ visible: true }).first();
  await expect(tileBtn, 'QA17-7: Owais sees "Bilal ordering" on the tile').toContainText('Bilal ordering', { timeout: 15_000 });
  await tileBtn.click();
  const dlg = t2.locator('.dlg[role="dialog"]');
  await expect(dlg, 'QA17-7: Owais is asked first').toContainText(`Bilal is ordering at ${table} · Seat anyway?`);
  await expect(dlg.getByRole('button', { name: 'Cancel' }), 'QA17-7: Cancel is the default').toBeFocused();
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(ui.sheet(t2)).toHaveCount(0);
  await tileBtn.click();
  await dlg.getByRole('button', { name: 'Seat anyway' }).click();
  await expect(ui.sheet(t2).locator('[data-seat-sheet]'), 'QA17-7: Seat anyway → the seat sheet (never blocked)').toBeVisible();
  await t2.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor);
  await expect(ui.sheet(t2)).toHaveCount(0);
  // Bilal leaves the order screen (nothing sent) → the presence ends: gone on Owais's tablet, live
  await t1.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor);
  await expect(tileBtn, 'QA17-7: Bilal left → no "Bilal ordering"').not.toContainText('Bilal ordering', { timeout: 15_000 });
  expect((await tileOf(request, owais, table)).ordering ?? null, 'DN-78: the presence ended').toBeNull();
  expect((await tileOf(request, owais, table)).state).toBe('FREE');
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
