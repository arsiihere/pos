// 05 v1.0.41 (owner 2026-11-29 DESK-BUILD) lane A1: payment modes and the static QR (DB-1, 05a CD-2), the card code
// rule (DB-3), To verify (DB-4, DB-20 `unverified`), the card settlement (DB-5; ⚠️ 05 v1.0.50 S1: per card method, no card machines). Tests #65a, #65b,
// #65i – #65n. Real commands over HTTP through the hub's writer and the real `billing` / `shifts` folds.
import { renderText, type Doc } from '@pos/domain';
import { rateBpRates, type BranchConfig, type SnapshotBilling } from '@pos/events';
import { aPaymentRemoved } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { billingDayCloseAppender, billingDayCloseGuard } from '../../src/billing/lanes/day-close';
import type { CommandCtx, CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { queryRegistry, type QueryDef } from '../../src/queries/registry';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { openDay, voidsMenu } from '../voids/fixtures';
import type { EngineState } from '@pos/engine';
import { appendOrder, drawerDevice, FX, mergedSeating, openSeating, post, signIn, signInOn, STAFF, startBilling, takeawayOrder, VX, type Reply, type Who } from './fixtures';

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
  hub = undefined as unknown as TestHub;
});

// ------------------------------------------------------------------------------------------------ config

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('easypaisa-qr')]);
const PNG_SHA = 'ab'.repeat(32);

interface DocOptions {
  /** ⚠️ 05 v1.0.50 S1: more card METHODS beside 'card' (each its own pattern and rate) */
  card_methods?: Array<{ mode_id: string; name: string; reference_pattern?: string; tax_rate_bp?: number; is_active?: boolean }>;
  /** ⚠️ 05 v1.0.50 S1: an old document's `card_machines` (R29: ignored) */
  old_card_machines?: Array<{ machine_id: string; name: string; is_active: boolean }>;
  /** ⚠️ 05 v1.0.50 S1: the branch setting (absent = on) */
  card_check_at_day_close?: boolean;
  /** a pattern on the card mode (absent = the default 6-character code) */
  card_pattern?: string;
}

/**
 * The PK built-in document with cash, card (kind card), Easypaisa (static_qr, with a QR image), JazzCash (static_qr,
 * no image) and an inactive Bank / Raast; 'tc-food' cash 16 % / digital 5 %. Each mode also carries `tax_rate_bp` equal
 * to its class's rate (DB-24: a merged DB-2 build refuses a mode without one; the numbers are unchanged).
 */
function billingDoc(o: DocOptions = {}): SnapshotBilling {
  const pk = hubBilling({ currency_code: 'PKR', tax_classes: [], billing: undefined });
  const cash = pk.settings.payment_modes[0]!;
  const digital = { payment_class: 'digital' as const, reference_required: true, is_active: true, authority_codes: [], qr_image: null, tax_rate_bp: 500 };
  return {
    ...pk.settings,
    payment_modes: [
      { ...cash, qr_image: null, tax_rate_bp: 1_600 },
      { ...digital, mode_id: 'card', name: 'Card', kind: 'card', sort_order: 1, ...(o.card_pattern === undefined ? {} : { reference_pattern: o.card_pattern }) },
      { ...digital, mode_id: 'ep', name: 'Easypaisa', kind: 'static_qr', wallet: 'easypaisa', sort_order: 3, qr_image: { sha256: PNG_SHA, content_type: 'image/png', data_base64: PNG.toString('base64') } },
      { ...digital, mode_id: 'jc', name: 'JazzCash', kind: 'static_qr', wallet: 'jazzcash', sort_order: 2 },
      { ...digital, mode_id: 'bank', name: 'Bank / Raast', kind: 'static_qr', wallet: 'bank_raast', sort_order: 4, is_active: false },
      ...(o.card_methods ?? []).map((c, i) => ({ ...digital, kind: 'card', sort_order: 5 + i, ...c })),
    ],
    ...(o.old_card_machines === undefined ? {} : { card_machines: o.old_card_machines }),
    ...(o.card_check_at_day_close === undefined ? {} : { card_check_at_day_close: o.card_check_at_day_close }),
    jurisdiction: { ...pk.jurisdiction, rules: pk.jurisdiction.rules.map((r) => ({ ...r, rounding_step_minor: 100, rounding_mode: 'nearest', rounding_applies_to: 'all', buyer_id: { ...r.buyer_id, threshold_minor: null } })) },
    tax_profiles: [
      {
        tax_class_id: 'tc-food',
        taxes: [{ seq: 1, tax_code: 'TAX', label: 'Sales tax', compound: false, rates: [...rateBpRates(1_600).filter((x) => x.payment_class === 'cash'), ...rateBpRates(500).filter((x) => x.payment_class === 'digital')] }],
      },
    ],
  } as unknown as SnapshotBilling;
}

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

/** handler statements of the last call per query resource (the reports.int.test.ts pattern, on the read connection) */
const handled: Record<string, number> = {};

async function start(o: DocOptions = {}): Promise<void> {
  hub = await startBilling({ open: false });
  openDay(hub, { menu: menu(billingDoc(o)), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  for (const k of Object.keys(handled)) delete handled[k];
  // the command handlers' statements (the payments.int.test.ts countHandle pattern, on the writer connection)
  const writes = statementCounter(hub.deps.db);
  for (const path of ['verify-payment', 'record-card-settlement']) {
    const def = commandRegistry(hub.app).byPath(path) as CommandDef | undefined;
    if (def === undefined) continue;
    const original = def.handle;
    def.handle = (ctx, payload, cmd) => {
      writes.reset();
      try {
        return original.call(def, ctx, payload, cmd);
      } finally {
        handled[path] = writes.count;
      }
    };
  }
  const counter = statementCounter(hub.deps.readDb);
  for (const resource of ['payment-modes', 'to-verify', 'card-settlement', 'shift']) {
    const def = queryRegistry(hub.app).byResource(resource) as QueryDef | undefined;
    if (def === undefined) continue;
    const original = def.handle;
    def.handle = (ctx, q) => {
      counter.reset();
      try {
        return original.call(def, ctx, q);
      } finally {
        handled[resource] = counter.count;
      }
    };
  }
}

// ------------------------------------------------------------------------------------------------ helpers

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

async function read<T>(who: Who, url: string): Promise<{ status: number; data: T; meta: Record<string, unknown>; error?: { code: string; details: Record<string, unknown> } }> {
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { data: T; meta: Record<string, unknown>; error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, data: body.data, meta: body.meta, error: body.error };
}

async function drawer(staffId: string, name: string): Promise<{ who: Who; shift_id: string }> {
  const who = signInOn(hub, staffId, drawerDevice(hub, name));
  const r = ok(await post(hub, who, 'open-shift', 'OpenShift', { float_minor: 0, as_drawer: true }));
  return { who, shift_id: r.result!['shift_id'] as string };
}

let seatNo = 0;
/** Four karahis on a table: 4,800.00 net; cash 16 % → 5,568.00, digital 5 % → 5,040.00. */
function fourKarahi(table_id: string = VX.tables.T4): { seating_id: string } {
  seatNo += 1;
  const seating_id = `SEAT_A1_${seatNo}`;
  openSeating(hub, { table_id, seating_id });
  appendOrder(hub, { order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines: [{ order_item_id: `KA1_${seatNo}`, item_id: FX.piece, quantity: 4 }] });
  return { seating_id };
}

const pay = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'add-payment', 'AddPayment', { split_no: 1, direction: 'in', ...payload });
const verify = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'verify-payment', 'VerifyPayment', payload);
const settle = (who: Who, payload: Record<string, unknown>): Promise<Reply> => post(hub, who, 'record-card-settlement', 'RecordCardSettlement', payload);
const added = (r: Reply) => r.events.find((e) => e.event_type === 'PaymentAdded')!.payload;
const db = () => hub.deps.db;
const billOf = (payment_id: string) => db().prepare('SELECT bill_id FROM bill_payments WHERE payment_id = ?').pluck().get(payment_id) as string;

// ================================================================================================= DB-1, CD-2

describe('[05 v1.0.41 DB-1, #65a] GET /queries/payment-modes', () => {
  // ⚠️ 05 v1.0.50 S1: no `card_machines` beside the modes any more — an old document's list is ignored (R29)
  it('[05 v1.0.50 S1] active modes by sort_order with wallet, effective reference pattern, tax rate and QR url; no card machines (an old document\'s list ignored); 0 statements', async () => {
    await start({ old_card_machines: [{ machine_id: 'hbl', name: 'HBL', is_active: true }, { machine_id: 'old', name: 'Old', is_active: false }] });
    const cashier = signIn(hub, STAFF.cashier);
    const res = await read<{ modes: Array<Record<string, unknown>> }>(cashier, '/queries/payment-modes');
    expect(res.status).toBe(200);
    const r = { data: res.data.modes };
    expect(r.data.map((m) => m['mode_id'])).toEqual(['cash', 'card', 'jc', 'ep']);
    expect(r.data[0]).toEqual({ mode_id: 'cash', name: 'Cash', kind: 'cash', payment_class: 'cash', wallet: null, reference_required: false, reference_pattern: null, tax_rate_bp: 1_600, tax_set: true, qr: null });
    expect(r.data[1]).toMatchObject({ mode_id: 'card', kind: 'card', reference_required: true, reference_pattern: '^[A-Z0-9]{6}$', qr: null });
    expect(r.data[2]).toMatchObject({ mode_id: 'jc', kind: 'static_qr', wallet: 'jazzcash', reference_pattern: null, qr: null });
    expect(r.data[3]).toMatchObject({ mode_id: 'ep', wallet: 'easypaisa', qr: { url: `/assets/payment-qr/ep?v=${PNG_SHA.slice(0, 12)}`, sha256: PNG_SHA } });
    expect(Object.keys(res.data)).toEqual(['modes']);
    expect(handled['payment-modes']).toBe(0);
  });
});

describe('[05 v1.0.41 DB-1; 05a v1.0.10 CD-2, #65b] GET /assets/payment-qr/:mode_id', () => {
  it('any device of the branch (a kiosk with no person signed in) gets the bytes with the type and private cache; unknown / no image / inactive → 404 PAYMENT_MODE_NOT_FOUND; no device token → 401', async () => {
    await start();
    const kiosk = drawerDevice(hub, 'Counter kiosk'); // no staff session on it
    const get = (path: string, token: string | null = kiosk.token) =>
      hub.app.inject({ method: 'GET', url: path, headers: token === null ? {} : { authorization: `Bearer ${token}` } });
    const res = await get(`/assets/payment-qr/ep?v=${PNG_SHA.slice(0, 12)}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, max-age=86400');
    expect(res.rawPayload.equals(PNG)).toBe(true);
    for (const mode of ['jc', 'nope', 'bank']) {
      const miss = await get(`/assets/payment-qr/${mode}`);
      expect(miss.statusCode, mode).toBe(404);
      expect(miss.json().error).toMatchObject({ code: 'PAYMENT_MODE_NOT_FOUND', details: { mode_id: mode } });
    }
    expect((await get('/assets/payment-qr/ep', null)).statusCode).toBe(401);
  });
});

// ================================================================================================= DB-3

describe('[05 v1.0.41 DB-3, #65i] card approval code', () => {
  it('trimmed and upper-cased on a card mode; required first, then 6 letters or digits → 422 PAYMENT_REFERENCE_INVALID { pattern }; the stored text is the upper-cased one', async () => {
    await start();
    const { who } = await drawer(STAFF.cashier, 'Kiosk A');
    const t = fourKarahi();
    const ref = { bill_ref: { seating_id: t.seating_id }, mode_id: 'card', amount_minor: 100_000 };
    const missing = await pay(who, { ...ref, reference: '   ' });
    expect(missing.error).toEqual({ code: 'PAYMENT_REFERENCE_REQUIRED', details: { mode_id: 'card' } });
    for (const bad of ['48K29', '48K2911', '48-291']) {
      const r = await pay(who, { ...ref, reference: bad });
      expect(r.status, bad).toBe(422);
      expect(r.error).toEqual({ code: 'PAYMENT_REFERENCE_INVALID', details: { pattern: '^[A-Z0-9]{6}$' } });
    }
    expect(db().prepare('SELECT COUNT(*) FROM bill_payments').pluck().get()).toBe(0);
    const good = ok(await pay(who, { ...ref, reference: ' 48k291 ' }));
    const payment_id = good.result!['payment_id'] as string;
    expect(db().prepare('SELECT reference FROM payment_references WHERE payment_id = ?').pluck().get(payment_id)).toBe('48K291');
    expect(added(good)).toMatchObject({ has_reference: true });
    // ⚠️ 05 v1.0.50 S1: a card payment names no card machine
    expect(added(good)).not.toHaveProperty('card_machine_id');
    expect(added(good)).not.toHaveProperty('verify_state');
  });

  it("the mode's own reference_pattern wins over the card default; a wallet reference is any text", async () => {
    await start({ card_pattern: '^\\d{4}$' });
    const { who } = await drawer(STAFF.cashier, 'Kiosk A');
    const t = fourKarahi();
    const bill_ref = { seating_id: t.seating_id };
    expect((await pay(who, { bill_ref, mode_id: 'card', amount_minor: 10_000, reference: '48K291' })).error).toEqual({ code: 'PAYMENT_REFERENCE_INVALID', details: { pattern: '^\\d{4}$' } });
    ok(await pay(who, { bill_ref, mode_id: 'card', amount_minor: 10_000, reference: '4821' }));
    ok(await pay(who, { bill_ref, mode_id: 'jc', amount_minor: 10_000, reference: 'jc trx 77/ab' }));
  });
});

// ================================================================================================= DB-5 (AddPayment)

// ⚠️ 05 v1.0.50 S1 (replaces DB-5's "card machine on AddPayment": machine required with two, unknown → 422, a non-card
// mode refuses it): card machines are not a product concept. A card is a payment method like a wallet.
describe('[05 v1.0.50 S1] several card methods on AddPayment', () => {
  const methods = [
    { mode_id: 'card_hbl', name: 'Card · HBL', reference_pattern: '^[A-Z]{2}[0-9]{4}$', tax_rate_bp: 500 },
    { mode_id: 'card_meezan', name: 'Card · Meezan', reference_pattern: '^[0-9]{8}$', tax_rate_bp: 500 },
  ];

  it('[05 v1.0.50 S1] several card methods pay with their own pattern (upper-cased first); each refuses the other\'s code with its own pattern; the payment names its method, never a machine', async () => {
    await start({ card_methods: methods });
    const { who } = await drawer(STAFF.cashier, 'Kiosk A');
    const t = fourKarahi();
    const bill_ref = { seating_id: t.seating_id };
    expect((await pay(who, { bill_ref, mode_id: 'card_hbl', amount_minor: 10_000, reference: '12345678' })).error).toEqual({ code: 'PAYMENT_REFERENCE_INVALID', details: { pattern: '^[A-Z]{2}[0-9]{4}$' } });
    expect((await pay(who, { bill_ref, mode_id: 'card_meezan', amount_minor: 10_000, reference: 'ab1234' })).error).toEqual({ code: 'PAYMENT_REFERENCE_INVALID', details: { pattern: '^[0-9]{8}$' } });
    const hbl = ok(await pay(who, { bill_ref, mode_id: 'card_hbl', amount_minor: 10_000, reference: ' ab1234 ' }));
    const meezan = ok(await pay(who, { bill_ref, mode_id: 'card_meezan', amount_minor: 20_000, reference: '12345678' }));
    expect(added(hbl)).toMatchObject({ mode_id: 'card_hbl', payment_class: 'digital', has_reference: true });
    expect(added(meezan)).toMatchObject({ mode_id: 'card_meezan', payment_class: 'digital', has_reference: true });
    for (const r of [hbl, meezan]) expect(added(r)).not.toHaveProperty('card_machine_id');
    expect(db().prepare('SELECT reference FROM payment_references WHERE payment_id = ?').pluck().get(hbl.result!['payment_id'])).toBe('AB1234');
    // the desk lists each card method as its own mode (pattern and rate)
    const modes = await read<{ modes: Array<Record<string, unknown>> }>(who, '/queries/payment-modes');
    expect(modes.data.modes.filter((m) => m['kind'] === 'card').map((m) => [m['mode_id'], m['name'], m['reference_pattern'], m['tax_rate_bp']])).toEqual([
      ['card', 'Card', '^[A-Z0-9]{6}$', 500],
      ['card_hbl', 'Card · HBL', '^[A-Z]{2}[0-9]{4}$', 500],
      ['card_meezan', 'Card · Meezan', '^[0-9]{8}$', 500],
    ]);
  });

  it('[05 v1.0.50 S1] card_machine_id from an old client is accepted and ignored (never checked, never recorded), on a card or any other mode', async () => {
    await start({ old_card_machines: [{ machine_id: 'hbl', name: 'HBL', is_active: true }] });
    const { who } = await drawer(STAFF.cashier, 'Kiosk A');
    const t = fourKarahi();
    const bill_ref = { seating_id: t.seating_id };
    const card = ok(await pay(who, { bill_ref, mode_id: 'card', amount_minor: 10_000, reference: 'ABC123', card_machine_id: 'nope' }));
    const qr = ok(await pay(who, { bill_ref, mode_id: 'jc', amount_minor: 10_000, reference: 'x', card_machine_id: 'hbl' }));
    for (const r of [card, qr]) {
      expect(added(r)).not.toHaveProperty('card_machine_id');
      expect(db().prepare('SELECT card_machine_id FROM bill_payments WHERE payment_id = ?').pluck().get(r.result!['payment_id'])).toBeNull();
    }
  });
});

// ================================================================================================= DB-4

describe('[05 v1.0.41 DB-4, #65j – #65l] To verify', () => {
  async function qrPayments() {
    await start();
    const a = await drawer(STAFF.cashier, 'Kiosk A');
    const m = await drawer(STAFF.manager, 'Kiosk M');
    const t1 = fourKarahi(VX.tables.T4);
    const t2 = fourKarahi(VX.tables.T5);
    const p1 = ok(await pay(a.who, { bill_ref: { seating_id: t1.seating_id }, mode_id: 'ep', amount_minor: 200_000, reference: 'EP-1001' }));
    const p2 = ok(await pay(a.who, { bill_ref: { seating_id: t1.seating_id }, mode_id: 'jc', amount_minor: 100_000, reference: 'JC-2002' }));
    const p3 = ok(await pay(m.who, { bill_ref: { seating_id: t2.seating_id }, mode_id: 'ep', amount_minor: 50_000, reference: 'EP-3003' }));
    ok(await post(hub, m.who, 'stop-paying', 'StopPaying', { bill_id: p3.result!['bill_id'] })); // ⚠️ 05 v1.0.50 S2: Kiosk M leaves the pay panel
    ok(await pay(a.who, { bill_ref: { seating_id: t2.seating_id }, mode_id: 'card', amount_minor: 10_000, reference: 'CARD01' }));
    const id = (r: Reply) => r.result!['payment_id'] as string;
    return { a, m, t1, t2, p1: id(p1), p2: id(p2), p3: id(p3), first: p1 };
  }

  it('#65j an `in` on a static_qr mode carries verify_state unverified (folded); the list: oldest first, reference, who, identifier; 2 statements; the cashier sees only own-shift rows', async () => {
    const { a, m, first, p1, p2, p3 } = await qrPayments();
    expect(added(first)).toMatchObject({ verify_state: 'unverified', has_reference: true });
    expect(added(first)).not.toHaveProperty('card_machine_id');
    expect(db().prepare('SELECT payment_id FROM bill_payments WHERE verify_state = ? ORDER BY added_at').pluck().all('unverified')).toEqual([p1, p2, p3]);

    const list = await read<{ payments: Array<Record<string, unknown>> }>(m.who, '/queries/to-verify');
    expect(list.status).toBe(200);
    expect(list.data.payments.map((p) => p['payment_id'])).toEqual([p1, p2, p3]);
    expect(list.data.payments[0]).toMatchObject({ mode_id: 'ep', mode_name: 'Easypaisa', wallet: 'easypaisa', amount_minor: 200_000, reference: 'EP-1001', taken_by_name: 'Cashier', state: 'unverified', by_name: null, at: null });
    expect(typeof list.data.payments[0]!['identifier']).toBe('string');
    expect(list.data.payments[0]!['identifier']).not.toBe('');
    expect(list.meta).toEqual({ next_cursor: null });
    expect(handled['to-verify']).toBe(1); // dine-in bills only: no key bill, no root-order read

    // the cashier (take-payment, no close-shift-for-others): own shift's rows only
    const own = await read<{ payments: Array<Record<string, unknown>> }>(a.who, '/queries/to-verify');
    expect(own.data.payments.map((p) => p['payment_id'])).toEqual([p1, p2]);

    // paging: limit 2 then the cursor
    const page1 = await read<{ payments: Array<{ payment_id: string }> }>(m.who, '/queries/to-verify?limit=2');
    expect(page1.data.payments.map((p) => p.payment_id)).toEqual([p1, p2]);
    const page2 = await read<{ payments: Array<{ payment_id: string }> }>(m.who, `/queries/to-verify?limit=2&cursor=${String(page1.meta['next_cursor'])}`);
    expect(page2.data.payments.map((p) => p.payment_id)).toEqual([p3]);
    expect((await read(m.who, '/queries/to-verify?limit=101')).status).toBe(400);

    // a takeaway token's payment: its identifier is the token, read from its root order (the second statement)
    const tw = takeawayOrder(hub, { prefix: 'TWQ' });
    const naan = await read<{ splits: Array<{ dues: { card_due_minor: number } }> }>(a.who, `/queries/bill?order_id=${tw.order_id}`);
    ok(await pay(a.who, { bill_ref: { order_id: tw.order_id }, mode_id: 'jc', amount_minor: naan.data.splits[0]!.dues.card_due_minor, reference: 'JC-TW' }));
    const withToken = await read<{ payments: Array<Record<string, unknown>> }>(m.who, '/queries/to-verify');
    expect(withToken.data.payments.at(-1)).toMatchObject({ identifier: `#${tw.token}`, reference: 'JC-TW' });
    expect(handled['to-verify']).toBe(2);
  });

  // ⚠️ 05 v1.0.74 QA16 NIT: To verify showed "T11" for the joined "T11 + T10" — the seating's every table, as the desk
  it('[05 v1.0.74 QA16 NIT] a joined seating\'s wallet payment is listed by all its tables ("T4 + T5"); still 1 statement', async () => {
    await start();
    const a = await drawer(STAFF.cashier, 'Kiosk A');
    const m = await drawer(STAFF.manager, 'Kiosk M');
    const mg = mergedSeating(hub);
    ok(await pay(a.who, { bill_ref: { seating_id: mg.seating_id }, mode_id: 'ep', amount_minor: 5_000, reference: 'EP-MG1' }));
    const head = await read<{ identifier: string }>(a.who, `/queries/bill?seating_id=${mg.seating_id}`);
    const list = await read<{ payments: Array<Record<string, unknown>> }>(m.who, '/queries/to-verify');
    expect(head.data.identifier).toContain(' + ');
    expect(list.data.payments).toMatchObject([{ reference: 'EP-MG1', identifier: head.data.identifier }]);
    expect(handled['to-verify']).toBe(1);
  });

  it('#65k VerifyPayment: own payment 403; a card payment / a removed one 409; same outcome → changed false; flagged can become verified; the list filters by state', async () => {
    const { a, m, p1, p2, p3 } = await qrPayments();
    const own = await verify(m.who, { payment_id: p3, outcome: 'verified' });
    expect(own.status).toBe(403);
    expect(own.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'own_payment' } });
    expect((await verify(a.who, { payment_id: p1, outcome: 'verified' })).status).toBe(403); // the cashier holds no close-shift-for-others
    expect((await verify(m.who, { payment_id: 'nope', outcome: 'verified' })).error).toEqual({ code: 'PAYMENT_NOT_FOUND', details: { payment_id: 'nope' } });
    const card = db().prepare("SELECT payment_id FROM bill_payments WHERE mode_id = 'card'").pluck().get() as string;
    expect((await verify(m.who, { payment_id: card, outcome: 'verified' })).error).toEqual({ code: 'PAYMENT_NOT_VERIFIABLE', details: { reason: 'not_to_verify' } });

    const flagged = ok(await verify(m.who, { payment_id: p1, outcome: 'flagged', note: 'not in the Easypaisa app' }));
    expect(flagged.result).toEqual({ payment_id: p1, outcome: 'flagged', changed: true });
    expect(handled['verify-payment']).toBeLessThanOrEqual(3); // the payment (1), the note (1)
    const ev = flagged.events.find((e) => e.event_type === 'PaymentVerified')!;
    expect(ev.payload).toMatchObject({ payment_id: p1, outcome: 'flagged', by_staff_id: STAFF.manager });
    expect(ev.payload['note_id']).toEqual(expect.any(String));
    expect(db().prepare('SELECT text FROM bill_texts WHERE subject_id = ?').pluck().get(ev.payload['note_id'])).toBe('not in the Easypaisa app');
    expect(JSON.stringify(db().prepare("SELECT payload FROM events WHERE event_type = 'PaymentVerified'").all())).not.toContain('Easypaisa app');

    const again = ok(await verify(m.who, { payment_id: p1, outcome: 'flagged' }));
    expect(again.result).toEqual({ payment_id: p1, outcome: 'flagged', changed: false });
    expect(again.events).toEqual([]);
    ok(await verify(m.who, { payment_id: p2, outcome: 'verified' }));

    const state = async (s: string) => (await read<{ payments: Array<{ payment_id: string; state: string }> }>(m.who, `/queries/to-verify?state=${s}`)).data.payments.map((p) => p.payment_id);
    expect(await state('unverified')).toEqual([p3]);
    expect(await state('flagged')).toEqual([p1]);
    expect(await state('verified')).toEqual([p2]);
    expect(await state('all')).toEqual([p1, p2, p3]);
    const row = (await read<{ payments: Array<Record<string, unknown>> }>(m.who, '/queries/to-verify?state=verified')).data.payments[0]!;
    expect(row).toMatchObject({ state: 'verified', by_name: 'Manager', at: expect.any(Number) });

    // flagged → verified replaces the answer
    ok(await verify(m.who, { payment_id: p1, outcome: 'verified' }));
    expect(db().prepare('SELECT outcome FROM payment_verifications WHERE payment_id = ?').pluck().get(p1)).toBe('verified');
    // audit rows, ids only
    const audit = db().prepare("SELECT action, actor_staff_id, outcome, detail_json FROM audit_entries WHERE action = 'payment_verified' ORDER BY seq").all() as Array<Record<string, string>>;
    expect(audit.map((x) => x['outcome'])).toEqual(['flagged', 'verified', 'verified']);
    expect(audit.every((x) => x['actor_staff_id'] === STAFF.manager && !x['detail_json']!.includes('EP-1001'))).toBe(true);

    // a removed payment is not verifiable (an in-test PaymentRemoved of p3, folded by the real billing projection)
    const removed = aPaymentRemoved({ stream_id: billOf(p3), payload: { payment_id: p3, bill_id: billOf(p3), mode_id: 'ep', payment_class: 'digital', amount_minor: 50_000, change_minor: 0, taken_by_staff_id: STAFF.manager } });
    hub.deps.writer.run((tx) => tx.append([{ stream_type: 'bill', stream_id: removed.stream_id, event_type: 'PaymentRemoved', schema_version: 1, payload: removed.payload, occurred_at: hub.clock.branchNow(), actor_id: STAFF.manager, device_id: 'D_FIXTURE' }]));
    expect((await verify(signIn(hub, 'S_OWNER'), { payment_id: p3, outcome: 'verified' })).error).toEqual({ code: 'PAYMENT_NOT_VERIFIABLE', details: { reason: 'removed' } });
    expect(await state('all')).toEqual([p1, p2]);
  });

  it('#65l the shift view, the X and the Z show unverified { count, amount_minor } (unverified + flagged; not a blocker); the Z lists them', async () => {
    const { a, m, p1, p2, p3 } = await qrPayments();
    ok(await verify(m.who, { payment_id: p1, outcome: 'flagged' }));
    ok(await verify(m.who, { payment_id: p2, outcome: 'verified' }));
    const shift = await read<{ unverified: { count: number; amount_minor: number } }>(a.who, '/queries/shift');
    expect(shift.data.unverified).toEqual({ count: 1, amount_minor: 200_000 }); // p1 flagged; p2 verified
    expect(handled['shift']).toBe(5);
    const x = await read<{ report: { unverified: { count: number; amount_minor: number; entries: Array<Record<string, unknown>> } } }>(m.who, '/queries/x-report');
    expect(x.status).toBe(200);
    expect(x.data.report.unverified.count).toBe(2);
    expect(x.data.report.unverified.amount_minor).toBe(250_000);
    expect(x.data.report.unverified.entries.map((e) => [e['payment_id'], e['state'], e['mode_name']]).sort()).toEqual([[p1, 'flagged', 'Easypaisa'], [p3, 'unverified', 'Easypaisa']].sort());
    const z = zOf();
    expect(z['unverified']).toEqual(x.data.report.unverified);
  });
});

/** The Z the day-close appender would issue now (built in a writer transaction that is rolled back). */
function zOf(): Record<string, unknown> {
  let report: Record<string, unknown> | null = null;
  try {
    hub.deps.writer.run((tx) => {
      const ctx = {
        tx,
        state: tx.state,
        clock: tx.clock,
        ids: tx.ids,
        actor: { kind: 'staff', staffId: STAFF.manager, stationId: null, sessionId: 'x', deviceId: 'D_FIXTURE' },
        branch: { tenantId: 'tenant-a', branchId: 'branch-1' },
      } as unknown as CommandCtx;
      const drafts = billingDayCloseAppender(ctx);
      report = (drafts.find((d) => d.event_type === 'ZReportIssued')!.payload as { report: Record<string, unknown> }).report;
      throw new Error('rollback');
    });
  } catch (e) {
    if ((e as Error).message !== 'rollback') throw e;
  }
  return report!;
}

// ================================================================================================= DB-5 settlement

// ⚠️ 05 v1.0.50 S1 (replaces DB-5's per-machine settlement): one typed total per card METHOD.
describe('[05 v1.0.50 S1] RecordCardSettlement per card method and the card-settlement list', () => {
  it('[05 v1.0.50 S1] POS total = Σ net payments of the day on that card method; difference flagged; a difference needs a note; re-record replaces; "Not entered" = null; the Z carries card_methods; 1 statement', async () => {
    await start({ card_methods: [{ mode_id: 'card_hbl', name: 'Card · HBL' }] });
    const a = await drawer(STAFF.cashier, 'Kiosk A');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const bill_ref = { seating_id: t.seating_id };
    ok(await pay(a.who, { bill_ref, mode_id: 'card', amount_minor: 120_000, reference: 'AAA111' }));
    ok(await pay(a.who, { bill_ref, mode_id: 'card', amount_minor: 30_000, reference: 'BBB222' }));
    ok(await pay(a.who, { bill_ref, mode_id: 'jc', amount_minor: 40_000, reference: 'JC-1' })); // a wallet is never a card method
    ok(await pay(a.who, { bill_ref, mode_id: 'cash', amount_minor: 100_000 }));

    expect((await settle(a.who, { mode_id: 'card', typed_total_minor: 1 })).status).toBe(403);
    for (const mode_id of ['nope', 'jc', 'cash']) {
      expect((await settle(m, { mode_id, typed_total_minor: 1 })).error, mode_id).toEqual({ code: 'CONFIG_REFERENCE_INVALID', details: { field: 'mode_id' } });
    }
    // the old machine-keyed body is refused (strict)
    expect((await settle(m, { machine_id: 'card', machine_total_minor: 1 })).status).toBe(400);
    // ⚠️ DB-28: a difference needs a note (400 VALIDATION_FAILED { field: 'note' }); a blank one is none
    for (const note of [undefined, '  ']) {
      const bare = await settle(m, { mode_id: 'card', typed_total_minor: 149_000, ...(note === undefined ? {} : { note }) });
      expect([bare.status, bare.error?.code, bare.error?.details['field']]).toEqual([400, 'VALIDATION_FAILED', 'note']);
    }
    expect(db().prepare('SELECT COUNT(*) FROM card_method_settlements').pluck().get()).toBe(0);
    const short = ok(await settle(m, { mode_id: 'card', typed_total_minor: 149_000, note: 'slip torn' }));
    expect(short.result).toEqual({ business_date: expect.any(String), mode_id: 'card', pos_total_minor: 150_000, typed_total_minor: 149_000, difference_minor: -1_000, flagged: true });
    expect(short.events.map((e) => [e.event_type, e.stream_type])).toEqual([['CardMethodSettlementRecorded', 'hub']]);
    expect(handled['record-card-settlement']).toBeLessThanOrEqual(2); // the POS total (1), the note (1)

    const list = await read<Array<Record<string, unknown>>>(m, '/queries/card-settlement');
    // ⚠️ 05 v1.0.80 QA19-31: Card · HBL took no card money today — the day close does not ask it (the Z still lists it)
    // ⚠️ 12 v1.6 R3-28 note (owner ruling 2026-12-21 21:20): + the slip's two lines (additive read fields; no card refunds here)
    expect(list.data).toEqual([{ mode_id: 'card', name: 'Card', pos_total_minor: 150_000, typed_total_minor: 149_000, difference_minor: -1_000, flagged: true, pos_sales_minor: 150_000, pos_refunds_minor: 0, typed_sales_minor: 149_000, typed_refunds_minor: 0 }]);
    expect(handled['card-settlement']).toBeLessThanOrEqual(2);
    expect((await read(a.who, '/queries/card-settlement')).status).toBe(403);

    // re-recording replaces it
    ok(await settle(m, { mode_id: 'card', typed_total_minor: 150_000 }));
    const again = await read<Array<Record<string, unknown>>>(m, '/queries/card-settlement');
    expect(again.data[0]).toMatchObject({ typed_total_minor: 150_000, difference_minor: 0, flagged: false });
    expect(db().prepare('SELECT COUNT(*) FROM card_method_settlements').pluck().get()).toBe(1);

    const z = zOf();
    // ⚠️ 12 v1.6 R3-28: the Z's card_methods row keeps its shape (the slip's two lines are on the card-settlement read only)
    const zRow = ({ mode_id, name, pos_total_minor, typed_total_minor, difference_minor, flagged }: Record<string, unknown>) => ({ mode_id, name, pos_total_minor, typed_total_minor, difference_minor, flagged });
    expect(z['card_methods']).toEqual([...again.data.map(zRow), { mode_id: 'card_hbl', name: 'Card · HBL', pos_total_minor: 0, typed_total_minor: null, difference_minor: null, flagged: false }]);
    expect(z).not.toHaveProperty('card_settlement');
    const audit = db().prepare("SELECT action, subject_type, amount_minor FROM audit_entries WHERE action = 'card_settlement_recorded' ORDER BY seq").all();
    expect(audit).toEqual([
      { action: 'card_settlement_recorded', subject_type: 'day', amount_minor: 149_000 },
      { action: 'card_settlement_recorded', subject_type: 'day', amount_minor: 150_000 },
    ]);
  });
});

// ================================================================================================= DB-28 (round 2)

describe('[05 v1.0.41 DB-28, #65ar – #65at] card settlement blocks the day close; To verify never does; (⚠️ 05 v1.0.50 S5) "Not received" never raises a reopen', () => {
  const closeDay = (who: Who): Promise<Reply> => post(hub, who, 'close-business-day', 'CloseBusinessDay', {});
  const guardNow = () => {
    const counter = statementCounter(hub.deps.db);
    const value = billingDayCloseGuard(hub.deps.db, hub.deps.state.get() as EngineState);
    return { value, statements: counter.count };
  };
  function noGap(): void {
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, day_min_gap_hours: 0 } });
  }

  /** The cashier's drawer takes a QR part (to verify) and a card rest on four karahis (5,040.00), the bill closes, the shift counts 0. */
  async function closedQrAndCard(o: DocOptions = {}) {
    await start(o);
    noGap();
    const a = await drawer(STAFF.cashier, 'Kiosk A');
    const m = signIn(hub, STAFF.manager);
    const t = fourKarahi();
    const bill_ref = { seating_id: t.seating_id };
    const qr = ok(await pay(a.who, { bill_ref, mode_id: 'ep', amount_minor: 200_000, reference: 'EP-9001' }));
    ok(await pay(a.who, { bill_ref, mode_id: 'card', amount_minor: 304_000, reference: 'CARD99' }));
    const payment_id = qr.result!['payment_id'] as string;
    const bill_id = billOf(payment_id);
    ok(await post(hub, a.who, 'close-split', 'CloseSplit', { bill_ref: { bill_id }, split_no: 1, expected_total_minor: 504_000 }));
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    return { a, m, payment_id, bill_id };
  }

  // ⚠️ 05 v1.0.50 S1 (was "every active card machine"): per card METHOD
  it('[05 v1.0.50 S1] #65ar every active card METHOD needs its typed total: 409 DAY_CLOSE_BLOCKED card_settlement_missing { mode_ids, count } after the 05 guards (⚠️ 05 v1.0.72 QA14-12: 6 statements); an inactive method never; settled → the day closes with a QR payment still unverified (#65as)', async () => {
    const card_methods = [{ mode_id: 'card_hbl', name: 'Card · HBL' }, { mode_id: 'card_old', name: 'Card · Old', is_active: false }];
    const { m } = await closedQrAndCard({ card_methods });
    const g = guardNow();
    // ⚠️ 05 v1.0.80 QA19-31: Card · HBL took no card money — never asked (was: every active method, Rs 0 typed)
    expect(g.value).toEqual({ code: 'DAY_CLOSE_BLOCKED', details: { reason: 'card_settlement_missing', mode_ids: ['card'], count: 1 } });
    // ⚠️ 05 v1.0.59 QA7-1 (R7-1): + the open requests check (4 → 5)
    expect(g.statements).toBe(6); // shifts, sign-offs, open requests, ⚠️ 05 v1.0.72 QA14-12: held rounds, unbilled, the typed totals
    const r1 = await closeDay(m);
    expect([r1.status, r1.error]).toEqual([409, { code: 'DAY_CLOSE_BLOCKED', details: { reason: 'card_settlement_missing', mode_ids: ['card'], count: 1 } }]);

    ok(await settle(m, { mode_id: 'card', typed_total_minor: 304_000 }));
    expect(guardNow().value).toBeNull();
    // a method with no card payment may still be typed; a difference need not be zero, only explained
    ok(await settle(m, { mode_id: 'card_hbl', typed_total_minor: 1_000, note: 'test swipe' }));
    expect(guardNow().value).toBeNull();

    // #65as: the Easypaisa payment is still "Not checked yet" — it warns on the Z, it never blocks
    expect(db().prepare("SELECT COUNT(*) FROM bill_payments WHERE verify_state = 'unverified'").pluck().get()).toBe(1);
    const closed = ok(await closeDay(m));
    const z = closed.events.find((e) => e.event_type === 'ZReportIssued')!.payload as { report: { unverified: { count: number } } };
    expect(z.report.unverified.count).toBe(1);
    expect(closed.events.map((e) => e.event_type)).toContain('BusinessDayClosed');
  });

  it('#65ar the 05 guards answer first (an open shift); a branch with no active card mode needs no settlement', async () => {
    await start();
    noGap();
    const a = await drawer(STAFF.cashier, 'Kiosk A');
    const m = signIn(hub, STAFF.manager);
    expect((await closeDay(m)).error?.details['reason']).toBe('shift_open');
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    // ⚠️ 05 v1.0.80 QA19-31: no card sales today → no card total to save (was: card_settlement_missing ['card'])
    expect(guardNow()).toEqual({ value: null, statements: 6 });

    // the card mode switched off: nothing to settle (the Z lists no card method either)
    const entry = currentConfigEntry()!;
    const billing = entry.config.billing as SnapshotBilling;
    const off = { ...billing, payment_modes: billing.payment_modes.map((x) => (x.kind === 'card' ? { ...x, is_active: false } : x)) } as SnapshotBilling;
    swapBranchConfig({ ...entry, config: { ...entry.config, billing: off } });
    expect(guardNow()).toEqual({ value: null, statements: 5 }); // ⚠️ 05 v1.0.72 QA14-12: + the held rounds check (4 → 5); ⚠️ 05 v1.0.59 QA7-1 (R7-1): + the open requests check (3 → 4)
    ok(await closeDay(m));
  });

  // ⚠️ 05 v1.0.80 QA19-31 (NIT): Day close asked to save card totals of Rs 0 on a day with no card sales. A card method
  // with no card money in this day session asks nothing (no checklist row, never blocks); one with card money still does.
  it('[05 v1.0.80 QA19-31] no card sales today → no card total to save: the read lists none, the close is not blocked; a method with card money still is', async () => {
    await start({ card_methods: [{ mode_id: 'card_hbl', name: 'Card · HBL' }] });
    noGap();
    const a = await drawer(STAFF.cashier, 'Kiosk A');
    const m = signIn(hub, STAFF.manager);
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));
    expect((await read<unknown[]>(m, '/queries/card-settlement')).data, 'nothing to type').toEqual([]);
    expect(guardNow()).toEqual({ value: null, statements: 6 });
    ok(await closeDay(m));
  });

  it('[05 v1.0.80 QA19-31] card money on one method only: that method alone is asked (the Rs 0 one never)', async () => {
    const { m } = await closedQrAndCard({ card_methods: [{ mode_id: 'card_hbl', name: 'Card · HBL' }] });
    expect((await read<Array<{ mode_id: string }>>(m, '/queries/card-settlement')).data.map((r) => r.mode_id)).toEqual(['card']);
    expect(guardNow().value).toEqual({ code: 'DAY_CLOSE_BLOCKED', details: { reason: 'card_settlement_missing', mode_ids: ['card'], count: 1 } });
    ok(await settle(m, { mode_id: 'card', typed_total_minor: 304_000 }));
    expect(guardNow().value).toBeNull();
  });

  // ⚠️ 05 v1.0.117 CT-1 (rider QA R-85): the total was typed, then more card money came in; the day closed on the old total
  it('[05 v1.0.117 CT-1] card money after the typed total: the method is asked again, with its difference; a difference that was explained stays accepted until the money changes', async () => {
    const { m } = await closedQrAndCard();
    const a = await drawer(STAFF.cashier, 'Kiosk B');
    const list = async () => (await read<Array<Record<string, unknown>>>(m, '/queries/card-settlement')).data;
    const missing = { code: 'DAY_CLOSE_BLOCKED', details: { reason: 'card_settlement_missing', mode_ids: ['card'], count: 1 } };
    // typed with a reason: accepted as it is
    ok(await settle(m, { mode_id: 'card', typed_total_minor: 300_000, note: 'slip torn' }));
    expect((await list())[0]).not.toHaveProperty('changed_since_typed');

    const t = fourKarahi(VX.tables.T5);
    const bill_ref = { seating_id: t.seating_id };
    const p = ok(await pay(a.who, { bill_ref, mode_id: 'card', amount_minor: 504_000, reference: 'CARD10' }));
    ok(await post(hub, a.who, 'close-split', 'CloseSplit', { bill_ref: { bill_id: billOf(p.result!['payment_id'] as string) }, split_no: 1, expected_total_minor: 504_000 }));
    ok(await post(hub, a.who, 'count-shift', 'CountShift', { shift_id: a.shift_id, counted_minor: 0 }));

    expect((await list())[0]).toMatchObject({ mode_id: 'card', pos_total_minor: 808_000, typed_total_minor: 300_000, difference_minor: -508_000, flagged: true, changed_since_typed: true });
    expect(guardNow()).toEqual({ value: missing, statements: 6 });
    const refused = await closeDay(m);
    expect([refused.status, refused.error]).toEqual([409, missing]);

    // the same total with its reason is an answer too, as is the new one
    ok(await settle(m, { mode_id: 'card', typed_total_minor: 300_000, note: 'the machine was off' }));
    expect(guardNow().value).toBeNull();
    ok(await settle(m, { mode_id: 'card', typed_total_minor: 808_000 }));
    expect((await list())[0]).toMatchObject({ difference_minor: 0, flagged: false });
    expect((await list())[0]).not.toHaveProperty('changed_since_typed');
    ok(await closeDay(m));
  });

  it('[05 v1.0.119 CD-1; QA R-85] a day closed Rs 50 short: the paper of the close, Print again and the closed day name slip total, our total and Short; the reason is on none', async () => {
    const { m } = await closedQrAndCard();
    const at = { stream_type: 'hub' as const, stream_id: hub.deps.config.provisioned!.branch_id, schema_version: 1, occurred_at: hub.clock.branchNow(), actor_id: STAFF.manager, device_id: 'D_FIXTURE' };
    hub.deps.writer.run((tx) =>
      tx.append([
        { ...at, event_type: 'PrinterSaved', payload: { printer_id: 'PR_REP', name: 'Office', connection: 'lan', address: '192.168.3.1:9100', paper_width_mm: 80, archived: false } },
        { ...at, event_type: 'BillRouteSet', payload: { scope: 'report', ref_id: '', printer_id: 'PR_REP' } },
      ]),
    );
    ok(await settle(m, { mode_id: 'card', typed_total_minor: 299_000, note: 'slip torn' }));
    const z = ok(await closeDay(m)).events.find((e) => e.event_type === 'ZReportIssued')!;
    const papers = () => (db().prepare(`SELECT payload FROM print_jobs WHERE payload LIKE '%DAY REPORT%' ORDER BY rowid`).pluck().all() as string[]).map((x) => (JSON.parse(x) as { doc: Doc }).doc);
    const again = await post(hub, m, 'print-report', 'PrintReport', { doc: 'z_report', ref_id: (z.payload as { report: { business_date: string } }).report.business_date });
    expect(again.status, JSON.stringify(again.error)).toBe(200);
    const docs = papers();
    expect(docs).toHaveLength(2);
    for (const doc of docs) {
      const text = renderText(doc, doc.width_cols ?? 48).replace(/ +/g, ' ');
      expect(text).toMatch(/CARD SLIP\s+Slip total 2,990\s+Our total 3,040\s+Short 50/);
      expect(text).not.toContain('slip torn');
    }
    const stored = (await read<{ reports: Array<{ report: { card_methods: unknown } }> }>(m, '/queries/z-reports?limit=1')).data.reports[0]!.report;
    expect(stored.card_methods).toMatchObject([{ mode_id: 'card', pos_total_minor: 304_000, difference_minor: -5_000 }]);
  });

  it('[05 v1.0.50 S1] card_check_at_day_close off: the card methods never block the close (0 statements for the check); the Z still lists them', async () => {
    const { m } = await closedQrAndCard({ card_check_at_day_close: false, card_methods: [{ mode_id: 'card_hbl', name: 'Card · HBL' }] });
    expect(guardNow()).toEqual({ value: null, statements: 5 }); // ⚠️ 05 v1.0.72 QA14-12: + the held rounds check (4 → 5); ⚠️ 05 v1.0.59 QA7-1 (R7-1): + the open requests check (3 → 4)
    // the day close asks nothing: the card-settlement read is empty
    expect((await read<unknown[]>(m, '/queries/card-settlement')).data).toEqual([]);
    const closed = ok(await closeDay(m));
    const z = closed.events.find((e) => e.event_type === 'ZReportIssued')!.payload as { report: { card_methods: Array<Record<string, unknown>> } };
    expect(z.report.card_methods.map((r) => [r['mode_id'], r['pos_total_minor'], r['typed_total_minor']])).toEqual([
      ['card', 304_000, null],
      ['card_hbl', 0, null],
    ]);
  });

  // ⚠️ 05 v1.0.50 S5 supersedes #65at (DB-28 "Not received" raised a reopen_bill request): the auto reopen request is
  // removed — a flag is only the answer; a Not received marks the payment; neither ever raises a request.
  it('[05 v1.0.50 S5] #65at a flagged answer and a Not received never raise a reopen_bill request (no payment_not_received reopen); the closed bill stays closed', async () => {
    const { m, payment_id, bill_id } = await closedQrAndCard();
    const flagged = ok(await verify(m, { payment_id, outcome: 'flagged', note: 'not in the app' }));
    expect(flagged.events.map((e) => e.event_type)).toEqual(['PaymentVerified']);
    expect(handled['verify-payment']).toBeLessThanOrEqual(3);
    const nr = ok(await verify(m, { payment_id, outcome: 'not_received', reason_code: 'not_in_account' }));
    // ⚠️ 05 v1.0.59 QA7-1 (R7-1): on a payment whose shift already closed, the mark is an After close line and the
    // manager who marks it IS the sign-off — no request at all (was: a shift_variance request)
    expect(db().prepare('SELECT s.closed_at IS NOT NULL FROM bill_payments p JOIN shifts s ON s.shift_id = p.shift_id WHERE p.payment_id = ?').pluck().get(payment_id)).toBe(1);
    expect(nr.events.map((e) => e.event_type)).toEqual(['PaymentVerified']);
    expect(db().prepare("SELECT COUNT(*) FROM alerts WHERE kind = 'shift_variance'").pluck().get()).toBe(0);
    expect(db().prepare("SELECT COUNT(*) FROM alerts WHERE kind = 'reopen_bill'").pluck().get()).toBe(0);
    expect(db().prepare('SELECT state FROM bills WHERE bill_id = ?').pluck().get(bill_id)).toBe('closed');
    // the reason is gone from ReopenBill: asking a reopen with it is a 400
    const asked = await post(hub, m, 'reopen-bill', 'ReopenBill', { bill_id, reason_code: 'payment_not_received' });
    expect([asked.status, asked.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
  });
});
