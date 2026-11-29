import { billingApi, type BillingTransport } from '../../billing/api';
import type { ZReportView } from '../../billing/contracts';
import type { ByMode, ClosedDayRow, DayCheck, ManagerData, ShiftData, TodayView } from './manager-types';
import type { DeskShift, HubResult } from './types';

// PHASE 1 (05 v1.0.42 DU-20 – DU-24): My shift and Manager tools on today's hub. Every read and command that exists goes
// to the hub through the shell's one transport (billing/api.ts, unchanged); the 05 v1.0.41 fields and endpoints
// lane-05/desk-build adds come from the FIXTURE defaults below, each marked with its DB row (or GAPS row). PHASE 2
// replaces this file with desk-build's api.

const MIN = 60_000;
const ok = <T>(data: T): HubResult<T> => ({ ok: true, data });

export interface ManagerHybridDeps {
  transport: BillingTransport;
  /** the branch's active payment modes (billing config snapshot): the Card KPI is the card-kind modes */
  modes: () => ReadonlyArray<{ name: string; kind: string }>;
  /** the sign-in roster (handover receivers) */
  roster?: () => Promise<HubResult<Array<{ staff_id: string; display_name: string }>>>;
}

function shiftOf(s: Omit<DeskShift, 'drawer_held_by' | 'limits' | 'drop_prompt' | 'unverified' | 'bills_count'>): DeskShift {
  return {
    ...s,
    drawer_held_by: null, // FIXTURE DB-20
    limits: { petty_cash_limit_minor: 500_000, advance_daily_cap_minor: 500_000, drawer_drop_limit_minor: 10_000_000 }, // FIXTURE DB-20
    drop_prompt: false, // FIXTURE DB-9
    unverified: { count: 0, amount_minor: 0 }, // FIXTURE DB-4
    bills_count: s.takings.reduce((a, t) => a + t.payments_count, 0), // UI gap U-4 (payments, not bills)
  };
}

export function hybridShift(d: ManagerHybridDeps): ShiftData {
  const api = billingApi(d.transport);
  return {
    async shift() {
      const r = await api.shift();
      return r.ok ? ok(shiftOf(r.data)) : r;
    },
    // FIXTURE DB-10: today's CountShift / HandoverCount take no `notes`; the Σ goes as `counted_minor`
    countShift: (p) => api.countShift({ shift_id: p.shift_id, counted_minor: p.counted_minor }),
    handoverCount: (p) => api.handoverCount({ shift_id: p.shift_id, counted_minor: p.counted_minor, to_staff_id: p.to_staff_id }),
    skipCount: (p) => api.closeShift({ shift_id: p.shift_id, skip_count: true, ...(p.note === undefined ? {} : { note: p.note }) }),
    explainDifference: async () => ok({ saved: false }), // FIXTURE G-13: no reason field on the hub yet
    roster: () => (d.roster ?? (async () => ok([])))(),
  };
}

const kindOf = (name: string, modes: ReadonlyArray<{ name: string; kind: string }>): ByMode['kind'] => {
  const k = modes.find((m) => m.name === name)?.kind ?? (/^cash$/i.test(name) ? 'cash' : /card/i.test(name) ? 'card' : 'other');
  return k === 'cash' ? 'cash' : k === 'card' ? 'card' : 'other';
};

function closedRow(z: ZReportView, latest: boolean, modes: ReadonlyArray<{ name: string; kind: string }>): ClosedDayRow {
  const r = z.report;
  const net = (kind: ByMode['kind']) => r.payments_by_mode.filter((p) => kindOf(p.mode_name, modes) === kind).reduce((a, p) => a + p.in_minor - p.out_minor - p.change_minor, 0);
  const st = z.print?.state;
  return {
    business_date: z.business_date,
    z_no: z.z_no,
    net_minor: r.net_after_credits_minor,
    cash_minor: net('cash'),
    card_minor: net('card'),
    diff_minor: r.shifts.reduce((a, s) => a + (s.variance_minor ?? 0), 0),
    closed_by: null, // FIXTURE (no closer on the Z today)
    print: st === 'printed' ? 'printed' : st === 'failed' ? 'failed' : st === 'waiting' || st === 'printing' ? 'waiting' : 'none',
    latest,
  };
}

export function hybridManager(d: ManagerHybridDeps): ManagerData {
  const api = billingApi(d.transport);
  const today = async (): Promise<HubResult<TodayView>> => {
    // 2 reads: the X (§6.26) and §6.2's open bills (DG-12: the same rows and due as the Cash desk)
    const [x, open] = await Promise.all([api.xReport(), api.openBills()]);
    if (!x.ok) return x;
    const r = x.data.report;
    const names = x.data.staff_names;
    const modes = d.modes();
    const by_mode: ByMode[] = r.payments_by_mode.map((p) => ({ mode_name: p.mode_name, kind: kindOf(p.mode_name, modes), net_minor: p.in_minor - p.out_minor - p.change_minor, change_minor: p.change_minor, count: null }));
    const rows = open.ok
      ? open.data.bills.map((b) => ({ identifier: b.identifier, opened_at: b.opened_at, flagged: b.flagged }))
      : r.open_bills.map((b) => ({ identifier: b.identifier, opened_at: r.issued_at - b.open_minutes * MIN, flagged: b.flagged }));
    return ok({
      business_date: r.business_date,
      issued_at: r.issued_at,
      net_minor: r.net_after_credits_minor,
      bills: r.bills.count,
      average_minor: r.bills.average_minor,
      open: { due_minor: open.ok ? open.data.bills.reduce((a, b) => a + b.due_minor, 0) : 0, rows },
      by_mode,
      card_minor: by_mode.filter((m) => m.kind === 'card').reduce((a, m) => a + m.net_minor, 0),
      discounts: { count: r.sales.discounts.count, value_minor: r.sales.discounts.value_minor },
      free: { count: null, value_minor: r.comps.value_minor },
      voids: { count: r.voids.reduce((a, v) => a + v.count, 0), value_minor: r.voids.reduce((a, v) => a + v.value_minor, 0) },
      reopens: { count: r.reopens.count, value_minor: r.reopens.value_minor },
      petty: { count: r.petty_cash.filter((p) => p.kind === 'out').length, value_minor: r.petty_cash.filter((p) => p.kind === 'out').reduce((a, p) => a + p.amount_minor, 0) },
      // the X has no shift times; open = not counted and not skipped
      shifts: r.shifts.map((s) => ({ name: names[s.staff_id] ?? s.staff_id, opened_at: null, closed_at: null, open: s.counted_minor === null && !s.skipped, variance_minor: s.variance_minor })),
      fiscal: { acked: r.fiscal.acked, pending: r.fiscal.pending, rejected: r.fiscal.rejected },
    });
  };
  return {
    today,
    async printToday() {
      const r = await api.printReport({ doc: 'x_report' });
      return r.ok ? ok({ printed: r.data.printed, printer_name: r.data.printer_name }) : r;
    },
    async closedDays(cursor) {
      const r = await api.zReports(cursor);
      if (!r.ok) return r;
      const seen = new Set<string>();
      const modes = d.modes();
      const rows = r.data.data.reports.map((z) => {
        const latest = !seen.has(z.business_date);
        seen.add(z.business_date);
        return closedRow(z, latest, modes);
      });
      return ok({ rows, next_cursor: r.data.next_cursor });
    },
    async printDay(business_date) {
      const r = await api.printReport({ doc: 'z_report', ref_id: business_date });
      return r.ok ? ok({ printed: r.data.printed, printer_name: r.data.printer_name }) : r;
    },
    toVerify: async () => ok([]), // FIXTURE DB-4 (no to-verify query today)
    verifyPayment: async () => ok({ changed: false }), // FIXTURE DB-4 (unreachable: the list is empty)
    moneyTrail: async () => ok([]), // FIXTURE G-4 (no money-trail read today)
    moneyFlags: async () => ok([]), // FIXTURE DB-15
    async dayCheck() {
      // FIXTURE G-5: no day-close check today. What the hub's reads already give (the X's pending sign-offs, PRA
      // waiting); open shifts, voids and unbilled orders show when CloseBusinessDay refuses (the hub's guard order).
      const x = await api.xReport();
      if (!x.ok) return x;
      const r = x.data.report;
      const check: DayCheck = {
        voids: { count: 0, rows: [] },
        shifts: [],
        diffs: r.pending_signoffs.map((s, i) => ({ shift_id: `pending-${i}`, staff_name: x.data.staff_names[s.staff_id] ?? s.staff_id, amount_minor: s.amount_minor, reason: null })),
        unbilled: [],
        card: [], // FIXTURE DB-5 / DB-28 (no card machines on today's hub)
        verify: { count: 0, amount_minor: 0 }, // FIXTURE DB-4
        fiscal_pending: r.fiscal.pending,
      };
      return ok(check);
    },
    recordCardSettlement: async (p) => ok({ machine_id: p.machine_id, name: p.machine_id, pos_total_minor: 0, machine_total_minor: p.machine_total_minor, difference_minor: null, flagged: false }), // FIXTURE DB-5
    async carryOver(p) {
      const r = await api.carryOverOrders(p);
      return r.ok ? ok({ order_ids: r.data.order_ids }) : r;
    },
    closeDay: () => api.closeBusinessDay(),
    async zOf(business_date) {
      const r = await api.zReportOf(business_date);
      if (!r.ok) return r;
      const z = r.data.data.reports[0];
      return ok(z === undefined ? null : { z_no: z.z_no });
    },
  };
}
