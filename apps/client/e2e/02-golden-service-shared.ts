import { expect, test, type APIRequestContext, type Browser, type Page, type Route } from '@playwright/test';
import { openSession } from '../../hub/test/helpers/test-hub';
import { bootDineHub, floorOf, itemId, PEOPLE, STATIONS, tableId, type DineDevice, type DineHub, type StationKey, type Who } from './02-dine-fixture';
import * as ui from './helpers/dine-ui';
import { notPrintedLinesFailed, printedLinesAcked } from '../../hub/src/ws/print-catch-up';

// ⚠️ 02a v1.1.13 · 03a v1.2.16 · 03b v1.0.23 · 03c v1.0.19 — THE GOLDEN SERVICE (docs/reviews/02-dinein-qa1.md, process
// (1), binding): a dinner service on a dine-in hub shaped like the qa-local kit's dinein scenario (02-dine-fixture.ts),
// played through the screens (tablets, kitchen screens, the Pass, the counter) wherever the current UI offers the step.
// Every tablet / floor / order-screen locator lives in helpers/dine-ui.ts. The expected texts are kept HERE (EXPECT) and
// every kitchen screen, Pass, ticket text and hub state is asserted against them.

/** what the paper, the kitchen screens and the Pass must say (and never say) */
export const EXPECT = {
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

export let g: DineHub;
export let seq = 0;

export interface Reply {
  status: number;
  body: { data?: { result?: Record<string, unknown> } & Record<string, unknown>; error?: { code: string; details?: Record<string, unknown> } };
}

/** a person's own session on their own device (for hub reads; the steps themselves go through the screens) */
export class Person {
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

export interface Tile {
  table_id: string;
  name: string;
  state: string;
  seating_id: string | null;
  food_pending?: boolean;
  unserved_count?: number;
  bill_requested_at?: number | null;
  ready_units?: number;
  counter_ready_units?: number;
  /** ⚠️ 02a v1.1.29 DN-86 (QA21-4) */
  handed_units?: number;
  cooking_rounds?: number;
  refunded?: true;
  held_orders?: number;
  lock?: unknown;
  /** ⚠️ 02a v1.1.25 DN-78: a FREE table's "ordering" presence */
  ordering?: { staff_id: string; name: string | null; mine: boolean } | null;
}
export async function tileOf(request: APIRequestContext, p: Person, table: string): Promise<Tile> {
  const body = await p.query<{ floors: Array<{ zones: Array<{ tables: Tile[] }> }> }>(request, 'table-map');
  const t = body.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((x) => x.name === table);
  expect(t, `table ${table} on the map`).toBeDefined();
  return t!;
}

/** ⚠️ 05 v1.0.72 QA14-12: `p` pays the table's whole bill in cash at the hub (AddPayment + CloseSplit), no counter screen */
export async function payAtHub(request: APIRequestContext, p: Person, table: string): Promise<void> {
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
export const tickets = (mark: number, station: StationKey) => g.slips(mark).filter((s) => s.station_id === STATIONS[station].station_id && (s.kind === 'kitchen' || s.kind === 'reprint'));

// ------------------------------------------------------------------------------------------------ screens

export let bilal: Person;
export let owais: Person;
export let sana: Person;
export let kashif: Person;
export let screens: Record<string, ui.Screen> = {};

export async function staffScreen(browser: Browser, key: string, p: Person, o: { phone?: boolean; viewport?: { width: number; height: number } } = {}): Promise<ui.Screen> {
  const s = await ui.screenOn(browser, g.baseURL, p.device, { viewport: o.viewport ?? (o.phone === true ? { width: 390, height: 844 } : { width: 1280, height: 800 }) });
  p.token = await ui.signIn(s.page, PEOPLE[p.who].name, PEOPLE[p.who].pin, o.phone === true);
  screens[key] = s;
  return s;
}
export async function kitchen(browser: Browser, station: Exclude<StationKey, 'counter' | 'handi'>): Promise<ui.Screen> {
  const s = await ui.screenOn(browser, g.baseURL, g.kds[station], { path: '/kds/' });
  screens[`kds:${station}`] = s;
  return s;
}

/** Imran (manager) on his phone: one session on that device for the whole service (golden 7, golden 14) */
export let imranP: Person | undefined;
export function imranOnPhone(): Person {
  if (imranP === undefined) {
    imranP = new Person('imran', g.imranPhone);
    imranP.token = openSession(g.hub, { kind: 'staff', staffId: PEOPLE.imran.staff_id, deviceId: g.imranPhone.device_id }).token;
  }
  return imranP;
}

/** the hub's clock moves on; the screens see it at the next tick */
export async function minutes(n: number): Promise<void> {
  g.minutes(n);
  await new Promise((r) => setTimeout(r, 1_200));
}

/**
 * every chunk of the golden service (02-golden-service-<x>.spec.ts) calls this first: its OWN fresh dine-in hub (bootDineHub),
 * the same screens signed in (two tablets, the Pass, Counter 1, four kitchen screens), Sana's shift open; closed after the chunk
 */
export function goldenService(o: Parameters<typeof bootDineHub>[0] = {}): void {
  test.describe.configure({ mode: 'default' });
  test.use({ actionTimeout: 15_000 });
  test.setTimeout(300_000);

  test.beforeAll(async ({ browser, request }, info) => {
    if (info.project.name !== 'tablet-landscape') return;
    g = await bootDineHub(o);
    imranP = undefined; // a chunk's own hub: never the session of another chunk's hub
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
}

// ------------------------------------------------------------------------------------------------ helpers of the steps (8: the ask lives on the bill)

/** the tile on the floor map shows "Bill asked" (or not) — the screen, not only the hub */
export async function tileSaysAsked(page: import('@playwright/test').Page, table_id: string, floor_id: string): Promise<boolean> {
  await page.evaluate((id) => (window.location.hash = `#/tables?floor=${id}`), floor_id);
  const tileBtn = page.locator(`button[data-table="${table_id}"]`).filter({ visible: true }).first();
  await expect(tileBtn).toBeVisible();
  await page.waitForTimeout(1_200); // the floor's next read
  return /Bill asked/.test(await tileBtn.innerText());
}
export async function askedOnDesk(request: APIRequestContext, identifier: string): Promise<number | null | undefined> {
  const body = await sana.query<{ bills: Array<{ identifier: string; asked_at: number | null }> }>(request, 'open-bills');
  return body.bills.find((b) => b.identifier === identifier)?.asked_at;
}

// ⚠️ 02b v1.0.47 DN-B51, 02a v1.1.19 (QA13-2 MAJOR, lead ruling binding): a tablet send that gets no answer never looks
// lost — after ≤ 10 s "Not sure it was sent · Checking…", a re-check by the same command id, then "Sent" or "Not sent ·
// Send again" (never hidden behind the overlay); never a double order. The tunnel is cut by holding every submit-order
// (no answer at all, as the dropped forward); restored, the first send reaches the hub late and Send again gets its answer.
export const ordersOn = (table: string) => Object.values(g.state().orders).filter((o) => o.table_id === tableId(table));
export const SUBMIT = '**/commands/submit-order';
export async function sendCut(page: Page): Promise<Route[]> {
  const held: Route[] = [];
  await page.route(SUBMIT, (r) => void held.push(r));
  await page.getByRole('button', { name: /^(Send to kitchen|Send)/ }).first().click();
  const d = page.locator('.dlg[role="dialog"]');
  await expect(d, 'QA13-2: after ≤ 10 s the send says it is not sure').toContainText('Not sure it was sent', { timeout: 12_000 });
  await expect(d).toContainText('Checking…');
  return held;
}

// ------------------------------------------------------------------------------------------------ QA round 15

/** a free table of `tables`, with the tablet and person of its zone (Bilal: Main / Family, Owais: Upper) */
/** every dine-in table of the fixture: earlier steps leave some seated, paid or to clean */
export const ANY = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10', 'T11', 'T12'];
export const anyFrom = (first: string[]): string[] => [...first, ...ANY.filter((x) => !first.includes(x))];

export async function freeTable(request: APIRequestContext, tables: string[]): Promise<{ table: string; page: Page; waiter: Person }> {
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
export async function openFree(page: Page, table: string): Promise<void> {
  await ui.openTable(page, table, floorOf(table));
  await expect(ui.sheet(page).locator('[data-seat-sheet]'), `${table} opens free`).toBeVisible({ timeout: 15_000 });
}

/** the kitchen printer answers for every unacked kitchen job of `table`: acked (printed) or a failed send */
/** `item`: only the tickets that carry this menu item (QA24-6: one line printed, another of the same order not) */
export function printerAnswers(table: string, acked: boolean, item?: string): void {
  const db = g.hub.deps.db;
  const orders = Object.values(g.state().orders).filter((o) => o.table_id === tableId(table)).map((o) => o.order_id);
  const waiting = db
    .prepare(`SELECT job_id, kind, printer_id, station_id, ticket_id FROM print_jobs WHERE kind = 'kitchen' AND acked_at IS NULL AND order_id IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(orders)) as Array<{ job_id: string; kind: string; printer_id: string | null; station_id: string; ticket_id: string }>;
  const carries = db.prepare('SELECT 1 FROM ticket_lines tl JOIN order_lines l ON l.order_item_id = tl.order_item_id WHERE tl.ticket_id = ? AND l.item_id = ?');
  const jobs = item === undefined ? waiting : waiting.filter((j) => carries.get(j.ticket_id, itemId(item)) !== undefined);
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

/** the Pass card of the table's newest order (a table seated again keeps its older cards on the Pass) */
export function newestCard(pass: Page, table: string) {
  const id = Object.values(g.state().orders).filter((o) => o.table_id === tableId(table)).at(-1)!.order_id;
  return pass.locator(`article.pc[data-order="${id}"]`);
}

/** the day closed as the desk does at night: unbilled orders carried, open shifts closed (count skipped), cards settled */
export async function closeTheDay(request: APIRequestContext, by: Person): Promise<void> {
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
