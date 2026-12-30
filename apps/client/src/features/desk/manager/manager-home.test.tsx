import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import { createManagerFixture, FIXTURE_REQUESTS, type ManagerFixture } from '../testing/manager-fake';
import { ManagerHome, type ManagerHomeProps } from './ManagerHome';
import { TodaySoFar } from './TodaySoFar';
import { ClosedDays } from './ClosedDays';
import { pettyLines, todayLines } from '../data/manager-live';
import { createLiveBus } from '../../staff/shell/live';
import { ShellContext } from '../../staff/shell/hooks';
import type { ReportDocInput } from '@pos/domain';

/** ⚠️ 05 v1.0.74 QA16-1: a stored day report as the hub's Z list returns it (the Sales card reads its numbers) */
const todayReport = (): ReportDocInput => ({
  kind: 'x',
  z_no: null,
  business_date: '2026-12-08',
  issued_at: Date.UTC(2026, 11, 8, 18, 0),
  currency_code: 'PKR',
  sales: { invoice_count: 1, gross_minor: 0, discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] }, service_charge_minor: 0, net_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0 },
  credits: { count: 0, value_minor: 0, by_reason: [] },
  net_after_credits_minor: 0,
  payments_by_mode: [],
  comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
  voids: [],
  reopens: { count: 0, value_minor: 0, entries: [] },
  petty_cash: [],
  open_advances: [],
  shifts: [],
  variance_signoffs: [],
  pending_signoffs: [],
  takings_by_taker: [],
  full_refunds: { count: 0, value_minor: 0 },
  fiscal: { pending: 0, acked: 0, rejected: 0, not_required: 0 },
  bills: { count: 1, average_minor: 0 },
  open_bills: [],
  carried_over: [],
  brought_forward: [],
  carried_forward: [],
});

// 05 v1.0.43 DU-21, DU-22, DU-27, DU-28 (frames ManagerHome, ManagerHomeUrdu, ManagerOffline, TodaySoFar, ClosedDays;
// CHANGES §4 row Manager tools): KPIs, the tools, requests waiting ("approve on your own phone"), the red End of day
// zone; Today so far (was X) lists every open bill (DG-12); Closed days (was Z); plain words only (DU-28).

const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 10, 28, 9, 4);
const ALL = { today: true, trail: true, shifts: true, days: true, verify: true, audit: true, devices: false, test: false, close: true };
let m: Mounted;
let data: ManagerFixture;
let nav: ReturnType<typeof vi.fn<(path: string) => void>>;
let toast: ReturnType<typeof vi.fn<(t: { text: string; tone: 'ok' | 'warn' }) => void>>;
beforeEach(() => {
  m = mount();
  nav = vi.fn<(path: string) => void>();
  toast = vi.fn<(t: { text: string; tone: 'ok' | 'warn' }) => void>();
  data = createManagerFixture();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

async function home(over: Partial<ManagerHomeProps> = {}) {
  m.render(<ManagerHome data={data} online now={() => NOW} utcOffsetMs={PKT} requests={FIXTURE_REQUESTS} can={ALL} dayOpen="open" onNavigate={nav} {...over} />);
  await flush(8);
}

describe('[05 v1.0.43 DU-21] Manager tools (frame ManagerHome)', () => {
  it('title, day line, four KPIs', async () => {
    await home();
    expect($('.dk-h h1')!.textContent).toBe('Manager tools');
    expect($('.dk-h p')!.textContent).toBe('Day 28 Nov · live · nothing is closed yet');
  });

  it('[05 v1.0.74 QA16-15] a same-date Day 2: Manager home reads "Day 28 Nov · DR-0002 · live"', async () => {
    const d0 = createManagerFixture();
    const real = d0.today.bind(d0);
    d0.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, prev_day: { business_date: r.data.business_date, z_no: 1 } } } : r;
    };
    await home({ data: d0 });
    expect($('.dk-h p')!.textContent).toBe('Day 28 Nov · DR-0002 · live · nothing is closed yet');
    expect($$('.dk-kpi').map((k) => k.textContent)).toEqual(['Sales after returnsRs 284,650Bills paid 132', 'CardRs 48,200', 'Still openRs 41,95013 bills', 'DiscountsRs 3,9407 · See who gave them']);
  });

  it('[12r GH-1] Rider trips stands with the tools only while riders are tracked', async () => {
    await home({ can: { ...ALL, riders: true } });
    const tool = $$('.dk-tool').find((b) => b.textContent!.startsWith('Rider trips'))!;
    m.click(tool);
    expect(nav.mock.calls.at(-1)![0]).toBe('/rider-trips');
    await home({ can: { ...ALL, riders: false } });
    expect($$('.dk-tool').some((b) => b.textContent!.startsWith('Rider trips'))).toBe(false);
  });

  it('the tools in the frame order with their chips; each opens its screen', async () => {
    await home();
    expect($$('.dk-tool b').map((b) => b.textContent)).toEqual(['Today so far', 'Money trail', 'Shifts', 'Closed days', 'To verify', 'Activity log']);
    expect($$('.dk-tool')[1]!.querySelector('.tk-chip')!.textContent).toBe('9'); // ⚠️ 05 v1.0.47 F19: today's trail rows (was the 7 discounts)
    expect($$('.dk-tool')[2]!.textContent).toContain('1 open · close someone’s shift');
    expect($$('.dk-tool')[4]!.querySelector('.tk-chip')!.textContent).toBe('4');
    const paths = [];
    for (const b of $$('.dk-tool')) {
      m.click(b);
      paths.push(nav.mock.calls.at(-1)![0]);
    }
    expect(paths).toEqual(['/reports', '/trail', '/day-close', '/days', '/to-verify', '/audit']);
  });

  it('a tool the person may not use is not there (05a C-1)', async () => {
    await home({ can: { ...ALL, trail: false, audit: false, devices: true } });
    expect($$('.dk-tool b').map((b) => b.textContent)).toEqual(['Today so far', 'Shifts', 'Closed days', 'To verify', 'Devices']);
  });

  it('[13 v1.3 §8] Customers, only for who may archive one; it opens #/customers', async () => {
    await home({ can: { ...ALL, customers: true } });
    const tool = $$('.dk-tool').find((b) => b.querySelector('b')!.textContent === 'Customers')!;
    m.click(tool);
    expect(nav.mock.calls.at(-1)![0]).toBe('/customers');
  });

  it('requests waiting: what, reason, % of the bill, who, when, amount; approve on your own phone', async () => {
    await home();
    const rows = $$('.dk-card .dk-kv');
    expect($('.dk-card h2')!.textContent).toBe('Requests2');
    expect(rows[0]!.textContent).toBe('Discount on Table 7 · Regular customer· 10% of Rs 6,624 · Sana · 2:07 PMRs 571');
    expect(rows[1]!.textContent).toBe('Cash difference · Ali· 12:45 PM−Rs 550');
    expect($('.dk-card .tk-hint')!.textContent).toBe('Approve on your own phone — this kiosk is shared, so it can’t approve money.');
  });

  it('[05 v1.0.47 QA-29, F19] the Money trail badge counts today’s trail rows (a void adds one), not the discounts', async () => {
    const rows = await data.moneyTrail();
    const one = rows.ok ? rows.data[3]! : null; // T2 void
    await home({ data: { ...data, moneyTrail: async () => ({ ok: true, data: one === null ? [] : [one] }) } });
    expect($$('.dk-tool')[1]!.querySelector('.tk-chip')!.textContent).toBe('1');
    await home({ data: { ...data, moneyTrail: async () => ({ ok: true, data: [] }) } });
    expect($$('.dk-tool')[1]!.querySelector('.tk-chip')!.textContent).toBe('0');
  });

  it('[05 v1.0.47 QA-28, F25] on a listed device (Imran’s own phone) no "this kiosk is shared" line: Answer opens the requests; a shared kiosk keeps the line', async () => {
    await home({ shared: false, answerPath: '/approve' });
    expect($('.dk-card .tk-hint')).toBeNull();
    expect(m.text()).not.toContain('this kiosk is shared');
    m.click(m.button('Answer'));
    expect(nav).toHaveBeenLastCalledWith('/approve');
    await home({ shared: true, answerPath: '/approve' });
    expect($('.dk-card .tk-hint')!.textContent).toBe('Approve on your own phone — this kiosk is shared, so it can’t approve money.');
  });

  it('End of day: things to finish first, Close the day… opens the checklist', async () => {
    await home();
    expect($('.dk-zone h2')!.textContent).toBe('End of day');
    expect($('.dk-zone .tk-chip--danger')!.textContent).toBe('4 things to finish first');
    m.click(m.button('Close the day…'));
    expect(nav).toHaveBeenLastCalledWith('/day-close');
  });

  // ⚠️ 05 v1.0.73 QA15 NITs (desk): "1 things to finish first"; before the day starts the red End of day card had a
  // "Start day" button
  it('[05 v1.0.73 QA15 NIT] one blocker reads "1 thing to finish first"', async () => {
    const { singularFor } = await import('../../../i18n/en');
    expect(singularFor('{n} things to finish first', ['n'])).toBe('{n} thing to finish first');
    expect(singularFor('{n} things to finish first', [])).toBe('{n} things to finish first');
  });

  it('[05 v1.0.73 QA15 NIT] before the day starts: no red End of day card; Start day stands on its own', async () => {
    await home({ dayOpen: 'closed', startDay: <button type="button" data-start-day="">Start day</button> });
    expect($('.dk-zone')).toBeNull();
    expect($('[data-start-day]')).not.toBeNull();
    expect($('[data-start-day]')!.closest('.dk-zone')).toBeNull();
  });

  it('a read that fails: Bills didn’t load + Try again (DU-27 error)', async () => {
    data.setScenario('error');
    await home();
    expect($('.tk-banner--warn')!.textContent).toBe('Bills didn’t loadTry again');
    expect($$('.dk-kpi')).toHaveLength(0);
  });
});

describe('[05 v1.0.43 DU-27] hub offline (frame ManagerOffline)', () => {
  it('the offline banner with the as-of time; Close the day off (B12); the rest still shows', async () => {
    await home({ online: false });
    expect($('.tk-banner--danger')!.textContent).toBe('Hub offline — no money can be taken. Bills show as of 2:04 PM.Tell the customer to wait a minute. Nothing is lost.');
    expect(m.button('Close the day…').getAttribute('aria-disabled')).toBe('true');
    m.click(m.button('Close the day…'));
    expect(nav).not.toHaveBeenCalled();
    expect($$('.dk-kpi')).toHaveLength(4);
  });
});

describe('[05 v1.0.43 DU-29] Urdu RTL (frame ManagerHomeUrdu)', () => {
  it('the drawn texts from the Urdu table; money stays LTR', async () => {
    setLanguage('ur');
    await home();
    expect($('.dk-h h1')!.textContent).toBe('مینیجر ٹولز');
    expect($$('.dk-tool b')[0]!.textContent).toBe('آج اب تک');
    expect($('.dk-zone h2')!.textContent).toBe('دن کا اختتام');
    expect($('.dk-kpi .money')!.getAttribute('dir')).toBe('ltr');
  });
});

describe('[05 v1.0.43 DU-22; DG-12] Today so far (frame TodaySoFar)', () => {
  async function today(online = true) {
    m.render(<TodaySoFar data={data} online={online} now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} />);
    await flush(8);
  }

  it('KPIs; money by how it was paid; discounts · free items · voids; every open bill with "Open too long"; shifts; PRA', async () => {
    await today();
    expect($('.dk-h h1')!.textContent).toBe('Today so far');
    expect($$('.dk-kpi').map((k) => k.textContent)).toEqual(['Sales after returnsRs 284,650', 'Bills paid132', 'Average billRs 2,156net sales ÷ bills (every paid bill, Rs 0 and refunded ones too; a split bill counts once)', 'Still openRs 41,95013 bills']); // ⚠️ 05 v1.0.74 QA16-23: + the formula
    const cards = $$('.dk-card');
    expect([...cards[0]!.querySelectorAll('.dk-kv')].map((k) => k.textContent)).toEqual(['Cash· change given Rs 41,380Rs 236,450', 'Card· 41Rs 48,200', 'TotalRs 284,650']);
    expect([...cards[1]!.querySelectorAll('.dk-kv')].map((k) => k.textContent)).toEqual(['Discounts· 7Rs 3,940', 'Free items· 3Rs 1,290', 'Voids· 5Rs 2,310', 'Bills reopened· 1Rs 1,682']);
    expect(cards[2]!.querySelector('h2')!.textContent).toBe('Open now13');
    const open = [...cards[2]!.querySelectorAll('.dk-kv')];
    expect(open).toHaveLength(13);
    expect(open[0]!.textContent).toBe('T3· 11:30 AMOpen too long');
    expect(open[2]!.textContent).toBe('Token 66· 12:40 PM');
    expect([...cards[3]!.querySelectorAll('.dk-kv')].map((k) => k.textContent)).toEqual(['Ali· 7:02 AM – 12:45 PMShort Rs 550', 'Sana· Shift since 12:45 PM · drawer open', 'Petty cashRs 1,150']);
    expect(cards[4]!.textContent).toBe('PRA129 sent · 3 waiting · 0 refused');
  });

  it('[05 v1.0.48 QB-7, R2-8] an approved Rs 2,000 advance for Imran shows under petty cash as "Staff advances" (none: no line)', async () => {
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, advances: { value_minor: 200_000 } } } : r;
    };
    await today();
    expect([...$$('.dk-card')[3]!.querySelectorAll('.dk-kv')].slice(-2).map((k) => k.textContent)).toEqual(['Petty cashRs 1,150', 'Staff advancesRs 2,000']);
  });

  it('[QA P9-30] petty cash: the amount alone, for the report has no number of payments; "in" only when there is some', async () => {
    const row = (category_name: string, kind: string, amount_minor: number) => ({ category_name, kind, amount_minor });
    // two payments of one category are one row of the report
    const some = pettyLines([row('Suppliers', 'out', 185_000), row('Change', 'in', 40_000), row('Sana', 'advance', 9_000)]);
    expect(some).toEqual({ petty: { value_minor: 185_000 }, petty_in: { value_minor: 40_000 } });
    expect(pettyLines([row('Suppliers', 'out', 185_000)])).toEqual({ petty: { value_minor: 185_000 } });
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, ...some } } : r;
    };
    await today();
    expect([...$$('.dk-card')[3]!.querySelectorAll('.dk-kv')].slice(-2).map((k) => k.textContent)).toEqual(['Petty cashRs 1,850', 'Petty cash inRs 400']);
  });

  // ⚠️ 05 v1.0.103 D-19 (owner D-19 2026-12-21): the returns on their own line after Bills reopened, with the approver(s)
  it('[05 v1.0.103 D-19] "Returns · 2 · approved by Imran, Ali" after Bills reopened; none → no line', async () => {
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, returns: { count: 2, value_minor: 130_000, approvers: ['Imran', 'Ali'] } } } : r;
    };
    await today();
    expect([...$$('.dk-card')[1]!.querySelectorAll('.dk-kv')].map((k) => k.textContent).slice(3, 5)).toEqual(['Bills reopened· 1Rs 1,682', 'Returns · 2 · approved by Imran, AliRs 1,300']);
  });

  it('[05 v1.0.103 D-19] no returns → no Returns line', async () => {
    await today();
    expect($$('[data-returns-line]')).toHaveLength(0);
  });

  // ⚠️ 05 v1.0.61 QA8-25 (lead 2026-12-04): the returns given back and the cash to safe, under petty cash
  it('[05 v1.0.61 QA8-25] "Given back (returns)" and "Cash to safe · n" under petty cash; none → no line', async () => {
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, given_back: { value_minor: 8_800 }, cash_to_safe: { count: 2, value_minor: 2_000_000 } } } : r;
    };
    await today();
    const rows = [...$$('.dk-card')[3]!.querySelectorAll('.dk-kv')].map((k) => k.textContent);
    expect(rows.slice(-3)).toEqual(['Petty cashRs 1,150', 'Given back (returns)Rs 88', 'Cash to safe· 2Rs 20,000']);
  });

  it('[05 v1.0.61 QA8-25] the live read: given back = the X report money out; cash to safe = its cash_to_safe', () => {
    const pay = (mode_name: string, out_minor: number) => ({ mode_name, in_minor: 100_000, out_minor, change_minor: 0 });
    expect(todayLines({ payments_by_mode: [pay('Cash', 4_400), pay('Card', 4_400)], cash_to_safe: { count: 1, amount_minor: 2_000_000 } })).toEqual({
      given_back: { value_minor: 8_800 },
      cash_to_safe: { count: 1, value_minor: 2_000_000 },
    });
    expect(todayLines({ payments_by_mode: [], cash_to_safe: undefined })).toEqual({ given_back: { value_minor: 0 }, cash_to_safe: { count: 0, value_minor: 0 } });
  });

  it('[05 v1.0.48 QB-11, R2-17] the average bill in whole rupees (the hub’s Rs 1,739.71 → Rs 1,740; never paisa)', async () => {
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, average_minor: 173_971 } } : r;
    };
    await today();
    expect($$('.dk-kpi')[2]!.textContent).toBe('Average billRs 1,740net sales ÷ bills (every paid bill, Rs 0 and refunded ones too; a split bill counts once)'); // ⚠️ 05 v1.0.74 QA16-23: + the formula
  });

  // ⚠️ 05 v1.0.74 QA16-15 (MINOR): a same-date Day 2 read "Day 8 Dec · live" on the phone and both counters
  it('[05 v1.0.74 QA16-15] a same-date Day 2: Today so far reads "Day 28 Nov · DR-0002 · live"', async () => {
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, prev_day: { business_date: r.data.business_date, z_no: 1 } } } : r;
    };
    await today();
    expect($('.dk-h p')!.textContent).toBe('Day 28 Nov · DR-0002 · live · nothing is closed yet');
  });

  // ⚠️ 05 v1.0.74 QA16 NIT: Day 2's Today so far said "Card" (one card method used) where Day 1 split by bank
  it('[05 v1.0.74 QA16 NIT] one card method used today still reads by its bank: "Card · Meezan"', async () => {
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, by_mode: [{ mode_name: 'Cash', kind: 'cash', net_minor: 257_100, change_minor: 0, count: null }, { mode_name: 'Card · Meezan', kind: 'card', net_minor: 89_400, change_minor: 0, count: null }] } } : r;
    };
    await today();
    expect([...$$('.dk-card')[0]!.querySelectorAll('.dk-kv')].map((k) => k.textContent)).toEqual(['CashRs 2,571', 'Card · MeezanRs 894', 'TotalRs 3,465']);
  });

  it('a parking key in Open now draws its plate, not the hub\'s label (DU-32, build-shots A-4)', async () => {
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, open: { ...r.data.open, rows: r.data.open.rows.map((x, i) => (i === 1 ? { ...x, identifier: 'PARKING LEA 4471 SEDAN' } : x)) } } } : r;
    };
    await today();
    const open = [...$$('.dk-card')[2]!.querySelectorAll('.dk-kv b')].map((b) => b.textContent);
    expect(open[1]).toBe('LEA 4471');
    expect(open[2]).toBe('Token 66');
  });

  it('Print → PrintReport x_report, "Sent to Office printer"; See who gave them → Money trail; back → Manager tools', async () => {
    await today();
    m.click(m.button('Print'));
    await flush(4);
    expect(data.calls).toEqual([{ kind: 'PrintReport', payload: { doc: 'x_report' } }]);
    expect(toast).toHaveBeenCalledWith({ text: 'Sent to Office printer', tone: 'ok' });
    m.click(m.button('See who gave them'));
    expect(nav).toHaveBeenLastCalledWith('/trail');
    m.click(m.button('Manager tools'));
    expect(nav).toHaveBeenLastCalledWith('/manager');
  });

  it('[05 v1.0.71 QA13-13] the phone\'s Today so far / day report print ends in the printer\'s answer: "Not printed · Office printer", then "Printed · Office printer" (late too)', async () => {
    const bus = createLiveBus();
    const frame = (job_id: string, state: 'printed' | 'not_printed') => act(() => bus.frame({ type: 'print_job', job_id, state, printer_name: 'Office printer', order_id: null }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} jobs={bus} />);
    await flush(8);
    m.click(m.button('Print'));
    await flush(4);
    expect(toast).toHaveBeenLastCalledWith({ text: 'Sent to Office printer', tone: 'ok' });
    frame('J-X', 'not_printed');
    expect(toast).toHaveBeenLastCalledWith({ text: 'Not printed · Office printer', tone: 'warn' });
    frame('J-X', 'printed');
    expect(toast).toHaveBeenLastCalledWith({ text: 'Printed · Office printer', tone: 'ok' });
    m.render(<ClosedDays data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} jobs={bus} />);
    await flush(8);
    m.click(m.button('Print'));
    await flush(4);
    expect(toast).toHaveBeenLastCalledWith({ text: 'Sent to Office printer', tone: 'ok' });
    frame('J-Z', 'printed');
    expect(toast).toHaveBeenLastCalledWith({ text: 'Printed · Office printer', tone: 'ok' });
  });

  it('[05 v1.0.47 QA-29, F12] Today so far refreshes on its own after a payment (a live bill frame), no navigating away', async () => {
    let fire: () => void = () => undefined;
    const live = vi.fn((cb: () => void) => ((fire = cb), () => undefined));
    let bills = 16;
    const real = data.today.bind(data);
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, bills } } : r;
    };
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} live={live} />);
    await flush(8);
    expect($$('.dk-kpi')[1]!.textContent).toBe('Bills paid16');
    bills = 17; // a bill paid on Counter 1
    act(() => fire());
    await flush(8);
    expect($$('.dk-kpi')[1]!.textContent).toBe('Bills paid17');
  });

  it('[05 v1.0.47 QA-13, F42] PRA: a day PRA does not need reads "Not needed" (never "0 sent"); some not needed read "· n not needed"', async () => {
    const real = data.today.bind(data);
    let fiscal = { acked: 0, pending: 0, rejected: 0, not_required: 14 };
    data.today = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, fiscal } } : r;
    };
    await today();
    expect($$('.dk-card')[4]!.textContent).toBe('PRANot needed');
    fiscal = { acked: 129, pending: 3, rejected: 0, not_required: 2 };
    await today();
    expect($$('.dk-card')[4]!.textContent).toBe('PRA129 sent · 3 waiting · 0 refused · 2 not needed');
  });

  it('offline: Print sends nothing (B12)', async () => {
    await today(false);
    m.click(m.button('Print'));
    await flush(2);
    expect(data.calls).toEqual([]);
  });

  it('[DU-28] no X / Z / tender / variance / float words', async () => {
    await today();
    expect(m.text()).not.toMatch(/\b(X|Z) report|tender|variance|float/i);
  });
});

describe('[05 v1.0.43 DU-22] Closed days (frame ClosedDays)', () => {
  async function days() {
    m.render(<ClosedDays data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} />);
    await flush(8);
  }

  it('one row per closed day: day, report no., sales, cash, card, cash difference, closed by, printed', async () => {
    await days();
    expect($$('.dk-tbl th').map((h) => h.textContent)).toEqual(['Day', 'Report no.', 'Sales', 'Cash', 'Card', 'Cash difference', 'Closed by', 'Printed']);
    const rows = $$('.dk-tbl tbody tr');
    expect(rows).toHaveLength(6);
    expect([...rows[0]!.querySelectorAll('td')].map((c) => c.textContent)).toEqual(['27 Nov', 'DR-0213', 'Rs 412,880', 'Rs 352,300', 'Rs 60,580', '−Rs 120', 'Imran', '✓']);
    expect(rows[0]!.classList.contains('is-sel')).toBe(true);
    expect(rows[1]!.querySelectorAll('td')[5]!.textContent).toBe('0');
    expect(rows[2]!.querySelectorAll('td')[5]!.textContent).toBe('+Rs 300');
    expect(rows[3]!.querySelectorAll('td')[7]!.textContent).toBe('Print on…');
  });

  it('a tap picks a day; its Printed cell prints that day again (z_report, its date)', async () => {
    await days();
    m.click($$('.dk-tbl tbody tr')[3]!);
    expect($$('.dk-tbl tbody tr')[3]!.classList.contains('is-sel')).toBe(true);
    m.click($$('.dk-tbl tbody tr')[3]!.querySelector('td:last-child button'));
    await flush(4);
    expect(data.calls).toEqual([{ kind: 'PrintReport', payload: { doc: 'z_report', ref_id: '2026-11-24' } }]);
  });

  // ⚠️ 05 v1.0.74 QA16-1 (MAJOR): two closes on 8 Dec — tapping DR-0001 showed DR-0002's report (3,465, Meezan 894)
  it('[05 v1.0.74 QA16-1] two closed days on one date: the TAPPED row\'s report opens (by its DR number, never by the date)', async () => {
    const row = (z_no: number, net: number) => ({ business_date: '2026-12-08', z_no, net_minor: net, cash_minor: net, card_minor: 0, diff_minor: 0, closed_by: 'Imran', print: 'printed' as const, latest: z_no === 2 });
    data.closedDays = async () => ({ ok: true, data: { rows: [row(2, 346_500), row(1, 4_275_800)], next_cursor: null } }) as never;
    const report = (z_no: number, net: number) => ({ business_date: '2026-12-08', z_no, staff_names: {}, print: null, report: { ...todayReport(), kind: 'z', z_no, net_after_credits_minor: net } });
    const asked: string[] = [];
    const shell = {
      config: { config: () => null, snapshot: () => ({ currency_code: 'PKR' }), subscribe: () => () => {} },
      api: {
        page: async (path: string) => {
          asked.push(path);
          return { ok: true, data: { data: { reports: [report(2, 346_500), report(1, 4_275_800)] }, next_cursor: null } };
        },
      },
    };
    m.render(
      <ShellContext.Provider value={shell as never}>
        <ClosedDays data={data} online now={() => NOW} utcOffsetMs={PKT} onNavigate={nav} toast={toast} />
      </ShellContext.Provider>,
    );
    await flush(8);
    expect($('[data-day-report-no]')!.getAttribute('data-day-report-no')).toBe('2');
    m.click($$('.dk-tbl tbody tr')[1]!);
    await flush(8);
    expect($('[data-day-report-no]')!.getAttribute('data-day-report-no'), 'DR-0001 tapped → DR-0001\'s report').toBe('1');
    expect($('[data-day-report-no]')!.textContent).toContain('42,758');
    expect($('[data-day-report-no]')!.textContent).not.toContain('3,465');
    expect(asked.every((p) => p.includes('business_date=2026-12-08'))).toBe(true);
  });
});
