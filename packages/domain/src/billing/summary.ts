// ⚠️ 05 v1.0.54 QA5-3 (R5-3, lead triage process (2) "One source"): THE bill money summary — lines, returned,
// discount, service charge, tax per method that paid (or will pay) it, rounding, total, paid, left to pay, and after a
// return the credit notes and what is left. The HUB computes it (bill view `summary` / `summary_by_mode`, §6.1) and
// every view renders it: the desk bill column, the done screen, left to pay, split / part / mixed / after-return, the
// phone. Nobody recomputes. Pure and browser-safe.
//
// Screens show whole rupees (R5-17): every row but the rounding row is its own amount rounded half away from zero to
// the currency unit; the rounding row is what is left between them and the total — so the rows ALWAYS add up to the
// total (QA: "T9 done: Total in cash Rs 408, lines = 777").

export type SummaryMethodKey = 'cash' | 'card' | 'qr';

export interface SummaryTotals {
  subtotal_minor: number;
  discount_minor: number;
  service_charge_minor: number;
  taxes: ReadonlyArray<{ payment_class: 'cash' | 'digital'; rate_bp: number; tax_minor: number; mode_ids?: readonly string[] }>;
  rounding_minor: number;
  total_minor: number;
}

export interface SummaryPayment {
  mode_id: string;
  direction: 'in' | 'out';
  amount_minor: number;
}

export interface SummaryMode {
  mode_id: string;
  kind: string;
  name: string;
  payment_class: 'cash' | 'digital';
}

export interface BillSummaryInput {
  closed: ReadonlyArray<{ totals: SummaryTotals; payments: readonly SummaryPayment[] }>;
  open: ReadonlyArray<{ totals: { cash: SummaryTotals; digital: SummaryTotals; as_paid?: SummaryTotals }; payments: readonly SummaryPayment[]; dues_by_mode: ReadonlyArray<{ mode_id: string; due_minor: number }> }>;
  /** the bill's credit notes (returns), oldest first */
  returns: ReadonlyArray<{ credit_invoice_ref: string; credit_minor: number }>;
  modes: readonly SummaryMode[];
  currency_exponent: number;
}

export type BillSummaryRow =
  | { kind: 'items'; minor: number }
  | { kind: 'discount'; minor: number }
  | { kind: 'service'; minor: number }
  | { kind: 'tax'; minor: number; key: SummaryMethodKey; rate_bp: number; method_names: string[] }
  | { kind: 'rounding'; minor: number };

export interface BillSummary {
  /** the rows above the total; Σ minor = total_minor, always */
  rows: BillSummaryRow[];
  total_minor: number;
  /** 'total' when more than one method paid / pays it ("Total", never "Total in cash" on a mixed bill) */
  total_key: 'total' | SummaryMethodKey;
  /** money already taken on the bill (closed invoices + part payments on the open split) */
  paid_minor: number;
  /** what is left to pay at the summary's method (0 on a paid bill) */
  left_minor: number;
  left_key: SummaryMethodKey;
  /** the credit notes after a return: each −credit; `after_return_minor` = total − Σ credits */
  credits: Array<{ ref: string; minor: number }>;
  after_return_minor: number | null;
  /** the methods that paid or will pay this summary */
  methods: SummaryMethodKey[];
  /** ⚠️ 05 v1.0.57 P3 (R6-25): always false — an open bill with no method picked shows its cash tax row with its amount */
  tax_pending: boolean;
}

const whole = (minor: number, exponent: number): number => {
  const unit = 10 ** exponent;
  return Math.sign(minor) * Math.round(Math.abs(minor) / unit) * unit;
};

export function methodKeyOfKind(kind: string): SummaryMethodKey {
  return kind === 'cash' ? 'cash' : kind === 'card' ? 'card' : 'qr';
}

interface TaxAcc {
  key: SummaryMethodKey;
  rate_bp: number;
  minor: number;
  names: Set<string>;
}

/**
 * The bill's summary if the rest is paid by `mode_id` (null = no method picked: a paid bill as it stands; an open part —
 * untouched or part paid — with its rest at cash, ⚠️ 05 v1.0.57 P3).
 */
export function billSummary(input: BillSummaryInput, mode_id: string | null): BillSummary {
  const exp = input.currency_exponent;
  const modeOf = new Map(input.modes.map((m) => [m.mode_id, m]));
  const keyOf = (id: string): SummaryMethodKey => methodKeyOfKind(modeOf.get(id)?.kind ?? (id === 'cash' ? 'cash' : 'card'));
  const nameOf = (id: string): string => modeOf.get(id)?.name ?? id;
  const cashMode = input.modes.find((m) => m.kind === 'cash') ?? null;
  const restMode = mode_id === null ? null : (modeOf.get(mode_id) ?? null);

  let subtotal = 0;
  let discount = 0;
  let service = 0;
  let total = 0;
  let paid = 0;
  const taxes = new Map<string, TaxAcc>();
  const methods = new Set<SummaryMethodKey>();
  const addTax = (key: SummaryMethodKey, rate_bp: number, minor: number, names: readonly string[]) => {
    const k = `${key}:${rate_bp}`;
    const t = taxes.get(k) ?? { key, rate_bp, minor: 0, names: new Set<string>() };
    t.minor += minor;
    for (const n of names) t.names.add(n);
    taxes.set(k, t);
  };
  const ins = (ps: readonly SummaryPayment[]) => ps.filter((p) => p.direction === 'in');
  const net = (ps: readonly SummaryPayment[]) => ps.reduce((a, p) => a + (p.direction === 'in' ? p.amount_minor : -p.amount_minor), 0);

  // ⚠️ 05 v1.0.62 QA9-2 (R9-2): an open split whose money already covers it (a reopened bill, nothing left at any method)
  // reads as the invoice its close will store — its `as_paid` totals, like a closed one — never the gross card payment's
  // tax share beside the cash given back ("Sales tax Rs 66 · Rounding −Rs 4" on Token 7)
  const settled = (s: BillSummaryInput['open'][number]) => s.totals.as_paid !== undefined && s.dues_by_mode.length > 0 && s.dues_by_mode.every((d) => d.due_minor <= 0) && net(s.payments) > 0;
  const asClosed = input.open.filter(settled).map((s) => ({ totals: s.totals.as_paid as SummaryTotals, payments: s.payments }));

  // A. every closed invoice, as it was paid: each tax row labelled by the methods that really paid it
  for (const c of [...input.closed, ...asClosed]) {
    const t = c.totals;
    subtotal += t.subtotal_minor;
    discount += t.discount_minor;
    service += t.service_charge_minor;
    total += t.total_minor;
    paid += t.total_minor;
    const payIns = ins(c.payments);
    for (const p of payIns) methods.add(keyOf(p.mode_id));
    for (const x of t.taxes) {
      const ids = x.mode_ids !== undefined && x.mode_ids.length > 0 ? [...x.mode_ids] : payIns.filter((p) => (modeOf.get(p.mode_id)?.payment_class ?? (p.mode_id === 'cash' ? 'cash' : 'digital')) === x.payment_class).map((p) => p.mode_id);
      const key: SummaryMethodKey = x.payment_class === 'cash' ? 'cash' : ids.length > 0 && ids.every((id) => keyOf(id) === 'qr') ? 'qr' : 'card';
      addTax(key, x.rate_bp, x.tax_minor, ids.map(nameOf));
    }
  }

  // B. the open part: each part payment taxed at its own method (its class tax shared pro rata), the rest at the method
  const pending = false; // ⚠️ 05 v1.0.57 P3 (R6-25): never — the tax row shows its amount at the summary's method
  for (const s of input.open) {
    if (settled(s)) continue; // QA9-2: read as its invoice above
    const base = s.totals.cash;
    subtotal += base.subtotal_minor;
    discount += base.discount_minor;
    service += base.service_charge_minor;
    const byMode = new Map<string, number>();
    for (const p of s.payments) byMode.set(p.mode_id, (byMode.get(p.mode_id) ?? 0) + (p.direction === 'in' ? p.amount_minor : -p.amount_minor));
    const paidHere = net(s.payments);
    const share = (cls: 'cash' | 'digital', amount: number) => {
      const t = s.totals[cls];
      return t.taxes.map((x) => ({ rate_bp: x.rate_bp, minor: t.total_minor === 0 ? 0 : Math.round((x.tax_minor * amount) / t.total_minor) }));
    };
    for (const [id, amount] of byMode) {
      if (amount <= 0) continue;
      const m = modeOf.get(id);
      const cls = m?.payment_class ?? (id === 'cash' ? 'cash' : 'digital');
      methods.add(keyOf(id));
      for (const x of share(cls, amount)) addTax(keyOf(id), x.rate_bp, x.minor, [nameOf(id)]);
    }
    // ⚠️ 05 v1.0.57 P3 (R6-4, R6-5, R6-25): no method picked → the rest at CASH, part paid or not (the total is never the
    // paid part alone against the whole bill's rows: "Rounding −Rs 388, Total Rs 500"); the tax row always has its amount
    const rest = restMode ?? cashMode;
    const due = rest === null ? 0 : (s.dues_by_mode.find((d) => d.mode_id === rest.mode_id)?.due_minor ?? s.totals[rest.payment_class].total_minor - paidHere);
    if (rest !== null && due > 0) {
      methods.add(keyOf(rest.mode_id));
      for (const x of share(rest.payment_class, due)) addTax(keyOf(rest.mode_id), x.rate_bp, x.minor, [rest.name]);
    }
    total += paidHere + Math.max(0, due);
    paid += paidHere;
  }

  const rows: BillSummaryRow[] = [{ kind: 'items', minor: whole(subtotal, exp) }];
  if (discount !== 0) rows.push({ kind: 'discount', minor: -whole(discount, exp) });
  if (service !== 0) rows.push({ kind: 'service', minor: whole(service, exp) });
  for (const t of taxes.values()) if (t.minor !== 0) rows.push({ kind: 'tax', minor: whole(t.minor, exp), key: t.key, rate_bp: t.rate_bp, method_names: [...t.names] });
  const totalShown = whole(total, exp);
  const rounding = totalShown - rows.reduce((a, r) => a + r.minor, 0);
  if (rounding !== 0) rows.push({ kind: 'rounding', minor: rounding });

  const credits = input.returns.map((r) => ({ ref: r.credit_invoice_ref, minor: -whole(r.credit_minor, exp) }));
  const ms = [...methods];
  const leftKey = restMode !== null ? keyOf(restMode.mode_id) : 'cash';
  return {
    rows,
    total_minor: totalShown,
    total_key: ms.length > 1 ? 'total' : (ms[0] ?? leftKey),
    paid_minor: whole(paid, exp),
    left_minor: Math.max(0, totalShown - whole(paid, exp)),
    left_key: leftKey,
    credits,
    after_return_minor: credits.length === 0 ? null : totalShown + credits.reduce((a, c) => a + c.minor, 0),
    methods: ms,
    tax_pending: pending,
  };
}

/**
 * ⚠️ 05 v1.0.113 TI-1 (02q M-4, QA P4-20, P3-14): with the tax inside the prices (G-24) the summary's rows add the tax and
 * take it away again as "rounding". What a person reads: `adds`, the rows that make the total — the dishes, the discount,
 * the service charge with its own tax (it comes on top, §3.5 (4)) and the true rounding — and `inside`, the tax that is
 * in them. The desk and the guest's phone both show this. `cls` = the class of what is still to pay.
 */
export function taxInsideRows(
  s: BillSummary,
  splits: ReadonlyArray<{ state: 'open' | 'closed'; totals: Record<'cash' | 'digital' | 'as_paid', Pick<SummaryTotals, 'rounding_minor'>> }>,
  cls: 'cash' | 'digital',
  currency_exponent: number,
): { adds: BillSummaryRow[]; inside: Array<Extract<BillSummaryRow, { kind: 'tax' }>> } {
  const adds: BillSummaryRow[] = s.rows.filter((r) => r.kind !== 'tax' && r.kind !== 'rounding').map((r) => ({ ...r }));
  let rest = s.total_minor - adds.reduce((n, r) => n + r.minor, 0);
  const service = adds.find((r) => r.kind === 'service');
  if (service !== undefined) {
    const rounding = whole(splits.reduce((n, x) => n + x.totals[x.state === 'closed' ? 'as_paid' : cls].rounding_minor, 0), currency_exponent);
    service.minor += rest - rounding;
    rest = rounding;
  }
  if (rest !== 0) adds.push({ kind: 'rounding', minor: rest });
  return { adds, inside: s.rows.filter((r) => r.kind === 'tax') };
}

/** The bill view's own figures (§6.1 `splits`, `returns`) — what `summarizeView` reads. */
export interface SummaryViewLike {
  splits: ReadonlyArray<{
    state: 'open' | 'closed';
    totals: { cash: SummaryTotals; digital: SummaryTotals; as_paid: SummaryTotals };
    payments: readonly SummaryPayment[];
    dues_by_mode?: ReadonlyArray<{ mode_id: string; due_minor: number }>;
  }>;
  returns: ReadonlyArray<{ credit_invoice_ref: string; credit_minor: number }>;
}

/**
 * ⚠️ 05 v1.0.54 QA5-3: the hub's bill view summaries (`summary` + `summary_by_mode` of the active modes), from the view's
 * splits and returns. The hub calls it in §6.1; the desk only reads its result.
 */
export function summarizeView(view: SummaryViewLike, modes: readonly (SummaryMode & { is_active?: boolean })[], currency_exponent: number): { summary: BillSummary; summary_by_mode: Record<string, BillSummary> } {
  const input: BillSummaryInput = {
    closed: view.splits.filter((s) => s.state === 'closed').map((s) => ({ totals: s.totals.as_paid, payments: s.payments })),
    open: view.splits.filter((s) => s.state === 'open').map((s) => ({ totals: { cash: s.totals.cash, digital: s.totals.digital, as_paid: s.totals.as_paid }, payments: s.payments, dues_by_mode: s.dues_by_mode ?? [] })),
    returns: view.returns.map((r) => ({ credit_invoice_ref: r.credit_invoice_ref, credit_minor: r.credit_minor })),
    modes,
    currency_exponent,
  };
  return { summary: billSummary(input, null), summary_by_mode: Object.fromEntries(modes.filter((m) => m.is_active !== false).map((m) => [m.mode_id, billSummary(input, m.mode_id)])) };
}
