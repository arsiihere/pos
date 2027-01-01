import type { ReportDocInput } from '@pos/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { piece, setLanguage } from '../../i18n';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import enSource from '../../i18n/en.ts?raw';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { dt } from '../desk/i18n';
import { createLiveBus } from '../staff/shell/live';
import { createPermissions } from '../staff/shell/permissions';
import { createToastBus } from '../staff/shell/toast';
import type { FiscalStatusView } from './contracts';
import { FiscalLine, fiscalLineOf } from './FiscalLine';
import { ReportBody, ReportsScreen } from './ReportsScreen';
import { TODO_05 } from './urdu-todo-05';

// 05 v1.0.24 §8 "Reports" (X any time and the Z list, view-reports; the fiscal status line on the cashier screen when
// the adapter is not none), §6 (R-83 field names; R-85: Z by z_no, a date can have several, newest first), §6,
// §6 RetryFiscalNow (close-business-day), B26 (plan §4.1 task 42, after hub tasks 26b and 31; frames XReport,
// ZList, ZReport, ReportsTablet, OpenBillsFiscal).

type HubErr = { kind: 'api'; status: number; code: string; details: Record<string, unknown> } | { kind: 'network' };
type Answer = { ok: true; data: unknown } | { ok: false; error: HubErr };

function report(over: Partial<ReportDocInput> = {}): ReportDocInput {
  return {
    kind: 'x',
    z_no: null,
    business_date: '2026-11-19',
    issued_at: Date.UTC(2026, 10, 19, 16, 15),
    currency_code: 'PKR',
    sales: {
      invoice_count: 86,
      gross_minor: 41_260_000,
      discounts: { count: 3, value_minor: 418_000, by_reason: [{ reason_code: 'regular_customer', count: 2, value_minor: 296_000 }, { reason_code: 'owner_guest', count: 1, value_minor: 122_000 }], entries: [] },
      service_charge_minor: 235_000,
      net_minor: 41_077_000,
      taxes: [
        { tax_code: 'PST', label: 'Punjab sales tax on services', tax_profile_id: 'svc', payment_class: 'cash', rate_bp: 1_600, tax_minor: 3_784_000 },
        { tax_code: 'PST', label: 'Punjab sales tax on services', tax_profile_id: 'svc', payment_class: 'digital', rate_bp: 500, tax_minor: 871_350 },
      ],
      // ⚠️ 05 v1.0.74 QA16-9 (owner OK): the fixture's lines add up to its Total (was rounding 3,850 / Total 457,362, which
      // its own lines never reached); the rounding row is what the shown lines leave to the Total
      rounding_minor: 3_950,
      total_minor: 45_971_300,
    },
    credits: { count: 1, value_minor: 599_600, by_reason: [{ reason_code: 'wrong_payment_mode', count: 1, value_minor: 599_600 }] },
    net_after_credits_minor: 45_371_700,
    payments_by_mode: [
      { mode_name: 'Cash', in_minor: 26_474_900, out_minor: 32_500, change_minor: 4_188_000 },
      { mode_name: 'Card', in_minor: 16_521_000, out_minor: 0, change_minor: 0 },
    ],
    comps: { value_minor: 290_000, voided_minor: 0, removals: { count: 1, value_minor: 145_000 } },
    voids: [{ disposition: 'wastage', count: 3, value_minor: 90_000 }],
    reopens: { count: 1, value_minor: 599_600, entries: [{ requester_staff_id: 'S-SANA', approver_staff_id: 'S-IMRAN' }] },
    petty_cash: [{ category_name: 'Supplies', kind: 'out', amount_minor: 60_000 }],
    open_advances: [{ staff_id: 'S-ALI', amount_minor: 100_000, age_minutes: 120 }],
    shifts: [
      { staff_id: 'S-SANA', float_minor: 500_000, expected_minor: null, counted_minor: null, variance_minor: null, skipped: false, signoff_state: null },
      { staff_id: 'S-HAMZA', float_minor: 0, expected_minor: 1_252_000, counted_minor: 1_248_000, variance_minor: -4_000, skipped: false, signoff_state: null },
      { staff_id: 'S-USMAN', float_minor: 0, expected_minor: 3_911_000, counted_minor: 3_886_000, variance_minor: -25_000, skipped: false, signoff_state: 'pending sign-off' },
      { staff_id: 'S-BILAL', float_minor: 0, expected_minor: null, counted_minor: null, variance_minor: null, skipped: true, signoff_state: null },
    ],
    variance_signoffs: [{ shift_date: '2026-11-17', staff_id: 'S-USMAN', amount_minor: -15_000, outcome: 'approved', approver_staff_id: 'S-IMRAN', at: 1 }],
    pending_signoffs: [{ shift_date: '2026-11-19', staff_id: 'S-USMAN', amount_minor: -25_000 }],
    takings_by_taker: [{ staff_id: 'S-SANA', amount_minor: 30_000_000 }],
    full_refunds: { count: 0, value_minor: 0 },
    fiscal: { pending: 3, acked: 83, rejected: 0, not_required: 0 },
    bills: { count: 86, average_minor: 524_844 },
    open_bills: [{ identifier: 'T2', open_minutes: 252, flagged: true }, { identifier: 'T7', open_minutes: 46, flagged: false }],
    carried_over: [{ label: '#12', carried_in: true }],
    brought_forward: [],
    carried_forward: [],
    ...over,
  };
}

const NAMES = { 'S-SANA': 'Sana', 'S-HAMZA': 'Hamza', 'S-USMAN': 'Usman', 'S-BILAL': 'Bilal', 'S-IMRAN': 'Imran', 'S-ALI': 'Ali' };
const zRow = (z_no: number, business_date: string, net: number, print: { job_id: string; state: string; printer_name: string | null } | null = null) => ({
  business_date,
  z_no,
  report: report({ kind: 'z', z_no, business_date, net_after_credits_minor: net, open_bills: [] }),
  staff_names: NAMES,
  print,
});

interface Opts {
  x?: Answer;
  pages?: Answer[];
  answers?: Answer[];
  grants?: Record<string, unknown>;
}

function setup(o: Opts = {}) {
  const query = vi.fn(async (path: string): Promise<Answer> => {
    void path;
    return o.x ?? { ok: true, data: { report: report(), staff_names: NAMES } };
  });
  const pages = [...(o.pages ?? [{ ok: true, data: { data: { reports: [zRow(43, '2026-11-19', 49_821_400), zRow(42, '2026-11-18', 41_230_000)] }, next_cursor: null } }])];
  const page = vi.fn(async (path: string): Promise<Answer> => {
    void path;
    return pages.length > 1 ? pages.shift()! : pages[0]!;
  });
  const queue = [...(o.answers ?? [])];
  const command = vi.fn(async (type: string, payload: unknown, opts?: { commandId?: string }): Promise<Answer> => {
    void type;
    void payload;
    void opts;
    return queue.shift() ?? { ok: true, data: { pending_count: 3 } };
  });
  const toasts = createToastBus();
  const shown: string[] = [];
  const show = toasts.show.bind(toasts);
  toasts.show = (x) => {
    shown.push(x.text);
    return show(x);
  };
  const shell = {
    device: { id: 'D1', type: 'cashier_kiosk', token: 't' },
    api: { query, command, page },
    live: createLiveBus(),
    toasts,
    permissions: createPermissions({ 'view-reports': { grant: 'allowed', scope: 'branch' }, ...o.grants } as never),
    config: { config: () => null, snapshot: () => ({ currency_code: 'PKR' }), subscribe: () => () => {} },
    clock: { nowMs: () => Date.UTC(2026, 10, 19, 16, 20), utcOffsetMs: 0 },
    online: true,
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, query, page, command, shown };
}

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
});

async function show(s: ReturnType<typeof setup>) {
  m = mount();
  m.render(
    <ShellContext.Provider value={s.shell}>
      <ReportsScreen />
    </ShellContext.Provider>,
  );
  await flush();
  return m;
}

const rows = (v: Mounted, card: string) =>
  [...v.container.querySelectorAll('.b5-rc')].find((c) => c.querySelector('h3')?.textContent === card)?.querySelectorAll('.b5-rr') ?? [];
const rowText = (v: Mounted, card: string) => [...rows(v, card)].map((r) => r.textContent);
const seg = (v: Mounted, text: string) => [...v.container.querySelectorAll<HTMLButtonElement>('.b5-seg button')].find((b) => b.textContent?.trim() === text)!;

describe('[05 §8 Reports, §6] Today so far (frame XReport)', () => {
  it('reads the X; the head line; four KPIs (net after credits, bills, average, fiscal)', async () => {
    const s = setup();
    const v = await show(s);
    expect(s.query.mock.calls[0]![0]).toBe('/queries/x-report');
    expect(seg(v, 'Today so far').getAttribute('aria-pressed')).toBe('true');
    expect(v.container.querySelector('.b5-rep-line .b5-note')?.textContent).toBe('Today so far · Thu 19 Nov · issued 4:15 PM · PKR');
    const kpis = [...v.container.querySelectorAll('.b5-kpi')].map((k) => [k.querySelector('span')?.textContent, k.querySelector('b')?.textContent, k.querySelector('small')?.textContent]);
    expect(kpis).toEqual([
      ['Net after credits', 'Rs 453,717', 'so far today'],
      // ⚠️ 05 v1.0.37 §6 (6) (BUG-20): Bills (customer bills) with the invoices named under it
      ['Bills', '86', '86 invoices · 1 credit note'],
      ['Average bill', 'Rs 5,248', 'net sales ÷ bills (every paid bill, Rs 0 and refunded ones too; a split bill counts once)'],
      ['Fiscal', '3 waiting', '83 accepted · 0 not accepted'],
    ]);
  });

  it('[05 v1.0.37 #88c; QA-R2 BUG-20] a split bill (two invoices) and four other bills: Bills 5 · "6 invoices", the average over 5 — never "Invoices 6" beside "5 bills"', async () => {
    const base = report();
    const v = await show(setup({ x: { ok: true, data: { report: { ...base, sales: { ...base.sales, invoice_count: 6 }, bills: { count: 5, average_minor: 100_000 } }, staff_names: NAMES } } }));
    const kpis = [...v.container.querySelectorAll('.b5-kpi')].map((k) => [k.querySelector('span')?.textContent, k.querySelector('b')?.textContent, k.querySelector('small')?.textContent]);
    expect(kpis[1]).toEqual(['Bills', '5', '6 invoices · 1 credit note']);
    expect(kpis[2]).toEqual(['Average bill', 'Rs 1,000', 'net sales ÷ bills (every paid bill, Rs 0 and refunded ones too; a split bill counts once)']);
    // ⚠️ 05 v1.0.73 QA15-16: the line states the formula the figure uses (net of returns; a bill refunded in full is not in the divisor)
    expect(v.container.querySelector('.b5-kpis')?.textContent).not.toContain('Invoices');
  });

  it('[R-83] Sales: gross, discounts by reason, service charge, net, one row per tax (key, rate, label), rounding apart, total, credits, net after credits', async () => {
    const v = await show(setup());
    expect(rowText(v, 'Sales')).toEqual([
      'Gross412,600',
      'Discounts · 3−4,180',
      'Regular customer · 2−2,960',
      'Owner guest · 1−1,220',
      // ⚠️ 05 v1.0.70 QA12-10: Net sales (items) before the service charge (labels and order only)
      'Net sales (items)410,770',
      'Service charge2,350',
      'Punjab sales tax on services · 16 % · cash37,840',
      'Punjab sales tax on services · 5 % · digital8,714',
      'Rounding+39',
      'Total459,713',
      'Credits · 1−5,996',
      'Wrong payment type · 1−5,996',
      'Net after credits453,717',
    ]);
    expect(rows(v, 'Sales')[8]!.className).toContain('rnd');
  });

  // ⚠️ 05 DZ-7 (QA, owner 2026-12-21, D-4 → 12 v1.6 R-2; QA R3-13 (4)): the paper's "Delivery charges" row, under Net
  // sales (items), which no longer holds it; the rows still add up to the Total (rounding unchanged)
  it('[05 DZ-7, owner D-4] "Delivery charges" under "Net sales (items)" (Urdu too); none → no row', async () => {
    const sales = { ...report().sales, gross_minor: 41_395_000, net_minor: 40_977_000, delivery_charge_minor: 100_000 };
    const v = await show(setup({ x: { ok: true, data: { report: report({ sales }), staff_names: NAMES } } }));
    expect(rowText(v, 'Sales').slice(0, 7)).toEqual(['Gross413,950', 'Discounts · 3−4,180', 'Regular customer · 2−2,960', 'Owner guest · 1−1,220', 'Net sales (items)409,770', 'Delivery charges1,000', 'Service charge2,350']);
    expect(rowText(v, 'Sales')).toContain('Rounding+39');
    expect(rowText(v, 'Sales')).toContain('Total459,713');
    v.unmount();
    m = null;
    setLanguage('ur');
    const u = await show(setup({ x: { ok: true, data: { report: report({ sales }), staff_names: NAMES } } }));
    const charge = [...u.container.querySelectorAll('.b5-rr')].map((r) => r.textContent ?? '').find((x) => x.includes(ur['billing.report.delivery_charges']!));
    expect(charge).toContain('1,000');
    expect(ur['billing.report.delivery_charges']).toBe('ڈیلیوری چارجز');
    u.unmount();
    m = null;
    setLanguage('en');
    const plain = await show(setup());
    expect(rowText(plain, 'Sales').join('|')).not.toContain('Delivery charges');
  });

  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns on their own line after Full refunds, by approving manager
  it('[05 v1.0.103 D-19] "Returns · 2" and "approved by Imran · 1" rows (Urdu too); none → no row', async () => {
    const returns = { count: 2, value_minor: 130_000, approvers: [{ approver_staff_id: 'S-ALI', count: 1, value_minor: 65_000 }, { approver_staff_id: 'S-IMRAN', count: 1, value_minor: 65_000 }] };
    const v = await show(setup({ x: { ok: true, data: { report: report({ returns }), staff_names: NAMES } } }));
    const rows = rowText(v, 'Sales');
    const at = rows.indexOf('Returns · 2−1,300');
    expect(at).toBeGreaterThan(0);
    expect(rows.slice(at + 1, at + 3)).toEqual(['approved by Ali · 1−650', 'approved by Imran · 1−650']);
    v.unmount();
    m = null;
    setLanguage('ur');
    const u = await show(setup({ x: { ok: true, data: { report: report({ returns }), staff_names: NAMES } } }));
    expect(u.container.querySelector('[data-returns]')!.textContent).toBe('واپسیاں · 2');
    u.unmount();
    m = null;
    setLanguage('en');
    const plain = await show(setup());
    expect(rowText(plain, 'Sales').join('|')).not.toContain('Returns ·');
  });

  it('[05 v1.0.41 DB-31, DB-12] a return\'s credit reads its return reason by its label (Urdu draft too), never the code', async () => {
    const credits = { count: 3, value_minor: 300_000, by_reason: [{ reason_code: 'cold', count: 1, value_minor: 100_000 }, { reason_code: 'wrong_item', count: 1, value_minor: 100_000 }, { reason_code: 'late', count: 1, value_minor: 100_000 }] };
    const v = await show(setup({ x: { ok: true, data: { report: report({ credits }), staff_names: NAMES } } }));
    expect(rowText(v, 'Sales').slice(10, 14)).toEqual(['Credits · 3−3,000', 'Cold / not fresh · 1−1,000', 'Wrong item served · 1−1,000', 'Took too long · 1−1,000']); // ⚠️ 05 v1.0.76 QA17 NIT 36
    v.unmount();
    m = null;
    setLanguage('ur');
    const u = await show(setup({ x: { ok: true, data: { report: report({ credits }), staff_names: NAMES } } }));
    const text = [...u.container.querySelectorAll('.b5-rr')].map((r) => r.textContent).join('|');
    for (const k of ['cold', 'wrong_item', 'late'] as const) expect(text).toContain(ur[`billing.return_reason.${k}`]);
    expect(text).not.toContain('wrong_item');
  });

  it('[12 v1.6 (QA) R3-13 (5)] a delivery cancel / came-back credit reads its label ("Delivery cancelled"), never the code', async () => {
    const credits = { count: 3, value_minor: 300_000, by_reason: [{ reason_code: 'delivery_cancelled', count: 2, value_minor: 200_000 }, { reason_code: 'delivery_came_back', count: 1, value_minor: 100_000 }] };
    const v = await show(setup({ x: { ok: true, data: { report: report({ credits }), staff_names: NAMES } } }));
    expect(rowText(v, 'Sales').slice(10, 13)).toEqual(['Credits · 3−3,000', 'Delivery cancelled · 2−2,000', 'Delivery came back · 1−1,000']);
    v.unmount();
    m = null;
  });

  it('[12 v1.6 (QA) R3-13 (2); 05 v1.0.102 DZ-4, QA18-9] the screen has the paper\'s RIDERS and DELIVERY OPEN (no "float" on screen, R5-49); zero lines left out', async () => {
    const delivery = {
      riders: [{ rider_staff_id: 'S-BILAL', floats_out_minor: 550_000, floats_returned_minor: 550_000, cod_collected_minor: 304_000, short_loss_minor: 0, short_owed_minor: 12_000, owed_repaid_minor: 0, owed_written_off_minor: 12_000, extra_minor: 0, trips: 5, delivered: 4, came_back: 1, avg_delivered_minutes: 3 }],
      open: { paid_out: { count: 0, amount_minor: 0 }, refunds_owed: { count: 1, amount_minor: 104_000 }, money_held: { count: 0, amount_minor: 0 }, floats: [{ rider_staff_id: 'S-BILAL', amount_minor: 50_000, age_minutes: 40 }], receivables: [] },
    };
    const v = await show(setup({ x: { ok: true, data: { report: report({ delivery }), staff_names: NAMES } } }));
    const riders = rowText(v, 'Riders');
    expect(riders).toEqual(['Bilal', 'Change money out5,500', 'Change money back5,500', 'COD collected3,040', 'Short (owed)120', 'Owed written off120', 'Trips 5 · delivered 4 · came back 1', 'Avg to door3 min']);
    expect(rowText(v, 'Delivery open')).toEqual(['Refunds owed (1)1,040', 'Change money out · Bilal · 40 min500']);
    expect(v.container.textContent).not.toMatch(/float/i);
    v.unmount();
    m = null;
  });

  it('Payments by mode (in / back / change given), takings by person; shifts with their state (uncounted: no expected); fiscal; open bills; petty; comps, voids, reopens', async () => {
    const v = await show(setup());
    expect(rowText(v, 'Payments by mode')).toEqual([
      'Cash · in264,749',
      'Cash · back−325',
      'Card165,210',
      // ⚠️ 05 v1.0.73 QA15-17: the change given is a memo outside the payment lines ("in" is already net of it) — never a
      // line that adds into the section
      'Cash change given · already out of “in” (not added)41,880',
      'Takings by person',
      'Sana300,000',
      'Brought forward0',
      'Carried forward0',
    ]);
    expect(rowText(v, 'Shifts')).toEqual([
      'Sana · starting cash 5,000 · openOpen',
      'Hamza · expected 12,520 · counted 12,480 · Short 40Within',
      'Usman · expected 39,110 · counted 38,860 · Short 250Pending sign-off',
      'Bilal · skipped the countSkipped',
      'Cash difference sign-offs today',
      'Usman · 17 Nov · −150Approved by Imran · 12:00 AM',
      'Pending sign-offs1',
      'Usman · 19 Nov−250',
    ]);
    expect(rowText(v, 'Fiscal')).toEqual(['Accepted83', 'Pending3', 'Not accepted0', 'Not required0']);
    // ⚠️ 05 v1.0.40 DG-12 (B10): every open bill is listed (count = rows), the long-open ones marked
    expect(rowText(v, 'Open bills')).toEqual(['Open now2', 'Open too longT2 · 4 h 12 min', 'OpenT7 · 46 min', 'Carried inToken 12']);
    expect(rowText(v, 'Petty cash')).toEqual(['Cash out · Supplies600', 'Open advancesAli · 1,000 · 2 h 00 min']);
    expect(rowText(v, 'Comps, voids, reopens')).toEqual(['Comps2,900', 'Comp removals1 · 1,450', 'Voids · Wastage3 · 900', 'Reopens1 · 5,996', 'asked Sana, approved Imran']);
  });

  it('[05 v1.0.71 QA13-20] takings by person: a give-back counts against who paid it out, on its own line — "Ali 3,318" then "Ali · cash back −2,010"', async () => {
    const x = report({ takings_by_taker: [{ staff_id: 'S-SANA', amount_minor: 402_000 }, { staff_id: 'S-ALI', amount_minor: 130_800, out_minor: 201_000 }] });
    const v = await show(setup({ x: { ok: true, data: { report: x, staff_names: NAMES } } }));
    const r = rowText(v, 'Payments by mode');
    const at = r.indexOf('Takings by person');
    expect(r.slice(at + 1, at + 4)).toEqual(['Sana4,020', 'Ali3,318', 'Ali · cash back−2,010']);
  });

  it('[05 v1.0.79 QA18-9] the screen\'s report has the paper\'s WALLETS TO VERIFY: today\'s first ("To verify · JazzCash · Sana"), then an earlier day\'s ("To verify · from 18 Nov · …")', async () => {
    const x = report({
      unverified: {
        count: 3,
        amount_minor: 640_600,
        entries: [
          { payment_id: 'p0', mode_name: 'Bank / Raast', amount_minor: 135_000, taken_by_staff_id: 'S-SANA', state: 'unverified', from_business_date: '2026-11-18' },
          { payment_id: 'p1', mode_name: 'JazzCash', amount_minor: 113_600, taken_by_staff_id: 'S-SANA', state: 'unverified' },
          { payment_id: 'p2', mode_name: 'Easypaisa', amount_minor: 392_000, taken_by_staff_id: 'S-ALI', state: 'unverified' },
        ],
      },
    });
    const v = await show(setup({ x: { ok: true, data: { report: x, staff_names: NAMES } } }));
    expect(rowText(v, 'Wallets to verify')).toEqual(['To verify · JazzCash · Sana1,136', 'To verify · Easypaisa · Ali3,920', 'To verify · from 18 Nov · Bank / Raast · Sana1,350']);
  });

  // ⚠️ 05 v1.0.119 CD-1 (QA R-85): the closed day (ClosedDays.tsx draws this same ReportBody)
  it('[05 v1.0.119 CD-1] a closed day with a card difference: slip total, our total, Short / Extra (Urdu too); a day that matches, or Today so far, has none', async () => {
    const body = (over: Partial<ReportDocInput>): Mounted => {
      m = mount();
      m.render(
        <ShellContext.Provider value={setup().shell}>
          <ReportBody report={report({ kind: 'z', z_no: 5, ...over })} names={NAMES} offset={0} retry={null} />
        </ShellContext.Provider>,
      );
      return m;
    };
    const line = (name: string, pos: number, typed: number | null) => ({ mode_id: name, name, pos_total_minor: pos, typed_total_minor: typed, difference_minor: typed === null ? null : typed - pos, flagged: typed !== null && typed !== pos });
    const said = (v: Mounted) => [...v.container.querySelectorAll('[data-card-slip] .b5-rr')].map((r) => r.textContent);
    const off = (v: Mounted) => (v.unmount(), (m = null));

    let v = body({ card_methods: [line('Card', 1_655_000, 1_650_000)] });
    expect(said(v)).toEqual(['Slip total16,500', 'POS total16,550', 'Short50']);
    off(v);
    v = body({ card_methods: [line('Card · HBL', 100_000, 90_000), line('Card · UBL', 5_000, 5_000), line('Card · Meezan', 0, 2_000)] });
    expect(said(v)).toEqual(['Card · HBL', 'Slip total900', 'POS total1,000', 'Short100', 'Card · Meezan', 'Slip total20', 'POS total0', 'Extra20']);
    off(v);
    for (const over of [{}, { card_methods: [line('Card', 80_000, 80_000), line('Card · UBL', 5_000, null)] }, { kind: 'x' as const, z_no: null, card_methods: [line('Card', 1_655_000, 1_650_000)] }]) {
      v = body(over);
      expect(v.container.querySelector('[data-card-slip]')).toBeNull();
      off(v);
    }
    setLanguage('ur');
    v = body({ card_methods: [line('Card', 1_655_000, 1_650_000)] });
    // each amount is one piece of its own in Urdu (`piece`)
    expect(said(v)).toEqual([`${ur['billing.card_check.typed']}${piece('16,500')}`, `${ur['billing.card_check.pos']}${piece('16,550')}`, `${dt('shift.short')}${piece('50')}`]);
  });

  it('[§6] Retry fiscal now only with close-business-day: RetryFiscalNow {} → "{n} waiting — sending now"; reads the X again', async () => {
    const none = await show(setup());
    expect(none.buttons().some((b) => b.textContent === 'Retry fiscal now')).toBe(false);
    none.unmount();
    const s = setup({ grants: { 'close-business-day': { grant: 'allowed', scope: 'branch' } } });
    m = await show(s);
    m.click(m.button('Retry fiscal now'));
    await flush();
    expect(s.command.mock.calls[0]!.slice(0, 2)).toEqual(['RetryFiscalNow', {}]);
    expect(s.shown).toEqual(['3 waiting — sending now']);
    expect(s.query).toHaveBeenCalledTimes(2);
  });

  it('[05 v1.0.62 QA9-20 (R9-20)] two shifts of one person are told apart by their times; an open one "– now"', async () => {
    const at = (h: number, mm: number) => Date.UTC(2026, 10, 19, h, mm); // utcOffsetMs 0
    const sh = { float_minor: 0, expected_minor: 100, counted_minor: 100, variance_minor: 0, skipped: false, signoff_state: null };
    const shifts = [
      { staff_id: 'S-ALI', ...sh, opened_at: at(9, 0), closed_at: at(13, 30) },
      { staff_id: 'S-ALI', ...sh, counted_minor: null, opened_at: at(14, 5), closed_at: null },
      { staff_id: 'S-SANA', ...sh },
    ];
    const v = await show(setup({ x: { ok: true, data: { report: report({ shifts, variance_signoffs: [], pending_signoffs: [] }), staff_names: NAMES } } }));
    const names = [...rows(v, 'Shifts')].slice(0, 3).map((r) => r.querySelector('[data-shift-who]')?.textContent);
    expect(names).toEqual(['Ali · 9:00 AM – 1:30 PM', 'Ali · 2:05 PM – now', 'Sana']);
  });

  it('[review M1] the hub\'s sign-off strings: pending sign-off warn, approved ok, disputed danger; an unknown one as is, never "Within"', async () => {
    const shifts = (['pending sign-off', 'approved', 'disputed', 'odd'] as const).map((st, i) => ({ staff_id: `S${i}`, float_minor: 0, expected_minor: 100, counted_minor: 90, variance_minor: -10, skipped: false, signoff_state: st }));
    const v = await show(setup({ x: { ok: true, data: { report: report({ shifts, variance_signoffs: [], pending_signoffs: [] }), staff_names: {} } } }));
    const chips = [...rows(v, 'Shifts')].slice(0, 4).map((r) => [r.querySelector('.st')?.textContent, r.querySelector('.st')?.className]);
    expect(chips).toEqual([
      ['Pending sign-off', 'st c-warn'],
      ['Approved', 'st c-ok'],
      ['Disputed', 'st c-danger'],
      ['odd', 'st c-warn'],
    ]);
  });

  it('[§6] each discount\'s asker and approver (frame: "asked Sana, approved Imran")', async () => {
    const discounts = { count: 2, value_minor: 418_000, by_reason: [], entries: [{ requester_staff_id: 'S-SANA', approver_staff_id: 'S-IMRAN', method: 'approval', value_minor: 296_000 }, { requester_staff_id: 'S-ALI', approver_staff_id: null, method: 'direct', value_minor: 122_000 }] };
    const base = report();
    const v = await show(setup({ x: { ok: true, data: { report: { ...base, sales: { ...base.sales, discounts } }, staff_names: NAMES } } }));
    expect(rowText(v, 'Sales').slice(1, 4)).toEqual(['Discounts · 2−4,180', 'asked Sana, approved Imran−2,960', 'Ali−1,220']);
  });

  it('[review m2] brought / carried forward: the hub\'s rows by mode and staff, never a client total', async () => {
    const v = await show(setup({ x: { ok: true, data: { report: report({ brought_forward: [{ mode_name: 'Cash', staff_id: 'S-SANA', amount_minor: 100_000 }, { mode_name: 'Card', staff_id: 'S-SANA', amount_minor: 50_000 }] }), staff_names: NAMES } } }));
    const pay = rowText(v, 'Payments by mode');
    expect(pay).toContain('Brought forward');
    expect(pay).toContain('Cash · Sana1,000');
    expect(pay).toContain('Card · Sana500');
    expect(v.text()).not.toContain('1,500');
  });

  it('[QA P9-60] Urdu: "2 bills · 2,990" is one piece of its own in the left-to-right value box, so the count never stands at the amount', async () => {
    setLanguage('ur');
    try {
      const v = await show(setup({ x: { ok: true, data: { report: report({ carried_bills: { count: 2, amount_minor: 299_000 } }), staff_names: NAMES } } }));
      expect(v.text()).toMatch(/\u2068[^\u2069]*2[^\u2069]*بل · 2,990\u2069/);
    } finally {
      setLanguage('en');
    }
  });

  it('[05 v1.0.68 QA11-6, QA11-5 (R11-6, R11-5)] Brought / Carried forward = the carried bills\' count and money (never 0); Wallet not received says "marked by Imran"', async () => {
    const v = await show(
      setup({
        x: {
          ok: true,
          data: {
            report: { ...report(), brought_bills: { count: 9, amount_minor: 2_679_800 }, carried_bills: { count: 7, amount_minor: 2_389_900 }, not_received: { count: 1, amount_minor: 41_200, marked_by: ['S-IMRAN'] } } as never,
            staff_names: NAMES,
          },
        },
      }),
    );
    const pay = rowText(v, 'Payments by mode');
    expect(pay).toContain('Brought forward9 bills · 26,798');
    expect(pay).toContain('Carried forward7 bills · 23,899');
    const nr = v.container.querySelector('[data-not-received]')!;
    expect(nr.textContent).toContain('marked by Imran');
    expect(nr.textContent).not.toMatch(/asked|approved/);
  });

  it('[review m4] no open day (BUSINESS_DAY_NOT_OPEN): its own note and See day reports, no Try again', async () => {
    const s = setup({ x: { ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } } });
    const v = await show(s);
    expect(v.text()).toContain('No day is open, so there is nothing so far today.');
    expect(v.buttons().some((b) => b.textContent === 'Try again')).toBe(false);
    v.click(v.button('See day reports'));
    await flush();
    expect(seg(v, 'Day reports').getAttribute('aria-pressed')).toBe('true');
    expect(s.page).toHaveBeenCalledTimes(1);
  });

  it('[review m8] Retry fiscal now only with something pending', async () => {
    const v = await show(setup({ grants: { 'close-business-day': { grant: 'allowed', scope: 'branch' } }, x: { ok: true, data: { report: report({ fiscal: { pending: 0, acked: 86, rejected: 0, not_required: 0 } }), staff_names: NAMES } } }));
    expect(v.buttons().some((b) => b.textContent === 'Retry fiscal now')).toBe(false);
    expect(v.container.querySelectorAll('.b5-kpi')[3]!.querySelector('b')?.textContent).toBe('All sent');
  });

  // ⚠️ 05 v1.0.72 QA14 NIT: Day 1's Z said "Fiscal: All sent" when nothing was sent (all 14 not required)
  it('[05 v1.0.72 QA14 NIT] nothing needed sending (all not required) → "None required", never "All sent"', async () => {
    const v = await show(setup({ x: { ok: true, data: { report: report({ fiscal: { pending: 0, acked: 0, rejected: 0, not_required: 14 } }), staff_names: NAMES } } }));
    expect(v.container.querySelectorAll('.b5-kpi')[3]!.querySelector('b')?.textContent).toBe('None required');
  });

  // ⚠️ 05 v1.0.61 QA8-25 (lead 2026-12-04): the day's drops to the safe beside petty cash (never a petty line)
  it('[05 v1.0.61 QA8-25] Cash to safe · n under petty cash; none → no line', async () => {
    const v = await show(setup({ x: { ok: true, data: { report: report({ cash_to_safe: { count: 2, amount_minor: 2_000_000 } }), staff_names: NAMES } } }));
    expect(rowText(v, 'Petty cash')).toContain('Cash to safe2 · 20,000');
    const none = await show(setup());
    expect(rowText(none, 'Petty cash').some((r) => r?.startsWith('Cash to safe'))).toBe(false);
  });

  it('a negative net after credits (a day of refunds) reads with its sign', async () => {
    const v = await show(setup({ x: { ok: true, data: { report: report({ net_after_credits_minor: -59_960 }), staff_names: NAMES } } }));
    expect(v.container.querySelector('.b5-kpi.hero b')?.textContent).toBe('−Rs 600'); // ⚠️ 05 v1.0.54 R5-46: one minus sign (U+2212)
  });

  it('rejected invoices: "Not accepted invoices need a fix from support"', async () => {
    const v = await show(setup({ x: { ok: true, data: { report: report({ fiscal: { pending: 0, acked: 80, rejected: 2, not_required: 0 } }), staff_names: NAMES } } }));
    expect(v.text()).toContain('Not accepted invoices need a fix from support');
    expect(v.container.querySelectorAll('.b5-kpi')[3]!.querySelector('b')?.textContent).toBe('2 not accepted');
  });

  it('a refusal or the hub down: its text and Try again', async () => {
    const v = await show(setup({ x: { ok: false, error: { kind: 'network' } } }));
    expect(v.container.querySelector('.msg span')?.textContent).toBe('Needs the hub');
    expect(v.buttons().some((b) => b.textContent === 'Try again')).toBe(true);
  });
});

describe('[05 §8 Reports, §6, R-85] Day reports (frames ZList, ZReport)', () => {
  it('newest first by z_no (a date can have two); each row: Z no, date, invoices · closed time, net; the first is shown', async () => {
    const s = setup({ pages: [{ ok: true, data: { data: { reports: [zRow(44, '2026-11-19', 1_000_000), zRow(43, '2026-11-19', 49_821_400), zRow(42, '2026-11-18', 41_230_000)] }, next_cursor: null } }] });
    const v = await show(s);
    v.click(seg(v, 'Day reports'));
    await flush();
    expect(s.page.mock.calls[0]![0]).toBe('/queries/z-reports?limit=20');
    const list = [...v.container.querySelectorAll('.b5-zl')];
    expect(list.map((r) => r.querySelector('.z')?.textContent)).toEqual(['DR-0044', 'DR-0043', 'DR-0042']);
    expect(list[1]!.textContent).toBe('DR-0043Thu 19 Nov86 invoices · closed 4:15 PMDay report not printed — print it from Day reportsRs 498,214net');
    expect(list[0]!.className).toContain('is-sel');
    expect(v.container.querySelector('.b5-kpi small')?.textContent).toBe('DR-0044');
    v.click(list[2] as HTMLElement);
    await flush();
    expect(v.container.querySelector('.b5-zl.is-sel .z')?.textContent).toBe('DR-0042');
    expect(v.container.querySelector('.b5-kpi.hero b')?.textContent).toBe('Rs 412,300');
    // a Z has no open bills card (X only)
    expect(rows(v, 'Open bills')).toHaveLength(0);
  });

  it('cursor paging: Load older asks the next page and appends it', async () => {
    const s = setup({
      pages: [
        { ok: true, data: { data: { reports: [zRow(43, '2026-11-19', 1)] }, next_cursor: 'C1' } },
        { ok: true, data: { data: { reports: [zRow(42, '2026-11-18', 2)] }, next_cursor: null } },
      ],
    });
    const v = await show(s);
    v.click(seg(v, 'Day reports'));
    await flush();
    v.click(v.button('Load older'));
    await flush();
    expect(s.page.mock.calls[1]![0]).toBe('/queries/z-reports?limit=20&cursor=C1');
    expect([...v.container.querySelectorAll('.b5-zl .z')].map((z) => z.textContent)).toEqual(['DR-0043', 'DR-0042']);
    expect(v.buttons().some((b) => b.textContent === 'Load older')).toBe(false);
  });

  it('[review m5] a double tap on Load older reads one page; a row seen already is not repeated', async () => {
    let release: (a: Answer) => void = () => {};
    const s = setup({ pages: [{ ok: true, data: { data: { reports: [zRow(43, '2026-11-19', 1)] }, next_cursor: 'C1' } }] });
    const v = await show(s);
    v.click(seg(v, 'Day reports'));
    await flush();
    s.page.mockImplementationOnce(() => new Promise<Answer>((r) => (release = r)));
    const older = v.button('Load older');
    v.click(older);
    v.click(older);
    release({ ok: true, data: { data: { reports: [zRow(43, '2026-11-19', 1), zRow(42, '2026-11-18', 2)] }, next_cursor: null } });
    await flush();
    expect(s.page).toHaveBeenCalledTimes(2);
    expect([...v.container.querySelectorAll('.b5-zl .z')].map((z) => z.textContent)).toEqual(['DR-0043', 'DR-0042']);
  });

  it('no Z yet: "No day reports yet"', async () => {
    const v = await show(setup({ pages: [{ ok: true, data: { data: { reports: [] }, next_cursor: null } }] }));
    v.click(seg(v, 'Day reports'));
    await flush();
    expect(v.text()).toContain('No day reports yet');
  });
});

describe('[05 §6, R-87; frames XReport, ZReport] Print (hub task 27b)', () => {
  it('X: Print → PrintReport { doc: x_report } (no ref_id); "Sent to {printer}"', async () => {
    const s = setup({ answers: [{ ok: true, data: { printed: true, job_id: 'J1', printer_name: 'Counter' } }] });
    const v = await show(s);
    v.click(v.button('Print'));
    await flush();
    expect(s.command.mock.calls[0]!.slice(0, 2)).toEqual(['PrintReport', { doc: 'x_report' }]);
    expect(s.shown).toEqual(['Sent to Counter']);
  });

  it('no printer routed (printed: false) says so; a refusal reads its text; a lost reply resends with the same command_id', async () => {
    const s = setup({
      answers: [
        { ok: true, data: { printed: false, job_id: null, printer_name: null } },
        { ok: false, error: { kind: 'api', status: 409, code: 'BUSINESS_DAY_NOT_OPEN', details: {} } },
        { ok: false, error: { kind: 'network' } },
        { ok: true, data: { printed: true, job_id: 'J2', printer_name: 'Counter' } },
      ],
    });
    const v = await show(s);
    for (let i = 0; i < 4; i++) {
      v.click(v.button('Print'));
      await flush();
    }
    expect(s.shown[0]).toBe('No printer is set up for reports — nothing printed');
    // review m1: the day closed meanwhile — its own text, and the X view reads again (closed-day state)
    expect(s.shown[1]).toBe('No day is open, so there is nothing to print for today.');
    expect(s.shown[2]).toBe('Needs the hub');
    const [, , c, d] = s.command.mock.calls;
    expect((d![2] as { commandId: string }).commandId).toBe((c![2] as { commandId: string }).commandId);
  });

  it('offline: Print sends nothing and says "Needs the hub"', async () => {
    const s = setup();
    (s.shell as { online: boolean }).online = false;
    const v = await show(s);
    v.click(v.button('Print'));
    await flush();
    expect(s.command).not.toHaveBeenCalled();
    expect(s.shown).toEqual(['Needs the hub']);
  });

  it('[R-87 (1)] an older Z of a date on a later page: still no Print (its date\'s latest is on page 1)', async () => {
    const s = setup({
      pages: [
        { ok: true, data: { data: { reports: [zRow(44, '2026-11-19', 1)] }, next_cursor: 'C1' } },
        { ok: true, data: { data: { reports: [zRow(43, '2026-11-19', 2)] }, next_cursor: null } },
      ],
    });
    const v = await show(s);
    v.click(seg(v, 'Day reports'));
    await flush();
    v.click(v.button('Load older'));
    await flush();
    v.click(v.container.querySelectorAll('.b5-zl')[1] as HTMLElement);
    await flush();
    expect(v.buttons().some((b) => b.textContent === 'Print')).toBe(false);
    expect(v.text()).toContain('Only the latest day report of a date prints');
  });

  it('[R-87 (1), R-85] Z: Print sends the business date; a date closed twice prints only its latest Z (z_no), the older one says so', async () => {
    const s = setup({
      pages: [{ ok: true, data: { data: { reports: [zRow(44, '2026-11-19', 1), zRow(43, '2026-11-19', 2), zRow(42, '2026-11-18', 3)] }, next_cursor: null } }],
      answers: [{ ok: true, data: { printed: true, job_id: 'J3', printer_name: 'Office' } }],
    });
    const v = await show(s);
    v.click(seg(v, 'Day reports'));
    await flush();
    v.click(v.button('Print'));
    await flush();
    expect(s.command.mock.calls[0]!.slice(0, 2)).toEqual(['PrintReport', { doc: 'z_report', ref_id: '2026-11-19' }]);
    v.click(v.container.querySelectorAll('.b5-zl')[1] as HTMLElement);
    await flush();
    expect(v.buttons().some((b) => b.textContent === 'Print')).toBe(false);
    expect(v.text()).toContain('Only the latest day report of a date prints');
    v.click(v.container.querySelectorAll('.b5-zl')[2] as HTMLElement);
    await flush();
    expect(v.buttons().some((b) => b.textContent === 'Print')).toBe(true);
  });
});

// R-93 (05 v1.0.32 §8 Reports, §6; E2E re-run R-3): each Z row says whether that Day report printed, from its `print` (the
// Day close texts; 'expired' → no line); after Print on a Z the list is read again to show the new job.
describe('[05 v1.0.32 §8 Reports, R-93] the Z print state on each Z row', () => {
  const lines = (v: Mounted) => [...v.container.querySelectorAll('.b5-zl')].map((r) => r.querySelector('.b5-zprint')?.textContent ?? null);
  const job = (state: string, printer_name: string | null = 'Office') => ({ job_id: 'J', state, printer_name });

  it('each row: printed / printing / problem / not printed / cancelled; expired has no line', async () => {
    const rows = [
      zRow(48, '2026-11-24', 1, job('printed')),
      zRow(47, '2026-11-23', 1, job('waiting')),
      zRow(46, '2026-11-22', 1, job('failed', 'Bar')),
      zRow(45, '2026-11-21', 1, null),
      zRow(44, '2026-11-20', 1, job('cancelled')),
      zRow(43, '2026-11-19', 1, { job_id: 'J', state: 'expired', printer_name: null }),
    ];
    const v = await show(setup({ pages: [{ ok: true, data: { data: { reports: rows }, next_cursor: null } }] }));
    v.click(seg(v, 'Day reports'));
    await flush();
    expect(lines(v)).toEqual([
      'Day report printed on Office',
      'Day report printing on Office…',
      'Day report printing… — printer problem on Bar',
      'Day report not printed — print it from Day reports',
      'Day report not printed — print it from Day reports',
      null,
    ]);
  });

  it('after Print on a Z the Z list of its date is read again (the new job shows); the picked Z stays picked', async () => {
    const s = setup({
      pages: [
        { ok: true, data: { data: { reports: [zRow(43, '2026-11-19', 1, null), zRow(42, '2026-11-18', 2, null)] }, next_cursor: null } },
        { ok: true, data: { data: { reports: [zRow(42, '2026-11-18', 2, job('waiting'))] }, next_cursor: null } },
      ],
      answers: [{ ok: true, data: { printed: true, job_id: 'J2', printer_name: 'Office' } }],
    });
    const v = await show(s);
    v.click(seg(v, 'Day reports'));
    await flush();
    v.click(v.container.querySelectorAll('.b5-zl')[1] as HTMLElement);
    await flush();
    v.click(v.button('Print'));
    await flush();
    expect(s.command.mock.calls[0]!.slice(0, 2)).toEqual(['PrintReport', { doc: 'z_report', ref_id: '2026-11-18' }]);
    expect(s.page.mock.calls.map((c) => c[0])).toEqual(['/queries/z-reports?limit=20', '/queries/z-reports?business_date=2026-11-18&limit=1']);
    expect(lines(v)[1]).toBe('Day report printing on Office…');
    expect(v.container.querySelectorAll('.b5-zl')[1]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('[review m4] a Z on a later page: after Print its own row shows the new job', async () => {
    const s = setup({
      pages: [
        { ok: true, data: { data: { reports: [zRow(43, '2026-11-19', 1, null)] }, next_cursor: 'C1' } },
        { ok: true, data: { data: { reports: [zRow(42, '2026-11-18', 2, null)] }, next_cursor: null } },
        { ok: true, data: { data: { reports: [zRow(42, '2026-11-18', 2, job('printed'))] }, next_cursor: null } },
      ],
      answers: [{ ok: true, data: { printed: true, job_id: 'J2', printer_name: 'Office' } }],
    });
    const v = await show(s);
    v.click(seg(v, 'Day reports'));
    await flush();
    v.click(v.button('Load older'));
    await flush();
    v.click(v.container.querySelectorAll('.b5-zl')[1] as HTMLElement);
    await flush();
    v.click(v.button('Print'));
    await flush();
    expect(s.page.mock.calls.at(-1)![0]).toBe('/queries/z-reports?business_date=2026-11-18&limit=1');
    expect(lines(v)).toEqual(['Day report not printed — print it from Day reports', 'Day report printed on Office']);
  });
});

describe('[05 §8, §6] the fiscal status line (frame OpenBillsFiscal)', () => {
  const status = (over: Partial<FiscalStatusView> = {}): FiscalStatusView => ({
    jurisdiction_id: 'PK-PB',
    adapter_key: 'PRA',
    environment: 'production',
    adapter_health: 'ok',
    last_success_at: Date.UTC(2026, 10, 19, 13, 38),
    pending_count: 0,
    oldest_pending_age_ms: null,
    rejected_count: 0,
    catch_up_window_ms: null,
    stuck: false,
    token_missing: [],
    tokens: [],
    ...over,
  });

  it('every state as the frame, worst first; none for the adapter none', () => {
    const at = (x: FiscalStatusView) => {
      const l = fiscalLineOf(x, 0);
      return l === null ? null : [l.tone, l.text];
    };
    expect(at(status())).toEqual(['c-ok', 'Fiscal: all sent']);
    expect(fiscalLineOf(status(), 0)?.small).toBe('last 1:38 PM');
    expect(fiscalLineOf(status({ last_success_at: null }), 0)?.small).toBeUndefined();
    // review m7: an ack of an earlier day names its date
    expect(fiscalLineOf(status(), 0, Date.UTC(2026, 10, 19, 15, 0))?.small).toBe('last 1:38 PM');
    expect(fiscalLineOf(status(), 0, Date.UTC(2026, 10, 20, 9, 0))?.small).toBe('last 19 Nov 1:38 PM');
    expect(at(status({ pending_count: 3, oldest_pending_age_ms: 12 * 60_000 }))).toEqual(['c-info', 'Fiscal: 3 waiting · oldest 12 min']);
    expect(at(status({ pending_count: 3, oldest_pending_age_ms: 125 * 60_000, stuck: true }))).toEqual(['c-warn', 'Fiscal: 3 waiting · oldest 2 h 05 min — tell a manager']);
    expect(at(status({ rejected_count: 1, pending_count: 3 }))).toEqual(['c-danger', 'Fiscal: 1 not accepted — tell a manager']);
    expect(at(status({ token_missing: [{ pos_id: 'P1', name: 'token' }], rejected_count: 1 }))).toEqual(['c-danger', 'Fiscal: not set up on this hub — tell the owner']);
    expect(at(status({ adapter_health: 'failing' }))).toEqual(['c-warn', 'Fiscal: can’t reach the authority']);
    expect(at(status({ adapter_health: 'unknown', last_success_at: null }))).toEqual(['c-mute', 'Fiscal: not checked yet']);
    expect(at(status({ adapter_key: 'none' }))).toBeNull();
  });

  it('the line reads GET /queries/fiscal-status and never shows a token or a pos id', async () => {
    const s = setup({ x: { ok: true, data: status({ token_missing: [{ pos_id: 'POS-77', name: 'token' }], tokens: [{ pos_id: 'POS-1', name: 'token', set_at: 1 }] }) } });
    m = mount();
    m.render(
      <ShellContext.Provider value={s.shell}>
        <FiscalLine />
      </ShellContext.Provider>,
    );
    await flush();
    expect(s.query.mock.calls[0]![0]).toBe('/queries/fiscal-status');
    expect(m.container.querySelector('.b5-fis')?.className).toBe('b5-fis c-danger');
    expect(m.container.innerHTML).not.toContain('POS-');
  });

  it('[review m7] read again each minute (oldest age, stuck and health move with time)', async () => {
    vi.useFakeTimers();
    const s = setup({ x: { ok: true, data: status() } });
    m = mount();
    m.render(
      <ShellContext.Provider value={s.shell}>
        <FiscalLine />
      </ShellContext.Provider>,
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.query).toHaveBeenCalledTimes(2);
    m.unmount();
    m = null;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.query).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('adapter none or a refusal: nothing shown', async () => {
    const s = setup({ x: { ok: true, data: status({ adapter_key: 'none' }) } });
    m = mount();
    m.render(
      <ShellContext.Provider value={s.shell}>
        <FiscalLine />
      </ShellContext.Provider>,
    );
    await flush();
    expect(m.container.querySelector('.b5-fis')).toBeNull();
  });
});

describe('[05 §8 i18n] texts', () => {
  it('every key of the task 42 block is in en and in ur or 05/urdu-todo.md', () => {
    const start = enSource.indexOf('// ---- 05 client (task 42, reports)');
    expect(start).toBeGreaterThan(0);
    const end = enSource.indexOf('// ----', start + 10);
    const keys = [...enSource.slice(start, end === -1 ? undefined : end).matchAll(/^ {2}'([^']+)':/gm)].map((x) => x[1]!);
    expect(keys.length).toBeGreaterThan(30);
    for (const key of keys) {
      expect(key in en, key).toBe(true);
      expect((ur as Record<string, string | undefined>)[key] !== undefined || TODO_05.has(key), key).toBe(true);
    }
  });

  it('Urdu: the reports are in Urdu (owner 2026-12-30)', async () => {
    setLanguage('ur');
    const v = await show(setup());
    expect(seg(v, 'آج اب تک')).toBeTruthy();
  });
});

// ⚠️ 05 v1.0.73 QA15-17 (MINOR): DR-0001's "Comps, voids, reopens" had no row for the Rs 400 taken off at pay (T1 160 +
// T8 240: held rounds removed, 05 v1.0.72 QA14-12) — the report names them under Comps, voids, reopens (absent when none)
describe('[05 v1.0.73 QA15-17] held items removed at pay are listed under Comps, voids, reopens', () => {
  it('"Held items removed at pay 2 · 400" after the voids; absent when none', async () => {
    const x = report({ held_removed: { count: 2, value_minor: 40_000 } });
    const v = await show(setup({ x: { ok: true, data: { report: x, staff_names: NAMES } } }));
    expect(rowText(v, 'Comps, voids, reopens')).toEqual(['Comps2,900', 'Comp removals1 · 1,450', 'Voids · Wastage3 · 900', 'Held items removed at pay2 · 400', 'Reopens1 · 5,996', 'asked Sana, approved Imran']);
  });
});

// ⚠️ 05 v1.0.74 QA16-9 (MAJOR): DR-0002 on screen read 2,920 + 147 + 355 + 43 + "+1" = 3,466 against a Total of 3,465
describe('[05 v1.0.74 QA16-9] the Sales card adds up from its rows', () => {
  it('DR-0002: taxes 354.56 / 42.55 shown 355 / 43 → Rounding 0, Total 3,465', async () => {
    const sales = {
      invoice_count: 3,
      gross_minor: 292_000,
      discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] },
      service_charge_minor: 14_700,
      net_minor: 292_000,
      taxes: [
        { tax_code: 'PST', label: 'Sales tax', tax_profile_id: 'tp', payment_class: 'cash' as const, rate_bp: 1_600, tax_minor: 35_456 },
        { tax_code: 'PST', label: 'Sales tax', tax_profile_id: 'tp', payment_class: 'digital' as const, rate_bp: 500, tax_minor: 4_255 },
      ],
      rounding_minor: 89,
      total_minor: 346_500,
    };
    const x = report({ sales, credits: { count: 0, value_minor: 0, by_reason: [] }, net_after_credits_minor: 346_500 });
    const v = await show(setup({ x: { ok: true, data: { report: x, staff_names: NAMES } } }));
    expect(rowText(v, 'Sales').slice(0, 7)).toEqual(['Gross2,920', 'Discounts · 00', 'Net sales (items)2,920', 'Service charge147', 'Sales tax · 16 % · cash355', 'Sales tax · 5 % · digital43', 'Rounding0']);
    expect(rowText(v, 'Sales')[7]).toBe('Total3,465');
  });
});
