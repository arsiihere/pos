import type { AddPaymentResult, BillRef, DeskPrecheckReason, Totals } from '../../billing/contracts';

const PRECHECK: readonly DeskPrecheckReason[] = ['void_pending', 'weight_pending', 'tax_unresolved', 'mode_tax_not_set', 'fiscal_not_ready'];
import type { AddPaymentPayload, BillHold, DeskBill, DeskData, DeskPayment, DeskRow, DeskShift, HubResult, PaymentModeRow } from '../data/types';

// PHASE 1 FIXTURE ADAPTER (05 v1.0.43; deleted in PHASE 2 when lane-05/desk-build's api is merged): an in-memory desk
// shaped like the approved frames (`docs/design/handoff/05-desk/gen/core.py` data: a desi grill at lunch, 2:04 PM,
// Sana on the drawer). It answers every DeskData call the way 05 v1.0.41 says the hub will (DB-1 – DB-20), so each
// state of CHANGES §4 can be driven in a test and shot for the build-shots. The money is computed here only because
// there is no hub behind it; the screens still show only what this adapter returns.

const MIN = 60_000;
const ok = <T>(data: T): HubResult<T> => ({ ok: true, data });
const fail = <T>(status: number, code: string, details: Record<string, unknown> = {}): HubResult<T> => ({ ok: false, error: { kind: 'api', status, code, details } });

export type FixtureScenario =
  | 'normal'
  | 'search'
  | 'empty'
  | 'rush'
  | 'error'
  | 'no_shift'
  | 'drawer_other'
  | 'drop_prompt'
  /** ⚠️ 05 v1.0.52 QA4-2 (R4-2): the drawer should hold Rs 20,550 (a bigger drop is refused) */
  | 'drawer_20550'
  | 'paid_elsewhere'
  | 'paid_elsewhere_unknown'
  | 'total_changed'
  | 'print_failed'
  | 'no_printer'
  /** ⚠️ 05 v1.0.81 QA21-5: the receipt is queued and the printer never answers (gone from the network) */
  | 'print_silent'
  | 'offline';

export interface FixtureOptions {
  scenario?: FixtureScenario;
  /** page time of "2:04 PM" */
  now?: number;
  /** the device the desk runs on (the shift's drawer name) */
  deviceName?: string;
  /** ⚠️ 05 v1.0.50 QD-3: seats whose bill row is not made yet (a merged seating no command touched): the view and the
   *  row carry `bill_id: null` until a command makes it */
  projected?: string[];
  /** ⚠️ 05 v1.0.50 S1: more card METHODS beside 'card' (each its own pattern and rate) */
  cardMethods?: PaymentModeRow[];
  /** ⚠️ 05 v1.0.50 S2: this desk's device id (a hold's `device_id`); default `dev-` + the name */
  deviceId?: string;
}

/** sales tax per method (DB-2): cash 16 %, card 5 %, wallets 5 % (the owner's example until the accountant confirms) */
export const FIXTURE_MODES: PaymentModeRow[] = [
  { mode_id: 'cash', name: 'Cash', kind: 'cash', payment_class: 'cash', wallet: null, reference_required: false, reference_pattern: null, tax_rate_bp: 1600, tax_set: true, qr: null },
  { mode_id: 'card', name: 'Card', kind: 'card', payment_class: 'digital', wallet: null, reference_required: true, reference_pattern: '^[A-Z0-9]{6}$', tax_rate_bp: 500, tax_set: true, qr: null },
  { mode_id: 'easypaisa', name: 'Easypaisa', kind: 'static_qr', payment_class: 'digital', wallet: 'easypaisa', reference_required: true, reference_pattern: null, tax_rate_bp: 500, tax_set: true, qr: { url: '/assets/payment-qr/easypaisa?v=fixture', sha256: 'fixture' } },
  { mode_id: 'jazzcash', name: 'JazzCash', kind: 'static_qr', payment_class: 'digital', wallet: 'jazzcash', reference_required: true, reference_pattern: null, tax_rate_bp: 500, tax_set: true, qr: { url: '/assets/payment-qr/jazzcash?v=fixture', sha256: 'fixture' } },
  { mode_id: 'bank_raast', name: 'Bank / Raast', kind: 'static_qr', payment_class: 'digital', wallet: 'bank_raast', reference_required: true, reference_pattern: null, tax_rate_bp: 500, tax_set: true, qr: { url: '/assets/payment-qr/bank_raast?v=fixture', sha256: 'fixture' } },
];

export interface Seed {
  id: string;
  type: 'dine_in' | 'takeaway' | 'parking';
  who: string;
  place?: string;
  age: number;
  kind: 'asked' | 'counter' | 'open';
  amt: number;
  partly?: number;
  void?: boolean;
  waiting?: boolean;
  ready?: boolean;
  phone?: string;
}

// core.py B / ORDER (+ the waiting and still-eating rows)
const SEEDS: Seed[] = [
  { id: 'T4+T5', type: 'dine_in', who: 'Hamza', place: '4 + 5', age: 14, kind: 'asked', amt: 2192, partly: 1462 },
  { id: '50', type: 'takeaway', who: 'Usman', age: 11, kind: 'counter', amt: 1190 },
  { id: 'T7', type: 'dine_in', who: 'Bilal', age: 9, kind: 'asked', amt: 6624 },
  { id: 'LEA 4471', type: 'parking', who: 'Corolla', age: 8, kind: 'counter', amt: 1450 },
  { id: 'T9', type: 'dine_in', who: 'Owais', age: 7, kind: 'asked', amt: 2880 },
  { id: 'T11', type: 'dine_in', who: 'Bilal', age: 6, kind: 'asked', amt: 2436, ready: true },
  { id: 'T2', type: 'dine_in', who: 'Zain', age: 3, kind: 'asked', amt: 4280, void: true },
  { id: '61', type: 'takeaway', who: 'Ali', age: 0, kind: 'counter', amt: 740 },
  { id: 'F2', type: 'dine_in', who: 'Hamza', place: 'Family 2', age: 4, kind: 'asked', amt: 6784, waiting: true },
  { id: 'T3', type: 'dine_in', who: 'Zain', age: 34, kind: 'open', amt: 5104 },
  { id: '57', type: 'takeaway', who: 'Saima', age: 2, kind: 'counter', amt: 980, phone: '8812' },
];

const RUSH_EXTRA: Array<[string, Seed['type'], number, number, string]> = [
  ['T14', 'dine_in', 12, 3180, 'Ali'], ['63', 'takeaway', 10, 860, 'Asad'], ['T6', 'dine_in', 10, 5420, 'Zain'], ['LEB 902', 'parking', 9, 2110, 'Civic'],
  ['T15', 'dine_in', 9, 1960, 'Owais'], ['64', 'takeaway', 8, 540, 'Kamran'], ['T8', 'dine_in', 8, 3740, 'Hamza'], ['T1', 'dine_in', 6, 2290, 'Bilal'],
  ['65', 'takeaway', 5, 1120, 'Nadia'], ['T10', 'dine_in', 4, 6310, 'Zain'], ['66', 'takeaway', 3, 700, 'Hira'], ['T13', 'dine_in', 2, 2650, 'Owais'],
];

// core.py T7_LINES (other bills get a short menu that sums to their amount at the cash rate)
const T7_LINES: Array<[number, string, number]> = [
  [1, 'Chicken Karahi · Full', 2200], [1, 'Seekh Kabab ×6', 900], [6, 'Naan', 360], [2, 'Raita', 240], [1, 'Paye', 1450], [4, 'Soft drink', 560],
];

const keyOf = (id: string) => `seat-${id.replace(/\W+/g, '')}`;

export interface FBill {
  seed: Seed;
  ref: { seating_id: string } | { order_id: string };
  bill_id: string;
  lines: Array<[number, string, number, ('comp' | 'pending_void' | 'held')?]>;
  service_on: boolean;
  discount: { minor: number; reason: string } | null;
  payments: DeskPayment[];
  closed: boolean;
  invoice: { invoice_id: string; invoice_ref: string } | null;
  opened_at: number;
  asked_at: number | null;
  /** ⚠️ 05 v1.0.50 S9: the last printed check bill's total (undefined: the asked bill's first read takes the total then) */
  check_total?: number | null;
}

function linesFor(s: Seed): FBill['lines'] {
  if (s.id === 'T7') return T7_LINES.map((l) => [...l]);
  // whole-rupee base whose cash total (16 %) rounds to the row amount
  const base = Math.round((s.amt + (s.partly ?? 0)) / 1.16);
  const main = Math.round(base * 0.7);
  return [
    [1, s.type === 'takeaway' ? 'Chicken Tikka' : 'Chicken Karahi · Half', main, s.void ? 'pending_void' : undefined],
    [2, 'Naan', base - main - Math.round(base * 0.1)],
    [1, 'Lassi', Math.round(base * 0.1)],
  ];
}

function totalsAt(b: FBill, rateBp: number, cls: 'cash' | 'digital'): Totals {
  const sub = b.lines.reduce((a, l) => a + (l[3] === 'comp' ? 0 : l[2]), 0) * 100;
  const disc = b.discount?.minor ?? 0;
  const svc = b.service_on ? Math.round(((sub - disc) * 500) / 10_000 / 100) * 100 : 0;
  const base = sub - disc + svc;
  const tax = Math.round((base * rateBp) / 10_000);
  const total = Math.round((base + tax) / 100) * 100;
  return {
    subtotal_minor: sub,
    discount_minor: disc,
    service_charge_minor: svc,
    taxes: [{ tax_profile_id: 'gst', tax_code: 'PST', label: 'Sales tax', payment_class: cls, rate_bp: rateBp, base_minor: base, tax_minor: tax, rate_ref: null }],
    rounding_minor: total - base - tax,
    total_minor: total,
  };
}

const paidOf = (b: FBill) => b.payments.reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);

export interface FixtureDesk extends DeskData {
  /** test / shot hooks: the scenario's knobs */
  setScenario(s: FixtureScenario): void;
  setNow(ms: number): void;
  /** ⚠️ 05 v1.0.60 QA7-2 (R7-2): what the desk last put on the customer display (null = idle) */
  lastShown(): Parameters<DeskData['showOnDisplay']>[0];
  /** U2 (data/flows-fixture.ts) builds the flow answers on the same in-memory bills */
  internals(): FixtureInternals;
  /** ⚠️ 05 v1.0.47 QA-20 – QA-23: every command the desk sent, in order (type + payload) */
  sent(): Array<{ type: string; payload: unknown }>;
  /** ⚠️ 05 v1.0.50 S7: the bill opened with the branch's service charge on (the hub's rule charge) */
  setServiceOn(bill_id: string, on: boolean): void;
  /** ⚠️ 05 v1.0.50 S2: another counter's hold on a bill as the hub would read it (null = none) */
  setHold(bill_id: string, h: BillHold | null): void;
  /** ⚠️ 05 v1.0.50 S6 (⚠️ 05 v1.0.77 QA17-F5 → 02b DN-B61): lines of a bill not sent to the kitchen yet (hub state only:
   *  no block). `held` = a line of the bill's round held for payment (its `-held` order): the closing request fires it;
   *  a line without it is planned and keeps its fire time */
  setUnsent(bill_id: string, lines: UnsentLine[]): void;
  /** ⚠️ 05 v1.0.105 PC-1 – PC-3: a block of the bill's first line as the hub's `blocks` gives it (null = gone) */
  /** ⚠️ 05 v1.0.114 BD-1: the bill is above the buyer details' amount (null = no more) */
  setBuyer(bill_id: string, o: { threshold_minor: number; waived?: boolean } | null): void;
  setBlock(bill_id: string, reason: 'void_pending' | 'weight_pending' | 'tax_unresolved' | null): void;
  /** ⚠️ 05 v1.0.50 S6: the bill's lines still not sent (QA17-F5: the planned ones stay after the close) */
  unsentOf(bill_id: string): UnsentLine[];
}

/** ⚠️ 05 v1.0.77 QA17-F5: an unsent line of the fake (`held`: of a round held for payment) */
export type UnsentLine = { order_item_id: string; name: string; units: number; held?: true };

/** the fixture's in-memory bills and its money rules, for the flows fixture (U2) only */
export interface FixtureInternals {
  bills: Map<string, FBill>;
  viewOf(b: FBill): DeskBill;
  rowOf(b: FBill): DeskRow;
  totalsAt(b: FBill, rateBp: number, cls: 'cash' | 'digital'): Totals;
  payment(b: FBill, mode_id: string, amount: number, tendered: number | null, by: string, at: number): DeskPayment;
  find(ref: BillRef): FBill | undefined;
  /** ⚠️ 05 v1.0.50 QD-3: a command made the bill row (a projected seat now has its id) */
  made(b: FBill): void;
  now(): number;
  scenario(): FixtureScenario;
  nextInvoiceRef(): { invoice_id: string; invoice_ref: string };
}

export function createFixtureDesk(o: FixtureOptions = {}): FixtureDesk {
  let scenario: FixtureScenario = o.scenario ?? 'normal';
  let now = o.now ?? Date.UTC(2026, 10, 28, 9, 4); // 2:04 PM PKT
  let invoiceNo = 419;
  let payNo = 0;
  let shown: Parameters<DeskData['showOnDisplay']>[0] = null;
  // ⚠️ 05 v1.0.50 S1: the branch's modes — the fixture's, plus any extra card methods
  const modes: PaymentModeRow[] = [...FIXTURE_MODES, ...(o.cardMethods ?? [])];
  const deviceName = o.deviceName ?? 'Counter 1';
  const log: Array<{ type: string; payload: unknown }> = [];
  const unsent = new Map<string, UnsentLine[]>();
  // ⚠️ 05 v1.0.77 QA17-F5 (02b DN-B61): fire = leave the unsent list; `keep` chooses the lines that stay
  const fireUnsent = (bill_id: string, keep: (l: UnsentLine) => boolean): void => {
    const left = (unsent.get(bill_id) ?? []).filter(keep);
    if (left.length === 0) unsent.delete(bill_id);
    else unsent.set(bill_id, left);
  };
  // ⚠️ 05 v1.0.50 S2: the bill holds (live 60 s after the last heartbeat); this desk is Sana on `deviceName`
  const holds = new Map<string, BillHold>();
  const blockOf = new Map<string, string>(); // PC-1: setBlock
  const buyerOf = new Map<string, { threshold_minor: number; waived?: boolean }>(); // BD-1: setBuyer
  const myDeviceId = o.deviceId ?? `dev-${deviceName.replace(/\W+/g, '').toLowerCase()}`;
  const liveHold = (b: FBill): BillHold | null => {
    const h = holds.get(b.bill_id);
    return h !== undefined && now <= h.last_seen + 60_000 && !b.closed ? h : null;
  };
  const heldElsewhere = (b: FBill) => {
    const h = liveHold(b);
    return h !== null && h.device_id !== myDeviceId ? fail<never>(409, 'BILL_HELD_ELSEWHERE', { device_name: h.device_name, staff_name: h.staff_name, since: h.since }) : null;
  };
  const holdHere = (b: FBill): BillHold => {
    const h = liveHold(b);
    const mine: BillHold = { device_id: myDeviceId, device_name: deviceName, staff_name: 'Sana', since: h !== null && h.device_id === myDeviceId ? h.since : now, last_seen: now };
    holds.set(b.bill_id, mine);
    return mine;
  };

  const bills = new Map<string, FBill>();
  const projected = new Set(o.projected ?? []);
  const idOf = (b: FBill): string | null => (projected.has(b.seed.id) ? null : b.bill_id);
  const seed = (s: Seed) => {
    const key = keyOf(s.id);
    const b: FBill = {
      seed: s,
      ref: s.type === 'dine_in' ? { seating_id: key } : { order_id: key },
      bill_id: `bill-${key}`,
      lines: linesFor(s),
      service_on: false,
      discount: null,
      payments: [],
      closed: false,
      invoice: null,
      opened_at: now - (s.kind === 'open' ? s.age : s.age + 25) * MIN,
      asked_at: s.kind === 'open' ? null : now - s.age * MIN,
    };
    if (s.partly) b.payments.push(payment(b, 'card', s.partly * 100, null, 'Sana'));
    bills.set(key, b);
  };
  const payment = (_b: FBill, mode_id: string, amount: number, tendered: number | null, by: string): DeskPayment => {
    const mode = modes.find((m) => m.mode_id === mode_id)!;
    return {
      payment_id: `pay-${++payNo}`,
      mode_id,
      mode_name: mode.name,
      direction: 'in',
      amount_minor: amount,
      tendered_minor: tendered,
      change_minor: tendered === null ? 0 : Math.max(0, tendered - amount),
      has_reference: mode_id !== 'cash',
      taken_by_name: by,
      taken_by_staff_id: by === 'Sana' ? 'staff-sana' : 'staff-other',
      reference: null,
    };
  };
  const reseed = () => {
    bills.clear();
    if (scenario === 'empty') return;
    for (const s of SEEDS) if (s.id !== '57' || scenario === 'search') seed(s);
    if (scenario === 'rush') for (const [id, type, age, amt, who] of RUSH_EXTRA) seed({ id, type, who, age, kind: type === 'dine_in' ? 'asked' : 'counter', amt });
  };
  reseed();

  const find = (ref: BillRef): FBill | undefined => {
    const v = Object.values(ref)[0] as string;
    return bills.get(v) ?? [...bills.values()].find((b) => b.bill_id === v);
  };

  const viewOf = (b: FBill): DeskBill => {
    const cash = totalsAt(b, 1600, 'cash');
    const digital = totalsAt(b, 500, 'digital');
    const lastMode = b.payments.at(-1)?.mode_id;
    const asPaid = lastMode !== undefined && lastMode !== 'cash' ? digital : cash;
    const paid = paidOf(b);
    const balance = Math.max(0, (b.payments.length ? asPaid : cash).total_minor - paid);
    const s = b.seed;
    const blocks: Array<{ reason: string; split_no: number | null; details: Record<string, unknown> }> = s.void ? [{ reason: 'void_pending', split_no: null, details: { count: 1 } }] : [];
    const set = blockOf.get(b.bill_id);
    if (set !== undefined && !b.closed) blocks.push({ reason: set, split_no: set === 'void_pending' ? null : 1, details: { reason: set, order_item_ids: [`${b.bill_id}-l0`] } });
    return {
      bill_id: idOf(b),
      state: b.closed ? 'closed' : paid > 0 ? 'partly_paid' : 'open',
      order_type: s.type,
      identifier: s.id,
      lines: b.lines.map(([units, name, base, tag], i) => ({
        order_item_id: `${b.bill_id}-l${i}`,
        order_id: tag === 'held' ? `${b.bill_id}-held` : `${b.bill_id}-o`, // ⚠️ 02b v1.0.38 S6b: a held round is its own order
        name,
        units,
        base_minor: base * 100,
        tax_profile_id: 'gst',
        tags: tag ? [tag] : [],
        added_after_close: false,
      })),
      splits: [
        {
          split_no: 1,
          state: b.closed ? 'closed' : 'open',
          plan: null,
          payments: b.payments,
          totals: { cash, digital, as_paid: asPaid },
          balance_minor: b.closed ? 0 : balance,
          dues: { cash_due_minor: Math.max(0, cash.total_minor - paid), card_due_minor: Math.max(0, digital.total_minor - paid), cash_refund_due_minor: 0, card_refund_due_minor: 0 },
          invoice: b.invoice === null ? null : { ...b.invoice, fiscal_number: 'PRA-7F3K-2291', fiscal_state: 'accepted' },
        },
      ],
      currency: { code: 'PKR', exponent: 2 },
      as_of_seq: 1,
      service_charge: { rate_bp: s.type === 'dine_in' ? 500 : 0, removed: !b.service_on },
      discount: b.discount === null ? null : { kind: 'amount', value: b.discount.minor, reason_code: b.discount.reason, frozen_minor: null, discount_minor: b.discount.minor },
      totals_default: cash,
      open_requests: s.waiting ? [{ kind: 'discount', alert_id: `alert-${b.bill_id}` }] : [],
      // ⚠️ 05 v1.0.81 QA21-5: a closed bill's receipt prints on the counter printer (its ack is the done screen's word to
      // move on); `print_failed` → not printed (paper out); `print_silent` → queued, no word from the printer
      prints:
        !b.closed || scenario === 'no_printer'
          ? []
          : scenario === 'print_failed'
            ? [{ job_id: 'job-1', doc_kind: 'receipt', state: 'failed', printer_name: 'Counter printer', last_error: 'paper_out' }]
            : [{ job_id: 'job-1', doc_kind: 'receipt', state: scenario === 'print_silent' ? 'waiting' : 'printed', printer_name: 'Counter printer', last_error: null }],
      blocks,
      reopen_count: 0,
      check_printed_at: b.asked_at,
      // ⚠️ 05 v1.0.50 S9: the last check bill print's total (an asked bill printed its check bill at its total then)
      check_bill: (b.check_total ??= b.asked_at === null ? null : cash.total_minor) === null ? null : { total_minor: b.check_total!, printed_at: b.asked_at ?? now },
      buyer: buyerOf.has(b.bill_id) ? { required: true, threshold_minor: buyerOf.get(b.bill_id)!.threshold_minor, waived: buyerOf.get(b.bill_id)!.waived === true } : { required: false, threshold_minor: null, waived: false },
      totals_by_mode: modes.map((m) => ({
        mode_id: m.mode_id,
        class: m.payment_class,
        tax_rate_bp: m.tax_rate_bp,
        total_minor: Math.max(0, (m.payment_class === 'cash' ? cash : digital).total_minor - paid),
      })),
      returns: [],
      hold: liveHold(b),
      asked_at: b.asked_at,
      waiter_name: s.type === 'dine_in' ? s.who : null,
      place_name: s.place && !/^\d/.test(s.place) ? s.place : null,
    };
  };

  const rowOf = (b: FBill): DeskRow => {
    const v = viewOf(b);
    const s = b.seed;
    const paid = paidOf(b);
    const cash = v.splits[0]!.totals.cash.total_minor;
    return {
      bill_id: idOf(b),
      seating_id: 'seating_id' in b.ref ? b.ref.seating_id : null,
      order_id: 'order_id' in b.ref ? b.ref.order_id : null,
      identifier: s.id,
      order_type: s.type,
      state: paid > 0 ? 'partly_paid' : 'open',
      total_default_minor: cash,
      paid_minor: paid,
      // as the hub: below 0 = to give back, at the rate it was paid
      due_minor: paid > v.splits[0]!.totals.as_paid.total_minor ? v.splits[0]!.totals.as_paid.total_minor - paid : Math.max(0, cash - paid),
      open_total_minor: cash,
      open_paid_minor: paid,
      check_printed_at: b.asked_at,
      opened_at: b.opened_at,
      open_minutes: Math.round((now - b.opened_at) / MIN),
      flagged: false,
      partly_paid: paid > 0,
      has_open_request: s.waiting === true,
      asked_at: b.asked_at,
      block_reasons: v.blocks.map((x) => x.reason).filter((x): x is DeskPrecheckReason => (PRECHECK as readonly string[]).includes(x)),
      phone_last4: s.phone ?? null,
      hold: liveHold(b),
      who_name: s.who,
      place_name: v.place_name,
      ready: s.ready === true,
      approved: false,
    };
  };

  const shiftView = (): DeskShift => ({
    shift_id: 'shift-sana',
    staff_name: 'Sana',
    state: 'open',
    is_drawer: true,
    opened_at: Date.UTC(2026, 10, 28, 7, 45),
    float_minor: 500_000,
    takings: [
      { mode_id: 'cash', mode_name: 'Cash', mode_kind: 'cash', payment_class: 'cash', in_minor: null, out_minor: null, change_minor: null, payments_count: 96, by: [] },
      { mode_id: 'card', mode_name: 'Card', mode_kind: 'card', payment_class: 'digital', in_minor: 4_820_000, out_minor: 0, change_minor: 0, payments_count: 36, by: [] },
    ],
    petty: [],
    open_advances_minor: 0,
    handovers: [],
    counted_minor: null,
    // ⚠️ 05 v1.0.55 QA5-22: the drawer's expected cash now (the drop dialog shows it and caps its quick amounts)
    expected_minor: scenario === 'drawer_20550' ? 2_055_000 : scenario === 'drop_prompt' ? 10_450_000 : null,
    variance_minor: null,
    drawer_name: deviceName,
    drawer_held_by: scenario === 'drawer_other' ? { staff_name: 'Ali' } : null,
    limits: { petty_cash_limit_minor: 500_000, advance_daily_cap_minor: 500_000, drawer_drop_limit_minor: 10_000_000 },
    drop_prompt: scenario === 'drop_prompt',
    cash_to_safe: { count: 0, amount_minor: 0, entries: [] },
    unverified: { count: 0, amount_minor: 0 },
    not_received_minor: 0, // ⚠️ 05 v1.0.50 S5
    bills_count: 132,
  });

  const api: FixtureDesk = {
    setScenario(s) {
      scenario = s;
      reseed();
    },
    setNow(ms) {
      now = ms;
    },
    lastShown: () => shown,
    sent: () => [...log],
    setBuyer(bill_id, o) {
      if (o === null) buyerOf.delete(bill_id);
      else buyerOf.set(bill_id, o);
    },
    setBlock(bill_id, reason) {
      if (reason === null) blockOf.delete(bill_id);
      else blockOf.set(bill_id, reason);
    },
    setUnsent(bill_id, lines) {
      if (lines.length === 0) unsent.delete(bill_id);
      else unsent.set(bill_id, lines);
    },
    unsentOf: (bill_id) => [...(unsent.get(bill_id) ?? [])],
    setServiceOn(bill_id, on) {
      const b = [...bills.values()].find((x) => x.bill_id === bill_id);
      if (b !== undefined) b.service_on = on;
    },
    setHold(bill_id, h) {
      if (h === null) holds.delete(bill_id);
      else holds.set(bill_id, h);
    },
    internals: () => ({
      bills,
      viewOf,
      rowOf,
      totalsAt,
      payment,
      find,
      made: (b) => void projected.delete(b.seed.id),
      now: () => now,
      scenario: () => scenario,
      nextInvoiceRef: () => {
        const n = invoiceNo++;
        return { invoice_id: `inv-${n}`, invoice_ref: `AC1-S000${n}` };
      },
    }),
    async openBills() {
      if (scenario === 'error') return fail(500, 'INTERNAL');
      // 'offline': the last read is shown "as of" (the desk is told the socket is down)
      const rows = [...bills.values()].filter((b) => !b.closed).map(rowOf);
      return ok({ bills: rows, as_of_seq: 1, read_at: now });
    },
    async bill(ref) {
      const b = find(ref);
      return b === undefined ? fail(404, 'BILL_NOT_FOUND') : ok(viewOf(b));
    },
    async paymentModes() {
      return ok(modes);
    },
    // ⚠️ 05 v1.0.50 S2: the bill hold
    async startPaying(p) {
      log.push({ type: 'StartPaying', payload: p });
      const b = find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      if (b.closed) return fail(409, 'BILL_NOT_OPEN', { bill_id: b.bill_id, state: 'closed' });
      const held = heldElsewhere(b);
      if (held !== null) return held;
      return ok({ bill_id: b.bill_id, hold: holdHere(b) });
    },
    // ⚠️ 02b v1.0.38 §6.6a S6b: Send on a held round — its lines lose the tag
    // ⚠️ 05 v1.0.77 QA17-F5 (02b DN-B61): the pay prompt's Send now (`at_pay`) fires the round at once; any other Send
    // plans it (its lines stay unsent, no longer held: a later Paid leaves them be)
    async sendHeldOrder(p) {
      log.push({ type: 'SendHeldOrder', payload: p });
      for (const b of bills.values()) {
        if (p.order_id !== `${b.bill_id}-held`) continue;
        if (b.closed) return fail(409, 'BILL_NOT_OPEN', { bill_id: null, state: 'closed' });
        const had = b.lines.some((l) => l[3] === 'held') || (unsent.get(b.bill_id) ?? []).some((l) => l.held === true);
        b.lines = b.lines.map((l) => (l[3] === 'held' ? [l[0], l[1], l[2]] : l));
        if (p.at_pay === true) fireUnsent(b.bill_id, (l) => l.held !== true);
        else if (unsent.has(b.bill_id)) unsent.set(b.bill_id, unsent.get(b.bill_id)!.map(({ order_item_id, name, units }) => ({ order_item_id, name, units })));
        return ok({ order_id: p.order_id, sent: had });
      }
      return fail(404, 'ORDER_NOT_FOUND', { order_id: p.order_id });
    },
    async stopPaying(p) {
      log.push({ type: 'StopPaying', payload: p });
      const h = holds.get(p.bill_id);
      const mine = h !== undefined && h.device_id === myDeviceId;
      if (mine) holds.delete(p.bill_id);
      return ok({ bill_id: p.bill_id, changed: mine });
    },
    async takeOverBill(p) {
      log.push({ type: 'TakeOverBill', payload: p });
      const b = [...bills.values()].find((x) => x.bill_id === p.bill_id);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      holds.delete(b.bill_id);
      return ok({ bill_id: b.bill_id, hold: holdHere(b) });
    },
    async shift() {
      if (scenario === 'no_shift') return fail(404, 'SHIFT_NOT_FOUND');
      return ok(shiftView());
    },
    async billsToday() {
      const rows = [...bills.values()]
        .filter((b) => b.closed)
        .map((b) => {
          const v = viewOf(b);
          return {
            bill_id: b.bill_id,
            seating_id: 'seating_id' in b.ref ? b.ref.seating_id : null,
            order_id: 'order_id' in b.ref ? b.ref.order_id : null,
            state: 'paid' as const,
            identifier: b.seed.id,
            order_type: b.seed.type,
            table_name: b.seed.type === 'dine_in' ? b.seed.id.slice(1) : null,
            token: b.seed.type === 'takeaway' ? Number(b.seed.id) : null,
            plate: b.seed.type === 'parking' ? b.seed.id : null,
            customer_first_name: b.seed.type === 'dine_in' ? null : b.seed.who,
            phone_last4: b.seed.phone ?? null,
            opened_at: b.opened_at,
            closed_at: now,
            total_minor: v.splits[0]!.totals.as_paid.total_minor,
            paid_minor: paidOf(b),
            methods: b.payments.map((p) => ({ mode_id: p.mode_id, name: p.mode_name, amount_minor: p.amount_minor })),
            invoices: b.invoice === null ? [] : [{ ...b.invoice, fiscal_number: 'PRA-7F3K-2291', split_no: 1 }],
            taken_by_name: 'Sana',
            reopen_count: 0,
            reprint_count: 0,
            returned_minor: 0,
          };
        });
      return ok({ data: rows, next_cursor: null });
    },
    async billByCode(code) {
      const c = code.trim().toUpperCase().replace(/^POSB:/, '');
      const hit = [...bills.values()].find((b) => `${'seating_id' in b.ref ? 'S' : 'K'}${b.bill_id.slice(-8).toUpperCase()}` === c);
      if (hit === undefined) return fail(404, 'BILL_CODE_NOT_FOUND', { code });
      return ok({ bill_ref: hit.ref, bill_id: hit.bill_id, state: 'open', identifier: hit.seed.id });
    },
    async advancesToday(staff_id) {
      return ok({ staff_id, used_minor: 100_000, cap_minor: 500_000, left_minor: 400_000, open_requests: 0, open_advances: [] });
    },
    async toVerify() {
      return ok({ data: [], next_cursor: null });
    },
    async cardSettlement() {
      return ok([{ mode_id: 'card', name: 'Card', pos_total_minor: 4_820_000, typed_total_minor: null, difference_minor: null, flagged: false }]);
    },
    async moneyFlags() {
      return ok([]);
    },

    async addPayment(p: AddPaymentPayload) {
      log.push({ type: 'AddPayment', payload: p });
      const b = find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      // 05 v1.0.44 DB-39: the hub's refusal names who closed it, when and on which device
      if (scenario === 'paid_elsewhere') return fail(409, 'BILL_NOT_OPEN', { bill_id: b.bill_id, state: 'closed', by_staff_name: 'Ali', at: now - 1 * MIN, device_name: 'Counter 2' });
      if (scenario === 'paid_elsewhere_unknown') return fail(409, 'BILL_NOT_OPEN', { bill_id: b.bill_id, state: 'closed', by_staff_name: null, at: null, device_name: null });
      if (scenario === 'error') return fail(500, 'INTERNAL');
      // ⚠️ 05 v1.0.48 QB-1: a bill closed on another counter
      if (b.closed) return fail(409, 'BILL_NOT_OPEN', { bill_id: b.bill_id, state: 'closed', by_staff_name: 'Ali', at: now, device_name: 'Counter 2' });
      const held = heldElsewhere(b);
      if (held !== null) return held;
      holdHere(b); // ⚠️ 05 v1.0.50 S2: AddPayment starts the hold implicitly
      const mode = modes.find((m) => m.mode_id === p.mode_id);
      if (mode === undefined) return fail(404, 'PAYMENT_MODE_NOT_FOUND');
      if (mode.payment_class === 'cash' && scenario === 'drawer_other') return fail(409, 'SHIFT_NOT_OPEN', { reason: 'drawer_of_other', staff_name: 'Ali' });
      if (p.amount_minor < 1) return fail(400, 'VALIDATION_FAILED', { field: 'amount_minor' });
      if (mode.reference_required && (p.reference ?? '').trim() === '') return fail(422, 'PAYMENT_REFERENCE_REQUIRED');
      if (mode.reference_pattern !== null && p.reference !== undefined && !new RegExp(mode.reference_pattern).test(p.reference.trim().toUpperCase()))
        return fail(422, 'PAYMENT_REFERENCE_INVALID', { pattern: mode.reference_pattern });
      const due = viewOf(b).totals_by_mode.find((m) => m.mode_id === p.mode_id)!.total_minor ?? 0;
      if (p.expected_due_minor !== due || scenario === 'total_changed') return fail(409, 'BILL_DUE_CHANGED', { due_minor: due + (scenario === 'total_changed' ? 28_600 : 0) });
      const tendered = p.tendered_minor ?? null;
      if (tendered !== null && tendered - p.amount_minor > 500_000 && p.tender_confirmed !== true)
        return fail(422, 'TENDER_CONFIRM_REQUIRED', { change_minor: tendered - p.amount_minor, max_change_minor: 500_000 });
      const pay = payment(b, p.mode_id, p.amount_minor, tendered, 'Sana');
      pay.reference = p.reference === undefined ? null : mode.kind === 'card' ? p.reference.trim().toUpperCase() : p.reference.trim();
      b.payments.push(pay);
      const v = viewOf(b);
      const res: AddPaymentResult = {
        bill_id: b.bill_id,
        payment_id: pay.payment_id,
        split_no: 1,
        totals: { as_paid: v.splits[0]!.totals.as_paid },
        balance_minor: v.splits[0]!.balance_minor,
        card_due_minor: v.splits[0]!.dues!.card_due_minor,
        cash_due_minor: v.splits[0]!.dues!.cash_due_minor,
        card_refund_due_minor: 0,
        cash_refund_due_minor: 0,
        rounding_minor: v.splits[0]!.totals.as_paid.rounding_minor,
        change_due_minor: pay.change_minor,
      };
      return ok(res);
    },
    async closeSplit(p) {
      log.push({ type: 'CloseSplit', payload: p });
      const b = find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      const held = heldElsewhere(b);
      if (held !== null) return held;
      // ⚠️ 05 v1.0.50 S6: the close of a dine-in / parking bill fires its round held for payment (a paid-first one
      // keeps them); ⚠️ 05 v1.0.77 QA17-F5 (02b DN-B61): a planned line keeps its fire time
      if (b.seed.type !== 'takeaway') fireUnsent(b.bill_id, (l) => l.held !== true);
      const v = viewOf(b);
      if (p.expected_total_minor !== v.splits[0]!.totals.as_paid.total_minor) return fail(409, 'BILL_TOTAL_CHANGED', { total_minor: v.splits[0]!.totals.as_paid.total_minor });
      if (v.splits[0]!.balance_minor > 0) return fail(409, 'BILL_BALANCE_DUE', { balance_minor: v.splits[0]!.balance_minor });
      if (v.blocks.length > 0) return fail(409, 'BILL_CLOSE_BLOCKED', { reason: v.blocks[0]!.reason, ...v.blocks[0]!.details });
      const buyer = v.buyer;
      if (buyer.required && !buyer.waived && p.buyer === undefined) return fail(409, 'BUYER_ID_REQUIRED', { threshold_minor: buyer.threshold_minor, net_minor: v.splits[0]!.totals.as_paid.total_minor, accepted_types: ['CNIC', 'NTN'] });
      b.closed = true;
      b.invoice = { invoice_id: `inv-${invoiceNo}`, invoice_ref: `AC1-S000${invoiceNo++}` };
      return ok({
        invoice_id: b.invoice.invoice_id,
        invoice_ref: b.invoice.invoice_ref,
        total_minor: v.splits[0]!.totals.as_paid.total_minor,
        change_minor: b.payments.reduce((a, x) => a + x.change_minor, 0),
        bill_state: 'closed',
        receipt: scenario === 'no_printer' ? { job_id: null, printer_name: null } : { job_id: 'job-1', printer_name: 'Counter printer' },
        fiscal_state: 'pending',
      });
    },
    async removePayment(p) {
      for (const b of bills.values()) {
        const i = b.payments.findIndex((x) => x.payment_id === p.payment_id);
        if (i < 0) continue;
        const pay = b.payments[i]!;
        const held = heldElsewhere(b);
        if (held !== null) return held;
        // ⚠️ 05 v1.0.50 S3 (was the 2-minute cash undo): Sana's own `in` on an open bill goes at once
        if (pay.taken_by_staff_id === 'staff-sana' && pay.direction === 'in' && !b.closed) {
          b.payments.splice(i, 1);
          return ok({ payment_id: p.payment_id });
        }
        return ok({ payment_id: p.payment_id, pending: { alert_id: `alert-rm-${p.payment_id}` } });
      }
      return fail(404, 'PAYMENT_NOT_FOUND');
    },
    // ⚠️ 05 v1.0.50 S7: the cashier's removal is a manager request (every bill; the charge stays until approved)
    async removeServiceCharge(p) {
      log.push({ type: 'RemoveServiceCharge', payload: p });
      const b = find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      if (!b.service_on) return fail(409, 'SERVICE_CHARGE_NOT_APPLIED', { bill_id: b.bill_id });
      return ok({ bill_id: b.bill_id, pending: { alert_id: `alert-sc-${b.bill_id}` } });
    },
    // ⚠️ 05 v1.0.74 QA16-10: a manager's Undo a free item is done at once (the comp tag leaves the line)
    async removeComp(p) {
      log.push({ type: 'RemoveComp', payload: p });
      const b = [...bills.values()].find((x) => x.lines.some((l, i) => `${x.bill_id}-l${i}` === p.order_item_id && l[3] === 'comp'));
      if (b === undefined) return fail(404, 'ORDER_NOT_FOUND', { order_item_id: p.order_item_id });
      b.lines = b.lines.map((l, i) => (`${b.bill_id}-l${i}` === p.order_item_id ? [l[0], l[1], l[2]] : l));
      return ok({});
    },
    async applyDiscount(p) {
      const b = find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      // OA-7: every discount asks a manager
      b.seed = { ...b.seed, waiting: true };
      return ok({ bill_id: b.bill_id, pending: { alert_id: `alert-${b.bill_id}` } });
    },
    async printCheckBill(p) {
      log.push({ type: 'PrintCheckBill', payload: p });
      // ⚠️ 05 v1.0.50 S9: the print records the bill's total now
      const pb = find(p.bill_ref);
      if (pb !== undefined) pb.check_total = viewOf(pb).totals_default.total_minor;
      return ok({ printed: true, job_id: 'job-check', printer_name: 'Counter printer' });
    },
    async printBillDocument() {
      return ok({ printed: true, job_id: 'job-reprint', printer_name: 'Counter printer' });
    },
    async openShift(p) {
      scenario = 'normal';
      if (p.float_minor < 0) return fail(400, 'VALIDATION_FAILED');
      return ok({ shift_id: 'shift-sana', opened_at: now });
    },
    showOnDisplay(p) {
      shown = p;
    },
  };
  return api;
}
