import type { BillViewSplit, SetSplitsPayload, Totals } from '../../billing/contracts';
import { createFixtureDesk, FIXTURE_MODES, type FBill, type FixtureDesk, type FixtureOptions } from './desk-fake';
import type { AddPaymentPayload, AdvancesToday, DeskTodayRow, DeskBill, DeskPayment, DeskSplit, HubResult } from '../data/types';
import type { ApprovalFacts, DeskMe, FlowBill, FlowPayment, FlowRequestKind, FlowReturn, FlowsData, PettyPayload, RequestAnswer } from '../data/flows-types';

// PHASE 1 FIXTURE (lane U2, 05 v1.0.43 DU-4, DU-15 – DU-19; deleted in PHASE 2 with fixture.ts): the flows on the same
// in-memory desk as fixture.ts (frames' data, 2:04 PM, Sana on the drawer). It answers the flow calls the way 05
// v1.0.41 / v1.0.40 say the hub will — every discount, reopen, return, advance, settle, drop and non-undo payment
// removal is a request a manager answers on their phone (`approve` / `reject` here stand in for that phone). Each
// answer that today's hub does not give is marked with its row (FIXTURE DB-n / UI gap U-n).

const MIN = 60_000;
const ok = <T>(data: T): HubResult<T> => ({ ok: true, data });
const fail = <T>(status: number, code: string, details: Record<string, unknown> = {}): HubResult<T> => ({ ok: false, error: { kind: 'api', status, code, details } });

/** the frames' states a shot or a test starts from */
export type FlowsScenario = 'none' | 'paid_today' | 'mixed' | 'reopened' | 'returned' | 'returned_reopened';

export interface FlowsFixtureOptions extends FixtureOptions {
  flows?: FlowsScenario;
}

export interface FlowsFixtureDesk extends FixtureDesk, FlowsData {
  /** the manager says yes on their phone (the newest open request when no id is given) */
  approve(alert_id?: string): void;
  reject(alert_id?: string): void;
  openRequests(): Array<{ alert_id: string; kind: FlowRequestKind }>;
  /** the waiter takes a line off a reopened bill (ordering, outside the desk): ReopenGiveBack */
  removeLine(identifier: string, name: string): void;
  lastDrawer(): { reason_code: string; note?: string } | null;
  lastScreen(): string | null;
}

/** FIXTURE (frames_flows.py PAID): today's paid bills before T7 — [id, type, invoice no., minutes ago, mode, total, by] */
const PAID: Array<[string, 'dine_in' | 'takeaway' | 'parking', number, number, 'cash' | 'card', number, string, string?, string?]> = [
  ['48', 'takeaway', 418, 2, 'card', 1210, 'Sana', 'Saima', '8812'],
  ['T10', 'dine_in', 417, 3, 'card', 3890, 'Sana'],
  ['LEB 118', 'parking', 416, 6, 'cash', 990, 'Sana'],
  ['47', 'takeaway', 415, 7, 'cash', 640, 'Ali'],
  ['T5', 'dine_in', 414, 9, 'cash', 2730, 'Ali'],
  ['T1', 'dine_in', 413, 13, 'card', 4410, 'Ali'],
];

/** FIXTURE (core.py): the people on the sign-in roster; Sana is signed in */
const ME: DeskMe = { staff_id: 'staff-sana', name: 'Sana' };
const PEOPLE = [
  { staff_id: 'staff-ali', name: 'Ali' },
  { staff_id: 'staff-nadia', name: 'Nadia' },
  { staff_id: 'staff-kamran', name: 'Kamran' },
  { staff_id: 'staff-usman', name: 'Usman' },
  ME,
];
/** FIXTURE: the managers who answer a money request (holders of the approval right) */
const ANSWERERS = [
  { staff_id: 'staff-imran', name: 'Imran' },
  { staff_id: 'staff-nadia', name: 'Nadia' },
];
/** FIXTURE (settings `petty_categories`, `discount_reasons`; the 05 defaults' codes) */
const CATEGORIES = [
  { category_id: 'ice', name: 'Ice' },
  { category_id: 'supplies', name: 'Supplies' },
  { category_id: 'gas', name: 'Gas cylinder' },
  { category_id: 'transport', name: 'Rickshaw / fuel' },
  { category_id: 'utilities', name: 'Bills' },
  { category_id: 'other', name: 'Other' },
];
const REASONS = [
  { code: 'regular', label: 'Regular customer' },
  { code: 'staff', label: 'Staff' },
  { code: 'owner_guest', label: 'Owner guest' },
  { code: 'complaint', label: 'Complaint' },
  { code: 'round_off', label: 'Round off' },
  { code: 'other', label: 'Other' },
];
/** FIXTURE (01d answer facts, UI gap U-6): the manager who answers, and from which device */
const MANAGER: Omit<ApprovalFacts, 'at'> = { by_name: 'Imran', device_name: 'Imran’s phone' };

interface Req {
  alert_id: string;
  kind: FlowRequestKind;
  state: RequestAnswer['state'];
  raised_at: number;
  answered_at: number | null;
  apply: () => void;
  undo?: () => void;
}

interface SplitPart {
  split_no: number;
  cash: Totals;
  digital: Totals;
  plan: BillViewSplit['plan'];
  payments: DeskPayment[];
  closed: boolean;
  invoice: { invoice_id: string; invoice_ref: string } | null;
}

/** a share of a Totals: every figure floor-shared to whole rupees, the last share takes the remainder (05 v1.0.36) */
function shareTotals(t: Totals, k: number, n: number): Totals {
  const part = (v: number) => {
    const each = Math.floor(v / n / 100) * 100;
    return k < n ? each : v - each * (n - 1);
  };
  const tax = t.taxes.map((x) => ({ ...x, base_minor: part(x.base_minor), tax_minor: part(x.tax_minor) }));
  const total = part(t.total_minor);
  const sub = part(t.subtotal_minor);
  const disc = part(t.discount_minor);
  const svc = part(t.service_charge_minor);
  return { subtotal_minor: sub, discount_minor: disc, service_charge_minor: svc, taxes: tax, rounding_minor: total - (sub - disc + svc) - tax.reduce((a, x) => a + x.tax_minor, 0), total_minor: total };
}

/** a share of a Totals by an amount (By amount): the cash share is the asked amount, the digital share in proportion */
function amountTotals(t: Totals, share: number, whole: number): Totals {
  const r = whole === 0 ? 0 : share / whole;
  const tax = t.taxes.map((x) => ({ ...x, base_minor: Math.round(x.base_minor * r), tax_minor: Math.round(x.tax_minor * r) }));
  const total = Math.round((t.total_minor * r) / 100) * 100;
  return { ...t, subtotal_minor: Math.round(t.subtotal_minor * r), discount_minor: Math.round(t.discount_minor * r), service_charge_minor: Math.round(t.service_charge_minor * r), taxes: tax, rounding_minor: 0, total_minor: total };
}

export function createFlowsFixture(o: FlowsFixtureOptions = {}): FlowsFixtureDesk {
  const base = createFixtureDesk(o);
  const I = base.internals();
  const flows: FlowsScenario = o.flows ?? 'none';

  let alertNo = 0;
  let creditNo = 31;
  let returnNo = 0;
  let entryNo = 0;
  const reqs = new Map<string, Req>();
  const approved = new Set<string>(); // bill ids whose discount was just approved (D-2 "Approved")
  const paidAt = new Map<string, number>(); // bill_id → closed_at
  // ⚠️ 05 v1.0.50 QD-11 (R3-12): bill_id → its live sale invoice's total, as the hub's bills-today `total_minor` (set at
  // each close: a close after a reopen issues the new, smaller invoice; a return alone credits it, the invoice stays)
  const invTotal = new Map<string, number>();
  const closedNow = (b: FBill, at: number) => {
    paidAt.set(b.bill_id, at);
    invTotal.set(b.bill_id, paidOf(b));
  };
  const paymentAt = new Map<string, number>(); // payment_id → recorded_at (UI gap U-7)
  const reprints = new Map<string, number>(); // bill_id → reprints done (DB-16: the receipt's print jobs beyond the first; ⚠️ 05 v1.0.48 QB-17: 0 for a bill never reprinted, as the hub)
  const reopenCount = new Map<string, number>();
  const reopened = new Map<string, NonNullable<FlowBill['reopened']>>();
  const struck = new Map<string, Array<{ at: number; line: FBill['lines'][number] }>>(); // bill_id → lines off (DB-12 / DB-25)
  const returns = new Map<string, FlowReturn[]>();
  const splits = new Map<string, SplitPart[]>();
  const advances: Array<{ entry_id: string; staff_id: string; amount_minor: number; recorded_at: number; settled: boolean }> = [];
  let drawer: { reason_code: string; note?: string } | null = null;
  let screen: string | null = null;

  const now = () => I.now();
  const raise = (kind: FlowRequestKind, apply: () => void, undo?: () => void): string => {
    const alert_id = `alert-${kind}-${++alertNo}`;
    reqs.set(alert_id, { alert_id, kind, state: 'pending', raised_at: now(), answered_at: null, apply, ...(undo ? { undo } : {}) });
    return alert_id;
  };
  const facts = (): ApprovalFacts => ({ ...MANAGER, at: now() });
  const billById = (bill_id: string) => [...I.bills.values()].find((b) => b.bill_id === bill_id);
  const paidOf = (b: FBill) => b.payments.reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);

  // ---- seed: today's paid bills (DB-11) and the scenario's state
  const seedPaid = () => {
    for (const [id, type, inv, ago, mode, amt, by, customer, phone] of PAID) {
      const key = `paid-${inv}`;
      const rate = mode === 'cash' ? 1.16 : 1.05;
      const baseR = Math.round(amt / rate);
      const b: FBill = {
        seed: { id, type, who: customer ?? by, age: ago, kind: 'counter', amt, ...(phone ? { phone } : {}) },
        ref: type === 'dine_in' ? { seating_id: key } : { order_id: key },
        bill_id: `bill-${key}`,
        lines: [
          [1, type === 'takeaway' ? 'Chicken Tikka' : 'Chicken Karahi · Half', Math.round(baseR * 0.7)],
          [2, 'Naan', baseR - Math.round(baseR * 0.7)],
        ],
        service_on: false,
        discount: null,
        payments: [],
        closed: true,
        invoice: { invoice_id: `inv-${inv}`, invoice_ref: `AC1-S000${inv}` },
        opened_at: now() - (ago + 40) * MIN,
        asked_at: null,
      };
      const total = I.totalsAt(b, mode === 'cash' ? 1600 : 500, mode === 'cash' ? 'cash' : 'digital').total_minor;
      const p = I.payment(b, mode, total, null, by, now() - ago * MIN);
      b.payments.push(p);
      paymentAt.set(p.payment_id, now() - ago * MIN);
      closedNow(b, now() - ago * MIN);
      I.bills.set(key, b);
    }
    const t7 = [...I.bills.values()].find((b) => b.seed.id === 'T7' && !b.closed);
    if (t7 === undefined) return;
    if (flows === 'paid_today' || flows === 'reopened' || flows === 'returned' || flows === 'returned_reopened') {
      // T7 paid in cash at 2:04 PM: Rs 6,624, customer gave Rs 10,000 (DeskPaid)
      const total = I.totalsAt(t7, 1600, 'cash').total_minor;
      const p = I.payment(t7, 'cash', total, 1_000_000, 'Sana', now());
      t7.payments.push(p);
      paymentAt.set(p.payment_id, now());
      t7.closed = true;
      t7.invoice = I.nextInvoiceRef();
      closedNow(t7, now());
      if (flows === 'reopened') {
        t7.closed = false;
        reopenCount.set(t7.bill_id, 1);
        reopened.set(t7.bill_id, { credit_invoice_ref: `AC1-C0000${creditNo++}`, approved: { ...MANAGER, at: now() + 5 * MIN } });
        strike(t7, 'Paye');
      }
      if (flows === 'returned') doReturn(t7, [{ name: 'Paye', units: 1 }], 'cold', { ...MANAGER, at: now() + 5 * MIN });
      // ⚠️ 05 v1.0.47 QA-2 / F37 (the QA's T13): a return given back, then the bill reopened — the money on the bill is
      // its new total, so the due is Rs 0
      if (flows === 'returned_reopened') {
        doReturn(t7, [{ name: 'Paye', units: 1 }], 'cold', { ...MANAGER, at: now() + 2 * MIN });
        const r = returns.get(t7.bill_id)![0]!;
        r.refunded = true;
        const out = I.payment(t7, 'cash', r.credit_minor, null, 'Sana', now() + 3 * MIN);
        out.direction = 'out';
        t7.payments.push(out);
        paymentAt.set(out.payment_id, now() + 3 * MIN);
        t7.closed = false;
        reopenCount.set(t7.bill_id, 1);
        reopened.set(t7.bill_id, { credit_invoice_ref: `AC1-C0000${creditNo++}`, approved: { ...MANAGER, at: now() + 5 * MIN } });
      }
    }
    if (flows === 'mixed') {
      // part card (a wrong 5-character code) at 2:05 taken by Ali, part own cash at 2:06 (⚠️ 05 v1.0.50 S3: Sana's own
      // part payment goes with one tap; Ali's card — the wrong code — asks a manager to fix)
      const card = I.payment(t7, 'card', 300_000, null, 'Ali', now() - 98_000);
      card.reference = '48K29';
      const cash = I.payment(t7, 'cash', 100_000, 100_000, 'Sana', now() - 38_000);
      t7.payments.push(card, cash);
      paymentAt.set(card.payment_id, now() - 98_000);
      paymentAt.set(cash.payment_id, now() - 38_000);
    }
  };
  const strike = (b: FBill, name: string) => {
    const i = b.lines.findIndex((l) => l[1] === name);
    if (i < 0) return;
    const [line] = b.lines.splice(i, 1);
    struck.set(b.bill_id, [...(struck.get(b.bill_id) ?? []), { at: i, line: line! }]);
  };
  const doReturn = (b: FBill, lines: Array<{ name: string; units: number }>, reason: string, by: ApprovalFacts) => {
    const mode = b.payments.find((p) => p.direction === 'in')?.mode_id ?? 'cash';
    const rate = mode === 'cash' ? 1600 : 500;
    const cls = mode === 'cash' ? 'cash' : 'digital';
    const before = I.totalsAt(b, rate, cls).total_minor;
    const ids: Array<{ order_item_id: string; units: number }> = [];
    for (const l of lines) {
      const i = b.lines.findIndex((x) => x[1] === l.name);
      if (i < 0) continue;
      ids.push({ order_item_id: `${b.bill_id}-l${i}`, units: l.units });
      strike(b, l.name);
    }
    const credit = before - I.totalsAt(b, rate, cls).total_minor;
    returns.set(b.bill_id, [
      ...(returns.get(b.bill_id) ?? []),
      { return_id: `ret-${++returnNo}`, credit_invoice_id: `inv-credit-${creditNo}`, credit_invoice_ref: `AC1-C0000${creditNo++}`, credit_minor: credit, refunds: [{ mode_id: mode, amount_minor: credit }], refunded: false, at: by.at, lines: ids, reason_code: reason, approved: by },
    ]);
  };
  const reseed = () => {
    reqs.clear();
    approved.clear();
    splits.clear();
    returns.clear();
    struck.clear();
    reopened.clear();
    advances.length = 0;
    if (I.scenario() === 'empty') return;
    seedPaid();
    // DB-18: Ali took Rs 1,000 at 1:10 PM, not settled yet
    advances.push({ entry_id: 'adv-ali-1', staff_id: 'staff-ali', amount_minor: 100_000, recorded_at: now() - 54 * MIN, settled: false });
  };
  reseed();

  // ---- the bill view: + splits, struck lines, returns, recorded_at, dues of a refund, mixed dues (DB-2)
  const splitView = (b: FBill, parts: SplitPart[]): Pick<DeskBill, 'splits' | 'totals_by_mode'> => {
    const out: DeskSplit[] = parts.map((s) => {
      const paid = s.payments.reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);
      const asPaid = s.payments.at(-1) && s.payments.at(-1)!.mode_id !== 'cash' ? s.digital : s.cash;
      const cashDue = Math.max(0, s.cash.total_minor - paid);
      const cardDue = Math.max(0, s.digital.total_minor - paid);
      return {
        split_no: s.split_no,
        state: s.closed ? 'closed' : 'open',
        plan: s.plan,
        payments: s.payments.map(withAt),
        totals: { cash: s.cash, digital: s.digital, as_paid: asPaid },
        balance_minor: s.closed ? 0 : Math.max(0, (s.payments.length ? asPaid : s.cash).total_minor - paid),
        dues: { cash_due_minor: s.closed ? 0 : cashDue, card_due_minor: s.closed ? 0 : cardDue, cash_refund_due_minor: 0, card_refund_due_minor: 0 },
        dues_by_mode: FIXTURE_MODES.map((m) => ({ mode_id: m.mode_id, due_minor: s.closed ? 0 : m.payment_class === 'cash' ? cashDue : cardDue, refund_due_minor: 0 })),
        invoice: s.invoice === null ? null : { ...s.invoice, fiscal_number: 'PRA-7F3K-2291', fiscal_state: 'accepted' },
      };
    });
    const open = out.find((s) => s.state === 'open');
    return {
      splits: out,
      totals_by_mode: FIXTURE_MODES.map((m) => ({ mode_id: m.mode_id, class: m.payment_class, tax_rate_bp: m.tax_rate_bp, total_minor: open?.dues_by_mode?.find((d) => d.mode_id === m.mode_id)?.due_minor ?? 0 })),
    };
  };
  const withAt = (p: DeskPayment): FlowPayment => ({ ...p, recorded_at: paymentAt.get(p.payment_id) ?? null });

  const view = (b: FBill): FlowBill => {
    const v = I.viewOf(b) as FlowBill;
    // DB-12 / DB-25: a line off the bill (returned, or taken off a reopened bill) stays on it struck
    const off = struck.get(b.bill_id) ?? [];
    if (off.length > 0) {
      const lines = [...v.lines];
      for (const s of off) {
        const [units, name, baseR] = s.line;
        lines.splice(Math.min(s.at, lines.length), 0, { order_item_id: `${b.bill_id}-l${s.at}`, order_id: `${b.bill_id}-o`, name, units, base_minor: baseR * 100, tax_profile_id: 'gst', tags: [], added_after_close: false, returned_units: units });
      }
      v.lines = lines;
    }
    v.returns = returns.get(b.bill_id) ?? [];
    v.reopen_count = reopenCount.get(b.bill_id) ?? 0;
    v.reopened = reopened.get(b.bill_id) ?? null;
    const parts = splits.get(b.bill_id);
    if (parts !== undefined) Object.assign(v, splitView(b, parts));
    else {
      v.splits = v.splits.map((s) => ({ ...s, payments: s.payments.map(withAt) }));
      const s = v.splits[0]!;
      const paid = paidOf(b);
      // a reopened bill paid more than its new total: give back (§3.10 pay-out)
      if (!b.closed && paid > s.totals.cash.total_minor && s.dues !== undefined) {
        s.dues = { ...s.dues, cash_refund_due_minor: paid - s.totals.cash.total_minor, card_refund_due_minor: Math.max(0, paid - s.totals.digital.total_minor) };
        // ⚠️ 05 v1.0.103 D-14: any rated mode may give the whole difference back (the hub's dues_by_mode)
        s.dues_by_mode = FIXTURE_MODES.map((m) => ({ mode_id: m.mode_id, due_minor: 0, refund_due_minor: paid - s.totals.cash.total_minor }));
        s.balance_minor = 0;
      }
      // FIXTURE DB-2 (4): payments in both classes — each mode's due on the base still owed, at that mode's rate
      const classes = new Set(b.payments.map((p) => (p.mode_id === 'cash' ? 'cash' : 'digital')));
      if (!b.closed && classes.size > 1) {
        const owed = s.totals.cash.total_minor / 1.16 - b.payments.reduce((a, p) => a + p.amount_minor / (p.mode_id === 'cash' ? 1.16 : 1.05), 0);
        v.totals_by_mode = v.totals_by_mode.map((m) => ({ ...m, total_minor: Math.max(0, Math.ceil((owed * (1 + (m.tax_rate_bp ?? 0) / 10_000)) / 100) * 100) }));
      }
    }
    return v;
  };

  const advancesOf = (staff_id: string): AdvancesToday => {
    const cap = 500_000;
    const mine = advances.filter((a) => a.staff_id === staff_id);
    const open = [...reqs.values()].filter((r) => r.kind === 'petty_cash' && r.state === 'pending' && (r as Req & { adv?: { staff_id: string; amount: number } }).adv?.staff_id === staff_id);
    const used = mine.reduce((a, x) => a + x.amount_minor, 0) + open.reduce((a, r) => a + ((r as Req & { adv?: { amount: number } }).adv?.amount ?? 0), 0);
    const name = PEOPLE.find((p) => p.staff_id === staff_id)?.name ?? '';
    return {
      staff_id,
      used_minor: used,
      cap_minor: cap,
      left_minor: Math.max(0, cap - used),
      open_requests: open.length,
      open_advances: mine.filter((a) => !a.settled).map((a) => ({ entry_id: a.entry_id, amount_minor: a.amount_minor, recorded_at: a.recorded_at, recipient_name: name })),
    };
  };

  const answer = (alert_id: string | undefined, yes: boolean) => {
    const r = alert_id !== undefined ? reqs.get(alert_id) : [...reqs.values()].reverse().find((x) => x.state === 'pending');
    if (r === undefined || r.state !== 'pending') return;
    r.state = yes ? 'approved' : 'rejected';
    r.answered_at = now();
    if (yes) r.apply();
    else r.undo?.();
  };

  const api: FlowsFixtureDesk = {
    ...base,
    setScenario(s) {
      base.setScenario(s);
      reseed();
    },
    approve: (id) => answer(id, true),
    reject: (id) => answer(id, false),
    openRequests: () => [...reqs.values()].filter((r) => r.state === 'pending').map((r) => ({ alert_id: r.alert_id, kind: r.kind })),
    removeLine(identifier, name) {
      const b = [...I.bills.values()].find((x) => x.seed.id === identifier && !x.closed);
      if (b) strike(b, name);
    },
    lastDrawer: () => drawer,
    lastScreen: () => screen,

    // ---- DeskData, with the flows' state on top
    async openBills() {
      const r = await base.openBills();
      if (!r.ok) return r;
      return ok({
        ...r.data,
        bills: r.data.bills.map((row) => {
          const b = row.bill_id === null ? undefined : billById(row.bill_id);
          const v = b === undefined ? null : view(b);
          const due = v === null || row.due_minor < 0 ? row.due_minor : (v.totals_by_mode.find((m) => m.mode_id === 'cash')?.total_minor ?? row.due_minor);
          return { ...row, due_minor: due, approved: row.bill_id !== null && approved.has(row.bill_id) };
        }),
      });
    },
    async bill(ref) {
      const b = I.find(ref);
      return b === undefined ? fail(404, 'BILL_NOT_FOUND') : ok(view(b));
    },
    async billsToday(q) {
      const text = (q.q ?? '').trim().toLowerCase();
      const digits = text.replace(/\D/g, '');
      const rows: DeskTodayRow[] = [...I.bills.values()]
        .filter((b) => b.invoice !== null && (q.state !== 'open' || !b.closed))
        .map((b) => {
          const v = view(b);
          return {
            bill_id: b.bill_id,
            seating_id: 'seating_id' in b.ref ? b.ref.seating_id : null,
            order_id: 'order_id' in b.ref ? b.ref.order_id : null,
            state: b.closed ? ('paid' as const) : ('open' as const),
            identifier: b.seed.id,
            order_type: b.seed.type,
            table_name: b.seed.type === 'dine_in' ? b.seed.id.replace(/^T/, '') : null,
            token: b.seed.type === 'takeaway' ? Number(b.seed.id) : null,
            plate: b.seed.type === 'parking' ? b.seed.id : null,
            customer_first_name: b.seed.type === 'dine_in' ? null : b.seed.who,
            phone_last4: b.seed.phone ?? null,
            opened_at: b.opened_at,
            closed_at: paidAt.get(b.bill_id) ?? now(),
            total_minor: invTotal.get(b.bill_id) ?? paidOf(b),
            paid_minor: paidOf(b),
            methods: b.payments.filter((p) => p.direction === 'in').map((p) => ({ mode_id: p.mode_id, name: p.mode_name, amount_minor: p.amount_minor })),
            invoices: [{ invoice_id: b.invoice!.invoice_id, invoice_ref: b.invoice!.invoice_ref, fiscal_number: 'PRA-7F3K-2291', split_no: 1 }],
            taken_by_name: b.payments[0]?.taken_by_name ?? null,
            reopen_count: v.reopen_count,
            reprint_count: reprints.get(b.bill_id) ?? 0,
            returned_minor: (returns.get(b.bill_id) ?? []).reduce((a, x) => a + x.credit_minor, 0),
          };
        })
        // DB-11 `q`: bill / invoice no. (substring), table / token / plate, name (prefix), phone (last 4), amount
        .filter((r) => {
          if (text === '') return true;
          const amount = /^(rs\s*)?[\d,]+$/.test(text) ? Number(digits) * 100 : null;
          return (
            r.invoices.some((i) => i.invoice_ref.toLowerCase().includes(text)) ||
            r.identifier.toLowerCase().replace(/\s+/g, '') === text.replace(/\s+/g, '') ||
            (r.customer_first_name ?? '').toLowerCase().startsWith(text) ||
            (digits.length >= 4 && r.phone_last4 === digits.slice(-4)) ||
            (amount !== null && amount === r.total_minor)
          );
        })
        .sort((a, b) => (b.closed_at ?? 0) - (a.closed_at ?? 0));
      return ok({ data: rows, next_cursor: null });
    },
    async advancesToday(staff_id) {
      return ok(advancesOf(staff_id));
    },
    async addPayment(p: AddPaymentPayload) {
      const b = I.find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      const parts = splits.get(b.bill_id);
      if (p.direction === 'out') {
        // §3.10 pay-out of a reopened bill that now costs less
        const v = view(b);
        // ⚠️ 05 v1.0.103 D-14: the picked mode's refund due; a card / wallet asks its reference (DB-3)
        const due = v.splits[0]?.dues_by_mode?.find((d) => d.mode_id === p.mode_id)?.refund_due_minor ?? 0;
        if (p.expected_due_minor !== due) return fail(409, 'BILL_DUE_CHANGED', { due_minor: due });
        const mode = FIXTURE_MODES.find((m) => m.mode_id === p.mode_id);
        if (mode?.reference_required && (p.reference ?? '').trim() === '') return fail(422, 'PAYMENT_REFERENCE_REQUIRED');
        const pay = I.payment(b, p.mode_id, p.amount_minor, null, ME.name, now());
        pay.direction = 'out';
        pay.reference = p.reference === undefined ? null : p.reference.trim().toUpperCase();
        b.payments.push(pay);
        paymentAt.set(pay.payment_id, now());
        const after = view(b);
        return ok({ bill_id: b.bill_id, payment_id: pay.payment_id, split_no: 1, totals: { as_paid: after.splits[0]!.totals.as_paid }, balance_minor: 0, card_due_minor: 0, cash_due_minor: 0, card_refund_due_minor: 0, cash_refund_due_minor: 0, rounding_minor: 0, change_due_minor: 0 });
      }
      if (parts === undefined) {
        const r = await base.addPayment(p);
        if (r.ok) paymentAt.set(r.data.payment_id, now());
        return r;
      }
      // a split bill: the person's split (05 §3.8)
      const s = parts.find((x) => x.split_no === p.split_no);
      if (s === undefined || s.closed) return fail(409, 'SPLIT_NOT_OPEN');
      const v = view(b);
      const due = v.splits.find((x) => x.split_no === p.split_no)!.dues_by_mode!.find((m) => m.mode_id === p.mode_id)?.due_minor ?? 0;
      if (p.expected_due_minor !== due) return fail(409, 'BILL_DUE_CHANGED', { due_minor: due });
      const mode = FIXTURE_MODES.find((m) => m.mode_id === p.mode_id);
      if (mode?.reference_required && (p.reference ?? '').trim() === '') return fail(422, 'PAYMENT_REFERENCE_REQUIRED');
      const pay = I.payment(b, p.mode_id, p.amount_minor, p.tendered_minor ?? null, ME.name, now());
      pay.reference = p.reference === undefined ? null : p.reference.trim().toUpperCase();
      s.payments.push(pay);
      paymentAt.set(pay.payment_id, now());
      const after = view(b).splits.find((x) => x.split_no === p.split_no)!;
      return ok({ bill_id: b.bill_id, payment_id: pay.payment_id, split_no: s.split_no, totals: { as_paid: after.totals.as_paid }, balance_minor: after.balance_minor, card_due_minor: after.dues!.card_due_minor, cash_due_minor: after.dues!.cash_due_minor, card_refund_due_minor: 0, cash_refund_due_minor: 0, rounding_minor: 0, change_due_minor: pay.change_minor });
    },
    async closeSplit(p) {
      const b = I.find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      const parts = splits.get(b.bill_id);
      if (parts === undefined) {
        const r = await base.closeSplit(p);
        if (r.ok) closedNow(b, now());
        return r;
      }
      const s = parts.find((x) => x.split_no === p.split_no);
      const sv = view(b).splits.find((x) => x.split_no === p.split_no);
      if (s === undefined || sv === undefined || s.closed) return fail(409, 'SPLIT_NOT_OPEN');
      if (p.expected_total_minor !== sv.totals.as_paid.total_minor) return fail(409, 'BILL_TOTAL_CHANGED', { total_minor: sv.totals.as_paid.total_minor });
      if (sv.balance_minor > 0) return fail(409, 'BILL_BALANCE_DUE', { balance_minor: sv.balance_minor });
      s.closed = true;
      s.invoice = I.nextInvoiceRef();
      const all = parts.every((x) => x.closed);
      if (all) {
        b.closed = true;
        b.invoice = s.invoice;
        b.payments = parts.flatMap((x) => x.payments);
        closedNow(b, now());
      }
      return ok({ invoice_id: s.invoice.invoice_id, invoice_ref: s.invoice.invoice_ref, total_minor: sv.totals.as_paid.total_minor, change_minor: s.payments.reduce((a, x) => a + x.change_minor, 0), bill_state: all ? 'closed' : 'partly_paid', receipt: { job_id: 'job-split', printer_name: 'Counter printer' }, fiscal_state: 'pending' });
    },
    async removePayment(p) {
      // ⚠️ 05 v1.0.52 QA4-3 (R4-3): as the hub's Zod — reason "other" needs a note (400 VALIDATION_FAILED)
      if (p.reason_code === 'other' && p.note === undefined) return fail(400, 'VALIDATION_FAILED', { field: 'note' });
      for (const b of I.bills.values()) {
        const list = splits.get(b.bill_id)?.flatMap((s) => s.payments) ?? b.payments;
        const pay = list.find((x) => x.payment_id === p.payment_id);
        if (pay === undefined) continue;
        // ⚠️ 05 v1.0.50 S3 (was DG-5's 2-minute cash undo): the holder's own `in` on an open bill never closed is removed
        // at once; anything else asks a manager
        if (pay.taken_by_staff_id === ME.staff_id && pay.direction === 'in' && !b.closed && (reopenCount.get(b.bill_id) ?? 0) === 0) {
          b.payments = b.payments.filter((x) => x.payment_id !== p.payment_id);
          return ok({ payment_id: p.payment_id });
        }
        const open = [...reqs.values()].find((r) => r.kind === 'remove_payment' && r.state === 'pending' && (r as Req & { payment_id?: string }).payment_id === p.payment_id);
        if (open) return fail(409, 'REMOVE_PAYMENT_PENDING', { alert_id: open.alert_id });
        const alert_id = raise('remove_payment', () => {
          b.payments = b.payments.filter((x) => x.payment_id !== p.payment_id);
        });
        (reqs.get(alert_id) as Req & { payment_id?: string }).payment_id = p.payment_id;
        return ok({ payment_id: p.payment_id, pending: { alert_id } });
      }
      return fail(404, 'PAYMENT_NOT_FOUND');
    },
    async applyDiscount(p) {
      const b = I.find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      if (b.seed.waiting) return fail(409, 'DISCOUNT_PENDING');
      // OA-7 / DB-7: every discount asks a manager
      const sub = I.totalsAt(b, 1600, 'cash').subtotal_minor;
      const minor = p.kind === 'amount' ? p.value : Math.round((sub * p.value) / 10_000);
      b.seed = { ...b.seed, waiting: true };
      const alert_id = raise(
        'discount',
        () => {
          b.seed = { ...b.seed, waiting: false };
          b.discount = { minor, reason: p.reason_code };
          approved.add(b.bill_id);
        },
        () => (b.seed = { ...b.seed, waiting: false }),
      );
      return ok({ bill_id: b.bill_id, pending: { alert_id } });
    },
    async printBillDocument(p) {
      // §6.22: `ref_id` is the invoice's id in the asked series (an invoice ref, or a sale id for a credit note → 404)
      if (p.doc === 'credit_note' && ![...returns.values()].flat().some((r) => r.credit_invoice_id === p.ref_id)) {
        void base.printBillDocument(p);
        return fail(404, 'INVOICE_NOT_FOUND', { invoice_id: p.ref_id });
      }
      const b = [...I.bills.values()].find((x) => x.invoice?.invoice_id === p.ref_id);
      if (b && p.doc === 'receipt') reprints.set(b.bill_id, (reprints.get(b.bill_id) ?? 0) + 1);
      return base.printBillDocument(p);
    },

    // ---- FlowsData
    me: () => ME,
    async setSplits(p: SetSplitsPayload) {
      const b = I.find(p.bill_ref);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      if (splits.get(b.bill_id)?.some((s) => s.closed)) return fail(409, 'BILL_PARTLY_PAID');
      const cash = I.totalsAt(b, 1600, 'cash');
      const digital = I.totalsAt(b, 500, 'digital');
      if (p.mode === 'none') splits.delete(b.bill_id);
      else if (p.mode === 'equal') {
        if (p.n < 2 || p.n > 20) return fail(400, 'VALIDATION_FAILED', { field: 'n' });
        splits.set(b.bill_id, Array.from({ length: p.n }, (_, i) => ({ split_no: i + 1, cash: shareTotals(cash, i + 1, p.n), digital: shareTotals(digital, i + 1, p.n), plan: { n: p.n, k: i + 1 }, payments: [], closed: false, invoice: null })));
      } else if (p.mode === 'items') {
        splits.set(
          b.bill_id,
          p.splits.map((s) => {
            const lines = s.lines.map((l) => {
              const i = Number(l.order_item_id.split('-l').at(-1));
              const [units, name, baseR] = b.lines[i]!;
              return [l.units, name, Math.round((baseR * l.units) / units)] as FBill['lines'][number];
            });
            const part = { ...b, lines };
            return { split_no: s.split_no, cash: I.totalsAt(part, 1600, 'cash'), digital: I.totalsAt(part, 500, 'digital'), plan: { lines: s.lines }, payments: [], closed: false, invoice: null };
          }),
        );
      } else {
        const whole = cash.total_minor;
        const asked = p.splits.reduce((a, s) => a + s.share_minor, 0);
        if (asked !== whole) return fail(400, 'VALIDATION_FAILED', { field: 'share_minor', total_minor: whole });
        splits.set(b.bill_id, p.splits.map((s) => ({ split_no: s.split_no, cash: { ...cash, total_minor: s.share_minor }, digital: amountTotals(digital, s.share_minor, whole), plan: { share_minor: s.share_minor }, payments: [], closed: false, invoice: null })));
      }
      I.made(b);
      return ok({ bill_id: b.bill_id, splits: view(b).splits as BillViewSplit[] });
    },
    async withdrawRequest(alert_id) {
      const r = reqs.get(alert_id);
      if (r === undefined || r.state !== 'pending') return fail(409, 'REQUEST_NOT_OPEN');
      r.state = 'withdrawn';
      r.undo?.();
      return ok({ alert_id });
    },
    async myRequests() {
      const NAME: Record<string, string> = { discount: 'Discount', reopen: 'Reopen bill', return_items: 'Return', petty_cash: 'Petty cash', petty_settle: 'Settle advance', remove_payment: 'Remove payment' };
      return ok(
        [...reqs.values()]
          .filter((r) => r.state === 'pending')
          .map((r) => ({ alert_id: r.alert_id, kind: r.kind, raised_at: r.raised_at, text: `${NAME[r.kind] ?? r.kind} · ${ME.name}` })),
      );
    },
    async request(alert_id) {
      const r = reqs.get(alert_id);
      if (r === undefined) return fail(404, 'ALERT_NOT_FOUND');
      return ok({ alert_id, kind: r.kind, state: r.state, raised_at: r.raised_at, answerer_name: r.state === 'pending' ? null : MANAGER.by_name, answer_device_name: r.state === 'pending' ? null : MANAGER.device_name, answered_at: r.answered_at });
    },
    async reopenBill(p) {
      const b = billById(p.bill_id);
      if (b === undefined) return fail(404, 'BILL_NOT_FOUND');
      if (!b.closed) return fail(409, 'BILL_NOT_CLOSED');
      const alert_id = raise('reopen', () => {
        b.closed = false;
        reopenCount.set(b.bill_id, (reopenCount.get(b.bill_id) ?? 0) + 1);
        reopened.set(b.bill_id, { credit_invoice_ref: `AC1-C0000${creditNo++}`, approved: facts() });
      });
      return ok({ pending: { alert_id } });
    },
    async returnFromInvoice(p) {
      const b = [...I.bills.values()].find((x) => x.invoice?.invoice_id === p.invoice_id);
      if (b === undefined || !b.closed) return fail(409, 'INVOICE_NOT_RETURNABLE', { reason: 'bill_open' });
      if (p.reason_code === 'other' && (p.note ?? '').trim() === '') return fail(400, 'VALIDATION_FAILED', { field: 'note' });
      const open = [...reqs.values()].find((r) => r.kind === 'return_items' && r.state === 'pending' && (r as Req & { invoice_id?: string }).invoice_id === p.invoice_id);
      if (open) return fail(409, 'RETURN_PENDING', { alert_id: open.alert_id });
      const v = view(b);
      const names =
        p.lines === 'all'
          ? b.lines.map((l) => ({ name: l[1], units: l[0] }))
          : p.lines.map((l) => {
              const line = v.lines.find((x) => x.order_item_id === l.order_item_id)!;
              return { name: line.name, units: l.units };
            });
      const alert_id = raise('return_items', () => doReturn(b, names, p.reason_code, facts()));
      (reqs.get(alert_id) as Req & { invoice_id?: string }).invoice_id = p.invoice_id;
      return ok({ pending: { alert_id } });
    },
    // ⚠️ 05 v1.0.48 QB-2 (R2-Q2): the hub's one computation of a return, before it is asked (nothing changes)
    async returnPreview(invoice_id, lines) {
      const b = [...I.bills.values()].find((x) => x.invoice?.invoice_id === invoice_id);
      if (b === undefined) return fail(404, 'INVOICE_NOT_FOUND');
      const mode = b.payments.find((p) => p.direction === 'in')?.mode_id ?? 'cash';
      const rate = mode === 'cash' ? 1600 : 500;
      const cls = mode === 'cash' ? 'cash' : 'digital';
      const v = view(b);
      const after = { ...b, lines: b.lines.map((l) => [...l] as typeof l) };
      for (const l of lines === 'all' ? v.lines.map((x) => ({ order_item_id: x.order_item_id, units: x.units })) : lines) {
        const name = v.lines.find((x) => x.order_item_id === l.order_item_id)?.name;
        const i = after.lines.findIndex((x) => x[1] === name);
        if (i < 0) continue;
        const [units, , base] = after.lines[i]!;
        after.lines[i]![2] = base - Math.round((base * l.units) / units);
      }
      const credit = I.totalsAt(b, rate, cls).total_minor - I.totalsAt(after, rate, cls).total_minor;
      return ok({ credit_minor: credit }); // ⚠️ 05 v1.0.50 S8: the one figure; cash back
    },
    async recordReturnRefund(p) {
      for (const b of I.bills.values()) {
        const r = (returns.get(b.bill_id) ?? []).find((x) => x.return_id === p.return_id);
        if (r === undefined) continue;
        if (r.refunded) return fail(409, 'RETURN_REFUNDED');
        // ⚠️ 05 v1.0.50 S8: one payment out of the credit. ⚠️ 05 v1.0.103 D-10: on the mode picked (absent = cash)
        const mode_id = p.mode_id ?? 'cash';
        if (!FIXTURE_MODES.some((m) => m.mode_id === mode_id)) return fail(404, 'PAYMENT_MODE_NOT_FOUND');
        r.refunded = true;
        const pay = I.payment(b, mode_id, r.credit_minor, null, ME.name, now());
        pay.direction = 'out';
        b.payments.push(pay);
        paymentAt.set(pay.payment_id, now());
        return ok({ return_id: r.return_id, refunds: [{ mode_id, amount_minor: r.credit_minor }] });
      }
      return fail(404, 'RETURN_NOT_FOUND');
    },
    async recordPettyCash(p: PettyPayload) {
      if (I.scenario() === 'drawer_other') return fail(409, 'SHIFT_NOT_OPEN', { reason: 'drawer_of_other', staff_name: 'Ali' });
      const entry_id = `petty-${++entryNo}`;
      if (p.kind === 'advance') {
        if (p.advance_staff_id === ME.staff_id) return fail(422, 'PETTY_ADVANCE_SELF');
        const a = advancesOf(p.advance_staff_id ?? '');
        if (a.used_minor + p.amount_minor > a.cap_minor) return fail(422, 'PETTY_ADVANCE_CAP', { cap_minor: a.cap_minor, used_minor: a.used_minor, left_minor: a.left_minor });
        // DG-2: every advance asks a manager
        const alert_id = raise('petty_cash', () => advances.push({ entry_id, staff_id: p.advance_staff_id ?? '', amount_minor: p.amount_minor, recorded_at: now(), settled: false }));
        (reqs.get(alert_id) as Req & { adv?: { staff_id: string; amount: number } }).adv = { staff_id: p.advance_staff_id ?? '', amount: p.amount_minor };
        // ⚠️ 05 v1.0.48 QB-7 (R2-8): sent to the answerers other than the recipient (QA1 DN-8)
        return ok({ entry_id, pending: { alert_id, sent_to: ANSWERERS.filter((x) => x.staff_id !== p.advance_staff_id).map((x) => x.name) } });
      }
      // ⚠️ 05 v1.0.52 QA4-2 (R4-2): the hub refuses a drop above the drawer's expected cash
      if (p.kind === 'drop' && I.scenario() === 'drawer_20550' && p.amount_minor > 2_055_000) return fail(409, 'DROP_OVER_DRAWER', { expected_cash_minor: 2_055_000, amount_minor: p.amount_minor });
      // DB-9: a drop always asks; out / in over `petty_cash_limit_minor` ask (R2-7)
      if (p.kind === 'drop' || p.amount_minor > 500_000) return ok({ entry_id, pending: { alert_id: raise('petty_cash', () => undefined) } });
      return ok({ entry_id });
    },
    async settlePettyAdvance(p) {
      const a = advances.find((x) => x.entry_id === p.entry_id);
      if (a === undefined) return fail(404, 'PETTY_ENTRY_NOT_FOUND');
      if (a.settled) return fail(409, 'PETTY_ADVANCE_SETTLED');
      if (p.spent_minor + p.returned_minor !== a.amount_minor) return fail(422, 'PETTY_SETTLE_MISMATCH', { amount_minor: a.amount_minor });
      const open = [...reqs.values()].find((r) => r.kind === 'petty_settle' && r.state === 'pending' && (r as Req & { entry_id?: string }).entry_id === p.entry_id);
      if (open) return fail(409, 'PETTY_SETTLE_PENDING', { alert_id: open.alert_id });
      const alert_id = raise('petty_settle', () => (a.settled = true));
      (reqs.get(alert_id) as Req & { entry_id?: string }).entry_id = p.entry_id;
      return ok({ entry_id: p.entry_id, pending: { alert_id } });
    },
    async openCashDrawer(p) {
      drawer = p;
      return ok({ opened: true });
    },
    async people() {
      return ok(PEOPLE);
    },
    pettyCategories: () => CATEGORIES,
    discountReasons: () => REASONS,
    showBillOnScreen(bill_id) {
      screen = bill_id;
    },
  };
  return api;
}
