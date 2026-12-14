/* eslint-disable */
// CAPTURE ONLY (UX tablet audit, 2026-12-14). Not a test, never in the gate, never in `pnpm test:e2e` (playwright.config
// testDir picks *.spec.ts only; this file is *.ts). DEMO DATA, DEMO PINS only. No app code is changed by it.
//
// Why it exists: the qa-local kit B (cloud + Postgres) could not run in the cloud session (the Postgres role may not
// create databases), so this rebuilds the "Seed rush (UX audit)" state (qa-local/src/seed-rush.ts) on the e2e dine-in
// hub (02-dine-fixture.ts bootDineHub: stub cloud, SQLite under TMPDIR, its own tick loop on a fixed clock), through the
// hub's own HTTP commands, each by the person who would do it on their own paired device. Then it screenshots the Pass
// and Manager tools at the TCL 9198S tablet sizes and measures the layout from the DOM.
//
//   cd apps/client && TZ=Asia/Karachi TMPDIR=/dev/shm ../hub/node_modules/.bin/tsx e2e/ux-capture/tablet.ts pass <A|B|C|D> <en|ur>
//   cd apps/client && TZ=Asia/Karachi TMPDIR=/dev/shm ../hub/node_modules/.bin/tsx e2e/ux-capture/tablet.ts mgr
//
// Writes PNGs to $UX_OUT (default /dev/shm/ux-tablet) and measurements to $UX_OUT/measure.json (merged across runs).
// One Pass run per size and language: the hand-over (toast, hole) changes the data, so every run boots its own hub.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { pairDevice } from '../../../hub/test/helpers/test-hub';
import { bootDineHub, itemId, PEOPLE, POINT, STATIONS, tableId, type DineDevice, type DineHub, type Who } from '../02-dine-fixture';

const OUT = process.env['UX_OUT'] ?? '/dev/shm/ux-tablet';
mkdirSync(OUT, { recursive: true });
const MEASURE = join(OUT, 'measure.json');

export const SIZES = {
  A: { w: 1000, h: 528, dpr: 2 },
  B: { w: 1000, h: 600, dpr: 2 },
  C: { w: 1250, h: 678, dpr: 1.6 },
  D: { w: 1333, h: 728, dpr: 1.5 },
  P: { w: 600, h: 928, dpr: 2 },
} as const;
type SizeKey = keyof typeof SIZES;

// ------------------------------------------------------------------------------------------------ hub client
interface Env {
  status: number;
  body: { data?: { result?: Record<string, unknown> } & Record<string, unknown>; error?: { code: string; message?: string; details?: unknown } };
}
const kebab = (t: string) => t.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
let seq = 0;
class Staff {
  session = '';
  constructor(
    readonly h: DineHub,
    readonly who: Who,
    readonly device: DineDevice,
  ) {}
  get staff_id(): string {
    return PEOPLE[this.who].staff_id;
  }
  private async post(path: string, body: unknown, auth = true): Promise<Env> {
    for (let i = 0; ; i++) {
      const res = await fetch(`${this.h.baseURL}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.device.token}`, ...(auth ? { 'x-session-token': this.session } : {}) },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      if (res.status === 503 && i < 3) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      return { status: res.status, body: text === '' ? {} : JSON.parse(text) };
    }
  }
  async signIn(): Promise<this> {
    const r = await this.post('/auth/pin', { staff_id: this.staff_id, pin: PEOPLE[this.who].pin, takeover: true }, false);
    if (r.status !== 200) throw new Error(`sign-in ${this.who}: ${r.status} ${JSON.stringify(r.body.error)}`);
    this.session = (r.body.data as { session_token: string }).session_token;
    return this;
  }
  command(type: string, payload: Record<string, unknown>): Promise<Env> {
    return this.post(`/commands/${kebab(type)}`, {
      command_id: `ux-${process.pid}-${++seq}`,
      tenant_id: this.h.tenant_id,
      branch_id: this.h.branch_id,
      command_type: type,
      payload,
      occurred_at: this.h.now(),
      actor_id: this.staff_id,
      device_id: this.device.device_id,
    });
  }
  async ok(type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const r = await this.command(type, payload);
    if (r.status >= 300) throw new Error(`${type} (${this.who}) → ${r.status} ${JSON.stringify(r.body.error)}`);
    return r.body.data?.result ?? {};
  }
  async query<T>(path: string): Promise<T> {
    const res = await fetch(`${this.h.baseURL}/queries/${path}`, { headers: { authorization: `Bearer ${this.device.token}`, 'x-session-token': this.session } });
    const json = (await res.json()) as { data?: T; error?: unknown };
    if (!res.ok || json.data === undefined) throw new Error(`query ${path} (${this.who}) → ${res.status} ${JSON.stringify(json.error)}`);
    return json.data;
  }
  async logout(): Promise<void> {
    await this.post('/auth/logout', {}).catch(() => undefined);
  }
}

// ------------------------------------------------------------------------------------------------ the seed
type Lines = Array<[string, number]>;
interface View {
  held?: boolean;
  lines: Array<{ order_item_id: string; line_kind: string; stage: string | null; fired?: boolean }>;
}
interface BillRead {
  splits: Array<{ split_no: number; state: string; balance_minor: number; totals: { cash: { total_minor: number }; digital: { total_minor: number } }; invoice: { invoice_id: string } | null }>;
  totals_by_mode?: Array<{ mode_id: string; total_minor: number }>;
}
export interface Seeded {
  tokenA: string;
  tokenB: string;
  tokenC: string;
  tokenD: string;
  tokenE: string;
  t1: string;
  t2: string;
  t3: string;
  t6: string;
  t7: string;
  tokens: Record<string, number | null>;
  requests: string[];
  notes: string[];
}

async function seed(h: DineHub, managerTablet: DineDevice): Promise<Seeded> {
  void managerTablet;
  const notes: string[] = [];
  const log = (s: string) => {
    notes.push(s);
    console.log(`  · ${s}`);
  };
  const sana = await new Staff(h, 'sana', h.counter1).signIn();
  const imran = await new Staff(h, 'imran', h.imranPhone).signIn();
  const kashif = await new Staff(h, 'kashif', h.pass).signIn();
  const bilal = await new Staff(h, 'bilal', h.tablet1).signIn();
  await sana.ok('OpenShift', { float_minor: 5_000_00, as_drawer: true });
  let n = 0;
  const oid = (p: string) => `UX-${p.replace(/\W/g, '')}-${++n}`;
  const lineIds = (order_id: string, lines: Lines) => lines.map(([name, quantity], i) => ({ order_item_id: `${order_id}-L${i}`, item_id: itemId(name), quantity }));
  const stations = Object.values(STATIONS).map((s) => s.station_id);
  const view = (order_id: string) => kashif.query<View>(`order-view?order_id=${encodeURIComponent(order_id)}`);
  const billOf = (ref: Record<string, string>) => sana.query<BillRead>(`bill?${Object.keys(ref)[0]}=${encodeURIComponent(Object.values(ref)[0]!)}`);
  const approve = (alert_id: string) => imran.ok('AnswerRequest', { alert_id, decision: 'approve', method: 'pin', pin: PEOPLE.imran.pin });
  const tokens: Record<string, number | null> = {};

  async function token(label: string, lines: Lines, name: string) {
    const order_id = oid(label);
    const r = await sana.ok('SubmitOrder', { order_id, order_type: 'takeaway', takeaway: { customer_name: name }, lines: lineIds(order_id, lines) });
    tokens[order_id] = (r['token'] as number | undefined) ?? null;
    return order_id;
  }
  async function pay(order_id: string, mode: string, reference = 'UX0001') {
    const ref = { order_id };
    const b = await billOf(ref);
    const s = b.splits.find((x) => x.state === 'open')!;
    let amount = b.totals_by_mode?.find((t) => t.mode_id === mode)?.total_minor ?? s.balance_minor;
    const add = (a: number) =>
      sana.command('AddPayment', { bill_ref: ref, split_no: s.split_no, mode_id: mode, direction: 'in', amount_minor: a, expected_due_minor: a, ...(mode === 'cash' ? { tendered_minor: a } : { reference }) });
    let r = await add(amount);
    const due = (r.body.error?.details as { due_minor?: number } | undefined)?.due_minor;
    if (r.status === 409 && due !== undefined) r = await add((amount = due));
    if (r.status >= 300) throw new Error(`AddPayment ${order_id}: ${JSON.stringify(r.body.error)}`);
    const sp = (await billOf(ref)).splits.find((x) => x.split_no === s.split_no)!;
    await sana.ok('CloseSplit', { bill_ref: ref, split_no: s.split_no, expected_total_minor: mode === 'cash' ? sp.totals.cash.total_minor : sp.totals.digital.total_minor });
  }
  /** the kitchen cooks the lines (fired → Start → Done; unfired pulled with Give me more), as qa-local cookOrders */
  async function cook(order_ids: string[]) {
    for (let round = 0; round < 60; round++) {
      let waiting = 0;
      let unfired = false;
      for (const order_id of order_ids) {
        const v = await view(order_id);
        for (const l of v.lines) {
          if (l.line_kind === 'deal' || l.line_kind === 'option_child') continue;
          if (l.stage === 'added' && l.fired === true) {
            await kashif.command('StartItem', { order_item_id: l.order_item_id });
            waiting++;
          } else if (l.stage === 'cooking') {
            await kashif.command('DoneItem', { order_item_id: l.order_item_id, confirm: true });
            waiting++;
          } else if (l.stage === 'added') {
            waiting++;
            unfired = true;
          }
        }
      }
      if (waiting === 0) return;
      if (unfired) for (const station_id of stations) await kashif.command('GiveMeMore', { station_id, n: 10 });
      h.hub.clock.advance(1_000);
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`the kitchen did not finish ${order_ids.join(', ')}`);
  }
  async function readyAtPass(order_id: string) {
    await cook([order_id]);
    const r = await kashif.command('MarkReadyToServe', { order_id, point_id: POINT });
    if (r.status >= 300 && r.body.error?.code !== 'ITEM_WRONG_STAGE') throw new Error(`MarkReadyToServe ${order_id} → ${r.status} ${JSON.stringify(r.body.error)}`);
  }
  async function unserved(order_id: string): Promise<string[]> {
    const v = await view(order_id);
    return v.lines.filter((l) => l.line_kind !== 'deal' && l.line_kind !== 'option_child' && !['served', 'removed', 'voided', 'returned'].includes(l.stage ?? '')).map((l) => l.order_item_id);
  }
  async function dine(table: string, lines: Lines, who: Staff, party = 4) {
    const seating_id = (await who.ok('OpenTable', { table_id: tableId(table), party_size: party }))['seating_id'] as string;
    const order_id = oid(table);
    await who.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id: tableId(table), seating_id, lines: lineIds(order_id, lines) });
    return { order_id, seating_id };
  }

  // off the Pass: 4 wallet payments To verify (tokens 1-4)
  for (const [name, lines, mode, ref] of [
    ['Sadia', [['Chicken Tikka', 1], ['Naan', 2]], 'easypaisa', 'EP7731002'],
    ['Naveed', [['Chicken Karahi — Half', 1], ['Naan', 3]], 'jazzcash', 'JC4410087'],
    ['Rabia', [['Seekh Kabab ×6', 1], ['Fresh Lime', 1]], 'raast', 'RA9902215'],
    ['Faisal', [['Chicken Tikka', 2], ['Mint Margarita', 1]], 'easypaisa', 'EP7731019'],
  ] as Array<[string, Lines, string, string]>) {
    const t = await token(`W-${name}`, lines, name);
    await pay(t, mode, ref);
    await readyAtPass(t);
    await kashif.ok('MarkServed', { lines: [{ order_id: t, order_item_ids: await unserved(t) }], customer_handover: true });
    log(`Token ${tokens[t]} (${name}) paid by ${mode}, handed to the customer → To verify`);
  }
  // Token D (5): Ready first, then the hub clock moves 2 min → "not collected" (late)
  const tD = await token('TK-D', [['Seekh Kabab ×6', 1], ['Naan', 2]], 'Kamran');
  await pay(tD, 'cash');
  await readyAtPass(tD);
  h.minutes(2);
  log(`bag epoch: ${JSON.stringify(h.hub.deps.db.prepare('SELECT order_id, bag_ready_since, bag_ready_window_ms FROM pass_bag_ready').all())} hub now ${h.now()}`);
  log(`Token ${tokens[tD]} (Kamran) READY, hub clock +2 min → not collected`);
  const tA = await token('TK-A', [['Malai Boti', 1], ['Chicken Tikka', 1], ['Roghni Naan', 3]], 'Ayesha');
  await pay(tA, 'cash');
  log(`Token ${tokens[tA]} (Ayesha) paid cash, cooking`);
  const tB = await token('TK-B', [['Mutton Karahi — Half', 1], ['Naan', 4]], 'Hamid');
  const slip = await sana.command('PrintTakeawaySlip', { order_id: tB, reason: 'pay_later' });
  log(`Token ${tokens[tB]} (Hamid) PAY LATER (slip ${slip.status}), cooking`);
  const tC = await token('TK-C', [['Kheer', 2], ['Raita', 2]], 'Usman');
  await pay(tC, 'cash');
  await cook([tC]);
  log(`Token ${tokens[tC]} (Usman) COUNTER ONLY, paid, all done`);
  const tE = await token('TK-E', [['Malai Boti', 1], ['Chicken Karahi — Half', 1], ['Naan', 3]], 'Hina');
  await pay(tE, 'cash');
  {
    const inv = (await billOf({ order_id: tE })).splits.find((s) => s.invoice !== null)!.invoice!.invoice_id;
    const asked = await sana.ok('ReturnFromInvoice', { invoice_id: inv, lines: [{ order_item_id: `${tE}-L0`, units: 1 }], reason_code: 'quality' });
    const pending = asked['pending'] as { alert_id: string; return_id?: string } | undefined;
    if (pending !== undefined) await approve(pending.alert_id);
    const return_id = pending?.return_id ?? (asked['return_id'] as string | undefined);
    if (return_id !== undefined) {
      const r = await sana.command('RecordReturnRefund', { return_id });
      if (r.status >= 300) log(`! RecordReturnRefund: ${r.status} ${JSON.stringify(r.body.error)}`);
    } else log('! no return_id');
  }
  log(`Token ${tokens[tE]} (Hina) Malai Boti REFUNDED, the rest cooking`);
  const t6 = await dine(
    'T6',
    [
      ['Chicken Handi', 1], ['Daal Mash', 1], ['Naan', 6], ['Garlic Naan', 2], ['Roghni Naan', 2], ['Seekh Kabab ×6', 1], ['Malai Boti', 1], ['Chicken Karahi — Half', 1],
      ['Mutton Karahi — Half', 1], ['Chicken Tikka', 2], ['Chicken Wings ×6', 1], ['Raita', 2], ['Fresh Lime', 3], ['Mint Margarita', 2], ['Kheer', 2],
    ],
    bilal,
    6,
  );
  log('T6 family round, 15 lines, cooking');
  const t3 = await dine('T3', [['Chicken Handi', 1], ['Naan', 3], ['Raita', 1]], bilal, 3);
  await readyAtPass(t3.order_id);
  log('T3 READY at the Pass');
  const t1 = await dine('T1', [['Seekh Kabab ×6', 1], ['Naan', 3], ['Fresh Lime', 2]], bilal, 2);
  await readyAtPass(t1.order_id);
  await kashif.ok('Handover', { order_id: t1.order_id, point_id: POINT, receiver_staff_id: bilal.staff_id });
  log('T1 HANDED OVER to Bilal, not served yet');
  const t2 = await dine('T2', [['Chicken Tikka', 1], ['Daal Mash', 1], ['Naan', 4], ['Mint Margarita', 2]], bilal, 4);
  const comp = await bilal.command('CompLine', { order_item_id: `${t2.order_id}-L0`, units: 1, reason_code: 'quality' });
  log(`T2 cooking; comp → ${comp.status} ${JSON.stringify(comp.body.data?.result ?? comp.body.error)}`);
  const t7 = await dine('T7', [['Chicken Karahi — Half', 1], ['Naan', 4], ['Raita', 1]], bilal, 4);
  await readyAtPass(t7.order_id);
  await kashif.ok('Handover', { order_id: t7.order_id, point_id: POINT, receiver_staff_id: bilal.staff_id });
  await bilal.ok('MarkServed', { lines: [{ order_id: t7.order_id, order_item_ids: await unserved(t7.order_id) }] });
  await bilal.ok('RequestBill', { table_id: tableId('T7'), seating_id: t7.seating_id });
  const disc = await sana.command('ApplyDiscount', { bill_ref: { seating_id: t7.seating_id }, kind: 'amount', value: 200_00, reason_code: 'regular_customer' });
  log(`T7 bill asked; discount → ${disc.status} ${JSON.stringify(disc.body.data?.result ?? disc.body.error)}`);
  {
    const r = await sana.command('RecordPettyCash', { kind: 'out', amount_minor: 350_00, category_id: 'supplies', paid_to: 'Corner shop', note: 'Ice and lemons' });
    const pending = (r.body.data?.result as { pending?: { alert_id: string } } | undefined)?.pending;
    if (pending !== undefined) await approve(pending.alert_id);
    log(`petty cash Rs 350 → ${r.status} ${r.status >= 300 ? JSON.stringify(r.body.error) : ''}`);
  }
  const drop = await sana.command('RecordPettyCash', { kind: 'drop', amount_minor: 2_000_00, bag_no: 'B-7' });
  log(`cash drop Rs 2,000 → ${drop.status} ${JSON.stringify(drop.body.data?.result ?? drop.body.error)}`);
  const { requests } = await imran.query<{ requests: Array<{ kind?: string; state?: string | null }> }>('requests-to-answer');
  const waiting = requests.filter((r) => (r.state ?? 'open') === 'open').map((r) => r.kind ?? '?');
  log(`requests waiting: ${waiting.length} (${waiting.join(', ')})`);
  for (const s of [kashif, imran, sana, bilal]) await s.logout();
  return { tokenA: tA, tokenB: tB, tokenC: tC, tokenD: tD, tokenE: tE, t1: t1.order_id, t2: t2.order_id, t3: t3.order_id, t6: t6.order_id, t7: t7.order_id, tokens, requests: waiting, notes };
}

// ------------------------------------------------------------------------------------------------ browser
async function open(browser: Browser, h: DineHub, device: DineDevice, sk: SizeKey, lang: 'en' | 'ur'): Promise<Page> {
  const s = SIZES[sk];
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.dpr, isMobile: true, hasTouch: true, locale: lang === 'ur' ? 'ur-PK' : 'en-PK', timezoneId: 'Asia/Karachi' });
  // tsx (esbuild keepNames) wraps named functions inside page.evaluate in __name(): give the page a no-op one
  await ctx.addInitScript('globalThis.__name = (f) => f;');
  const page = await ctx.newPage();
  await page.goto(`${h.baseURL}/staff/?lang=${lang}`);
  await page.evaluate(
    (keys) =>
      new Promise<void>((resolve, reject) => {
        const o = indexedDB.open('pos-device', 1);
        o.onupgradeneeded = () => {
          if (!o.result.objectStoreNames.contains('device')) o.result.createObjectStore('device');
        };
        o.onerror = () => reject(o.error);
        o.onsuccess = () => {
          const tx = o.result.transaction('device', 'readwrite');
          for (const [k, v] of Object.entries(keys)) tx.objectStore('device').put(v, k);
          tx.oncomplete = () => {
            o.result.close();
            resolve();
          };
        };
      }),
    { token: device.token, device_id: device.device_id, device_type: device.device_type },
  );
  await page.goto(`${h.baseURL}/staff/?lang=${lang}`);
  await page.reload();
  await page.waitForTimeout(1500);
  return page;
}
async function signIn(page: Page, who: Who): Promise<void> {
  const name = PEOPLE[who].name;
  const pin = PEOPLE[who].pin;
  const t = page.locator('.who__t', { hasText: name });
  await Promise.race([t.first().waitFor({ timeout: 15_000 }), page.locator('.pin__keys').first().waitFor({ timeout: 15_000 })]).catch(() => undefined);
  if (await t.count()) await t.first().click();
  const enter = async () => {
    for (const d of pin) await page.locator('.pin__keys .btn', { hasText: new RegExp(`^${d}$`) }).click();
    await page.locator('.pin__keys .btn--primary').click();
  };
  await enter();
  const err = page.locator('.pin__err');
  await Promise.race([page.locator('.pin__keys').first().waitFor({ state: 'detached', timeout: 15_000 }), err.waitFor({ state: 'visible', timeout: 15_000 })]).catch(() => undefined);
  if (await err.isVisible().catch(() => false)) await enter();
  await page.waitForTimeout(1500);
}
const go = async (page: Page, h: DineHub, lang: string, hash: string) => {
  await page.goto(`${h.baseURL}/staff/?lang=${lang}${hash}`);
  await page.waitForTimeout(1800);
};
async function shot(page: Page, name: string, el?: string): Promise<void> {
  await page.waitForTimeout(400);
  if (el !== undefined) await page.locator(el).first().screenshot({ path: join(OUT, `${name}.png`) });
  else await page.screenshot({ path: join(OUT, `${name}.png`) });
  console.log(`  ${name}.png`);
}
function record(key: string, value: unknown): void {
  const all = existsSync(MEASURE) ? (JSON.parse(readFileSync(MEASURE, 'utf8')) as Record<string, unknown>) : {};
  all[key] = value;
  writeFileSync(MEASURE, JSON.stringify(all, null, 1));
}

/** the Pass measured from the DOM (viewport as the tablet shows it, the card area scrolled to the top) */
const measurePass = (page: Page, ids: Record<string, string>) =>
  page.evaluate((ids) => {
    const r = (el: Element | null) => {
      if (el === null) return null;
      const b = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      const shown = st.display !== 'none' && st.visibility !== 'hidden' && !(el as HTMLElement).hidden && b.height > 0 && b.width > 0;
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom), shown };
    };
    const W = window.innerWidth;
    const H = window.innerHeight;
    const top = r(document.querySelector('.top'));
    const topRows = (() => {
      const t = document.querySelector('.top');
      if (t === null) return null;
      const kids = Array.from(t.children).map((c) => {
        const b = c.getBoundingClientRect();
        return { cls: (c.className || c.tagName).toString().slice(0, 40), y: Math.round(b.y), h: Math.round(b.height), w: Math.round(b.width) };
      });
      return kids;
    })();
    const strip = r(document.querySelector('.pstrip'));
    const banners = r(document.querySelector('.pbanners'));
    const abns = r(document.querySelector('.abns'));
    const toasts = Array.from(document.querySelectorAll('.toast, .tk-toast, .pass-undo')).map((e) => ({ cls: e.className.toString().slice(0, 40), ...r(e)! })).filter((t) => t.shown);
    const warns = Array.from(document.querySelectorAll('.staff__warn')).map((e) => r(e)).filter((x) => x?.shown);
    const dock = r(document.querySelector('.pdock'));
    const grid = document.querySelector('.pcards') as HTMLElement | null;
    const scroll = document.querySelector('.pscroll') as HTMLElement | null;
    const cards = Array.from(document.querySelectorAll('article.pc')).map((c) => {
      const b = c.getBoundingClientRect();
      const ls = c.querySelector('.pc__ls');
      const lb = ls?.getBoundingClientRect();
      const rows = Array.from(c.querySelectorAll('.pc__ls .pl'));
      const visibleLines = lb === undefined ? 0 : rows.filter((p) => {
        const pb = p.getBoundingClientRect();
        return pb.top >= lb.top - 1 && pb.bottom <= lb.bottom + 1;
      }).length;
      const foot = Array.from(c.querySelectorAll('.pc__f button')).map((x) => x.getBoundingClientRect());
      const dockTop = dock?.shown ? dock.y : H;
      const footOn = foot.length === 0 ? null : foot.every((fb) => fb.top >= 0 && fb.bottom <= Math.min(H, dockTop) + 0.5 && fb.left >= 0 && fb.right <= W + 0.5);
      return {
        order: (c as HTMLElement).dataset['order'] ?? '',
        label: (c.querySelector('.pc__n')?.textContent ?? '').trim().slice(0, 24),
        x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom),
        lines: rows.length,
        visibleLines,
        footer: foot.length,
        footOn,
      };
    });
    const ys = [...new Set(cards.map((c) => c.y))].sort((a, b) => a - b);
    const xs = [...new Set(cards.map((c) => c.x))].sort((a, b) => a - b);
    const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
    const floaters: Array<[string, ReturnType<typeof r>]> = [['.abns', abns], ['.pbanners', banners], ['dock', dock], ...toasts.map((t) => [t.cls, t] as [string, ReturnType<typeof r>])];
    const covering: string[] = [];
    for (const [name, f] of floaters) {
      if (f === null || !f.shown) continue;
      for (const c of cards) {
        // only the part of the card the scroll area shows
        const sb = scroll?.getBoundingClientRect();
        const top = Math.max(c.y, sb?.top ?? 0);
        const bot = Math.min(c.bottom, sb?.bottom ?? H);
        if (bot - top < 2) continue;
        if (overlap(f, { x: c.x, y: top, w: c.w, h: bot - top })) covering.push(`${name} over ${c.label}`);
      }
    }
    // the fully visible rows: a card whose box is all inside the viewport above the dock
    const dockTop = dock?.shown ? dock.y : H;
    const full = cards.filter((c) => c.y >= 0 && c.bottom <= dockTop + 0.5 && c.x >= 0 && c.x + c.w <= W + 0.5);
    const byId = (id: string) => cards.find((c) => c.order === id) ?? null;
    return {
      viewport: `${W}x${H}`,
      topBar: top,
      topRows,
      strip,
      banners,
      alertStack: abns,
      toasts,
      warns,
      dock,
      cardH: grid?.dataset['cardH'] ?? null,
      gridCols: getComputedStyle(grid ?? document.body).gridTemplateColumns,
      scroll: scroll === null ? null : { top: Math.round(scroll.getBoundingClientRect().top), clientH: scroll.clientHeight, scrollH: scroll.scrollHeight },
      rows: ys.length,
      cols: xs.length,
      rowYs: ys,
      cards: cards.length,
      fullCards: full.length,
      footersAllOn: cards.filter((c) => c.footOn === true).length,
      footersFirstRow: cards.filter((c) => c.y === ys[0]).map((c) => c.footOn),
      covering,
      family: byId(ids['t6'] ?? ''),
      late: byId(ids['tokenD'] ?? ''),
      paylater: byId(ids['tokenB'] ?? ''),
      refunded: byId(ids['tokenE'] ?? ''),
      minVisibleLines: Math.min(...cards.map((c) => (c.lines === 0 ? 99 : Math.min(c.visibleLines, c.lines)))),
      maxVisibleLines: Math.max(...cards.map((c) => c.visibleLines)),
      perCard: cards,
    };
  }, ids);

/** manager pages: horizontal overflow, layout family, the first request's y, Urdu text overlap */
const measureMgr = (page: Page) =>
  page.evaluate(() => {
    const W = window.innerWidth;
    const all = Array.from(document.querySelectorAll('*'));
    const cls = (p: string) => all.filter((e) => typeof e.className === 'string' && e.className.split(/\s+/).some((c) => c.startsWith(p))).length;
    const firstReq = document.querySelector('.ac, .rq, [data-alert-id], .dk-req, .ph-req, .rqc');
    const fr = firstReq?.getBoundingClientRect();
    // text overlap: leaf text boxes (an element with its own text) that intersect another leaf text box, not ancestor/descendant
    const leaves = all.filter((e) => {
      if (!(e instanceof HTMLElement)) return false;
      const own = Array.from(e.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      if (!own) return false;
      const b = e.getBoundingClientRect();
      const st = getComputedStyle(e);
      return b.width > 0 && b.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && b.bottom > 0 && b.top < window.innerHeight;
    }) as HTMLElement[];
    const boxes = leaves.slice(0, 500).map((e) => {
      const range = document.createRange();
      range.selectNodeContents(e);
      const b = range.getBoundingClientRect();
      return { e, b };
    });
    const hits: string[] = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const c = boxes[j]!;
        if (a.e.contains(c.e) || c.e.contains(a.e)) continue;
        const ox = Math.min(a.b.right, c.b.right) - Math.max(a.b.left, c.b.left);
        const oy = Math.min(a.b.bottom, c.b.bottom) - Math.max(a.b.top, c.b.top);
        if (ox > 3 && oy > 3) hits.push(`"${(a.e.textContent ?? '').trim().slice(0, 24)}" × "${(c.e.textContent ?? '').trim().slice(0, 24)}"`);
      }
    const clipped = leaves.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => (e.textContent ?? '').trim().slice(0, 30)).slice(0, 8);
    const wide = all.filter((e) => e.getBoundingClientRect().right > W + 1).map((e) => `${e.tagName.toLowerCase()}.${String((e as HTMLElement).className).split(' ')[0]}`).slice(0, 6);
    return {
      viewport: `${W}x${window.innerHeight}`,
      scrollW: document.documentElement.scrollWidth,
      overflowX: document.documentElement.scrollWidth > W,
      wideEls: wide,
      ph: cls('ph-'),
      dk: cls('dk-'),
      layout: cls('ph-') > cls('dk-') ? 'phone .ph-*' : cls('dk-') > 0 ? 'desk .dk-*' : 'neither',
      top: Math.round(document.querySelector('.top, .phbar')?.getBoundingClientRect().height ?? 0),
      firstReqY: fr === undefined ? null : Math.round(fr.y),
      firstReqCls: firstReq === null ? null : String(firstReq.className).slice(0, 40),
      pageH: document.documentElement.scrollHeight,
      textOverlaps: hits.length,
      overlapSamples: hits.slice(0, 6),
      clippedText: clipped,
    };
  });

// ------------------------------------------------------------------------------------------------ runs
async function passRun(sk: SizeKey, lang: 'en' | 'ur'): Promise<void> {
  const h = await bootDineHub();
  const mgrTab = pairTablet(h);
  const ids = await seed(h, mgrTab);
  const s = SIZES[sk];
  const tag = `pass_${s.w}x${s.h}_${lang}`;
  const browser = await chromium.launch();
  try {
    const page = await open(browser, h, h.pass, sk, lang);
    await go(page, h, lang, '#/pass');
    await signIn(page, 'kashif');
    await go(page, h, lang, '#/pass');
    await page.locator('article.pc').first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(2500);
    const idmap = { t6: ids.t6, tokenD: ids.tokenD, tokenB: ids.tokenB, tokenE: ids.tokenE };
    record(`${tag}_rush`, await measurePass(page, idmap));
    await shot(page, `${tag}_rush`);
    for (const [id, state] of [
      [ids.tokenD, 'card-late'],
      [ids.t6, 'card-family'],
      [ids.tokenB, 'card-paylater'],
      [ids.tokenE, 'card-refunded'],
    ] as const) {
      const c = page.locator(`article.pc[data-order="${id}"]`);
      if (!(await c.count())) {
        console.log(`  (no card ${state})`);
        continue;
      }
      await c.scrollIntoViewIfNeeded();
      await shot(page, `${tag}_${state}`, `article.pc[data-order="${id}"]`);
    }
    await page.evaluate(() => document.querySelector('.pscroll')?.scrollTo(0, 0));
    await page.waitForTimeout(500);
    // hand Token 5 to the customer: the toast / Undo, then the hole before Tidy
    const c5 = page.locator(`article.pc[data-order="${ids.tokenD}"]`);
    await c5.scrollIntoViewIfNeeded();
    const hand = c5.locator('button.btn--customer, button.btn--hand').first();
    if (await hand.count()) {
      await hand.click();
      await page.waitForTimeout(700);
      const dlg = page.locator('.dlg .btn--primary').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.click().catch(() => undefined);
      await page.evaluate(() => document.querySelector('.pscroll')?.scrollTo(0, 0));
      await page.waitForTimeout(500);
      record(`${tag}_toast`, await measurePass(page, idmap));
      await shot(page, `${tag}_toast`);
      await page.waitForFunction(() => {
        const b = document.querySelector('button.pdock__tidy') as HTMLButtonElement | null;
        return b !== null && !b.disabled;
      }, null, { timeout: 20_000 }).catch(() => undefined);
      await page.evaluate(() => document.querySelector('.pscroll')?.scrollTo(0, 0));
      await page.waitForTimeout(400);
      record(`${tag}_hole-before-tidy`, await measurePass(page, idmap));
      await shot(page, `${tag}_hole-before-tidy`);
    } else console.log('  (no hand-over button on Token 5)');
  } finally {
    await browser.close();
    await h.close();
  }
}

function pairTablet(h: DineHub): DineDevice {
  // the manager's TABLET (device type tablet, listed: the two managers), not the phone, not the shared kiosk
  const d = pairDevice(h.hub, {
    type: 'tablet',
    name: 'Manager tablet',
    profile: { access: 'listed', staff_ids: [PEOPLE.imran.staff_id, PEOPLE.nadia.staff_id], screens: ['dine_in', 'takeaway', 'parking', 'cashier', 'manager'] },
  });
  return { token: d.token, device_id: d.deviceId, device_type: 'tablet' };
}

async function mgrRun(): Promise<void> {
  const h = await bootDineHub();
  const tab = pairTablet(h);
  const ids = await seed(h, tab);
  writeFileSync(join(OUT, 'seed-notes.json'), JSON.stringify(ids, null, 1));
  const browser = await chromium.launch();
  try {
    for (const sk of ['A', 'C', 'P'] as const)
      for (const lang of ['en', 'ur'] as const) {
        const s = SIZES[sk];
        const tag = `mgr-tablet_${s.w}x${s.h}_${lang}`;
        const page = await open(browser, h, tab, sk, lang);
        await signIn(page, 'imran');
        for (const [hash, pg] of [
          ['#/manager', 'home'],
          ['#/requests', 'requests'],
          ['#/to-verify', 'to-verify'],
          ['#/trail', 'money-trail'],
          ['#/reports', 'today-so-far'],
          ['#/day-close', 'close-day'],
        ] as const) {
          await go(page, h, lang, hash);
          record(`${tag}_${pg}`, await measureMgr(page));
          await shot(page, `${tag}_${pg}`);
          if (pg === 'requests') {
            const card = page.locator('.ac').first();
            const answer = page.locator('main button').filter({ hasText: /Answer|جواب/ }).first();
            const target = (await card.count()) ? card : answer;
            if (await target.count()) {
              await target.click().catch(() => undefined);
              await page.waitForTimeout(1000);
              record(`${tag}_request-open`, await measureMgr(page));
              await shot(page, `${tag}_request-open`);
              const rej = page.locator('button').filter({ hasText: /^\s*(Reject|Decline|رد)/ }).first();
              if (await rej.count()) {
                await rej.click().catch(() => undefined);
                await page.waitForTimeout(900);
                record(`${tag}_request-pin`, await measureMgr(page));
                await shot(page, `${tag}_request-pin`);
              } else console.log(`  (no Reject at ${tag})`);
              await page.keyboard.press('Escape').catch(() => undefined);
            } else console.log(`  (no request card at ${tag})`);
          }
        }
        await page.context().close();
      }
  } finally {
    await browser.close();
    await h.close();
  }
}

/** facts for Part G: what places / clips the elements (computed styles, ancestors) */
async function dbgRun(): Promise<void> {
  const h = await bootDineHub();
  const tab = pairTablet(h);
  await seed(h, tab);
  const browser = await chromium.launch();
  const facts: Record<string, unknown> = {};
  const probe = (page: Page) =>
    page.evaluate(() => {
      const info = (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (el === null) return null;
        const cs = getComputedStyle(el);
        const b = el.getBoundingClientRect();
        const clip: string[] = [];
        for (let p = el.parentElement; p !== null; p = p.parentElement) {
          const pc = getComputedStyle(p);
          if (pc.overflowX !== 'visible' || pc.overflowY !== 'visible') clip.push(`${p.tagName.toLowerCase()}.${String(p.className).split(' ').slice(0, 2).join('.')}(${pc.overflowX}/${pc.overflowY} w${Math.round(p.getBoundingClientRect().width)})`);
        }
        return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), sw: el.scrollWidth, display: cs.display, position: cs.position, left: cs.left, right: cs.right, top: cs.top, bottom: cs.bottom, width: cs.width, wrap: cs.flexWrap, ws: cs.whiteSpace, cols: cs.gridTemplateColumns, parent: String(el.parentElement?.className ?? '').slice(0, 60), clip: clip.slice(0, 4) };
      };
      return { osc: document.querySelectorAll('.osc--tk').length, order: document.querySelectorAll('.order').length, abns: info('.abns'), abn: info('.abns .abn'), bind: info('.top .bind'), brand: info('.top .brand'), top: info('.top'), grid4: info('.dk-grid4'), grid3: info('.dk-grid3'), tbl: info('table.dk-tbl'), main: info('main') };
    });
  try {
    for (const [sk, lang] of [['A', 'en'], ['C', 'en'], ['P', 'en'], ['A', 'ur']] as const) {
      const page = await open(browser, h, tab, sk, lang);
      await signIn(page, 'imran');
      for (const hash of ['#/manager', '#/requests', '#/to-verify', '#/reports']) {
        await go(page, h, lang, hash);
        facts[`mgr_${sk}_${lang}_${hash}`] = await probe(page);
      }
      await page.context().close();
      const pp = await open(browser, h, h.pass, sk, lang);
      await go(pp, h, lang, '#/pass');
      await signIn(pp, 'kashif');
      await go(pp, h, lang, '#/pass');
      facts[`pass_${sk}_${lang}`] = await probe(pp);
      await pp.context().close();
    }
  } finally {
    writeFileSync(join(OUT, 'dbg.json'), JSON.stringify(facts, null, 1));
    await browser.close();
    await h.close();
  }
}

const [mode, a, b] = process.argv.slice(2);
(mode === 'pass' ? passRun(a as SizeKey, (b ?? 'en') as 'en' | 'ur') : mode === 'dbg' ? dbgRun() : mgrRun())
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
