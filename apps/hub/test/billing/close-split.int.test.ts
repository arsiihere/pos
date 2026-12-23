// 05 §6.12 `CloseSplit` (task 17; 05-plan §3 row 17): §3.3 rules 1–9 in order, the gap-free sale number, `InvoiceIssued`
// + `closed_split_units`, `DiscountFrozen` at the first close (R-41), `OrdersBilled` + `BillClosed` at the last split,
// the outbox row (task 7's fold through 28a's outboxRowFor), the `invoice_buyers` row, the receipt job; B12, B13, B15,
// B19, B20, B21, H8-3, R-46, R-55, §3.15, §3.16, §5, §6.29, §9. Real commands over HTTP through the hub's writer, the
// real `billing`, `shifts`, `orders`, `tables` folds, real `OpenShift` / `AddPayment` / `SetSplits` /
// `RemoveServiceCharge`. In-test pieces (their tasks are not built): a `DiscountApplied` event (task 13), a raised
// `remove_comp` request (task 20). Every PKR amount below is pinned.
import { BUYER_ID_FILL, type Doc } from '@pos/domain';
import { DiscountApplied, draftOf, rateBpRates, type BranchConfig, type EventDef, type EventDraft, type PosEvent, type SnapshotBilling } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { alerts } from '../../src/alerts/raise';
import { currentDirectory } from '../../src/auth/guards';
import { hubBilling } from '../../src/billing/defaults';
import { noneAdapter } from '../../src/billing/fiscal/none';
import { registerFiscalAdapter, resetFiscalAdapters } from '../../src/billing/fiscal/port';
import type { BillView } from '../../src/billing/queries/bill';
import type { CommandCtx, CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { createPrintWorker, type PrinterTransport } from '../../src/print/worker';
import type { SendResult } from '../../src/print/transport/lan';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { fakeClock } from '../print/fixtures';
import { withModeTaxRates } from '../orders/fixtures';
import { openDay, voidsMenu } from '../voids/fixtures';
import { fakeAdapter, type FakeAdapter } from './fiscal/fake-adapter';
import {
  answer,
  appendOrder,
  billingDirectory,
  dineInTwoRounds,
  drawerDevice,
  FX,
  openSeating,
  pendingWeight,
  post,
  raiseVoid,
  signIn,
  signInOn,
  STAFF,
  VX,
  type Reply,
  type Who,
} from './fixtures';

let hub: TestHub;
const commit = { fail: false };
const fake: FakeAdapter = fakeAdapter({ key: 'FAKE', ordering: 'strict_per_pos_id', credentialNames: ['token'] });

/** Every buyer ID and name a test sends: the afterEach scan holds each to `invoice_buyers` (B19, H-4). */
const SECRETS = new Set<string>();
const secret = (s: string): string => {
  SECRETS.add(s);
  return s;
};

beforeEach(() => {
  registerFiscalAdapter(noneAdapter);
  registerFiscalAdapter(fake);
});

afterEach(async () => {
  // B19, H-4, §7 Privacy: the permanent scan — every buyer ID / name a test sent, after every test
  const found = hub === undefined ? [] : [...SECRETS].flatMap((s) => leaksOf(s).map((place) => `${s} in ${place}`));
  SECRETS.clear();
  commit.fail = false;
  swapBranchConfig(null);
  resetFiscalAdapters();
  await hub?.close();
  hub = undefined as unknown as TestHub;
  expect(found).toEqual([]);
});

// ------------------------------------------------------------------------------------------------ config

/** PK-PB's buyer types (cloud 0014 seed). */
const BUYER_TYPES = [
  { type: 'CNIC', label: 'CNIC', pattern: '^[0-9]{13}$', strip: '-' },
  { type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' },
];

interface DocOptions {
  /** default 'none' (the PK built-in jurisdiction); 'FAKE' = a test jurisdiction on the fake adapter */
  adapter_key?: 'none' | 'FAKE';
  switched_at?: string | null;
  fiscalize?: { dine_in: boolean; takeaway: boolean; parking: boolean; delivery: boolean };
  /** buyer-ID threshold (null = never asked) */
  threshold?: number | null;
  buyer_on_receipt?: boolean;
  /** dine-in service charge (bp) and its tax profile */
  sc_bp?: number;
  sc_profile?: string | null;
  prefix?: string;
  /** no printer route at all */
  no_printer?: boolean;
  /** permissions denied to the Order taker (the grant-first test) */
  deny?: string[];
  /** the rule's rounding mode (default nearest) */
  rounding_mode?: 'nearest' | 'down' | 'up';
  /** ⚠️ 05 v1.0.101 FB-5: permissions added (allowed, branch) to the cashier's role */
  cashier_grants?: string[];
  /** ⚠️ 05 v1.0.103 FB-13: permissions the cashier's role holds as requires_approval (answered by the manager's role, which holds them allowed) */
  cashier_asks?: string[];
}

/**
 * The PK built-in document (rounding Rs 1 nearest, all) with three modes — cash, card (digital), voucher (digital,
 * no authority code) — 'tc-food' at 16 % cash / 5 % card. `FAKE`: jurisdiction TEST-J on the fake adapter, seller NTN,
 * default POS-1, a fiscal number label, PK-PB's buyer types.
 */
function billingDoc(o: DocOptions = {}): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const adapter = o.adapter_key ?? 'none';
  const code = (c: string) => (adapter === 'none' ? [] : [{ adapter_key: adapter, code: c }]);
  const cash = pk.settings.payment_modes[0]!;
  const digital = (mode_id: string, name: string, sort_order: number, codes: Array<{ adapter_key: string; code: string }>) => ({
    mode_id,
    name,
    kind: 'card' as const,
    payment_class: 'digital' as const,
    reference_required: false,
    is_active: true,
    sort_order,
    authority_codes: codes,
  });
  const jurisdiction_id = adapter === 'none' ? pk.jurisdiction.jurisdiction_id : 'TEST-J';
  return {
    ...pk.settings,
    jurisdiction_id,
    payment_modes: [{ ...cash, authority_codes: code('1') }, digital('card', 'Card', 1, code('2')), digital('voucher', 'Voucher', 2, [])],
    service_charge_bp: o.sc_bp ?? 0,
    service_charge_on: true, // ⚠️ 05 v1.0.50 S7: the branch's one setting (was DB-6's automatic dine-in charge)
    service_charge_tax_profile_id: o.sc_profile === undefined ? null : o.sc_profile,
    receipt: { ...pk.settings.receipt, invoice_prefix: o.prefix ?? '', tax_registrations: adapter === 'none' ? [] : [{ code: 'NTN', number: '1234567' }] },
    fiscal: {
      ...pk.settings.fiscal,
      pos_ids: adapter === 'none' ? [] : [{ pos_id: 'POS-1', label: 'Counter' }],
      default_pos_id: adapter === 'none' ? null : 'POS-1',
      switched_at: o.switched_at ?? null,
      fiscalize_by_order_type: o.fiscalize ?? pk.settings.fiscal.fiscalize_by_order_type,
    },
    jurisdiction: {
      ...pk.jurisdiction,
      jurisdiction_id,
      adapter_key: adapter,
      rules: pk.jurisdiction.rules.map((r) => ({
        ...r,
        rounding_step_minor: 100,
        rounding_mode: o.rounding_mode ?? ('nearest' as const),
        rounding_applies_to: 'all' as const,
        buyer_id: { threshold_minor: o.threshold ?? null, accepted_types: BUYER_TYPES },
        receipt:
          adapter === 'none'
            ? { ...r.receipt, buyer_id_on_receipt: o.buyer_on_receipt ?? false }
            : { fiscal_number_label: 'TEST fiscal no.', tax_reg_labels: [{ code: 'NTN', label: 'NTN' }], show_qr: false, qr_url_template: null, buyer_id_on_receipt: o.buyer_on_receipt ?? true },
      })),
    },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [
          {
            seq: 1,
            tax_code: 'TAX',
            label: 'Sales tax',
            compound: false,
            rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')],
          },
        ],
      },
    ],
  } as SnapshotBilling;
}

/** voidsMenu() with the karahi and naan taxed under 'tc-food'. */
function menu(billing: SnapshotBilling): BranchConfig {
  const m = voidsMenu();
  return {
    ...m,
    tax_enabled: true,
    tax_classes: [{ tax_class_id: 'tc-food', name: 'Sales tax', rate_bp: 1_600, is_archived: false, fiscal_category: 'restaurant_service' }],
    items: m.items.map((i) => (i.item_id === FX.piece || i.item_id === FX.naan ? { ...i, tax_class_id: 'tc-food' } : i)),
    billing,
  };
}

/** A new billing document on the applied config (the menu and everything else kept). */
function reconfigure(o: DocOptions): void {
  const cur = currentConfigEntry()!;
  swapBranchConfig({ ...cur, config: withModeTaxRates({ ...cur.config, billing: billingDoc(o) }) }); // DB-24: modes keep their class rates
}

const STOCK = { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 };
const PRINTER = 'PR_COUNTER';
/** the empty close with one request to close obsolete (closeMany 1 + its request_result raise) */
const EMPTY_CLOSE_STATEMENTS = 14; // the 7 of a bare empty close + alerts.closeMany and its request_result raise (01d's)

/** handler statements of the last close, without the append and its folds (00's envelope) */
const handled: { count?: number; append?: number } = {};

function countHandle(path: string): void {
  const def = commandRegistry(hub.app).byPath(path) as CommandDef | undefined;
  if (def === undefined) return; // not registered: every call answers 404 (the failing-first state)
  const counter = statementCounter(hub.deps.db);
  const original = def.handle;
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    let appendCost = 0;
    const tx = ctx.tx;
    const realAppend = tx.append.bind(tx);
    const counted = (drafts: Parameters<typeof tx.append>[0]) => {
      const before = counter.count;
      try {
        return realAppend(drafts);
      } finally {
        appendCost += counter.count - before;
      }
    };
    const wrapped = new Proxy(tx, { get: (t, k) => (k === 'append' ? counted : Reflect.get(t, k)) });
    try {
      return original.call(def, { ...ctx, tx: wrapped } as CommandCtx, payload, cmd);
    } finally {
      handled.count = counter.count - appendCost;
      handled.append = appendCost;
    }
  };
}

let cashier: { who: Who; shift_id: string };

async function start(o: DocOptions = {}): Promise<void> {
  hub = await createTestHub({ testHooks: { beforeCommit: () => { if (commit.fail) throw new Error('commit failed'); } } });
  const directory = await billingDirectory();
  const denied = o.deny;
  const cashierRoles = directory.staff.find((x) => x.staff_id === STAFF.cashier)?.role_ids ?? [];
  const managerRoles = directory.staff.find((x) => x.staff_id === STAFF.manager)?.role_ids ?? [];
  const asks = o.cashier_asks ?? [];
  const granted =
    o.cashier_grants === undefined && asks.length === 0
      ? directory
      : ({
          ...directory,
          roles: directory.roles.map((r) => {
            const mine = cashierRoles.includes(r.role_id) && !managerRoles.includes(r.role_id);
            const grants = cashierRoles.includes(r.role_id) ? (o.cashier_grants ?? []).map((permission) => ({ permission, grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope: 'branch' })) : [];
            const ask = mine ? asks.map((permission) => ({ permission, grant_type: 'requires_approval', approver_role_id: managerRoles[0] ?? null, approver_role_ids: managerRoles, scope: 'branch' })) : [];
            const held = managerRoles.includes(r.role_id) ? asks.map((permission) => ({ permission, grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope: 'branch' })) : [];
            return grants.length + ask.length + held.length === 0 ? r : { ...r, permissions: [...r.permissions.filter((x: { permission: string }) => !asks.includes(x.permission)), ...grants, ...ask, ...held] };
          }),
        } as typeof directory);
  await seedDirectory(hub, denied === undefined ? granted : ({ ...granted, staff: granted.staff.map((x) => (x.staff_id === STAFF.orderTaker ? { ...x, denied_permissions: denied } : x)) } as typeof granted));
  openDay(hub, { menu: menu(billingDoc(o)), stock: STOCK });
  delete handled.count;
  delete handled.append;
  countHandle('close-split');
  const device = drawerDevice(hub, 'Counter kiosk');
  const who = signInOn(hub, STAFF.cashier, device);
  const shift = await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true });
  expect(shift.status, JSON.stringify(shift.error)).toBe(200);
  cashier = { who, shift_id: shift.result!['shift_id'] as string };
  if (o.no_printer !== true) {
    hubEvents([
      { stream_type: 'hub', stream_id: branch(), event_type: 'PrinterSaved', payload: { printer_id: PRINTER, name: 'Counter', connection: 'lan', address: '192.168.1.20:9100', paper_width_mm: 80, archived: false } },
      { stream_type: 'hub', stream_id: branch(), event_type: 'BillRouteSet', payload: { scope: 'device', ref_id: device.deviceId, printer_id: PRINTER } },
    ]);
  }
}

const db = () => hub.deps.db;
const branch = () => hub.deps.config.provisioned!.branch_id;

/** One writer transaction of raw drafts (clock +1 s). */
function hubEvents(drafts: Array<Pick<EventDraft, 'stream_type' | 'stream_id' | 'event_type'> & { payload: unknown }>): PosEvent[] {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  return hub.deps.writer.run((tx) =>
    tx.append(drafts.map((d) => ({ ...d, schema_version: 1, payload: d.payload as PosEvent['payload'], occurred_at: now, actor_id: STAFF.manager, device_id: 'D_FIXTURE' }))),
  ).appended;
}

function appendEvent(def: EventDef<z.ZodType>, stream_id: string, payload: unknown): void {
  hub.clock.advance(1_000);
  const now = hub.clock.branchNow();
  hub.deps.writer.run((tx) => tx.append([draftOf(def, { stream_type: 'bill', stream_id, payload: def.payload.parse(payload), occurred_at: now, actor_id: STAFF.manager, device_id: 'D_FIXTURE' })]));
}

function close(who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> {
  return post(hub, who, 'close-split', 'CloseSplit', payload, commandId);
}

function pay(who: Who, bill_ref: Record<string, string>, split_no: number, mode_id: string, amount_minor: number, tendered_minor?: number): Promise<Reply> {
  return post(hub, who, 'add-payment', 'AddPayment', {
    bill_ref,
    split_no,
    mode_id,
    direction: 'in',
    amount_minor,
    ...(tendered_minor === undefined ? {} : { tendered_minor }),
  }).then((r) => {
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    return r;
  });
}

async function view(who: Who, qs: Record<string, string>): Promise<BillView> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/bill?${new URLSearchParams(qs).toString()}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { data: BillView }).data;
}

let seatNo = 0;
/** A seating (default T4) with one dine-in round of `lines`. */
function seated(lines: Array<{ order_item_id: string; item_id: string; quantity?: number }>, table_id: string = VX.tables.T4, holder?: string): { seating_id: string; order_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_C${seatNo}`;
  openSeating(hub, { table_id, seating_id, ...(holder === undefined ? {} : { holder_staff_id: holder }) });
  const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines });
  return { seating_id, order_id };
}

/** A takeaway of `n` naans (3 000 each): 30.00 × n net. */
function takeaway(n: number, prefix: string): { order_id: string; line: string } {
  const line = `${prefix}_N`;
  const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [{ order_item_id: line, item_id: FX.naan, quantity: n }] });
  return { order_id, line };
}

const billIdOf = (seating_id: string) => db().prepare('SELECT bill_id FROM bills WHERE seating_id = ?').pluck().get(seating_id) as string;
const docText = (doc: Doc): string => doc.blocks.flatMap((b) => ('text' in b ? [b.text] : [])).join('\n');
const row48 = (left: string, right: string): string => left + ' '.repeat(48 - left.length - right.length) + right;
const jobDoc = (job_id: string): Doc => (JSON.parse(db().prepare('SELECT payload FROM print_jobs WHERE job_id = ?').pluck().get(job_id) as string) as { doc: Doc }).doc;
const invoiceOf = (r: Reply) => r.events.find((e) => e.event_type === 'InvoiceIssued')!.payload as Record<string, unknown> & { lines: Array<Record<string, unknown>>; fiscal: Record<string, unknown> };

/** What a close writes anywhere (#5, #36: none of it after a refused or rolled-back close). */
function written() {
  const one = (sql: string) => db().prepare(sql).pluck().get() as number;
  return {
    invoices: one('SELECT COUNT(*) FROM invoices'),
    outbox: one('SELECT COUNT(*) FROM fiscal_outbox'),
    print_jobs: one(`SELECT COUNT(*) FROM print_jobs WHERE kind = 'document'`),
    bill_print_jobs: one('SELECT COUNT(*) FROM bill_print_jobs'),
    buyers: one('SELECT COUNT(*) FROM invoice_buyers'),
    close_events: one(`SELECT COUNT(*) FROM events WHERE event_type IN ('InvoiceIssued', 'DiscountFrozen', 'OrdersBilled', 'BillClosed')`),
    closed_units: one('SELECT COUNT(*) FROM closed_split_units'),
    close_commands: one(`SELECT COUNT(*) FROM processed_commands WHERE command_type = 'CloseSplit'`),
  };
}
const NOTHING = { invoices: 0, outbox: 0, print_jobs: 0, bill_print_jobs: 0, buyers: 0, close_events: 0, closed_units: 0, close_commands: 0 };

/** B19, H-4 (the spike's scan): `secret` in the captured hub logs or any table but `invoice_buyers`. */
function leaksOf(s: string): string[] {
  const places: string[] = [];
  if (hub.logs().includes(s)) places.push('hub.logs()');
  const tables = db().prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('invoice_buyers') ORDER BY name`).pluck().all() as string[];
  for (const t of tables) if (JSON.stringify(db().prepare(`SELECT * FROM "${t}"`).all()).includes(s)) places.push(`table ${t}`);
  return places;
}

/** A 05 / 02b request raised through 01d's real raiseMany (its command is not built here), as the manager's request. */
function raiseRequest(kind: string, subject: { stream_type: 'order' | 'bill'; stream_id: string }, values: Record<string, unknown>, dedupe_key: string, requester: Who): string {
  const directory = currentDirectory(hub.app);
  return hub.deps.writer.run((tx) => {
    const ctx = {
      tx,
      state: tx.state,
      clock: tx.clock,
      ids: tx.ids,
      actor: { kind: 'device', staffId: requester.staffId, stationId: null, sessionId: requester.sessionId, deviceId: requester.deviceId },
      branch: { tenantId: 'tenant-a', branchId: 'branch-1' },
      directory,
      permission: directory.resolve(requester.staffId, 'take-payment'),
      queuedAt: null,
    } as unknown as CommandCtx;
    const [res] = alerts.raiseMany(ctx, [
      {
        kind,
        subject,
        target: { kind: 'answerers' },
        values,
        details: {},
        display: { kind_label_key: `alert.${kind}.lock`, table_code: null, requester_name: null },
        dedupe_key,
        requester_staff_id: requester.staffId,
        request: { approver_role_ids: ['R_MGR'] },
      },
    ]);
    tx.append(res!.events);
    return res!.alert_id;
  }).result;
}
const alertState = (alert_id: string) => db().prepare('SELECT state FROM alerts WHERE alert_id = ?').pluck().get(alert_id);

// ================================================================================================= the close

describe('[05 §6.12] CloseSplit — one transaction: invoice, folds, outbox row, receipt', () => {
  it('[05 §6.12, #6, #29, #34, #69] dine-in, two rounds, PK: result, events in order, the invoice money pinned, every fold, the receipt job', async () => {
    await start();
    const t = dineInTwoRounds(hub, { prefix: 'A' });
    const ref = { seating_id: t.seating_id };
    // 1,260.00 + 16 % 201.60 = 1,461.60 → 1,462.00 (+0.40); cash 1,500.00 → change 38.00
    await pay(cashier.who, ref, 1, 'cash', 146_200, 150_000);
    const bill_id = billIdOf(t.seating_id);
    const before = await view(cashier.who, ref);
    expect(before.splits[0]!.totals.as_paid.total_minor).toBe(146_200);

    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toEqual({
      invoice_id: expect.any(String),
      invoice_ref: 'S000001',
      total_minor: 146_200,
      change_minor: 3_800,
      bill_state: 'closed',
      receipt: { job_id: expect.any(String), printer_name: 'Counter' },
      fiscal_state: 'not_required',
    });
    expect(r.events.map((e) => [e.event_type, e.stream_type, e.stream_id])).toEqual([
      ['InvoiceIssued', 'bill', bill_id],
      ['DiscountFrozen', 'bill', bill_id],
      ['OrdersBilled', 'order', t.rounds[0].order_id],
      ['BillClosed', 'table', t.table_id],
      // ⚠️ 08c §4.5 Q-2 (05 v1.0.78 §6.12): the last split close appends + one OrderCosted per order (the test hub registers 08c's bill-close appender, as the boot does)
      ...[t.rounds[0].order_id, t.rounds[1].order_id].sort().map((order_id) => ['OrderCosted', 'order', order_id]),
    ]);
    expect(r.events[1]!.payload).toEqual({ bill_id, frozen_minor: 0, line_ids: [...t.rounds[0].lines, ...t.rounds[1].lines] });
    expect(r.events[2]!.payload).toEqual({ order_ids: [t.rounds[0].order_id, t.rounds[1].order_id], bill_id });
    expect(r.events[3]!.payload).toEqual({ seating_id: t.seating_id });

    const inv = invoiceOf(r);
    expect(inv).toMatchObject({
      invoice_id: r.result!['invoice_id'],
      series: 'sale',
      number: 1,
      invoice_ref: 'S000001',
      bill_id,
      split_no: 1,
      order_type: 'dine_in',
      jurisdiction_id: 'PK',
      currency_code: 'PKR',
      prices_include_tax: false,
      service_charge: null,
      subtotal_minor: 126_000,
      discount_minor: 0,
      service_charge_minor: 0,
      rounding_minor: 40,
      total_minor: 146_200,
      payment_class: 'cash',
      mixed_rule: 'higher_rate',
      change_minor: 3_800,
      discount_line_ids: [...t.rounds[0].lines, ...t.rounds[1].lines],
      has_buyer_id: false,
      buyer_id_refused: false,
      closed_by: STAFF.cashier,
    });
    expect((inv['taxes'] as Array<Record<string, unknown>>).map((x) => [x['tax_profile_id'], x['payment_class'], x['rate_bp'], x['base_minor'], x['tax_minor']])).toEqual([['tc-food', 'cash', 1_600, 126_000, 20_160]]);
    expect(inv.lines.map((l) => [l['order_item_id'], l['name'], l['units'], l['unit_price_minor'], l['base_minor'], l['fiscal_category'], (l['taxes'] as Array<{ tax_minor: number }>).map((x) => x.tax_minor)])).toEqual([
      ['A1_K', 'Chicken Karahi', 1, 120_000, 120_000, 'restaurant_service', [19_200]],
      ['A1_N', 'Naan', 1, 3_000, 3_000, 'restaurant_service', [480]],
      ['A2_N', 'Naan', 1, 3_000, 3_000, 'restaurant_service', [480]],
    ]);
    // R-46: adapter none → required false, not fiscalized, not_required
    expect(inv.fiscal).toMatchObject({ adapter_key: 'none', pos_id: null, required: false, payment_codes: [{ payment_id: (inv['payment_ids'] as string[])[0], authority_code: null }] });

    // the folds of the same transaction
    expect(db().prepare('SELECT state FROM fiscal_outbox WHERE invoice_id = ?').pluck().get(r.result!['invoice_id'])).toBe('not_required');
    expect(db().prepare('SELECT order_item_id, units, share_minor FROM closed_split_units WHERE bill_id = ? ORDER BY order_item_id').all(bill_id)).toEqual([
      { order_item_id: 'A1_K', units: 1, share_minor: 120_000 },
      { order_item_id: 'A1_N', units: 1, share_minor: 3_000 },
      { order_item_id: 'A2_N', units: 1, share_minor: 3_000 },
    ]);
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
    expect(db().prepare('SELECT COUNT(*) FROM orders WHERE billed_at IS NOT NULL').pluck().get()).toBe(2);
    expect(db().prepare('SELECT state FROM seatings WHERE seating_id = ?').pluck().get(t.seating_id)).toBe('NEEDS_CLEANING');

    // #34: the receipt job at the device route, its Doc
    const job_id = (r.result!['receipt'] as { job_id: string }).job_id;
    expect(db().prepare('SELECT job_id, bill_id, doc_kind, ref_id FROM bill_print_jobs').all()).toEqual([{ job_id, bill_id, doc_kind: 'receipt', ref_id: r.result!['invoice_id'] }]);
    const lines = docText(jobDoc(job_id)).split('\n');
    // ⚠️ 05 v1.0.41 DB-17, 03c v1.0.17 SL-4: Items, the tax row with its method, Rounding, TOTAL 2×2, Cash given / Change
    expect(lines).toContain(row48('Items', '1,260'));
    expect(lines).toContain(row48('Sales tax 16% (cash)', '201.60'));
    expect(lines).toContain(row48('Rounding', '+0.40'));
    expect(lines).toContain(`TOTAL${' '.repeat(11)}Rs 1,462`); // 2×2: 24 characters on 80 mm
    expect(lines).toContain(row48('Cash given', '1,500'));
    expect(lines).toContain(row48('Change', '38'));
    expect(lines.join('\n')).not.toMatch(/fiscal|NUMBER/i);
    expect(jobDoc(job_id).blocks).toContainEqual({ drawer: true }); // a cash payment opens the drawer (§3.16)

    // the bill view after: the split closed with its invoice
    const after = await view(cashier.who, { bill_id });
    expect(after.state).toBe('closed');
    expect(after.splits[0]!.invoice).toEqual({ invoice_id: r.result!['invoice_id'], invoice_ref: 'S000001', fiscal_number: null, fiscal_state: 'not_required', lines: expect.any(Array) }); // R-90: + invoice_id; ⚠️ 05 v1.0.81 QA21-1: + lines (additive)
  });

  it('[05 #29, #16d, R-29] two item splits with a 10 % discount on Rs 2,000: DiscountFrozen 20000 at the first close only; OrdersBilled + BillClosed once, at the last', async () => {
    await start();
    // karahi 1,200 (taxed) | 2 lassi 500 (untaxed) + 10 naan 300 (taxed) = Rs 2,000
    const s = seated([
      { order_item_id: 'D_K', item_id: FX.piece },
      { order_item_id: 'D_L', item_id: VX.drink, quantity: 2 },
      { order_item_id: 'D_N', item_id: FX.naan, quantity: 10 },
    ]);
    const ref = { seating_id: s.seating_id };
    const sp = await post(hub, cashier.who, 'set-splits', 'SetSplits', {
      bill_ref: ref,
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'D_K', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'D_L', units: 2 }, { order_item_id: 'D_N', units: 10 }] },
      ],
    });
    expect(sp.status, JSON.stringify(sp.error)).toBe(200);
    const bill_id = billIdOf(s.seating_id);
    appendEvent(DiscountApplied as unknown as EventDef<z.ZodType>, bill_id, { bill_id, kind: 'percent', value: 1_000, amount_minor: 20_000, reason_code: 'regular', has_note: false, note_id: null, replaces: false, requester_staff_id: STAFF.manager, approver_staff_id: null, alert_id: null });
    const v = await view(cashier.who, ref);
    expect(v.totals_default.subtotal_minor).toBe(200_000);
    expect(v.discount?.discount_minor).toBe(20_000);
    // split 1: 1,200 − 120 = 1,080 + 16 % 172.80 = 1,252.80 → 1,253.00
    const t1 = v.splits[0]!.totals.as_paid.total_minor;
    expect(t1).toBe(125_300);
    await pay(cashier.who, ref, 1, 'cash', t1);
    const r1 = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: t1 });
    expect(r1.status, JSON.stringify(r1.error)).toBe(200);
    expect(r1.result).toMatchObject({ bill_state: 'partly_paid', invoice_ref: 'S000001', total_minor: 125_300 });
    expect(r1.events.map((e) => e.event_type)).toEqual(['InvoiceIssued', 'DiscountFrozen']);
    expect(invoiceOf(r1)).toMatchObject({ subtotal_minor: 120_000, discount_minor: 12_000, rounding_minor: 20, discount_line_ids: ['D_K', 'D_L', 'D_N'] });
    expect(r1.events[1]!.payload).toEqual({ bill_id, frozen_minor: 20_000, line_ids: ['D_K', 'D_L', 'D_N'] });
    expect(JSON.parse(db().prepare('SELECT discount_json FROM bills WHERE bill_id = ?').pluck().get(bill_id) as string)).toMatchObject({ frozen_minor: 20_000 });
    expect(db().prepare('SELECT order_item_id FROM bill_discount_lines WHERE bill_id = ? ORDER BY order_item_id').pluck().all(bill_id)).toEqual(['D_K', 'D_L', 'D_N']);
    expect(db().prepare('SELECT state FROM seatings WHERE seating_id = ?').pluck().get(s.seating_id)).not.toBe('NEEDS_CLEANING');

    // split 2: lassi 500 − 50 = 450 untaxed; naan 300 − 30 = 270 + 16 % 43.20; 763.20 → 763.00
    const t2 = (await view(cashier.who, ref)).splits[1]!.totals.as_paid.total_minor;
    expect(t2).toBe(76_300);
    await pay(cashier.who, ref, 2, 'cash', t2);
    const r2 = await close(cashier.who, { bill_ref: ref, split_no: 2, expected_total_minor: t2 });
    expect(r2.status, JSON.stringify(r2.error)).toBe(200);
    expect(r2.result).toMatchObject({ bill_state: 'closed', invoice_ref: 'S000002', total_minor: 76_300 });
    // ⚠️ 08c §4.5 Q-2 (05 v1.0.78 §6.12): the last split close appends + one OrderCosted per order (the test hub registers 08c's bill-close appender, as the boot does)
    expect(r2.events.map((e) => e.event_type)).toEqual(['InvoiceIssued', 'OrdersBilled', 'BillClosed', 'OrderCosted']);
    expect(invoiceOf(r2)).toMatchObject({ subtotal_minor: 80_000, discount_minor: 8_000, rounding_minor: -20, discount_line_ids: null });
    expect(invoiceOf(r2).lines.map((l) => [l['order_item_id'], l['units'], l['base_minor'], l['discount_minor'], l['tax_profile_id']])).toEqual([
      ['D_L', 2, 50_000, 5_000, null],
      ['D_N', 10, 30_000, 3_000, 'tc-food'],
    ]);
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type IN ('OrdersBilled', 'BillClosed')`).pluck().get()).toBe(2);
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'DiscountFrozen'`).pluck().get()).toBe(1);
  });

  it('[05 H1-27, #29] an equal split in two: each close invoices every line with its live units and its share; the whole line freezes', async () => {
    await start();
    const t = dineInTwoRounds(hub, { prefix: 'EQ' });
    const ref = { seating_id: t.seating_id };
    const sp = await post(hub, cashier.who, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 });
    expect(sp.status, JSON.stringify(sp.error)).toBe(200);
    // each half: 630.00 + 16 % 100.80 = 730.80 → 731.00
    const totals = (await view(cashier.who, ref)).splits.map((x) => x.totals.as_paid.total_minor);
    expect(totals).toEqual([73_100, 73_100]);
    const shares: unknown[] = [];
    for (const split_no of [1, 2]) {
      await pay(cashier.who, ref, split_no, 'cash', 73_100);
      const r = await close(cashier.who, { bill_ref: ref, split_no, expected_total_minor: 73_100 });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      shares.push(invoiceOf(r).lines.map((l) => [l['order_item_id'], l['units'], l['base_minor']]));
    }
    expect(shares).toEqual([
      [['EQ1_K', 1, 60_000], ['EQ1_N', 1, 1_500], ['EQ2_N', 1, 1_500]],
      [['EQ1_K', 1, 60_000], ['EQ1_N', 1, 1_500], ['EQ2_N', 1, 1_500]],
    ]);
    const bill_id = billIdOf(t.seating_id);
    expect(db().prepare('SELECT order_item_id, SUM(units) AS units, SUM(share_minor) AS share FROM closed_split_units WHERE bill_id = ? GROUP BY order_item_id ORDER BY order_item_id').all(bill_id)).toEqual([
      { order_item_id: 'EQ1_K', units: 2, share: 120_000 },
      { order_item_id: 'EQ1_N', units: 2, share: 3_000 },
      { order_item_id: 'EQ2_N', units: 2, share: 3_000 },
    ]);
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
  });

  // ⚠️ 05 v1.0.79 QA18-25: T6's 2 Paye were one line in two parts (part_of); each half-share part printed "1/2 of 1" and the
  // grouped row summed the money — "1/2 of 1 Paye 650" read as half of one Paye costing 650
  it('[05 v1.0.79 QA18-25] an equal split of a line in parts prints the share of the whole line: "1/2 of 2 Lassi 250"', async () => {
    await start();
    seatNo += 1;
    const seating_id = `SEAT_C${seatNo}`;
    openSeating(hub, { table_id: VX.tables.T4, seating_id });
    appendOrder(hub, {
      order_type: 'dine_in',
      seating_id,
      placed_by: STAFF.orderTaker,
      lines: [
        { order_item_id: 'Q25_L', item_id: VX.drink, item: { part_of: 'Q25_L' } },
        { order_item_id: 'Q25_L-p2', item_id: VX.drink, item: { part_of: 'Q25_L' } },
        { order_item_id: 'Q25_N', item_id: FX.naan, quantity: 2 },
      ],
    });
    const ref = { seating_id };
    expect((await post(hub, cashier.who, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 })).status).toBe(200);
    const due = (await view(cashier.who, ref)).splits[0]!.totals.as_paid.total_minor;
    await pay(cashier.who, ref, 1, 'cash', due);
    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: due });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const text = docText(jobDoc((r.result!['receipt'] as { job_id: string }).job_id)).split('\n');
    expect(text.filter((l) => /Lassi|Naan/.test(l))).toEqual([row48('1/2 of 2 Lassi', '250'), row48(' 1 Naan', '30')]);
  });

  // ⚠️ 05 v1.0.79 QA18-24: a split part takes the remainder of the bill's one charge (parts sum to the bill), so "Service
  // charge 25" on Items 510 read as a wrong 5 % — the part's paper says it is a share; an unsplit bill's says as before
  it('[05 v1.0.79 QA18-24] a split part\'s receipt and its reprint print "Service charge (share)"; an unsplit bill "Service charge"', async () => {
    await start({ sc_bp: 500 });
    const s = seated([
      { order_item_id: 'Q24_K', item_id: FX.piece },
      { order_item_id: 'Q24_N', item_id: FX.naan, quantity: 10 },
    ]);
    const ref = { seating_id: s.seating_id };
    const sp = await post(hub, cashier.who, 'set-splits', 'SetSplits', {
      bill_ref: ref,
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'Q24_K', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'Q24_N', units: 10 }] },
      ],
    });
    expect(sp.status, JSON.stringify(sp.error)).toBe(200);
    const due = (await view(cashier.who, ref)).splits[0]!.totals.as_paid.total_minor;
    await pay(cashier.who, ref, 1, 'cash', due);
    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: due });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const charge = (doc: Doc) => docText(doc).split('\n').filter((l) => l.startsWith('Service charge')).map((l) => l.replace(/ +[0-9.,]+$/, ''));
    expect(charge(jobDoc((r.result!['receipt'] as { job_id: string }).job_id))).toEqual(['Service charge (share)']);
    const again = await post(hub, cashier.who, 'print-bill-document', 'PrintBillDocument', { doc: 'receipt', ref_id: r.result!['invoice_id'] as string });
    expect(again.status, JSON.stringify(again.error)).toBe(200);
    expect(charge(jobDoc(again.result!['job_id'] as string))).toEqual(['Service charge (share)']);

    const whole = seated([{ order_item_id: 'Q24_W', item_id: FX.piece }], VX.tables.T5);
    const wref = { seating_id: whole.seating_id };
    const wdue = (await view(cashier.who, wref)).splits[0]!.totals.as_paid.total_minor;
    await pay(cashier.who, wref, 1, 'cash', wdue);
    const w = await close(cashier.who, { bill_ref: wref, split_no: 1, expected_total_minor: wdue });
    expect(w.status, JSON.stringify(w.error)).toBe(200);
    expect(charge(jobDoc((w.result!['receipt'] as { job_id: string }).job_id))).toEqual(['Service charge']);
  });

  // ⚠️ 05 v1.0.80 QA19-32: the credit notes of a split bill still printed "Service charge" (#030, #056; QA18-24 fixed the
  // receipts only) — a return's credit note and a reopen's, printed and reprinted, say "(share)" when the bill was split
  it('[05 v1.0.80 QA19-32] a split bill\'s credit notes (a return\'s, its reprint, a reopen\'s) print "Service charge (share)"', async () => {
    await start({ sc_bp: 500 });
    const s = seated([
      { order_item_id: 'Q32_K', item_id: FX.piece },
      { order_item_id: 'Q32_N', item_id: FX.naan, quantity: 10 },
    ]);
    const ref = { seating_id: s.seating_id };
    const sp = await post(hub, cashier.who, 'set-splits', 'SetSplits', {
      bill_ref: ref,
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'Q32_K', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'Q32_N', units: 10 }] },
      ],
    });
    expect(sp.status, JSON.stringify(sp.error)).toBe(200);
    const invoices: string[] = [];
    for (const split_no of [1, 2]) {
      const due = (await view(cashier.who, ref)).splits.find((x) => x.split_no === split_no)!.totals.as_paid.total_minor;
      await pay(cashier.who, ref, split_no, 'cash', due);
      const r = await close(cashier.who, { bill_ref: ref, split_no, expected_total_minor: due });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      invoices.push(r.result!['invoice_id'] as string);
    }
    const manager = signIn(hub, STAFF.manager);
    const charge = (doc: Doc) => docText(doc).split('\n').filter((l) => l.startsWith('Service charge')).map((l) => l.replace(/ +[0-9.,]+$/, ''));
    const creditJobs = () => db().prepare(`SELECT job_id FROM print_jobs WHERE job_id LIKE '%:credit' ORDER BY rowid`).pluck().all() as string[];
    // a return of split 2's naan (the request, approved with the PIN): its credit note
    const asked = await post(hub, cashier.who, 'return-from-invoice', 'ReturnFromInvoice', { invoice_id: invoices[1], lines: [{ order_item_id: 'Q32_N', units: 2 }], reason_code: 'cold' });
    expect(asked.status, JSON.stringify(asked.error)).toBe(200);
    expect((await answer(hub, manager, (asked.result!['pending'] as { alert_id: string }).alert_id, 'approve')).status).toBe(200);
    const credit = db().prepare(`SELECT invoice_id FROM invoices WHERE series = 'credit' ORDER BY number DESC LIMIT 1`).pluck().get() as string;
    // the note prints at the give-back (QA15-19: one return = one credit note)
    const back = await post(hub, cashier.who, 'record-return-refund', 'RecordReturnRefund', { return_id: asked.result!['return_id'] });
    expect(back.status, JSON.stringify(back.error)).toBe(200);
    expect(creditJobs().length, 'the return\'s credit note printed').toBeGreaterThan(0);
    expect(charge(jobDoc(creditJobs().at(-1)!))).toEqual(['Service charge (share)']);
    const again = await post(hub, cashier.who, 'print-bill-document', 'PrintBillDocument', { doc: 'credit_note', ref_id: credit });
    expect(again.status, JSON.stringify(again.error)).toBe(200);
    expect(charge(jobDoc(again.result!['job_id'] as string)), 'its reprint').toEqual(['Service charge (share)']);
    // a reopen of the split bill (the manager's own, no request): a credit note per part, each "(share)" (printed from
    // the counter: the manager's sign-in has no printer route)
    const bill_id = db().prepare('SELECT bill_id FROM invoices WHERE invoice_id = ?').pluck().get(invoices[0]) as string;
    const reopened = await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'wrong_item_billed' });
    expect(reopened.status, JSON.stringify(reopened.error)).toBe(200);
    const reopenCredits = db().prepare(`SELECT invoice_id FROM invoices WHERE series = 'credit' AND invoice_id <> ? ORDER BY number`).pluck().all(credit) as string[];
    expect(reopenCredits).toHaveLength(2);
    const papers: string[][] = [];
    for (const ref_id of reopenCredits) {
      const pr = await post(hub, cashier.who, 'print-bill-document', 'PrintBillDocument', { doc: 'credit_note', ref_id });
      expect(pr.status, JSON.stringify(pr.error)).toBe(200);
      papers.push(charge(jobDoc(pr.result!['job_id'] as string)));
    }
    expect(papers, 'the reopen\'s credit notes').toEqual([['Service charge (share)'], ['Service charge (share)']]);
  });

  it('[05 §3.8 owner ruling 2026-11-28, QA BUG-1] equal in 2 under rounding down: 730 / 731, both close, Rs 1,461 collected = the bill', async () => {
    await start({ rounding_mode: 'down' });
    const t = dineInTwoRounds(hub, { prefix: 'RD' });
    const ref = { seating_id: t.seating_id };
    // whole bill: 1,260.00 + 16 % 201.60 = 1,461.60 → down 1,461.00; each half 730.80
    expect((await view(cashier.who, ref)).totals_default.total_minor).toBe(146_100);
    const sp = await post(hub, cashier.who, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 2 });
    expect(sp.status, JSON.stringify(sp.error)).toBe(200);
    const v = await view(cashier.who, ref);
    expect(v.splits.map((x) => x.totals.as_paid.total_minor)).toEqual([73_000, 73_100]);
    expect(v.splits.map((x) => x.totals.as_paid.rounding_minor)).toEqual([-80, 20]);
    let collected = 0;
    for (const [split_no, due] of [[1, 73_000], [2, 73_100]] as const) {
      expect((await pay(cashier.who, ref, split_no, 'cash', due)).status).toBe(200);
      const r = await close(cashier.who, { bill_ref: ref, split_no, expected_total_minor: due });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      collected += invoiceOf(r)['total_minor'] as number;
    }
    expect(collected).toBe(146_100);
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(billIdOf(t.seating_id))).toBe('closed');
  });

  it('[05 §3.8 owner ruling 2026-11-28, QA BUG-1] equal in 3 under rounding down: after split 1 closes the remainder keeps the bill’s total', async () => {
    await start({ rounding_mode: 'down' });
    const t = dineInTwoRounds(hub, { prefix: 'R3' });
    const ref = { seating_id: t.seating_id };
    expect((await post(hub, cashier.who, 'set-splits', 'SetSplits', { bill_ref: ref, mode: 'equal', n: 3 })).status).toBe(200);
    // 1,461.60 → 1,461 down; 1,461 / 3 = 487 in whole rupees
    const before = (await view(cashier.who, ref)).splits.map((x) => x.totals.as_paid.total_minor);
    expect(before).toEqual([48_700, 48_700, 48_700]);
    expect((await pay(cashier.who, ref, 1, 'cash', 48_700)).status).toBe(200);
    const r1 = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 48_700 });
    expect(r1.status, JSON.stringify(r1.error)).toBe(200);
    // split 1's invoice carried R −0.20 (G 487.20); the open remainder (G 974.40) is rounded with it → 974.00
    const after = await view(cashier.who, ref);
    expect(after.totals_default.total_minor).toBe(97_400);
    const open = after.splits.filter((x) => x.state === 'open');
    expect(open.map((x) => x.totals.cash.total_minor)).toEqual([48_700, 48_700]);
  });

  it('[05 §6.12, #6, H6-11] a projected takeaway bill closes at its own total in one command (BillOpened first); no BillClosed for takeaway', async () => {
    await start();
    const o = takeaway(2, 'TK');
    // 60.00 + 16 % 9.60 = 69.60 → 70.00; no payment → BILL_BALANCE_DUE, nothing written, no bill opened
    const refused = await close(cashier.who, { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: 7_000 });
    expect(refused.status).toBe(409);
    expect(refused.error).toEqual({ code: 'BILL_BALANCE_DUE', details: { split_no: 1, balance_minor: 7_000 } });
    expect(db().prepare('SELECT COUNT(*) FROM bills').pluck().get()).toBe(0);
    await pay(cashier.who, { order_id: o.order_id }, 1, 'card', 6_300); // 60.00 + 5 % 3.00 = 63.00
    const r = await close(cashier.who, { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: 6_300 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    // ⚠️ 08c §4.5 Q-2 (05 v1.0.78 §6.12): the last split close appends + one OrderCosted per order (the test hub registers 08c's bill-close appender, as the boot does)
    expect(r.events.map((e) => e.event_type)).toEqual(['InvoiceIssued', 'DiscountFrozen', 'OrdersBilled', 'OrderCosted']);
    expect(invoiceOf(r)).toMatchObject({ order_type: 'takeaway', payment_class: 'digital', total_minor: 6_300, change_minor: 0 });
    expect(jobDoc((r.result!['receipt'] as { job_id: string }).job_id).blocks).not.toContainEqual({ drawer: true });
  });

  it('[⚠️ 12 v1.6 S-4] [05 BL-4] print_receipt: false — the invoice, folds and outbox as ever, no receipt job', async () => {
    await start();
    const o = takeaway(2, 'TKN');
    await pay(cashier.who, { order_id: o.order_id }, 1, 'card', 6_300);
    const before = written();
    const r = await close(cashier.who, { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: 6_300, print_receipt: false });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ total_minor: 6_300, bill_state: 'closed', receipt: { job_id: null, printer_name: null } });
    const after = written();
    expect(after.invoices - before.invoices).toBe(1);
    expect(after.print_jobs - before.print_jobs).toBe(0);
    expect(after.bill_print_jobs - before.bill_print_jobs).toBe(0);
  });

  it('[⚠️ 12 v1.6 S-4] [05 B-1] print_receipt: false after a restore floor of 9 000 → invoice 9 001 (nextInvoiceNumber)', async () => {
    await start();
    hub.clock.advance(1_000);
    const now = hub.clock.branchNow();
    hub.deps.writer.run((tx) =>
      tx.append([{ stream_type: 'hub', stream_id: tx.branchId, event_type: 'AdvanceInvoiceNumbers', schema_version: 1, payload: { reason: 'restore', floors: { sale: 9_000, credit: 0 } }, occurred_at: now, actor_id: 'S_ADMIN', device_id: 'hub' }]),
    );
    const o = takeaway(2, 'TKF');
    await pay(cashier.who, { order_id: o.order_id }, 1, 'card', 6_300);
    const r = await close(cashier.who, { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: 6_300, print_receipt: false });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(invoiceOf(r)).toMatchObject({ number: 9_001 });
  });

  // ⚠️ 05 v1.0.41 DB-2 (3): re-stated for pro rata (was: the cash rate on the whole, 1,462.00)
  it('[05 G-27] card + cash on one split: invoice payment_class mixed, each part taxed at its own rate (pro rata)', async () => {
    await start();
    const t = dineInTwoRounds(hub, { prefix: 'M' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'card', 50_000);
    await pay(cashier.who, ref, 1, 'cash', 90_900); // (1 − 500 / 1,323) × 1,462 = 909.47 → 909.00
    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 140_900 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const inv = invoiceOf(r);
    expect(inv).toMatchObject({ payment_class: 'mixed', total_minor: 140_900 });
    expect((inv['taxes'] as Array<{ payment_class: string; rate_bp: number; mode_ids?: string[] }>).map((x) => [x.payment_class, x.rate_bp, x.mode_ids])).toEqual([
      ['cash', 1_600, ['cash']],
      ['digital', 500, ['card']],
    ]);
    expect(db().prepare('SELECT payment_class FROM invoices').pluck().get()).toBe('mixed');
  });

  it('[05 §6.12 step 7, §3.16] a zero-total bill (every line comped) closes with no payment, total 0', async () => {
    await start();
    const s = seated([{ order_item_id: 'Z_N', item_id: FX.naan }]);
    hubEvents([{ stream_type: 'order', stream_id: s.order_id, event_type: 'LineComped', payload: { order_item_id: 'Z_N', units: 1, value_minor: 3_000, reason_code: 'quality', note: null, requester_staff_id: STAFF.manager, alert_id: null, approver_staff_id: null } }]);
    const r = await close(cashier.who, { bill_ref: { seating_id: s.seating_id }, split_no: 1, expected_total_minor: 0 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ total_minor: 0, change_minor: 0, bill_state: 'closed' });
    expect(invoiceOf(r)).toMatchObject({ subtotal_minor: 0, total_minor: 0, payment_ids: [] });
  });
});

// ================================================================================================= the empty close (H7-3, H8-4)

describe('[05 §6.12 step 3, H7-3, H8-4, #16d] CloseSplit — the empty close: BillClosedEmpty, no invoice', () => {
  /**
   * A dine-in bill with a row (a payment taken) whose only order is then cancelled by RemoveItems, then the payment
   * removed. ⚠️ task 19 (row Q-7): the payment is removed after the cancel, so the order-cancelled hook (balance −Rs 10
   * at the cancel) appends no BillClosedEmpty and the bill stays open for this empty close (RemovePayment appends none).
   */
  async function emptiedBill(prefix: string): Promise<{ seating_id: string; bill_id: string; order_id: string }> {
    const s = seated([{ order_item_id: `${prefix}_N`, item_id: FX.naan }]);
    const p = await pay(cashier.who, { seating_id: s.seating_id }, 1, 'cash', 1_000);
    const taker = signIn(hub, STAFF.orderTaker);
    const ri = await post(hub, taker, 'remove-items', 'RemoveItems', { order_id: s.order_id, seating_id: s.seating_id, lines: [{ order_item_id: `${prefix}_N` }] });
    expect(ri.status, JSON.stringify(ri.error)).toBe(200);
    expect(ri.events.map((e) => e.event_type)).toContain('OrderCancelled');
    expect(ri.events.map((e) => e.event_type)).not.toContain('BillClosedEmpty');
    const rm = await post(hub, cashier.who, 'remove-payment', 'RemovePayment', { payment_id: p.result!['payment_id'], reason_code: 'wrong_amount' });
    expect(rm.status, JSON.stringify(rm.error)).toBe(200);
    return { seating_id: s.seating_id, bill_id: billIdOf(s.seating_id), order_id: s.order_id };
  }

  it('[05 §6.12 step 3] every order cancelled, every balance 0 → BillClosedEmpty (+ the 02a fold, the bill requests closed); no invoice, outbox row, receipt, DiscountFrozen or OrdersBilled', async () => {
    await start();
    const b = await emptiedBill('EC');
    const manager = signIn(hub, STAFF.manager);
    const waiver = raiseRequest('close_without_buyer_id', { stream_type: 'bill', stream_id: b.bill_id }, { bill_id: b.bill_id, note_id: null, has_note: false }, `buyer_waiver:${b.bill_id}`, manager);
    const r = await close(cashier.who, { bill_ref: { bill_id: b.bill_id }, split_no: 1, expected_total_minor: 0 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toEqual({ bill_state: 'closed', empty: true });
    expect(r.events.map((e) => e.event_type)).toEqual(['BillClosedEmpty', 'AlertClosed', 'AlertRaised', 'AttemptSent']);
    expect(r.events[0]).toMatchObject({ stream_type: 'bill', stream_id: b.bill_id, payload: { bill_id: b.bill_id, seating_id: b.seating_id, credit_invoice_ids: [] } });
    expect(r.events[1]!.payload).toMatchObject({ alert_id: waiver, reason: 'obsolete', note: 'bill_closed' });
    expect(alertState(waiver)).toBe('closed');
    // the folds: billing CLOSED with every split closed and no invoice; 02a NEEDS_CLEANING
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(b.bill_id)).toBe('closed');
    expect(db().prepare('SELECT state, invoice_id FROM bill_splits WHERE bill_id = ?').all(b.bill_id)).toEqual([{ state: 'closed', invoice_id: null }]);
    expect(db().prepare('SELECT state FROM seatings WHERE seating_id = ?').pluck().get(b.seating_id)).toBe('NEEDS_CLEANING');
    expect(written()).toEqual({ ...NOTHING, close_commands: 1 });
    // pinned statements: the bare empty close's 7 + alerts.closeMany with its request_result raise
    expect(handled.count).toBe(EMPTY_CLOSE_STATEMENTS);
  });

  it('[05 §6.12 step 3] the empty close with no request open: BillClosedEmpty alone; statements fixed', async () => {
    await start();
    const b = await emptiedBill('EN');
    const r = await close(cashier.who, { bill_ref: { seating_id: b.seating_id }, split_no: 1, expected_total_minor: 0 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toEqual({ bill_state: 'closed', empty: true });
    expect(r.events.map((e) => e.event_type)).toEqual(['BillClosedEmpty']);
    // ensure bill, splits, orders, the bill's cancelled orders, credits, the seating's other open bills, listOpen
    expect(handled.count).toBe(7);
  });

  it('[05 §6.12 step 3] every order cancelled but a split still holds money → BILL_BALANCE_DUE (negative), nothing written', async () => {
    await start();
    const s = seated([{ order_item_id: 'EB_N', item_id: FX.naan }]);
    await pay(cashier.who, { seating_id: s.seating_id }, 1, 'cash', 1_000);
    const taker = signIn(hub, STAFF.orderTaker);
    expect((await post(hub, taker, 'remove-items', 'RemoveItems', { order_id: s.order_id, seating_id: s.seating_id, lines: [{ order_item_id: 'EB_N' }] })).status).toBe(200);
    const r = await close(cashier.who, { bill_ref: { bill_id: billIdOf(s.seating_id) }, split_no: 1, expected_total_minor: 0 });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'BILL_BALANCE_DUE', details: { split_no: 1, balance_minor: -1_000 } });
    expect(written()).toEqual(NOTHING);
    expect(db().prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'BillClosedEmpty'`).pluck().get()).toBe(0);
  });
});

// ================================================================================================= §3.3 rules

describe('[05 §3.3, #5] CloseSplit — the rules in order; nothing written on a refusal', () => {
  it('[05 #5 rule 1] unknown bill → BILL_NOT_FOUND; an unknown or closed split → BILL_NOT_OPEN', async () => {
    await start();
    const nf = await close(cashier.who, { bill_ref: { bill_id: 'NO_SUCH' }, split_no: 1, expected_total_minor: 0 });
    expect(nf.status).toBe(404);
    expect(nf.error).toEqual({ code: 'BILL_NOT_FOUND', details: { bill_id: 'NO_SUCH' } });
    const t = dineInTwoRounds(hub, { prefix: 'R1' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 146_200);
    const bill_id = billIdOf(t.seating_id);
    const two = await close(cashier.who, { bill_ref: ref, split_no: 2, expected_total_minor: 146_200 });
    expect(two.status).toBe(409);
    // ⚠️ 05 v1.0.44 DB-39: + who / when / device — none for a split no one closed
    expect(two.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed', by_staff_name: null, at: null, device_name: null } });
    expect(written()).toEqual(NOTHING);
    const ok = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200 });
    expect(ok.status).toBe(200);
    const again = await close(cashier.who, { bill_ref: { bill_id }, split_no: 1, expected_total_minor: 146_200 });
    expect(again.status).toBe(409);
    // ⚠️ 05 v1.0.44 DB-39: the closer of the bill — the cashier, at the invoice's time, on their kiosk
    const closer = { by_staff_name: 'Cashier', at: db().prepare('SELECT issued_at FROM invoices WHERE bill_id = ?').pluck().get(bill_id), device_name: db().prepare('SELECT device_name FROM devices WHERE device_id = ?').pluck().get(cashier.who.deviceId) };
    expect(closer.device_name).toEqual(expect.any(String));
    expect(again.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id, state: 'closed', ...closer } });
  });

  it('[05 #5, #31, #27, #8] void pending → BILL_CLOSE_BLOCKED; then a discount request → DISCOUNT_PENDING; then a stale total → BILL_TOTAL_CHANGED; then BILL_BALANCE_DUE; in that order', async () => {
    await start();
    const t = dineInTwoRounds(hub, { prefix: 'R2' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 100_000);
    const bill_id = billIdOf(t.seating_id);
    const taker = signIn(hub, STAFF.orderTaker);
    const manager = signIn(hub, STAFF.manager);
    const v = raiseVoid(hub, { requester: taker, order_id: t.rounds[1].order_id, order_item_id: t.rounds[1].lines[0]! });
    const disc = raiseRequest('discount', { stream_type: 'bill', stream_id: bill_id }, { bill_id, kind: 'percent', value: 500, reason_code: 'regular', note_id: null, has_note: false }, `discount:${bill_id}`, manager);
    const payload = { bill_ref: ref, split_no: 1, expected_total_minor: 999 };

    const r2 = await close(cashier.who, payload);
    expect(r2.status).toBe(409);
    expect(r2.error).toEqual({ code: 'BILL_CLOSE_BLOCKED', details: { reason: 'void_pending', order_item_ids: [t.rounds[1].lines[0]] } });
    expect((await answer(hub, taker, v.alert_id, 'withdraw')).status).toBe(200);

    const r4 = await close(cashier.who, payload);
    expect(r4.status).toBe(409);
    expect(r4.error).toEqual({ code: 'DISCOUNT_PENDING', details: { alert_id: disc } });
    expect((await answer(hub, manager, disc, 'withdraw')).status).toBe(200);

    const r7 = await close(cashier.who, payload);
    expect(r7.status).toBe(409);
    expect(r7.error).toEqual({ code: 'BILL_TOTAL_CHANGED', details: { expected_minor: 999, total_minor: 146_200 } });

    const r8 = await close(cashier.who, { ...payload, expected_total_minor: 146_200 });
    expect(r8.status).toBe(409);
    expect(r8.error).toEqual({ code: 'BILL_BALANCE_DUE', details: { split_no: 1, balance_minor: 46_200 } });
    expect(written()).toEqual(NOTHING);
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('open');
  });

  it('[05 #33, rule 3] a pending weight on a line of the split → BILL_CLOSE_BLOCKED weight_pending', async () => {
    await start();
    const w = pendingWeight(hub, { prefix: 'PW' });
    const r = await close(cashier.who, { bill_ref: { order_id: w.order_id }, split_no: 1, expected_total_minor: 0 });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'BILL_CLOSE_BLOCKED', details: { reason: 'weight_pending', order_item_ids: [w.line] } });
    expect(written()).toEqual(NOTHING);
    expect(db().prepare('SELECT COUNT(*) FROM bills').pluck().get()).toBe(0);
  });

  it('[05 #13b close half, R-1] an applied service charge whose tax profile is unresolved → BILL_CLOSE_BLOCKED tax_unresolved [service_charge]', async () => {
    await start({ sc_bp: 1_000, sc_profile: 'tc-missing' });
    const t = dineInTwoRounds(hub, { prefix: 'SC' });
    const r = await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 0 });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'BILL_CLOSE_BLOCKED', details: { reason: 'tax_unresolved', order_item_ids: ['service_charge'] } });
    expect(written()).toEqual(NOTHING);
  });

  it('[05 #42, rule 6] whole-bill net above the threshold: no buyer → BUYER_ID_REQUIRED; a bad type / value → VALIDATION_FAILED without the value', async () => {
    await start({ threshold: 100_000 });
    const t = dineInTwoRounds(hub, { prefix: 'B6' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 146_200);
    const base = { bill_ref: ref, split_no: 1, expected_total_minor: 146_200 };
    const none = await close(cashier.who, base);
    expect(none.status).toBe(409);
    expect(none.error).toEqual({ code: 'BUYER_ID_REQUIRED', details: { threshold_minor: 100_000, net_minor: 126_000, accepted_types: ['CNIC', 'NTN'] } });
    const badType = await close(cashier.who, { ...base, buyer: { name: secret('Buyer Bad Type'), tax_id: { type: 'PASSPORT', value: secret('AB1234567') } } });
    expect(badType.status).toBe(400);
    expect(badType.error!.details).toEqual({ issues: [{ path: 'buyer.tax_id.type', message: expect.any(String) }] });
    const shortNtn = await close(cashier.who, { ...base, buyer: { name: secret('Buyer Short Ntn'), tax_id: { type: 'NTN', value: secret('ABC123') } } });
    expect(shortNtn.status).toBe(400);
    expect(shortNtn.error!.details).toEqual({ issues: [{ path: 'buyer.tax_id.value', message: expect.any(String) }] });
    expect(JSON.stringify(shortNtn.error)).not.toContain('ABC123');
    expect(written()).toEqual(NOTHING);
  });

  it('[05 #74b close half, H8-3] a payment taken on none, closed after the switch to the fake adapter in a mode with no code → PAYMENT_MODE_NOT_FISCAL', async () => {
    // switched_at in the future at payment time: AddPayment takes the voucher (not fiscalized yet)
    await start({ adapter_key: 'FAKE', switched_at: new Date(Date.now() + 10 * 365 * 86_400_000).toISOString() });
    const t = dineInTwoRounds(hub, { prefix: 'NF' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'voucher', 132_300);
    // the switch now in the past (a new config): the close is fiscalized and the voucher has no FAKE code
    reconfigure({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z' });
    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 132_300 });
    expect(r.status).toBe(422);
    expect(r.error).toEqual({ code: 'PAYMENT_MODE_NOT_FISCAL', details: { mode_id: 'voucher', adapter_key: 'FAKE' } });
    expect(written()).toEqual(NOTHING);
  });

  it('[05 §6.12, C8] scope last: an order taker (take-payment own_tables) on another holder\'s table gets the rule refusals first, then outside_scope', async () => {
    await start();
    const taker = signIn(hub, STAFF.orderTaker);
    const s = seated([{ order_item_id: 'SC_K', item_id: FX.piece }], VX.tables.T4, STAFF.manager);
    const ref = { seating_id: s.seating_id };
    const due = await close(taker, { bill_ref: ref, split_no: 1, expected_total_minor: 139_200 });
    expect(due.status).toBe(409);
    expect(due.error!.code).toBe('BILL_BALANCE_DUE');
    await pay(cashier.who, ref, 1, 'cash', 139_200);
    const r = await close(taker, { bill_ref: ref, split_no: 1, expected_total_minor: 139_200 });
    expect(r.status).toBe(403);
    expect(r.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'outside_scope', table_ids: [VX.tables.T4] } });
    expect(written()).toEqual(NOTHING);
  });

  it('[05 §6.12, C8] the grant first: a caller without take-payment is refused before the handler reads anything', async () => {
    await start({ deny: ['take-payment'] });
    const taker = signIn(hub, STAFF.orderTaker);
    const r = await close(taker, { bill_ref: { bill_id: 'NO_SUCH' }, split_no: 1, expected_total_minor: 0, buyer: { name: secret('Denied Buyer'), tax_id: { type: 'CNIC', value: secret('1111122223333') } } });
    expect(r.status).toBe(403);
    expect(r.error).toEqual({ code: 'PERMISSION_DENIED', details: { permission: 'take-payment', grant: 'denied' } });
    expect(handled.count).toBeUndefined();
  });
});

// ================================================================================================= fiscal (B20, B21, R-46)

describe('[05 §3.15, R-46, #69] CloseSplit — the fiscal snapshot and the outbox row', () => {
  it('[05 #69, §6.31] fake adapter: required, pending row with POS-1, receipt FISCAL NUMBER PENDING, prefix AC1-', async () => {
    await start({ adapter_key: 'FAKE', prefix: 'AC1-' });
    const t = dineInTwoRounds(hub, { prefix: 'F' });
    const ref = { seating_id: t.seating_id };
    // all card: 1,260.00 + 5 % 63.00 = 1,323.00
    await pay(cashier.who, ref, 1, 'card', 132_300);
    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 132_300 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ invoice_ref: 'AC1-S000001', total_minor: 132_300, fiscal_state: 'pending' });
    const inv = invoiceOf(r);
    expect(inv.fiscal).toMatchObject({ adapter_key: 'FAKE', pos_id: 'POS-1', required: true, seller_registrations: [{ code: 'NTN', number: '1234567' }], payment_codes: [{ authority_code: '2' }] });
    expect(db().prepare('SELECT adapter_key, pos_id, state, jurisdiction_id FROM fiscal_outbox').all()).toEqual([{ adapter_key: 'FAKE', pos_id: 'POS-1', state: 'pending', jurisdiction_id: 'TEST-J' }]);
    const text = docText(jobDoc((r.result!['receipt'] as { job_id: string }).job_id));
    expect(text).toContain('FAKE NUMBER PENDING'); // ⚠️ SL-4: the inverse PENDING bar
    expect(text).toContain('AC1-S000001');
  });

  it('[05 #69, R-46] not fiscalized: an order type with fiscalize off, or an invoice before switched_at → required false, not_required', async () => {
    await start({ adapter_key: 'FAKE', fiscalize: { dine_in: false, takeaway: true, parking: true, delivery: false } });
    const t = dineInTwoRounds(hub, { prefix: 'NT' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'card', 132_300);
    const r = await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 132_300 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ fiscal_state: 'not_required' });
    expect(invoiceOf(r).fiscal).toMatchObject({ adapter_key: 'FAKE', required: false });

    reconfigure({ adapter_key: 'FAKE', switched_at: new Date(hub.clock.branchNow() + 86_400_000).toISOString() });
    const o = takeaway(1, 'NS');
    await pay(cashier.who, { order_id: o.order_id }, 1, 'card', 3_200); // 30 + 5 % 1.50 = 31.50 → 32.00
    const r2 = await close(cashier.who, { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: 3_200 });
    expect(r2.status, JSON.stringify(r2.error)).toBe(200);
    expect(r2.result).toMatchObject({ fiscal_state: 'not_required' });
    expect(db().prepare('SELECT state FROM fiscal_outbox ORDER BY ord').pluck().all()).toEqual(['not_required', 'not_required']);
  });

  it('[05 4b contract] the receipt Doc failing to build (fiscal state ≠ snapshot) never stops the close: committed, receipt null, logged with ids', async () => {
    await start();
    const t = dineInTwoRounds(hub, { prefix: 'DF' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    // test-only DDL on this connection: the fold's not_required row turns pending, so the builder's check throws
    db().exec(`CREATE TEMP TRIGGER df AFTER INSERT ON main.fiscal_outbox BEGIN UPDATE fiscal_outbox SET state = 'pending' WHERE invoice_id = NEW.invoice_id; END`);
    try {
      const r = await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200 });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      expect(r.result).toMatchObject({ receipt: { job_id: null, printer_name: null }, bill_state: 'closed' });
      expect(written()).toMatchObject({ invoices: 1, outbox: 1, print_jobs: 0, bill_print_jobs: 0 });
      expect(hub.logs()).toContain(r.result!['invoice_id'] as string);
    } finally {
      db().exec('DROP TRIGGER IF EXISTS temp.df');
    }
  });
});

// ================================================================================================= buyer (B19, H-4)

describe('[05 B19, H-4, #42, #43] CloseSplit — the buyer tax ID lives in invoice_buyers only', () => {
  for (const [type, value, stored] of [
    ['CNIC', '35202-1234567-1', '3520212345671'],
    ['NTN', 'A1B2C3D', 'A1B2C3D'],
  ] as const) {
    it(`[05 #42, #43 ${type}] the close stores the ID (strip characters removed); the receipt carries the fill block; the worker prints the full ID; nothing else holds it`, async () => {
      await start({ adapter_key: 'FAKE', threshold: 100_000 });
      const name = secret(`Test Buyer ${type}`);
      secret(stored);
      secret(value);
      const t = dineInTwoRounds(hub, { prefix: `BY${type}` });
      const ref = { seating_id: t.seating_id };
      await pay(cashier.who, ref, 1, 'card', 132_300);
      const payload = { bill_ref: ref, split_no: 1, expected_total_minor: 132_300, buyer: { name, tax_id: { type, value } } };
      const r = await close(cashier.who, payload, `close-buyer-${type}`);
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      const invoice_id = r.result!['invoice_id'] as string;
      expect(db().prepare('SELECT invoice_id, buyer_name, id_type, id_value FROM invoice_buyers').all()).toEqual([{ invoice_id, buyer_name: name, id_type: type, id_value: stored }]);
      expect(invoiceOf(r)).toMatchObject({ has_buyer_id: true, buyer_id_refused: false });
      const job_id = (r.result!['receipt'] as { job_id: string }).job_id;
      expect(jobDoc(job_id).blocks.filter((b) => 'fill' in b)).toEqual([{ fill: BUYER_ID_FILL, ref: invoice_id, last4: `${type}: ****${stored.slice(-4)}` }]);

      // a retransmit with the same command_id and another buyer replays (H-4: buyer is not hashed)
      const again = await close(cashier.who, { ...payload, buyer: { name: secret('Other Buyer Zed'), tax_id: { type, value } } }, `close-buyer-${type}`);
      expect(again.status).toBe(200);
      expect(again.result).toEqual(r.result);

      // the 03c worker fills the block at send through 05's filler (registered by the close task)
      const sends: string[] = [];
      const transport: PrinterTransport = {
        send(bytes: Uint8Array): Promise<SendResult> {
          sends.push(Buffer.from(bytes).toString('latin1'));
          return Promise.resolve({ ok: true });
        },
        close: () => undefined,
      };
      const w = createPrintWorker({ db: db(), state: hub.deps.state, clock: hub.clock, timers: fakeClock(), transportFor: () => transport, log: { info: () => undefined, error: () => undefined }, pictures: false }); // ⚠️ 03c v1.0.42 IM-3: reads the printed text
      try {
        for (let i = 0; i < 50 && sends.length < 1; i += 1) {
          w.pass();
          await new Promise((resolve) => setImmediate(resolve));
        }
      } finally {
        w.stop();
      }
      expect(sends).toHaveLength(1);
      expect(sends[0]).toContain(`${type}: ${stored}`);
      expect(sends[0]).toContain(name);
      // the permanent scan (afterEach) holds the ID and the name to invoice_buyers
    });
  }

  it('[05 B19] a waived bill (BuyerIdWaived) closes without a buyer: buyer_id_refused, no invoice_buyers row', async () => {
    await start({ threshold: 100_000 });
    const t = dineInTwoRounds(hub, { prefix: 'WV' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 146_200);
    const bill_id = billIdOf(t.seating_id);
    hubEvents([{ stream_type: 'bill', stream_id: bill_id, event_type: 'BuyerIdWaived', payload: { bill_id, has_note: false, note_id: null, requester_staff_id: STAFF.cashier, approver_staff_id: null, alert_id: null } }]);
    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(invoiceOf(r)).toMatchObject({ has_buyer_id: false, buyer_id_refused: true });
    expect(written().buyers).toBe(0);
  });
});

// ================================================================================================= requests (#30, #41)

describe('[05 #30, #41, H1-23, H6-2] CloseSplit — open comp / remove_comp requests close obsolete', () => {
  it('[05 #30, #41] a split close closes the comp and remove_comp requests on the units it invoices; the last close the rest and the 05 bill requests', async () => {
    await start();
    const taker = signIn(hub, STAFF.orderTaker);
    const s = seated([
      { order_item_id: 'Q_K', item_id: FX.piece },
      { order_item_id: 'Q_N', item_id: FX.naan, quantity: 2 },
    ]);
    const ref = { seating_id: s.seating_id };
    const sp = await post(hub, cashier.who, 'set-splits', 'SetSplits', {
      bill_ref: ref,
      mode: 'items',
      splits: [
        { split_no: 1, lines: [{ order_item_id: 'Q_K', units: 1 }] },
        { split_no: 2, lines: [{ order_item_id: 'Q_N', units: 2 }] },
      ],
    });
    expect(sp.status, JSON.stringify(sp.error)).toBe(200);
    const bill_id = billIdOf(s.seating_id);
    const compK = await post(hub, taker, 'comp-line', 'CompLine', { order_item_id: 'Q_K', units: 1, reason_code: 'quality' });
    const compN = await post(hub, taker, 'comp-line', 'CompLine', { order_item_id: 'Q_N', units: 1, reason_code: 'quality' });
    expect([compK.status, compN.status], JSON.stringify([compK.error, compN.error])).toEqual([200, 200]);
    expect([compK.result!['pending'], compN.result!['pending']]).toEqual([true, true]);
    const compKId = compK.result!['alert_id'] as string;
    const compNId = compN.result!['alert_id'] as string;
    const manager = signIn(hub, STAFF.manager);
    const rcK = raiseRequest('remove_comp', { stream_type: 'order', stream_id: s.order_id }, { order_id: s.order_id, order_item_id: 'Q_K', units: 1, reason_code: 'wrong_line', note_id: null, has_note: false }, 'remove_comp:Q_K', manager);
    const waiver = raiseRequest('close_without_buyer_id', { stream_type: 'bill', stream_id: bill_id }, { bill_id, note_id: null, has_note: false }, `buyer_waiver:${bill_id}`, manager);

    const v = await view(cashier.who, ref);
    const t1 = v.splits[0]!.totals.as_paid.total_minor; // 1,200 + 16 % = 1,392.00
    expect(t1).toBe(139_200);
    await pay(cashier.who, ref, 1, 'cash', t1);
    const r1 = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: t1 });
    expect(r1.status, JSON.stringify(r1.error)).toBe(200);
    expect(alertState(compKId)).toBe('closed');
    expect(alertState(rcK)).toBe('closed');
    expect(alertState(compNId)).toBe('open');
    expect(alertState(waiver)).toBe('open');
    const closedNow = r1.events.filter((e) => e.event_type === 'AlertClosed').map((e) => e.payload);
    expect(closedNow).toEqual(expect.arrayContaining([expect.objectContaining({ alert_id: compKId, reason: 'obsolete', note: 'bill_closed' }), expect.objectContaining({ alert_id: rcK, reason: 'obsolete', note: 'bill_closed' })]));

    const t2 = (await view(cashier.who, ref)).splits[1]!.totals.as_paid.total_minor;
    await pay(cashier.who, ref, 2, 'cash', t2);
    const r2 = await close(cashier.who, { bill_ref: ref, split_no: 2, expected_total_minor: t2 });
    expect(r2.status, JSON.stringify(r2.error)).toBe(200);
    expect(alertState(compNId)).toBe('closed');
    expect(alertState(waiver)).toBe('closed');
    // each obsolete close tells its requester (01d request_result: AlertRaised + AttemptSent)
    const tell = ['AlertClosed', 'AlertRaised', 'AttemptSent'];
    expect(r1.events.map((e) => e.event_type)).toEqual(['InvoiceIssued', 'DiscountFrozen', ...tell, ...tell]);
    // ⚠️ 08c §4.5 Q-2 (05 v1.0.78 §6.12): the last split close appends + one OrderCosted per order (the test hub registers 08c's bill-close appender, as the boot does)
    expect(r2.events.map((e) => e.event_type)).toEqual(['InvoiceIssued', 'OrdersBilled', 'BillClosed', 'OrderCosted', ...tell, ...tell]);
    expect(r2.events.filter((e) => e.event_type === 'AlertClosed').map((e) => e.payload['alert_id']).sort()).toEqual([compNId, waiver].sort());
  });
});

// ================================================================================================= atomicity, numbers, races

describe('[05 #36, #26, #28] CloseSplit — atomic, gap-free, one winner', () => {
  it('[05 #36] a forced COMMIT failure → no event, outbox row, print job, invoice_buyers row or processed_commands row; the same close then commits number 1', async () => {
    await start({ adapter_key: 'FAKE', threshold: 100_000 });
    const t = dineInTwoRounds(hub, { prefix: 'CF' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'card', 132_300);
    const seq = hub.deps.writer.lastSeq();
    const payload = { bill_ref: ref, split_no: 1, expected_total_minor: 132_300, buyer: { name: secret('Commit Fail Buyer'), tax_id: { type: 'CNIC', value: secret('9999911112222') } } };
    commit.fail = true;
    const failed = await close(cashier.who, payload);
    expect(failed.status).toBe(500);
    commit.fail = false;
    expect(written()).toEqual(NOTHING);
    expect(hub.deps.writer.lastSeq()).toBe(seq);
    const r = await close(cashier.who, payload);
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ invoice_ref: 'S000001' });
    expect(written()).toMatchObject({ invoices: 1, outbox: 1, print_jobs: 1, bill_print_jobs: 1, buyers: 1, close_commands: 1 });
  });

  it('[05 #26] 200 closes interleaved with forced rollbacks leave sale numbers 1..200, no gap', async () => {
    await start({ no_printer: true });
    const numbers: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const o = takeaway(1, `GP${i}`);
      await pay(cashier.who, { order_id: o.order_id }, 1, 'cash', 3_500); // 30 + 16 % 4.80 = 34.80 → 35.00
      const payload = { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: 3_500 };
      if (i % 3 === 1) {
        commit.fail = true;
        expect((await close(cashier.who, payload)).status).toBe(500);
        commit.fail = false;
      }
      const r = await close(cashier.who, payload);
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      numbers.push(invoiceOf(r)['number'] as number);
    }
    expect(numbers).toEqual(Array.from({ length: 200 }, (_, i) => i + 1));
    expect(db().prepare(`SELECT number FROM invoices WHERE series = 'sale' ORDER BY number`).pluck().all()).toEqual(numbers);
  }, 120_000);

  it('[05 #26, #28] closes sent at once: different bills get distinct consecutive numbers; one split closed from two kiosks → one invoice, the other BILL_NOT_OPEN', async () => {
    await start();
    const orders = Array.from({ length: 6 }, (_, i) => takeaway(1, `CC${i}`));
    for (const o of orders) await pay(cashier.who, { order_id: o.order_id }, 1, 'cash', 3_500);
    const rs = await Promise.all(orders.map((o) => close(cashier.who, { bill_ref: { order_id: o.order_id }, split_no: 1, expected_total_minor: 3_500 })));
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(rs.map((r) => invoiceOf(r)['number'] as number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);

    const t = dineInTwoRounds(hub, { prefix: 'RC' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    const other = signInOn(hub, STAFF.manager, drawerDevice(hub, 'Kiosk B'));
    const payload = { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200 };
    const two = await Promise.all([close(cashier.who, payload), close(other, payload)]);
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
    // ⚠️ 05 v1.0.44 DB-39: the loser is told who won, when and on which kiosk
    const inv = db().prepare('SELECT closed_by, issued_at FROM invoices WHERE bill_id = ?').get(billIdOf(t.seating_id)) as { closed_by: string; issued_at: number };
    const winner = inv.closed_by === STAFF.cashier ? { by_staff_name: 'Cashier', device_name: db().prepare('SELECT device_name FROM devices WHERE device_id = ?').pluck().get(cashier.who.deviceId) } : { by_staff_name: 'Manager', device_name: 'Kiosk B' };
    expect(two.find((r) => r.status === 409)!.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id: billIdOf(t.seating_id), state: 'closed', at: inv.issued_at, ...winner } });
    expect(db().prepare('SELECT COUNT(*) FROM invoices WHERE bill_id = ?').pluck().get(billIdOf(t.seating_id))).toBe(1);
  });
});

describe('[05 §6.12 Result, R-91, #37m] CloseSplit — the re-close change counts only payments since the latest reopen', () => {
  it('[05 #37m, R-91] cash given 18 000 over, closed, reopened, a naan added, cash given 1 600 over → the re-close result change 1 600; InvoiceIssued.change_minor still Σ 19 600', async () => {
    await start();
    const s = seated([{ order_item_id: 'RC_N1', item_id: FX.naan }]);
    const bill_ref = { seating_id: s.seating_id };
    const t1 = (await view(cashier.who, bill_ref)).splits[0]!.totals.as_paid.total_minor;
    await pay(cashier.who, bill_ref, 1, 'cash', t1, t1 + 18_000);
    const first = await close(cashier.who, { bill_ref, split_no: 1, expected_total_minor: t1 });
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    expect(first.result).toMatchObject({ change_minor: 18_000 }); // a never-reopened bill: every cash payment, as before
    const bill_id = billIdOf(s.seating_id);

    const manager = signIn(hub, STAFF.manager);
    const re = await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'wrong_item_billed' });
    expect(re.status, JSON.stringify(re.error)).toBe(200);
    appendOrder(hub, { order_type: 'dine_in', seating_id: s.seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'RC_N2', item_id: FX.naan }] });

    const v = (await view(cashier.who, { bill_id })).splits[0]!;
    expect(v.balance_minor).toBeGreaterThan(0);
    await pay(cashier.who, { bill_id }, 1, 'cash', v.balance_minor, v.balance_minor + 1_600);
    const second = await close(cashier.who, { bill_ref: { bill_id }, split_no: 1, expected_total_minor: v.totals.as_paid.total_minor });
    expect(second.status, JSON.stringify(second.error)).toBe(200);
    // R-91: only the change of the cash payments added after the latest BillReopened (the 18 000 was given at close 1)
    expect(second.result).toMatchObject({ change_minor: 1_600 });
    // the invoice and every event stay as they are: InvoiceIssued.change_minor = Σ the split's cash payments' change
    expect(invoiceOf(second)['change_minor']).toBe(19_600);
  });
});

describe('[05 §3.16, §6.12 step 7, §6.22, R-92, #37n] the receipt change after a reopen matches the close', () => {
  it('[05 #37n, R-92] cash 18 000 over, closed, reopened, a naan, cash 1 600 over, re-closed → the re-close receipt and its Reprint print "Already paid" and Change 16 (⚠️ 05 v1.0.61 QA8-22 R8-22); the first invoice prints 180.00', async () => {
    await start();
    const s = seated([{ order_item_id: 'RR_N1', item_id: FX.naan }]);
    const bill_ref = { seating_id: s.seating_id };
    const t1 = (await view(cashier.who, bill_ref)).splits[0]!.totals.as_paid.total_minor;
    await pay(cashier.who, bill_ref, 1, 'cash', t1, t1 + 18_000);
    const first = await close(cashier.who, { bill_ref, split_no: 1, expected_total_minor: t1 });
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    const firstLines = docText(jobDoc((first.result!['receipt'] as { job_id: string }).job_id)).split('\n');
    expect(firstLines).toContain(row48('Change', '180')); // a never-reopened bill: every cash payment, as before (SL-4: whole rupees)
    const bill_id = billIdOf(s.seating_id);

    const manager = signIn(hub, STAFF.manager);
    const re = await post(hub, manager, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'wrong_item_billed' });
    expect(re.status, JSON.stringify(re.error)).toBe(200);
    appendOrder(hub, { order_type: 'dine_in', seating_id: s.seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: 'RR_N2', item_id: FX.naan }] });
    const v = (await view(cashier.who, { bill_id })).splits[0]!;
    await pay(cashier.who, { bill_id }, 1, 'cash', v.balance_minor, v.balance_minor + 1_600);
    const second = await close(cashier.who, { bill_ref: { bill_id }, split_no: 1, expected_total_minor: v.totals.as_paid.total_minor });
    expect(second.status, JSON.stringify(second.error)).toBe(200);
    expect(second.result).toMatchObject({ change_minor: 1_600 });
    expect(invoiceOf(second)['change_minor']).toBe(19_600); // the invoice keeps Σ (R-91): no event changes

    // ⚠️ 05 v1.0.61 QA8-22 (R8-22; supersedes 05 v1.0.57 P5 / R6-18): the re-close receipt prints only the cash taken at
    // this close — the first close's cash is one "Already paid" line, "Cash given" / Change are this close's (16). It
    // still adds up: Already paid + this close's payments = TOTAL
    const rupees = (minor: number): string => (minor / 100).toLocaleString('en-US');
    const secondLines = docText(jobDoc((second.result!['receipt'] as { job_id: string }).job_id)).split('\n');
    const reClose = (lines: string[]): void => {
      expect(lines).toContain(row48('Already paid', rupees(t1)));
      expect(lines.filter((l) => l.startsWith('Cash given'))).toEqual([row48('Cash given', rupees(v.balance_minor + 1_600))]);
      expect(lines).toContain(row48('Change', '16'));
      expect(lines).not.toContain(row48('Change', '196'));
    };
    reClose(secondLines);

    // a later Reprint of that invoice prints the same figure; a Reprint of the first (credited) invoice prints what it printed
    const reprint = async (invoice_id: unknown): Promise<string[]> => {
      const r = await post(hub, cashier.who, 'print-bill-document', 'PrintBillDocument', { doc: 'receipt', ref_id: invoice_id });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      return docText(jobDoc((r.result as { job_id: string }).job_id)).split('\n');
    };
    reClose(await reprint(second.result!['invoice_id']));
    expect(await reprint(first.result!['invoice_id'])).toContain(row48('Change', '180'));
  });
});

// ================================================================================================= printing, statements

describe('[05 #35, §6.12 Statements] CloseSplit — no printer; statements fixed', () => {
  it('[05 #35] no printer routed → the close succeeds, receipt { job_id: null, printer_name: null }, logged with ids', async () => {
    await start({ no_printer: true });
    const t = dineInTwoRounds(hub, { prefix: 'NP' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    const r = await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200 });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ receipt: { job_id: null, printer_name: null } });
    expect(written()).toMatchObject({ invoices: 1, print_jobs: 0, bill_print_jobs: 0 });
    expect(hub.logs()).toContain(r.result!['invoice_id'] as string);
  });

  it('[05 §6.12 Statements, #91] 13 handler statements (≤ 18), the same at 1 and at 40 lines (dine-in, last split, receipt printed)', async () => {
    await start();
    const counts: number[] = [];
    for (const [n, table] of [[1, VX.tables.T6], [40, VX.tables.T7]] as const) {
      const s = seated(Array.from({ length: n }, (_, i) => ({ order_item_id: `ST${n}_${i}`, item_id: FX.naan })), table);
      const ref = { seating_id: s.seating_id };
      const total = (await view(cashier.who, ref)).splits[0]!.totals.as_paid.total_minor;
      await pay(cashier.who, ref, 1, 'cash', total);
      const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: total });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      counts.push(handled.count!);
    }
    // ensure bill, splits, orders, orderLines, pendingVoids, listOpen, number, the seating's other bills,
    // billPrinterFor, the post-fold read, printDocument (2), bill_print_jobs = 13 (§6.12: ≤ 18, fixed)
    // ⚠️ 08c §4.5 Q-2 (05 v1.0.78 §6.12 Statements): + 1 handler read of 08c's bill-close appender (registered by the test
    // hub as by the boot) at the last split → 14; an earlier split stays 13. Its folds are outside this count.
    // ⚠️ 05 v1.0.97 B-1 (pin): + 1, nextInvoiceNumber's floor read → 15 (an earlier split 14)
    expect(counts).toEqual([15, 15]);
  });
});

describe('[05 v1.0.33 §6.29, §3.16, #93, #94] split lines on the invoice and the receipt (STAB-5)', () => {
  it('[05 #93, #94] naan ×5 as five parts: five invoice lines with part_of, sums = the unsplit invoice; the receipt prints one row "Naan 150.00 / 5 x 30.00"', async () => {
    await start();
    const ids = ['SP_N', 'SP_N-p2', 'SP_N-p3', 'SP_N-p4', 'SP_N-p5'];
    const split = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: ids.map((order_item_id) => ({ order_item_id, item_id: FX.naan, item: { part_of: 'SP_N' } })) });
    const whole = takeaway(5, 'WH');
    const closeByCard = async (order_id: string): Promise<Reply> => {
      const v = await view(cashier.who, { order_id });
      const due = v.splits[0]!.totals.digital.total_minor;
      await pay(cashier.who, { order_id }, 1, 'card', due);
      const r = await close(cashier.who, { bill_ref: { order_id }, split_no: 1, expected_total_minor: due });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      return r;
    };
    const rs = await closeByCard(split.order_id);
    const rw = await closeByCard(whole.order_id);
    const is = invoiceOf(rs);
    const iw = invoiceOf(rw);
    expect(is.lines.map((l) => [l['order_item_id'], l['part_of'], l['units']])).toEqual(ids.map((id) => [id, 'SP_N', 1]));
    expect('part_of' in iw.lines[0]!).toBe(false);
    const sum = (inv: typeof is, key: string) => inv.lines.reduce((n, l) => n + (l[key] as number), 0);
    expect(sum(is, 'base_minor')).toBe(sum(iw, 'base_minor'));
    expect(sum(is, 'discount_minor')).toBe(sum(iw, 'discount_minor'));
    expect(is['total_minor']).toBe(iw['total_minor']);
    expect(is['taxes']).toEqual(iw['taxes']);

    // #94: the receipt prints the parts as the unsplit line
    const text = (r: Reply) => docText(jobDoc((r.result!['receipt'] as { job_id: string }).job_id)).split('\n');
    const ts = text(rs);
    // ⚠️ SL-4: one row with the units in front, no unit-price line
    expect(ts.filter((l) => l.includes('Naan'))).toEqual([row48(' 5 Naan', '150')]);
    const tw = text(rw);
    const at = (t: string[]) => t.indexOf(row48(' 5 Naan', '150'));
    expect(ts.slice(at(ts), at(ts) + 2)).toEqual(tw.slice(at(tw), at(tw) + 2));
  });
});

// ⚠️ Changed by 03c v1.0.17 SL-4 / 05 v1.0.41 DB-17 (owner 2026-11-29 DESK-BUILD, R14; README P7): no per-item ready
// times on the receipt — one "Ready ~time - show this at pickup" in the takeaway token block (TOKEN n - PAID), the
// latest of the lines' times; parking and dine-in receipts print none.
describe('[05 v1.0.33 §3.16, #97; SL-4] the ready time on the takeaway receipt (STAB-5)', () => {
  const T12 = /~\d{1,2}:\d\d [AP]M/.source;
  const parts = (prefix: string, n: number, serve_mode: 'sync' | 'immediate') =>
    Array.from({ length: n }, (_, i) => ({ order_item_id: i === 0 ? prefix : `${prefix}-p${i + 1}`, item_id: FX.piece, item: { part_of: prefix, serve_mode } }));
  const receiptLines = async (order_id: string, bill_ref: Record<string, string> = { order_id }): Promise<string[]> => {
    const v = await view(cashier.who, bill_ref);
    const due = v.splits[0]!.totals.digital.total_minor;
    await pay(cashier.who, bill_ref, 1, 'card', due);
    const r = await close(cashier.who, { bill_ref, split_no: 1, expected_total_minor: due });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    return docText(jobDoc((r.result!['receipt'] as { job_id: string }).job_id)).split('\n');
  };
  const timeLines = (lines: string[]) => lines.filter((l) => l.includes('ready ~') || l.startsWith('Ready ~'));
  const setPartTimes = (on: boolean) => {
    const cur = currentConfigEntry()!;
    swapBranchConfig({ ...cur, config: { ...cur.config, engine_settings: { ...cur.config.engine_settings, show_part_times_to_customers: on } } });
  };

  const ONE = new RegExp(`^Ready ${T12} - show this at pickup$`);

  it('[05 #97, SL-4] an as-ready karahi ×5 on a capacity-4 station → one "Ready ~…" (the latest) in the token block', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: parts('KR', 5, 'immediate') });
    const lines = await receiptLines(order_id);
    expect(timeLines(lines)).toEqual([expect.stringMatching(ONE)]);
    expect(lines).toContainEqual(expect.stringMatching(/^TOKEN \d+ - PAID$/));
  });

  it('[05 #97, SL-4] a together order → "Ready ~…" once', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: parts('KT', 2, 'sync') });
    expect(timeLines(await receiptLines(order_id))).toEqual([expect.stringMatching(ONE)]);
  });

  it('[05 v1.0.34 #97b, SL-4] a parking receipt has no token block, so no ready time', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'parking', car_number: 'LEB 1234', placed_by: STAFF.orderTaker, lines: parts('KP', 5, 'immediate') });
    const lines = await receiptLines(order_id);
    expect(timeLines(lines)).toEqual([]);
    expect(lines).toContainEqual(expect.stringMatching(/^PARKING LEB 1234 +/));
  });

  it('[05 #97, SL-4] the setting off → no time ("Show this at pickup"); a dine-in receipt never prints one', async () => {
    await start();
    setPartTimes(false);
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: parts('KO', 5, 'immediate') });
    const off = await receiptLines(order_id);
    expect(timeLines(off)).toEqual([]);
    expect(off).toContain('Show this at pickup');
    setPartTimes(true);
    const t = seated([{ order_item_id: 'DI_K', item_id: FX.piece }]);
    expect(timeLines(await receiptLines(t.order_id, { seating_id: t.seating_id }))).toEqual([]);
  });
});

// ⚠️ 05 v1.0.101 FB-1, FB-2, FB-11 (owner 2026-12-20: "Final with PRA" / "Final bill"): the close's `fiscalize` choice.
describe('[05 v1.0.101 FB-1] Final with PRA / Final bill', () => {
  const ALL_ON = { dine_in: true, takeaway: true, parking: true, delivery: true };
  const ALL_OFF = { dine_in: false, takeaway: false, parking: false, delivery: false };
  const fiscalOf = () =>
    (db().prepare(`SELECT json_extract(payload, '$.fiscal') FROM events WHERE event_type = 'InvoiceIssued' ORDER BY seq DESC LIMIT 1`).pluck().get() as string | null) === null
      ? null
      : (JSON.parse(db().prepare(`SELECT json_extract(payload, '$.fiscal') FROM events WHERE event_type = 'InvoiceIssued' ORDER BY seq DESC LIMIT 1`).pluck().get() as string) as { required: boolean; choice?: string; override?: true });
  const outbox = () => db().prepare('SELECT state FROM fiscal_outbox ORDER BY rowid DESC LIMIT 1').pluck().get() as string | undefined;
  const lastNumber = () => db().prepare(`SELECT number FROM invoices WHERE series = 'sale' ORDER BY number DESC LIMIT 1`).pluck().get() as number;

  it('[FB-t1] no field: the default as ever; choice "authority" where available, absent with no authority', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_ON });
    const t = dineInTwoRounds(hub, { prefix: 'F1' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    expect((await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200 })).status).toBe(200);
    expect(fiscalOf()).toMatchObject({ required: true, choice: 'authority' });
    expect(fiscalOf()!.override).toBeUndefined();
  });

  it('[FB-t1] no authority: no choice written (today\'s invoice)', async () => {
    await start();
    const t = dineInTwoRounds(hub, { prefix: 'F0' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    expect((await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200 })).status).toBe(200);
    expect(fiscalOf()).toMatchObject({ required: false });
    expect(fiscalOf()!.choice).toBeUndefined();
  });

  it('[FB-t2] fiscalize: true on a default-off order type → required, outbox pending; on adapter none → 422 FISCAL_NOT_AVAILABLE, nothing written', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_OFF });
    const t = dineInTwoRounds(hub, { prefix: 'F2' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    expect((await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200, fiscalize: true })).status).toBe(200);
    expect(fiscalOf()).toMatchObject({ required: true, choice: 'authority' });
    expect(outbox()).toBe('pending');
  });

  it('[FB-t2] adapter none: fiscalize true → 422 FISCAL_NOT_AVAILABLE { adapter_key }, nothing written', async () => {
    await start();
    const t = dineInTwoRounds(hub, { prefix: 'FN' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    const r = await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200, fiscalize: true });
    expect(r.status).toBe(422);
    expect(r.error).toEqual({ code: 'FISCAL_NOT_AVAILABLE', details: { adapter_key: 'none' } });
    expect(written()).toMatchObject({ invoices: 0, close_events: 0, close_commands: 0 });
  });

  it('[FB-t3] fiscalize: false over a default of true: without close-bill-system-only → 403, nothing written', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_ON });
    const t = dineInTwoRounds(hub, { prefix: 'F3' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 146_200);
    const no = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200, fiscalize: false });
    expect(no.status).toBe(403);
    expect(no.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'close-bill-system-only' } });
    expect(written()).toMatchObject({ invoices: 0, close_events: 0 });
  });

  it('[FB-t3] with close-bill-system-only → system only, override, outbox not_required; the number above the stored floor', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_ON, cashier_grants: ['close-bill-system-only'] });
    const t = dineInTwoRounds(hub, { prefix: 'F4' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 146_200);
    // ⚠️ lead 2026-12-20: every new path takes its number through nextInvoiceNumber — never below the stored floor
    hubEvents([{ stream_type: 'hub', stream_id: branch(), event_type: 'AdvanceInvoiceNumbers', payload: { reason: 'restore', floors: { sale: 4_000, credit: 0 } } }]);
    const r = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200, fiscalize: false });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(fiscalOf()).toMatchObject({ required: false, choice: 'system_only', override: true });
    expect(outbox()).toBe('not_required');
    expect(lastNumber()).toBe(4_001);
  });

  it('[FB-t3 (c)] fiscalize: false when the default is already false → no extra permission, system only, no override', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_OFF });
    const t = dineInTwoRounds(hub, { prefix: 'FC' });
    await pay(cashier.who, { seating_id: t.seating_id }, 1, 'cash', 146_200);
    expect((await close(cashier.who, { bill_ref: { seating_id: t.seating_id }, split_no: 1, expected_total_minor: 146_200, fiscalize: false })).status).toBe(200);
    expect(fiscalOf()).toMatchObject({ required: false, choice: 'system_only' });
    expect(fiscalOf()!.override).toBeUndefined();
  });

  it('[FB-t10, FB-11, 05-Q4] a mode with no authority code is taken at a fiscal branch; the default close refuses PAYMENT_MODE_NOT_FISCAL; Final bill closes it', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_ON, cashier_grants: ['close-bill-system-only'] });
    const t = dineInTwoRounds(hub, { prefix: 'FV' });
    const ref = { seating_id: t.seating_id };
    const paid = await pay(cashier.who, ref, 1, 'voucher', 132_300);
    expect(paid.status, JSON.stringify(paid.error)).toBe(200);
    const def = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 132_300 });
    expect(def.error).toEqual({ code: 'PAYMENT_MODE_NOT_FISCAL', details: { mode_id: 'voucher', adapter_key: 'FAKE' } });
    const prAuthority = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 132_300, fiscalize: true });
    expect(prAuthority.error!.code).toBe('PAYMENT_MODE_NOT_FISCAL');
    { const m = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 132_300, fiscalize: false }); expect(m.status, JSON.stringify(m.error)).toBe(200); }
    expect(fiscalOf()).toMatchObject({ required: false, choice: 'system_only', override: true });
  });

  // ⚠️ 05 v1.0.103 FB-13 (1): a cashier whose close-bill-system-only grant is requires_approval asks a manager.
  it('[FB-t11] ask → pending, nothing else written; approve → the close with the permit; used once; another person / a re-use → 403', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_ON, cashier_asks: ['close-bill-system-only'] });
    const t = dineInTwoRounds(hub, { prefix: 'FA' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 146_200);
    const asked = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200, fiscalize: false });
    expect(asked.status, JSON.stringify(asked.error)).toBe(200);
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    expect(written()).toMatchObject({ invoices: 0, close_events: 0 });
    const req = db().prepare('SELECT kind, values_json, details_json, dedupe_key FROM alerts WHERE alert_id = ?').get(alert_id) as { kind: string; values_json: string; details_json: string; dedupe_key: string };
    const bill_id = billIdOf(t.seating_id);
    expect(req.kind).toBe('close_system_only');
    expect(JSON.parse(req.values_json)).toEqual({ bill_id, split_no: 1, expected_total_minor: 146_200 });
    expect(JSON.parse(req.details_json)).toMatchObject({ reason: 'dine_in', amount: 146_200 });
    expect(req.dedupe_key).toBe(`close_system_only:${bill_id}:1`);
    // before the answer the permit is not good: 403
    const early = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200, fiscalize: false, approval_alert_id: alert_id });
    expect(early.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'close-bill-system-only', grant: 'requires_approval' } });
    const manager = signIn(hub, STAFF.manager);
    expect((await answer(hub, manager, alert_id, 'approve')).status).toBe(200);
    // other values (another total) → 403
    const other = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_201, fiscalize: false, approval_alert_id: alert_id });
    expect(other.error).toMatchObject({ code: 'PERMISSION_DENIED' });
    const ok = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200, fiscalize: false, approval_alert_id: alert_id });
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    expect(fiscalOf()).toMatchObject({ required: false, choice: 'system_only', override: true });
    expect(outbox()).toBe('not_required');
  });

  it('[FB-t11] a rejected request is no permit; a used permit is refused on the next bill too', async () => {
    await start({ adapter_key: 'FAKE', switched_at: '2000-01-01T00:00:00.000Z', fiscalize: ALL_ON, cashier_asks: ['close-bill-system-only'] });
    const t = dineInTwoRounds(hub, { prefix: 'FR' });
    const ref = { seating_id: t.seating_id };
    await pay(cashier.who, ref, 1, 'cash', 146_200);
    const asked = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200, fiscalize: false });
    const alert_id = (asked.result!['pending'] as { alert_id: string }).alert_id;
    const manager = signIn(hub, STAFF.manager);
    expect((await answer(hub, manager, alert_id, 'reject')).status).toBe(200);
    const no = await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200, fiscalize: false, approval_alert_id: alert_id });
    expect(no.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { grant: 'requires_approval' } });
    expect(written()).toMatchObject({ invoices: 0, close_events: 0 });
    // "Final with {AUTHORITY}" needs nothing: it closes, and the open request (none now) changes nothing
    expect((await close(cashier.who, { bill_ref: ref, split_no: 1, expected_total_minor: 146_200 })).status).toBe(200);
  });
});
