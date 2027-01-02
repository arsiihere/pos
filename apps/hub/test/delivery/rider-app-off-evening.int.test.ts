// 12r v0.12 R-OFF part (2) (owner 12-Q71, 12-Q72; SW-1, SW-5): one evening of commands on `main`'s hub and on this one with
// the rider app switched off gives the same answers, events, X, Z and papers. The evening uses only what `main` has; what
// `main`'s hub answered is kept in `rider-app-off-evening.main.json`. Every allowed difference stands in ALLOWED below with
// its reason: a new one makes this test red.
//
// To take the picture of `main` again (after `main` moved): copy THIS file into a checkout of `main` and run it there with
// ROFF_WRITE=<this folder>/rider-app-off-evening.main.json
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rateBpRates, type BranchConfig, type DirectoryInput, type SnapshotBilling, type SnapshotDelivery } from '@pos/events';
import { expect, it } from 'vitest';
import { keyCashDue } from '../../src/billing/delivery-reads';
import { hubBilling } from '../../src/billing/defaults';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn } from '../billing/fixtures';
import { customersDirectory, grant, startCustomers, ulid, type Reply, type Who } from '../customers/fixtures';
import { PIN } from '../helpers/fixtures';
import { pairDevice, seedDirectory } from '../helpers/test-hub';
import { fixtureMenu, FX, openDay } from '../orders/fixtures';

const DELIVERY: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 10_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
  charge_rules: [{ rule_id: 'R1', area_id: 'A2', min_amount_minor: null, max_amount_minor: null, charge_minor: 25_000 }],
  charge_item: { item_id: 'IT_DELIVERY', name: 'Delivery charge', tax_class_id: 'TC_NONE', category_id: 'delivery_charge' },
};
/** cash at 16 %, JazzCash at 5 % (written here and not taken from a helper: `main` has none) */
function billing(): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const rates = [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')];
  return {
    ...pk.settings,
    payment_modes: [
      { ...cash, tax_rate_bp: 1_600 },
      { mode_id: 'jazzcash', name: 'JazzCash', kind: 'static_qr', wallet: 'jazzcash', payment_class: 'digital', reference_required: true, is_active: true, sort_order: 1, authority_codes: [], tax_rate_bp: 500 },
    ],
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      { tax_class_id: 'tc-food', taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates }] },
      { tax_class_id: 'TC_NONE', taxes: [{ seq: 1, tax_code: 'TAX', label: 'No tax', compound: false, rates: rateBpRates(0) }] },
    ],
  } as unknown as SnapshotBilling;
}
const RIDERS = ['S_D_RIDER', 'S_D_RIDER2'] as const;

async function directory(): Promise<DirectoryInput> {
  const base = await customersDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: pin, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 36_000_000, permissions });
  const desk = ['dispatch-delivery', 'take-order', 'manage-own-shift', 'take-payment', 'deliver-orders', 'void-item', 'settle-rider-cash', 'refund', 'return-items', 'reopen-bill'] as const;
  return {
    ...base,
    directory_version: base.directory_version + 1,
    roles: [...base.roles.map((r) => ({ ...r, session_idle_ttl_ms: 36_000_000 })), role('R_D_DISP', desk.map((p) => grant(p))), role('R_D_RIDER', [grant('deliver-orders')])],
    staff: [...base.staff, person('S_D_DISP', 'R_D_DISP'), person(RIDERS[0], 'R_D_RIDER'), person(RIDERS[1], 'R_D_RIDER')],
  };
}

type Step = { step: string; status: number; result?: unknown; error?: unknown };
type Evening = { events: unknown[]; papers: Array<{ blocks: unknown[] }>; z: unknown[]; steps: Step[]; log: Record<string, unknown> };

/** ids that are drawn at random become #1, #2 … by their first place; everything else is compared as it is */
function named<T>(value: T): T {
  const seen = new Map<string, string>();
  const text = JSON.stringify(value).replace(/\b[0-9A-HJKMNP-TV-Z]{26}\b|\b[0-9a-f]{64}\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, (id) => {
    if (!seen.has(id)) seen.set(id, `#${seen.size + 1}`);
    return seen.get(id)!;
  });
  return JSON.parse(text) as T;
}

async function evening(): Promise<Evening> {
  const h = await startCustomers();
  try {
    await seedDirectory(h.hub, await directory());
    h.hub.deps.deliveryBillingReady = () => true;
    const menu = fixtureMenu();
    openDay(h.hub, { menu: { ...menu, items: menu.items.map((x) => ({ ...x, tax_class_id: 'tc-food' })), billing: billing(), delivery: DELIVERY } as BranchConfig });
    const db = h.hub.deps.db;
    const counter = signInOn(h.hub, 'S_D_DISP', pairDevice(h.hub, { type: 'cashier_kiosk', name: 'Counter 1', profile: { access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] } })) as unknown as Who;
    const hubEvent = (event_type: string, payload: Record<string, unknown>) =>
      h.hub.deps.writer.run((tx) => tx.append([{ stream_type: 'hub', stream_id: 'branch-1', event_type, schema_version: 1, payload, occurred_at: h.hub.clock.branchNow(), actor_id: null, device_id: 'hub-admin' } as never]));
    hubEvent('PrinterSaved', { printer_id: 'PR_OFF', name: 'Counter printer', connection: 'lan', address: '127.0.0.1:9', paper_width_mm: 80, archived: false });
    hubEvent('BillRouteSet', { scope: 'default', ref_id: '', printer_id: 'PR_OFF' });

    const boss = () => h.who('S_MGR');
    const steps: Step[] = [];
    const note = (step: string, r: { status: number; result?: unknown; error?: unknown }) => {
      steps.push({ step, status: r.status, ...(r.result === undefined ? {} : { result: r.result }), ...(r.error === undefined ? {} : { error: r.error }) });
    };
    const call = async (who: Who, type: string, payload: Record<string, unknown>): Promise<Reply> => {
      h.hub.clock.advance(1_000);
      const r = await h.call(who, type, payload);
      note(type, r);
      return r;
    };
    const read = async (who: Who, resource: string, params: Record<string, string | number> = {}) => {
      const r = await h.query(who, resource, params);
      note(`GET ${resource}`, { status: r.status, result: r.body.data, error: r.body.error });
      return r.body.data;
    };
    const due = (id: string) => keyCashDue(db, [`delivery:${id}`]).get(`delivery:${id}`)?.cash_due_minor ?? 0;
    let n = 0;
    const place = async (o: { pay_plan?: 'cod' | 'prepaid'; area?: string; items?: number } = {}) => {
      n += 1;
      const order_id = ulid();
      const lines = Array.from({ length: o.items ?? 1 }, (_, i) => ({ order_item_id: `L${n}_${i}`, item_id: FX.naan, quantity: 1 + ((n + i) % 3) }));
      await call(counter, 'SubmitOrder', { order_id, order_type: 'delivery', delivery: { phone: `0300123${String(1000 + n)}`, customer_name: `Guest ${n}`, pay_plan: o.pay_plan ?? 'cod', area_id: o.area ?? (n % 3 === 0 ? 'A2' : 'A1'), address_text: `House ${n}` }, lines });
      return { order_id, lines: lines.map((l) => l.order_item_id) };
    };
    /** the hub cuts "2 × Naan" into parts: every one of them, and the delivery charge */
    const partsOf = (order_id: string) => {
      const rows = db.prepare('SELECT order_item_id, item_id FROM order_lines WHERE order_id = ? ORDER BY rowid').all(order_id) as Array<{ order_item_id: string; item_id: string }>;
      return { food: rows.filter((x) => x.item_id !== 'IT_DELIVERY').map((x) => x.order_item_id), charge: rows.find((x) => x.item_id === 'IT_DELIVERY')!.order_item_id };
    };
    const ready = (order_id: string) => {
      const byPoint = new Map<string, string[]>();
      for (const l of Object.values(h.hub.deps.state.get().lines)) if (l.order_id === order_id && l.point_id !== null) byPoint.set(l.point_id, [...(byPoint.get(l.point_id) ?? []), l.order_item_id]);
      h.hub.clock.advance(60_000);
      const now = h.hub.clock.branchNow();
      h.hub.deps.writer.run((tx) =>
        tx.append(
          [...byPoint].map(([point_id, ids]) => ({ stream_type: 'order', stream_id: order_id, event_type: 'ReadyToServe', schema_version: 2, payload: { order_id, point_id, order_item_ids: ids, added_ids: ids, forced_ids: [], table_id: null, alert_id: null }, occurred_at: now, actor_id: 'S_D_DISP', device_id: 'D_FIXTURE' }) as never),
        ),
      );
    };
    const send = async (rider: string, order_ids: string[], float_minor = 0) => {
      const trip_id = ulid();
      await call(counter, 'DispatchTrip', { trip_id, rider_staff_id: rider, order_ids, ...(float_minor === 0 ? {} : { float_minor }) });
      return trip_id;
    };
    const settle = (rider: string, p: Record<string, unknown>) => call(counter, 'SettleRider', { settlement_id: ulid(), attempt_id: ulid(), rider_staff_id: rider, trip_ids: [], order_ids: [], mode_id: 'cash', ...p });
    const manager = (method: 'approve' | 'reject', alert_id: string, decision_values?: Record<string, unknown>) =>
      call(boss(), 'AnswerRequest', { alert_id, decision: method, method: 'pin', pin: PIN.b, ...(decision_values === undefined ? {} : { decision_values }) });
    const pending = (r: Reply): string | undefined => (r.result as { pending?: { alert_id: string } } | undefined)?.pending?.alert_id;

    await call(counter, 'OpenShift', { float_minor: 500_000, as_drawer: true });
    for (const r of RIDERS) await call(counter, 'SetRiderAttendance', { attendance_id: ulid(), rider_staff_id: r, present: true });

    // ten rounds of three orders: exact, short, extra, by wallet, paid before, came back and sent again
    for (let round = 0; round < 10; round += 1) {
      const rider = RIDERS[round % 2]!;
      const bags = [await place(), await place({ items: 2 }), await place(round % 3 === 2 ? { pay_plan: 'prepaid' } : {})];
      if (round % 3 === 2) {
        const paid = bags[2]!.order_id;
        const total = due(paid);
        await call(counter, 'AddPayment', { bill_ref: { order_id: paid }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: total, expected_due_minor: total });
        await call(counter, 'CloseSplit', { bill_ref: { order_id: paid }, split_no: 1, expected_total_minor: total });
      }
      for (const b of bags) ready(b.order_id);
      const float = round % 2 === 0 ? 50_000 : 0;
      const trip_id = await send(rider, bags.map((b) => b.order_id), float);
      if (round === 1) await read(boss(), 'delivery-board');
      const back = round % 4 === 1 ? bags[1]! : null;
      for (const b of bags) {
        h.hub.clock.advance(300_000);
        if (b === back) await call(counter, 'MarkDeliveryCameBack', { order_id: b.order_id, trip_id, came_back_id: ulid(), reason: round === 1 ? 'customer_not_found' : 'refused' });
        else await call(counter, 'MarkDeliveryDelivered', { order_id: b.order_id, trip_id });
      }
      if (round === 0) await call(counter, 'VoidItems', { order_id: bags[0]!.order_id, reason_code: 'customer_changed_mind', lines: [{ order_item_id: bags[0]!.lines[0]!, disposition: 'wastage' }] }); // frozen
      await read(counter, 'rider-cash');
      const done = bags.filter((b) => b !== back && !(round % 3 === 2 && b === bags[2]));
      const byWallet = round % 5 === 3 ? done[0]! : null;
      const should = done.filter((b) => b !== byWallet).reduce((a, b) => a + due(b.order_id), 0) + float;
      const order_ids = done.map((b) => b.order_id);
      const base = { order_ids, trip_ids: float === 0 ? [] : [trip_id], ...(byWallet === null ? {} : { door_paid: [{ order_id: byWallet.order_id, mode_id: 'jazzcash', reference: `TID88000${round}` }] }) };
      if (round === 4 || round === 6) {
        const short = { ...base, given_minor: should - 1_000, short_reason_code: 'change_given' };
        const alert_id = pending(await settle(rider, short));
        if (alert_id !== undefined) {
          await manager('approve', alert_id, { book_as_owed: round === 6 });
          await settle(rider, { ...short, short_approval_alert_id: alert_id });
        }
      } else await settle(rider, { ...base, given_minor: should + (round === 8 ? 2_000 : 0) });
      if (back !== null && round === 1) {
        // sent once more, and paid
        const again = await send(RIDERS[0], [back.order_id]);
        await call(counter, 'MarkDeliveryDelivered', { order_id: back.order_id, trip_id: again });
        await settle(RIDERS[0], { order_ids: [back.order_id], given_minor: due(back.order_id) });
      } else if (back !== null) {
        // cancelled: every dish and the charge by name (the dishes alone: R-12 on the SW-5 list, with its own test)
        const all = partsOf(back.order_id);
        await call(h.listed('S_D_DISP'), 'VoidItems', { order_id: back.order_id, reason_code: 'customer_changed_mind', lines: [...all.food.map((order_item_id) => ({ order_item_id, disposition: 'wastage' })), { order_item_id: all.charge, disposition: 'none' }] });
      }
      if (round === 5) {
        const invoice_id = db.prepare('SELECT i.invoice_id FROM invoices i JOIN bills b ON b.bill_id = i.bill_id JOIN delivery_bills d ON d.bill_id = b.bill_id WHERE d.bill_key = ?').pluck().get(`delivery:${bags[2]!.order_id}`) as string | undefined;
        const asked = await call(counter, 'ReturnFromInvoice', { invoice_id: invoice_id ?? 'NONE', lines: 'all', reason_code: 'wrong_item' });
        const alert_id = pending(asked);
        if (alert_id !== undefined) await manager('approve', alert_id);
        const return_id = db.prepare('SELECT return_id FROM bill_returns ORDER BY returned_at DESC LIMIT 1').pluck().get() as string | undefined;
        if (return_id !== undefined) await call(counter, 'RecordReturnRefund', { return_id, mode_id: 'cash' });
      }
    }
    // one is cancelled before the kitchen starts
    const gone = await place();
    const all = partsOf(gone.order_id);
    await call(h.listed('S_D_DISP'), 'RemoveItems', { order_id: gone.order_id, reason: { reason_code: 'customer_changed_mind' }, lines: [...all.food, all.charge].map((order_item_id) => ({ order_item_id })) });
    const owed = db.prepare('SELECT receivable_id FROM rider_receivables WHERE repaid_minor < amount_minor LIMIT 1').pluck().get() as string | undefined;
    if (owed !== undefined) await call(counter, 'RepayRiderShort', { repayment_id: ulid(), receivable_id: owed, amount_minor: 400, mode_id: 'cash' });
    const m = boss();
    const from = h.hub.deps.state.get().business_day!.opened_at;
    const waiting = (await read(m, 'to-verify', { state: 'all' })) as { payments: Array<{ payment_id: string }> } | undefined;
    const list = waiting?.payments ?? [];
    if (list[0] !== undefined) await call(m, 'VerifyPayment', { payment_id: list[0].payment_id, outcome: 'verified' });
    if (list[1] !== undefined) await call(m, 'VerifyPayment', { payment_id: list[1].payment_id, outcome: 'not_received', reason_code: 'not_in_account' });
    await read(m, 'to-verify', { state: 'all' });
    for (const q of ['x-report', 'delivery-board', 'bills-today', 'open-bills', 'card-settlement']) await read(m, q);
    await call(m, 'PrintReport', { doc: 'x_report' });
    const shift_id = db.prepare("SELECT shift_id FROM shifts WHERE staff_id = 'S_D_DISP' AND state = 'open'").pluck().get() as string;
    const expected = db.prepare('SELECT expected_cash_minor FROM shifts WHERE shift_id = ?').pluck().get(shift_id) as number;
    await call(counter, 'CountShift', { shift_id, counted_minor: expected });
    await read(counter, 'shift', { shift_id });
    h.hub.clock.advance(6 * 3_600_000);
    await call(boss(), 'CloseBusinessDay', {});
    await call(boss(), 'PrintReport', { doc: 'z_report', ref_id: (db.prepare('SELECT business_date FROM z_reports LIMIT 1').pluck().get() as string | undefined) ?? 'NONE' });
    await read(boss(), 'z-reports');
    // the whole activity log, each row under its event's number
    const log: Record<string, unknown> = {};
    for (let cursor: string | null | undefined = undefined; cursor !== null; ) {
      const r = await h.query(boss(), 'audit-log', { from, to: h.hub.clock.branchNow() + 1, limit: 100, ...(cursor === undefined ? {} : { cursor }) });
      expect(r.status).toBe(200);
      for (const e of (r.body.data as { entries: Array<{ seq: number; action: string }> }).entries) log[`${e.seq} ${e.action}`] = e;
      cursor = r.body.meta?.next_cursor ?? null;
    }

    return named({
      events: (db.prepare('SELECT event_id, event_type, schema_version, stream_type, stream_id, actor_id, payload FROM events ORDER BY seq').all() as Array<{ payload: string }>).map((e) => ({ ...e, payload: JSON.parse(e.payload) as unknown })),
      papers: (db.prepare("SELECT order_id, printer_id, payload FROM print_jobs WHERE kind = 'document' ORDER BY rowid").all() as Array<{ order_id: string | null; printer_id: string; payload: string }>).map((j) => {
        const { doc, ...rest } = JSON.parse(j.payload) as { doc: { blocks: unknown[] } };
        return { order_id: j.order_id, printer_id: j.printer_id, ...rest, ...doc };
      }),
      z: (db.prepare('SELECT report_json FROM z_reports ORDER BY z_no').pluck().all() as string[]).map((x) => JSON.parse(x) as unknown),
      steps,
      log,
    });
  } finally {
    swapBranchConfig(null);
    await h.hub.close();
  }
}

const MAIN = join(import.meta.dirname, 'rider-app-off-evening.main.json');

/** every place where the two differ, as `path: main → here` */
function differences(a: unknown, b: unknown, path: string, out: string[]): void {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
    return;
  }
  out.push(`${path}: ${JSON.stringify(a)?.slice(0, 160)} → ${JSON.stringify(b)?.slice(0, 160)}`);
}

/** a paper is compared line by line: a line more or less, never a shift of all the rest */
function paperDifferences(a: Evening['papers'], b: Evening['papers'], out: string[]): void {
  if (a.length !== b.length) out.push(`papers: ${a.length} → ${b.length}`);
  a.forEach((x, n) => {
    const { blocks: here = [], ...rest } = b[n] ?? { blocks: [] };
    const { blocks, ...restMain } = x;
    differences(restMain, rest, `papers.${n}`, out);
    const title = (blocks as Array<{ text?: string }>).find((l) => l.text !== undefined)?.text ?? '';
    let at = 0;
    for (const line of blocks.map((l) => JSON.stringify(l))) {
      const found = here.findIndex((l, i) => i >= at && JSON.stringify(l) === line);
      if (found < 0) out.push(`papers.${n} "${title}" lost: ${line}`);
      else {
        for (const more of here.slice(at, found)) out.push(`papers.${n} "${title}" more: ${JSON.stringify(more)}`);
        at = found + 1;
      }
    }
    for (const more of here.slice(at)) out.push(`papers.${n} "${title}" more: ${JSON.stringify(more)}`);
  });
}

/** what may differ, and why: a line of the SW-5 list (docs/plans/12r-off-list.md), or a field that is only added */
const ALLOWED: ReadonlyArray<readonly [RegExp, string]> = [
  [/^events\.\d+\.schema_version: 2 → 3$/, 'PaymentVerified v3: an optional `charge`, `found`; absent here'],
  [/^papers\.\d+ "TODAY SO FAR \(DAY NOT CLOSED\)" more: /, 'SW-5, R-34: the paper of Today so far has the lines its screen has'],
  [/^steps\.\d+\.result\.riders\.\d+\.(phone_has_trip: undefined → false|owed: undefined → \[\]|give_back: undefined → \[\])$/, 'rider-cash: only added'],
  [/^steps\.\d+\.result\.riders\.\d+\.deliveries\.\d+\.(trip_id: undefined → "#\d+"|rider_said: undefined → null|extra_minor: undefined → 0|door_payments: undefined → \[\])$/, 'rider-cash: only added'],
  [/^steps\.\d+\.result\.riders\.\d+\.came_back\.\d+\.(trip_id|bag|cash_due_minor): undefined → /, 'rider-cash: only added'],
  [/^steps\.\d+\.result\.riders\.\d+\.receivables\.\d+\.kind: undefined → "short"$/, 'rider-cash: only added'],
  [/^steps\.\d+\.result\.deliveries\.\d+\.delivered_at: undefined → /, 'delivery-board: only added'],
  [/^log\.\d+ rider_settled: undefined → /, 'SW-5: a settle has its row in the activity log (04 v1.0.15 AU-1)'],
  [/^log\.\d+ \w+\.(carried_by|stands|owed_back_minor): undefined → null$/, 'audit-log: only added'],
  [/^log\.\d+ delivery_came_back\.detail_json: .*\\"has_note\\":false,\\"envelope_actor_id.* → .*\\"has_note\\":false,\\"happened_at\\":\d+/, 'audit-log: only added (`happened_at`, U-3); the screen shows it only with the switch on'],
  [/^log\.\d+ payment_not_received\.stands: undefined → true$/, 'audit-log: only added'],
  [/^events\.\d+\.schema_version: 12 → 13$/, '03b v1.0.55 KR4-5: AlertRaised v13 (a late dish\'s own facts, only added); no other event type is at 12'],
  [/^steps\.\d+\.result\.food_total_minor: undefined → \d+$/, '20 P-12 (02b v1.0.78 TP-2): only added to what SubmitOrder answers'],
];

it('[12r R-OFF (2); 12-Q71, 12-Q72] an evening of 31 deliveries, shift and day close: the answers, events, X, Z and papers of main', { timeout: 120_000 }, async () => {
  const here = await evening();
  // the story itself: all goes through but the one void that has to be refused
  expect(here.steps.filter((x) => x.status !== 200).map((x) => [x.step, (x.error as { code: string }).code])).toEqual([['VoidItems', 'DELIVERY_BILL_FROZEN']]);
  const write = process.env['ROFF_WRITE'];
  if (write !== undefined) {
    const rows = (v: readonly unknown[]) => `[\n${v.map((x) => JSON.stringify(x)).join(',\n')}\n]`;
    return writeFileSync(write, `{"events": ${rows(here.events)},\n"papers": ${rows(here.papers)},\n"z": ${rows(here.z)},\n"steps": ${rows(here.steps)},\n"log": {\n${Object.entries(here.log).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}}\n`);
  }
  expect(existsSync(MAIN)).toBe(true);
  const main = JSON.parse(readFileSync(MAIN, 'utf8')) as Evening;
  const out: string[] = [];
  for (const part of ['events', 'z', 'steps', 'log'] as const) differences(main[part], here[part], part, out);
  paperDifferences(main.papers, here.papers, out);
  expect(out.filter((x) => !ALLOWED.some(([rx]) => rx.test(x)))).toEqual([]);
  // no reason stands here for nothing
  expect(ALLOWED.filter(([rx]) => !out.some((x) => rx.test(x))).map(([rx]) => String(rx))).toEqual([]);
});
