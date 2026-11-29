import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { hubTime } from '../../../hub/src/lib/hub-time';
import { pairDevice } from '../../../hub/test/helpers/test-hub';
import { DESK, deskTableId, startDemo, type DemoHub, type DeskDemo } from '../shots/demo-setup';
import { readyAll } from '../shots/shots-support';

// 05-DESK build shots (05 v1.0.43 DU-1 – DU-27; owner proof, never the gate), PHASE 2: every frame on a demo hub of its
// own (e2e/shots/demo-setup.ts `startDemo({ desk })`, started in the worker), its bills SEEDED THROUGH THE HUB'S REAL
// COMMANDS over HTTP (00 §6.3 envelope; the staff sessions of e2e/t1-support `apiSession`, one paired device per
// person): dine-in seatings on T1 – T15 / Family 2 with the tablet "Bill" (02a v1.1.12 BR-1 RequestBill → asked_at),
// takeaway / parking keys sent "pay later" and made ready at the Pass (asked_at = all ready, DB-13), a part payment,
// a void and a discount waiting for a manager (01d requests raised by the cashier's `approval` grant). The hub clock
// is moved as the frames' story goes (lunch, 2:04 PM). No fixture hook of the app is set.

const HERE = dirname(fileURLToPath(import.meta.url));
export const HANDOFF = process.env['POS_DESK_HANDOFF'] ?? join(HERE, '../../../../docs/design/handoff/05-desk');
export const SHOTS = join(HERE, '../../../../docs/design/handoff/05-desk/build-shots');
const MIN = 60_000;

export interface Session {
  staff_id: string;
  command(type: string, payload: Record<string, unknown>): Promise<{ status: number; body: { data?: { result?: Record<string, unknown> }; error?: { code: string; details?: unknown } } }>;
  ok(type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>>;
  query<T>(path: string): Promise<T>;
  close(): Promise<void>;
}

let seq = 0;

/** A staff session on its own paired device (POST /auth/pin), for set-up only; signed in again when the moved hub
 *  clock has expired it. */
export async function session(request: APIRequestContext, h: DemoHub, staff_id: string, device: { token: string; deviceId: string }): Promise<Session> {
  const base = h.info.baseURL;
  const auth = { Authorization: `Bearer ${device.token}` };
  let headers: Record<string, string> = {};
  const signIn = async () => {
    const res = await request.post(`${base}/auth/pin`, { headers: auth, data: { staff_id, pin: '1234', takeover: true } });
    expect(res.status(), `auth/pin ${staff_id}: ${await res.text()}`).toBe(200);
    headers = { ...auth, 'X-Session-Token': ((await res.json()) as { data: { session_token: string } }).data.session_token };
  };
  await signIn();
  const expired = (text: string) => text.includes('SESSION_EXPIRED') || text.includes('SESSION_INVALID') || text.includes('SESSION_ENDED');
  const s: Session = {
    staff_id,
    async command(type, payload) {
      const kebab = type.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
      for (let attempt = 0; ; attempt += 1) {
        seq += 1;
        const res = await request.post(`${base}/commands/${kebab}`, {
          headers,
          data: {
            command_id: `desk-shot-${process.pid}-${seq}`,
            tenant_id: 'tenant-a',
            branch_id: 'branch-1',
            command_type: type,
            payload,
            // eslint-disable-next-line no-restricted-syntax -- set-up only; the hub stamps its own time
            occurred_at: Date.now(),
            actor_id: staff_id,
            device_id: device.deviceId,
          },
        });
        const text = await res.text();
        if (res.status() === 401 && attempt === 0 && expired(text)) {
          await signIn();
          continue;
        }
        return { status: res.status(), body: JSON.parse(text) as never };
      }
    },
    async ok(type, payload) {
      const r = await s.command(type, payload);
      expect(r.status, `${type} (${staff_id}): ${JSON.stringify(r.body.error)}`).toBeLessThan(300);
      return r.body.data?.result ?? {};
    },
    async query<T>(path: string) {
      let res = await request.get(`${base}/queries/${path}`, { headers });
      if (res.status() === 401 && expired(await res.text())) {
        await signIn();
        res = await request.get(`${base}/queries/${path}`, { headers });
      }
      expect(res.status(), `${path}: ${await res.text()}`).toBe(200);
      return ((await res.json()) as { data: T }).data;
    },
    async close() {
      await request.post(`${base}/auth/logout`, { headers, data: {} });
    },
  };
  return s;
}

type Lines = Array<[string, number]>;

export interface Bill {
  key: string;
  order_id: string;
  seating_id: string | null;
  token: number | null;
  ref: Record<string, string>;
  /** the order's lines (id per item) */
  lines: Record<string, string>;
}

/** The demo hub of one frame, with the seeding people: the Owner (waiter / kitchen side), the cashier Bilal (S_BILAL, S_CASH's role:
 *  his void and discount wait for a manager), Zain (another counter person). */
export class Scene {
  readonly bills: Record<string, Bill> = {};
  /** the cash each person's shift holds (float + cash taken), for a count without a difference */
  readonly drawer = new Map<string, number>([['S_OWNER', 0]]);
  owner!: Session;
  cashier!: Session;
  private n = 0;
  private constructor(
    readonly demo: DemoHub,
    readonly request: APIRequestContext,
  ) {}

  static async start(request: APIRequestContext, desk: DeskDemo = {}): Promise<Scene> {
    const demo = await startDemo({ desk });
    const file = join(tmpdir(), `pos-desk-shots-hub-${process.pid}.json`);
    writeFileSync(file, JSON.stringify(demo.info));
    process.env['POS_E2E_HUB'] = file;
    const s = new Scene(demo, request);
    s.owner = await session(request, demo, 'S_OWNER', s.device('Waiter tablet'));
    await s.owner.ok('OpenShift', { float_minor: 0, as_drawer: false });
    s.cashier = await session(request, demo, 'S_BILAL', s.device('Cashier tablet'));
    return s;
  }

  get hub() {
    return this.demo.hub;
  }

  device(name: string, type: 'tablet' | 'cashier_kiosk' | 'phone' = 'tablet', owner?: string) {
    const screens = ['takeaway', 'parking', 'dine_in', 'cashier', 'manager'] as const;
    const profile = owner === undefined ? { access: 'everyone' as const, screens: [...screens] } : { access: 'listed' as const, staff_ids: [owner], screens: [...screens] };
    return pairDevice(this.hub, { type, name, ...(owner === undefined ? {} : { ownerStaffId: owner }), profile });
  }

  /** Sana's own session on Counter 1 (her drawer): payments in her shift, then signed out */
  async asSana<T>(run: (sana: Session) => Promise<T>): Promise<T> {
    const sana = await session(this.request, this.demo, 'S_SANA', this.kioskDevice());
    try {
      return await run(sana);
    } finally {
      await sana.close();
    }
  }

  private imranPhone: { token: string; deviceId: string } | null = null;

  /** Imran (manager) answers every open request he can, on his own listed phone with his PIN (01d §6.2) */
  async approveAll(only: RegExp = /./, o: { decision?: 'approve' | 'reject'; newest?: boolean } = {}): Promise<number> {
    const decision = o.decision ?? 'approve';
    this.imranPhone ??= this.device('Imran phone', 'phone', 'S_IMRAN');
    const imran = await session(this.request, this.demo, 'S_IMRAN', this.imranPhone);
    try {
      const { requests } = await imran.query<{ requests: Array<{ alert_id: string; state?: string | null; can_answer: boolean; answers?: string[]; kind?: string; raised_at?: number }> }>('requests-to-answer');
      let n = 0;
      const mine = requests.filter((x) => x.can_answer && (x.state ?? 'open') === 'open' && only.test(x.kind ?? '')).sort((a, b) => (b.raised_at ?? 0) - (a.raised_at ?? 0));
      for (const r of o.newest === true ? mine.slice(0, 1) : mine) {
        const d = decision === 'approve' ? ((r.answers ?? []).includes('accept') ? 'accept' : 'approve') : (r.answers ?? []).includes('decline') ? 'decline' : 'reject';
        await imran.ok('AnswerRequest', { alert_id: r.alert_id, decision: d, method: 'pin', pin: '1234' });
        n += 1;
      }
      if (process.env['POS_DESK_DEBUG'] !== undefined) console.log(`Imran answered ${n} of ${requests.length}: ${JSON.stringify(requests.map((x) => [x.kind, x.can_answer]))}`);
      return n;
    } finally {
      await imran.close();
    }
  }

  /** the hub's local clock moved forward to h:m (never back) */
  at(h: number, m: number): void {
    const { now_ms, utc_offset_ms } = hubTime(this.hub.clock);
    const day = 86_400_000;
    const midnight = Math.floor((now_ms + utc_offset_ms) / day) * day - utc_offset_ms;
    const target = midnight + (h * 60 + m) * MIN;
    if (target > now_ms) this.hub.clock.advance(target - now_ms);
  }

  advance(ms: number): void {
    this.hub.clock.advance(ms);
  }

  async close(): Promise<void> {
    await this.owner.close().catch(() => undefined);
    await this.cashier.close().catch(() => undefined);
    await this.demo.close();
  }

  private id(p: string) {
    this.n += 1;
    return `${p}-${this.n}`;
  }

  private lineIds(order_id: string, lines: Lines) {
    return lines.map(([item_id, quantity], i) => ({ order_item_id: `${order_id}-L${i}`, item_id, quantity }));
  }

  private remember(key: string, order_id: string, seating_id: string | null, token: number | null, lines: Lines): Bill {
    const ids: Record<string, string> = {};
    lines.forEach(([item_id], i) => (ids[item_id] = `${order_id}-L${i}`));
    const b: Bill = { key, order_id, seating_id, token, ref: seating_id !== null ? { seating_id } : { order_id }, lines: ids };
    this.bills[key] = b;
    return b;
  }

  /** a dine-in seating on `tables` (merged into the first), one round of `lines` */
  async dineIn(key: string, tables: string[], lines: Lines): Promise<Bill> {
    const [first, ...rest] = tables.map(deskTableId);
    const opened = await this.owner.ok('OpenTable', { table_id: first!, party_size: 4 });
    const seating_id = opened['seating_id'] as string;
    for (const t of rest) await this.owner.ok('MergeTables', { into_table_id: first!, into_seating_id: seating_id, table_id: t, table_seating_id: null });
    const order_id = this.id(`O-${key.replace(/\W/g, '')}`);
    await this.owner.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id: first!, seating_id, lines: this.lineIds(order_id, lines) });
    return this.remember(key, order_id, seating_id, null, lines);
  }

  /** another round on a seating */
  async addRound(key: string, lines: Lines): Promise<void> {
    const b = this.bills[key]!;
    const order_id = this.id(`O-${key.replace(/\W/g, '')}`);
    const table_id = await this.tableOf(b);
    await this.owner.ok('OpenTable', { table_id, seating_id: b.seating_id! });
    await this.owner.ok('SubmitOrder', { order_id, order_type: 'dine_in', table_id, seating_id: b.seating_id!, lines: this.lineIds(order_id, lines) });
  }

  private async tableOf(b: Bill): Promise<string> {
    const row = this.hub.deps.db.prepare('SELECT primary_table_id AS t FROM seatings WHERE seating_id = ?').get(b.seating_id) as { t: string };
    return row.t;
  }

  /** the tablet's "Bill" (02a v1.1.12 BR-1): asked_at = now */
  async askBill(key: string): Promise<void> {
    const b = this.bills[key]!;
    await this.owner.ok('RequestBill', { table_id: await this.tableOf(b), seating_id: b.seating_id! });
  }

  async checkBill(key: string): Promise<void> {
    await this.owner.ok('PrintCheckBill', { bill_ref: this.bills[key]!.ref });
  }

  /** a takeaway / parking key sent "pay later" */
  async key(key: string, lines: Lines, o: { name?: string; phone?: string; plate?: string } = {}): Promise<Bill> {
    const order_id = this.id(`O-${key.replace(/\W/g, '')}`);
    const extra =
      o.plate !== undefined
        ? { order_type: 'parking', parking: { car_number: o.plate, car_type: 'sedan', ...(o.phone === undefined ? {} : { phone: o.phone }) } }
        : { order_type: 'takeaway', takeaway: { ...(o.name === undefined ? {} : { customer_name: o.name }), ...(o.phone === undefined ? {} : { phone: o.phone }) } };
    const r = await this.owner.ok('SubmitOrder', { order_id, ...extra, lines: this.lineIds(order_id, lines) });
    return this.remember(key, order_id, null, (r['token'] as number | undefined) ?? null, lines);
  }

  /** every line of a key made ready at the Pass: asked_at (DB-13 "the key all ready") */
  async ready(key: string): Promise<void> {
    const b = this.bills[key]!;
    if (b.token !== null) return readyAll(this.request, String(b.token));
    // a seating or a parking key: its order's lines, as readyAll does for a token
    const view = await this.owner.query<{ lines: Array<{ order_item_id: string; stage: string | null; fired: boolean; line_kind: string }> }>(`order-view?order_id=${encodeURIComponent(b.order_id)}`);
    const ids = view.lines.filter((l) => l.line_kind !== 'deal').map((l) => l.order_item_id);
    await this.owner.ok('MarkReadyToServe', { order_id: b.order_id, point_id: 'P1', order_item_ids: ids });
  }

  async bill<T = BillRead>(key: string): Promise<T> {
    const ref = this.bills[key]!.ref;
    const [k, v] = Object.entries(ref)[0]!;
    return this.owner.query<T>(`bill?${k}=${encodeURIComponent(v)}`);
  }

  /** a cash payment of `amount_minor` on the bill's first open split (by `who`, default the Owner) */
  async pay(key: string, mode_id: string, amount_minor: number | 'all', o: { who?: Session; reference?: string; close?: boolean; split_no?: number } = {}): Promise<void> {
    const who = o.who ?? this.owner;
    const b = await this.bill(key);
    const s = b.splits.find((x) => x.state === 'open' && (o.split_no === undefined || x.split_no === o.split_no))!;
    const due = b.splits.length === 1 ? (b.totals_by_mode?.find((t) => t.mode_id === mode_id)?.total_minor ?? s.balance_minor) : mode_id === 'cash' ? s.totals.cash.total_minor : s.totals.digital.total_minor;
    const paid = s.payments.reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
    const left = due - paid;
    const amount = amount_minor === 'all' ? left : amount_minor;
    const add = (amount_minor: number, expected_due_minor: number) =>
      who.command('AddPayment', {
        bill_ref: this.bills[key]!.ref,
        split_no: s.split_no,
        mode_id,
        direction: 'in',
        amount_minor,
        expected_due_minor,
        ...(mode_id === 'cash' ? { tendered_minor: amount_minor } : { reference: o.reference ?? 'A1B2C3', ...(mode_id === 'card' ? { card_machine_id: 'CM_1' } : {}) }),
      });
    let r = await add(amount, left);
    // a part-paid split's due at this mode is the hub's (DB-2: each payment's tax at its own mode): take it as said
    const due_now = (r.body.error?.details as { due_minor?: number } | undefined)?.due_minor;
    if (r.status === 409 && r.body.error?.code === 'BILL_DUE_CHANGED' && due_now !== undefined) r = await add(amount_minor === 'all' ? due_now : amount, due_now);
    expect(r.status, `AddPayment (${who.staff_id}): ${JSON.stringify(r.body.error)}`).toBeLessThan(300);
    if (mode_id === 'cash') this.drawer.set(who.staff_id, (this.drawer.get(who.staff_id) ?? 0) + (amount_minor === 'all' && due_now !== undefined && r.status < 300 ? due_now : amount));
    if (o.close === true || amount_minor === 'all') {
      const after = await this.bill(key);
      const open = after.splits.find((x) => x.split_no === s.split_no)!;
      const total = mode_id === 'cash' ? open.totals.cash.total_minor : open.totals.digital.total_minor;
      await who.ok('CloseSplit', { bill_ref: this.bills[key]!.ref, split_no: s.split_no, expected_total_minor: total });
    }
  }

  /** split by items (05 §6.5 SetSplits `items`): per split, [item_id, units] of the bill's lines */
  async splitItems(key: string, plan: Array<Array<[string, number]>>): Promise<void> {
    const b = this.bills[key]!;
    // a piece line may be split per unit at Send (02b v1.0.20): the bill's lines of each sent line (`part_of`)
    const view = await this.bill<{ lines: Array<{ order_item_id: string; units: number; part_of?: string | null }> }>(key);
    const left = new Map(view.lines.map((l) => [l.order_item_id, l.units]));
    const take = (item_id: string, units: number) => {
      const sent = b.lines[item_id]!;
      const out: Array<{ order_item_id: string; units: number }> = [];
      for (const l of view.lines.filter((x) => x.order_item_id === sent || x.part_of === sent)) {
        const n = Math.min(units, left.get(l.order_item_id)!);
        if (n <= 0) continue;
        out.push({ order_item_id: l.order_item_id, units: n });
        left.set(l.order_item_id, left.get(l.order_item_id)! - n);
        units -= n;
      }
      return out;
    };
    await this.owner.ok('SetSplits', { bill_ref: b.ref, mode: 'items', splits: plan.map((lines, i) => ({ split_no: i + 1, lines: lines.flatMap(([item_id, units]) => take(item_id, units)) })) });
  }

  /** a void of one line's units by the cashier: waits for a manager (01d void_approval) */
  async voidWaiting(key: string, item_id: string, units = 1): Promise<void> {
    const b = this.bills[key]!;
    await this.ready(key); // a line not started is removed, not voided (02b): the kitchen has made it
    await this.cashier.ok('VoidItems', { order_id: b.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: b.lines[item_id]!, units, disposition: 'wastage' }] });
  }

  /** a line taken off by the Owner (the table's waiter side, allowed): voided once made, else removed (02b) */
  async voidLine(key: string, item_id: string, units = 1): Promise<void> {
    const b = this.bills[key]!;
    const line = { order_item_id: b.lines[item_id]!, units };
    const v = await this.owner.command('VoidItems', { order_id: b.order_id, reason_code: 'quality', lines: [{ ...line, disposition: 'wastage' }] });
    if (v.body.error?.code === 'ITEM_WRONG_STAGE') await this.owner.ok('RemoveItems', { order_id: b.order_id, ...(b.seating_id === null ? {} : { seating_id: b.seating_id }), lines: [line] });
    else expect(v.status, `VoidItems: ${JSON.stringify(v.body.error)}`).toBeLessThan(300);
  }

  /** a discount by the cashier: waits for a manager (01d discount request) */
  async discountWaiting(key: string, kind: 'amount' | 'percent', value: number, reason_code = 'regular_customer'): Promise<void> {
    await this.cashier.ok('ApplyDiscount', { bill_ref: this.bills[key]!.ref, kind, value, reason_code });
  }

  /** a person's own shift opened on a device (as_drawer: the device's drawer) and the session closed */
  async openShift(staff_id: string, device: { token: string; deviceId: string }, float_minor: number, as_drawer: boolean): Promise<void> {
    const s = await session(this.request, this.demo, staff_id, device);
    await s.ok('OpenShift', { float_minor, as_drawer });
    await s.close();
    this.drawer.set(staff_id, float_minor);
  }

  /** Imran closes the business day (its Z report) and opens the next one */
  async closeDay(): Promise<void> {
    const imran = await session(this.request, this.demo, 'S_IMRAN', this.device('Imran tablet 2'));
    try {
      const closed = await imran.ok('CloseBusinessDay', {});
      expect(closed['changed'], `CloseBusinessDay: ${JSON.stringify(closed)}`).toBe(true);
      await imran.ok('OpenBusinessDay', {});
    } finally {
      await imran.close();
    }
  }

  /** the Owner's and Sana's shifts counted (CountShift) with exactly the cash they hold: no difference */
  async closeShifts(): Promise<void> {
    const count = async (who: Session) => {
      const shift = await who.query<{ shift_id: string; state: string }>('shift');
      if (shift.state === 'open') await who.ok('CountShift', { shift_id: shift.shift_id, counted_minor: this.drawer.get(who.staff_id) ?? 0 });
    };
    await count(this.owner);
    await this.asSana(count);
  }

  /** a receipt printer on the default bill route (the owner's Printers page; the receipt prints there) */
  receiptPrinter(): void {
    const db = this.hub.deps.db;
    db.prepare(`INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR_COUNTER', 'Counter printer', 'lan', '192.168.1.50:9100', 80, NULL, 1)`).run();
    db.prepare(`INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('default', '', 'PR_COUNTER')`).run();
  }

  kioskDevice() {
    const k = this.demo.info['kiosk'] as { token: string; device_id: string };
    return { token: k.token, deviceId: k.device_id };
  }
}

export interface BillRead {
  bill_id: string | null;
  state: string;
  totals_by_mode?: Array<{ mode_id: string; total_minor: number }>;
  splits: Array<{
    split_no: number;
    state: string;
    balance_minor: number;
    totals: { cash: { total_minor: number }; digital: { total_minor: number } };
    payments: Array<{ direction: string; amount_minor: number }>;
  }>;
}

// ------------------------------------------------------------------------------------------------ the lunch

const { karahiFull, seekh6, naan, paye, softDrink, raita, lassi, salad } = DESK;
/** the frames' T7 (gen/core.py T7_LINES): Rs 5,710 → cash 16 % Rs 6,624 · card / QR 5 % Rs 5,996 */
export const T7_LINES: Lines = [
  [karahiFull, 1],
  [seekh6, 1],
  [naan, 6],
  [raita, 2],
  [paye, 1],
  [softDrink, 4],
];

export interface LunchOptions {
  /** Sana's own shift (12:51, as drawer of Counter 1 with Rs 5,000); false = DeskNoShift; 'other_drawer' = Zain holds
   *  Counter 1's drawer and Sana's shift is open without it (DeskDrawerOther) */
  shift?: boolean | 'other_drawer';
  /** the void (T2) and the discount (Family 2) waiting for a manager (default true) */
  requests?: boolean;
  /** a takeaway with the phone 0300 123 8812 sent at 2:04, and one paid at 1:30 (DeskSearchPhone) */
  phone?: boolean;
  /** the rows besides T7 (DeskHome's eight); false = T7 alone */
  rows?: boolean;
  /** T7 seated (default true) */
  t7?: boolean;
  /** the rush: 17 more rows asked (DeskRush) */
  rush?: boolean;
  /** Paid today (PaidToday): six bills paid by Sana between 1:51 and 2:02 PM, and T7 paid in cash by Sana at 2:04;
   *  'reopened' = then reopened (Sana asks, Imran approves) and its Paye voided; 'returned' = its Paye returned
   *  (Sana asks, Imran approves), the money not given back yet */
  paid?: boolean | 'reopened' | 'returned';
}

/**
 * The frames' lunch (gen/core.py B / ORDER, DeskHome) at 2:04 PM: T4 + T5 asked 14 min, part paid Rs 1,462 (split 1 of 2 closed) · token
 * (Usman) at counter 11 min · T7 asked 9 min with the check bill printed · LEA 4471 at counter 8 min · T9 asked 7 min ·
 * T11 asked 6 min · T2 asked 3 min with a void waiting · a token just now · Family 2 asked with a discount waiting for a
 * manager. Items at the frames' prices where the menu allows (T7, T4 + T5, T11, LEA 4471 exact; the rest the closest).
 */
export async function lunch(s: Scene, o: LunchOptions = {}): Promise<void> {
  const rows = o.rows !== false;
  s.at(12, 51);
  if (o.shift === 'other_drawer') {
    await s.openShift('S_ZAIN', s.kioskDevice(), 500_000, true);
    await s.openShift('S_SANA', s.device('Sana tablet'), 0, false);
  } else if (o.shift !== false) await s.openShift('S_SANA', s.kioskDevice(), 500_000, true);
  s.at(13, 0);
  if (rows) await s.dineIn('T4+T5', ['T4', 'T5'], [[paye, 1], [seekh6, 1], [naan, 7], [raita, 2], [softDrink, 1]]);
  s.at(13, 5);
  if (o.t7 !== false) await s.dineIn('T7', ['T7'], T7_LINES);
  if (rows) {
    s.at(13, 10);
    await s.dineIn('T9', ['T9'], [[karahiFull, 1], [softDrink, 2]]);
    s.at(13, 15);
    await s.dineIn('T11', ['T11'], [[seekh6, 2], [raita, 2], [naan, 1]]);
    s.at(13, 20);
    await s.dineIn('T2', ['T2'], [[karahiFull, 1], [seekh6, 1], [naan, 6], [raita, 2]]);
    s.at(13, 25);
    await s.dineIn('F2', ['Family 2'], [[karahiFull, 2], [paye, 1]]);
    if (o.phone === true) {
      s.at(13, 30);
      await s.key('PH0', [[seekh6, 1], [lassi, 1]], { name: 'Kamran', phone: '0300 1238812' });
      await s.pay('PH0', 'cash', 'all');
    }
    s.at(13, 40);
    await s.key('50', [[seekh6, 1], [raita, 1], [naan, 1]], { name: 'Usman' });
    s.at(13, 45);
    await s.key('LEA', [[seekh6, 1], [lassi, 1], [salad, 1]], { plate: 'LEA 4471' });
    if (o.paid !== undefined && o.paid !== false) await paidBills(s);
    s.at(13, 50);
    await s.askBill('T4+T5');
    // part paid (frame: "Already paid Rs 1,462", due Rs 2,192): the first of two item splits paid in cash and closed
    await s.splitItems('T4+T5', [
      [[seekh6, 1], [naan, 6]],
      [[paye, 1], [naan, 1], [raita, 2], [softDrink, 1]],
    ]);
    await s.pay('T4+T5', 'cash', 'all', { split_no: 1 });
    s.at(13, 53);
    await s.ready('50');
  }
  s.at(13, 55);
  if (o.t7 !== false) {
    await s.askBill('T7');
    await s.checkBill('T7');
  }
  if (rows) {
    s.at(13, 56);
    await s.ready('LEA');
    s.at(13, 57);
    await s.askBill('T9');
    s.at(13, 58);
    await s.askBill('T11');
    s.at(14, 0);
    await s.askBill('F2');
    if (o.requests !== false) await s.discountWaiting('F2', 'amount', 50_000);
    s.at(14, 1);
    await s.askBill('T2');
    if (o.requests !== false) await s.voidWaiting('T2', seekh6);
    s.at(14, 3);
    await s.key('61', [[lassi, 2], [softDrink, 1]], { name: 'Ali' });
    await s.ready('61');
  }
  if (o.rush === true) await rushRows(s);
  if (o.paid !== undefined && o.paid !== false) await paidToday(s, o.paid);
  if (o.phone === true) {
    s.at(14, 4);
    await s.key('PH', [[seekh6, 1], [softDrink, 2]], { name: 'Kamran', phone: '0300 1238812' });
  }
  s.at(14, 4);
}

/** the frames' Paid today (gen/frames_flows.py PAID): six bills seated and paid by Sana in her shift, 1:46 – 1:49 PM */
async function paidBills(s: Scene): Promise<void> {
  const { karahiFull: k, seekh6: sk, naan: n, raita: r, softDrink: sd, lassi: l } = DESK;
  await s.dineIn('T1', ['T1'], [[k, 1], [sk, 2], [n, 4]]);
  await s.dineIn('T10', ['T10'], [[k, 1], [r, 2], [sd, 3], [n, 2]]);
  await s.dineIn('T3', ['T3'], [[sk, 2], [n, 4], [sd, 2]]);
  await s.key('47', [[l, 2], [sd, 1]], { name: 'Ali' });
  await s.key('LEB', [[sk, 1], [sd, 1]], { plate: 'LEB 118' });
  await s.key('48', [[sk, 1], [r, 1]], { name: 'Kamran' });
  await s.asSana(async (sana) => {
    s.at(13, 46);
    await s.pay('T1', 'card', 'all', { who: sana, reference: 'K71Q20' });
    await s.pay('T3', 'cash', 'all', { who: sana });
    s.at(13, 47);
    await s.pay('47', 'cash', 'all', { who: sana });
    await s.pay('LEB', 'cash', 'all', { who: sana });
    s.at(13, 48);
    await s.pay('T10', 'card', 'all', { who: sana, reference: 'P20X44' });
    s.at(13, 49);
    await s.pay('48', 'card', 'all', { who: sana, reference: 'Z93M10' });
  });
}

/** T7 paid in cash by Sana at 2:04 (Paid today's top row); then reopened or an item returned */
async function paidToday(s: Scene, how: true | 'reopened' | 'returned'): Promise<void> {
  s.at(14, 4);
  await s.asSana((sana) => s.pay('T7', 'cash', 'all', { who: sana }));
  if (how === 'reopened') {
    const bill = await s.bill<{ bill_id: string }>('T7');
    await s.asSana((sana) => sana.ok('ReopenBill', { bill_id: bill.bill_id, reason_code: 'customer_returned_item', note: 'Paye returned — too cold' }));
    await s.approveAll(/reopen/);
    await s.voidLine('T7', DESK.paye);
  }
  if (how === 'returned') {
    const bill = await s.bill<{ splits: Array<{ invoice: { invoice_id: string } | null }>; lines: Array<{ order_item_id: string; name: string }> }>('T7');
    const paye = bill.lines.find((x) => x.name === 'Paye')!;
    await s.asSana((sana) => sana.ok('ReturnFromInvoice', { invoice_id: bill.splits[0]!.invoice!.invoice_id, lines: [{ order_item_id: paye.order_item_id, units: 1 }], reason_code: 'cold' }));
    await s.approveAll(/return/);
  }
}

/** DeskRush: 17 more rows asked between 1:30 and 2:03 (tables T1, T3, T6, T8, T10, T12 – T15 and eight tokens) */
async function rushRows(s: Scene): Promise<void> {
  const tables = ['T1', 'T3', 'T6', 'T8', 'T10', 'T12', 'T13', 'T14', 'T15'];
  for (const [i, t] of tables.entries()) {
    await s.dineIn(t, [t], [[karahiFull, 1], [naan, 2 + i]]);
    await s.askBill(t);
  }
  for (let i = 0; i < 8; i += 1) {
    await s.key(`R${i}`, [[seekh6, 1], [softDrink, 1 + i]]);
    await s.ready(`R${i}`);
  }
}

// ------------------------------------------------------------------------------------------------ shots

export const settle = (page: Page, ms = 350) => page.waitForTimeout(ms);

/** the share of pixels whose largest channel difference is over 24 (0 – 100), drawn in a blank page's canvas; `crop`
 *  compares a band (build y `ay` ↔ frame y `by`, `h` tall) */
export async function diffPct(browser: Browser, a: string, b: string, crop: { ay: number; by: number; h: number } | null = null): Promise<number> {
  const page = await browser.newPage();
  try {
    const da = `data:image/png;base64,${readFileSync(a).toString('base64')}`;
    const db = `data:image/png;base64,${readFileSync(b).toString('base64')}`;
    return await page.evaluate(
      async ([x, y, c]) => {
        const cut = c === '' ? null : (JSON.parse(c!) as { ay: number; by: number; h: number });
        const load = (src: string) =>
          new Promise<HTMLImageElement>((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = rej;
            i.src = src;
          });
        const [ia, ib] = await Promise.all([load(x!), load(y!)]);
        const w = Math.min(ia.width, ib.width);
        const h = cut === null ? Math.min(ia.height, ib.height) : cut.h;
        const px = (img: HTMLImageElement, y0: number) => {
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          const g = cv.getContext('2d')!;
          g.drawImage(img, 0, -y0);
          return g.getImageData(0, 0, w, h).data;
        };
        const pa = px(ia, cut?.ay ?? 0);
        const pb = px(ib, cut?.by ?? 0);
        let bad = 0;
        for (let i = 0; i < pa.length; i += 4) {
          const d = Math.max(Math.abs(pa[i]! - pb[i]!), Math.abs(pa[i + 1]! - pb[i + 1]!), Math.abs(pa[i + 2]! - pb[i + 2]!));
          if (d > 24) bad += 1;
        }
        return Math.round((bad / (w * h)) * 10_000) / 100;
      },
      [da, db, crop === null ? '' : JSON.stringify(crop)] as const,
    );
  } finally {
    await page.close();
  }
}

/** `<Frame>.png` saved and diffed against design/screens (whole; with `bar`, also the body under the 80 px bar) */
export async function shoot(browser: Browser, page: Page, name: string, o: { ref?: string; bar?: boolean } = {}): Promise<string> {
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await settle(page);
  mkdirSync(SHOTS, { recursive: true });
  const out = join(SHOTS, `${name}.png`);
  await page.screenshot({ path: out });
  const ref = join(HANDOFF, 'design/screens', `${o.ref ?? name}.png`);
  const whole = await diffPct(browser, out, ref);
  if (o.bar !== true) return String(whole);
  // the shell bar is 02b-TK as built: 80 px here, 76 in the frames
  return `${whole} / body ${await diffPct(browser, out, ref, { ay: 80, by: 76, h: 1000 })}`;
}

/** the frames' QR (design/CustomerDisplayQR.dc.html) drawn to a PNG: the owner's uploaded Easypaisa image (DB-1) */
export async function frameQrPng(browser: Browser): Promise<Buffer> {
  const html = readFileSync(join(HANDOFF, 'design/CustomerDisplayQR.dc.html'), 'utf8');
  const svg = /<div class="tk-qr-img"[^>]*>(<svg[\s\S]*?<\/svg>)/.exec(html)?.[1] ?? '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"/>';
  const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
  try {
    await page.setContent(`<body style="margin:0;background:#fff"><div id="q" style="width:480px;height:480px;padding:24px;background:#fff">${svg.replace('<svg', '<svg width="480" height="480"')}</div></body>`);
    return await page.locator('#q').screenshot();
  } finally {
    await page.close();
  }
}
