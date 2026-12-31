import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnerHomeView } from '@pos/domain';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { AllBranches } from './AllBranches';
import type { OwnerApi, OwnerHomeRead, OwnerResult } from './api';
import { BRANCHES, DAYS, fixtureApi, HOME, HOME_READ, LEAKS, NOW, RULES, SALES } from './fixtures';
import { OwnerView } from './OwnerView';
import { reasonLabel } from './labels';

// 07 v0.9.3 §8 (Tabs, UX rules, states), A2 (rule tap → evidence row), D22 (All branches), 00 §8.7 (60 s re-read while
// visible); plan T23. The screens get hand-made compose outputs (fixtures.ts) through a fake OwnerApi.

let m: Mounted;

beforeEach(() => {
  setLanguage('en');
  window.location.hash = '';
  m = mount();
});

afterEach(() => {
  m.unmount();
  setLanguage('en');
  vi.useRealTimers();
});

const homeOf = (over: Partial<OwnerHomeView>): OwnerResult<OwnerHomeRead> => ({
  ok: true,
  data: { building: false, home: { ...HOME, ...over } },
});
const q = <T extends Element = HTMLElement>(sel: string) => m.container.querySelector<T>(sel);
const qa = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

/** v0.9.7 §21 Q07-65: what /branches?previous=true answers: every card on its branch's date before (here all 10 Dec). */
const yesterdayOf = (v: typeof BRANCHES): typeof BRANCHES => ({ ...v, business_date: '2026-12-10', cards: v.cards.map((c) => ({ ...c, business_date: '2026-12-10', open: false })) });

async function show(api: OwnerApi) {
  m.render(<OwnerView api={api} branchName="Main Boulevard" />);
  await flush();
}

describe('owner view — Home states', () => {
  it('normal: sales with its comparison, the usual dates, Needs your eye, and Live in the header', async () => {
    await show(fixtureApi().api);
    expect(q('[data-state]')?.dataset.state).toBe('live');
    expect(q('[data-sales]')?.textContent).toContain('Rs 207,640');
    expect(q('[data-cmp]')?.textContent).toMatch(/10% above/);
    expect(q('[data-usual]')?.textContent).toContain('13, 20, 27 Nov, 4 Dec');
    expect(qa('[data-rule]').map((r) => r.dataset.rule)).toEqual(['E1', 'E4', 'E6', 'E7', 'E2']);
    expect(q('.ov-fresh--live')?.textContent).toContain('2:31 PM');
    expect(q('[data-one-line]')?.textContent).toContain('5 things to look at');
  });

  it('QA1 MINOR: the fiscal row shows with a fiscal adapter and is hidden without one (fiscal null)', async () => {
    await show(fixtureApi().api);
    expect(q('[data-row="fiscal"]')).not.toBeNull();
    m.unmount();
    m = mount();
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open_now: { ...HOME.open_now!, fiscal: null } })) }).api);
    expect(q('[data-sales]')).not.toBeNull();
    expect(q('[data-row="fiscal"]')).toBeNull();
  });

  // ⚠️ 07 v0.9.13 FB-O1 (05 FB-9): the day's Sent to {AUTHORITY} / System only lines; no split → none
  it('FB-O1: money.fiscal shows Sent to PRA / System only (gross, tax) and earlier days sent today; none without it', async () => {
    const fiscal = { authority: 'PRA', sent_gross_minor: 150_000, sent_tax_minor: 24_000, system_only_gross_minor: 57_640, system_only_tax_minor: 9_200, sent_later_gross_minor: 10_000, sent_later_tax_minor: 1_600 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ money: { ...HOME.money!, fiscal } })) }).api);
    const t = q('[data-fiscal]')?.textContent ?? '';
    expect(t).toContain('Sent to PRA: Rs 1,500 (tax Rs 240)');
    expect(t).toContain('System only: Rs 576 (tax Rs 92)'); // the owner view shows whole rupees
    expect(t).toContain('Earlier days sent to PRA today: Rs 100 (tax Rs 16)');
    m.unmount();
    m = mount();
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ money: { ...HOME.money!, fiscal: null } })) }).api);
    expect(q('[data-sales]')).not.toBeNull();
    expect(q('[data-fiscal]')).toBeNull();
  });

  it('building: "Preparing older days (N left)", no figures', async () => {
    const { api } = fixtureApi({ home: () => Promise.resolve({ ok: true, data: { building: true, left: 3 } }) });
    await show(api);
    expect(q('[data-state="building"]')?.textContent).toContain('3');
    expect(q('[data-sales]')).toBeNull();
  });

  it('not enough history: no percentage, the "no comparison yet" note', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ baseline: { weekday: 5, dates: ['2026-12-04'], n: 1 }, sales_usual: { at: HOME.sales_usual.at, usual_minor: null } })) }).api);
    expect(q('[data-state]')?.dataset.state).toBe('no-history');
    expect(q('[data-no-history]')).not.toBeNull();
    expect(q('[data-cmp]')?.textContent ?? '').not.toMatch(/%/);
  });

  it('Not live: dimmed, "Not live" banner with its time, never shown as Live', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ not_live: 'hub_offline' })) }).api);
    expect(q('[data-state]')?.dataset.state).toBe('not-live');
    expect(q('.ov-home')?.classList.contains('is-stale')).toBe(true);
    expect(q('[data-not-live]')).not.toBeNull();
    expect(q('.ov-fresh--live')).toBeNull();
    expect(q('[data-sales]')?.textContent).toContain('Rs 207,640');
  });

  it('earlier hub: the chip; a session it never closed gets the note', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, earlier_hub: ['BD-11'] })) }).api);
    expect(q('[data-state]')?.dataset.state).toBe('earlier-hub');
    expect(m.text()).toContain('From an earlier hub');
    expect(q('[data-earlier-hub]')).toBeNull();
    m.unmount();
    m = mount();
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, earlier_hub: ['BD-11'], not_closed_earlier_hub: ['BD-11'] })) }).api);
    expect(q('[data-earlier-hub]')).not.toBeNull();
  });

  it('two sessions on one date: the second one says so', async () => {
    const twin = { ...HOME.sessions[0]!, business_day_id: 'BD-5b', business_date: '2026-12-05', closed: true, z_no: 337, closed_at: NOW - 86_400_000 * 5 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ scope: 'session', open: false, sessions: [twin], dates: ['2026-12-05'] })) }).api);
    expect(q('[data-day2]')).not.toBeNull();
    expect(q('[data-day2]')?.textContent).toContain('DR-0336');
  });

  it('empty: a day with no bills says so, not a zero comparison', async () => {
    const money = { ...HOME.money!, sales_minor: 0, bills: 0, bills_average_minor: 0 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ money, rules: { rows: [], total: 0, more: 0 } })) }).api);
    expect(q('[data-state]')?.dataset.state).toBe('empty');
    expect(m.text()).toContain('no bills yet');
  });

  it('Yesterday card: its figures and "Open yesterday" opens that session', async () => {
    const reads: (string | null)[] = [];
    const yesterday = { business_date: '2026-12-10', weekday: 4, sessions: [{ business_day_id: 'BD-10', z_no: 341 }], sales_minor: 48_692_000, bills: 312, usual_minor: 46_000_000, baseline: { weekday: 4, dates: [], n: 0 }, leak_minor: 410_000, rules_n: 2 };
    const { api } = fixtureApi({ home: (id) => (reads.push(id), Promise.resolve(homeOf({ yesterday }))) });
    await show(api);
    const card = q('[data-card="yesterday"]')!;
    expect(card.textContent).toContain('Rs 486,920');
    expect(card.textContent).toContain('DR-0341');
    m.click(m.button('Open yesterday', card));
    await flush();
    expect(reads.at(-1)).toBe('BD-10');
  });

  it('a missing figure shows "—" with its reason, never 0', async () => {
    const yesterday = { business_date: '2026-12-10', weekday: 4, sessions: [{ business_day_id: 'BD-10', z_no: null }], sales_minor: null, bills: null, usual_minor: null, baseline: { weekday: 4, dates: [], n: 0 }, leak_minor: null, rules_n: 0 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ yesterday })) }).api);
    const card = q('[data-card="yesterday"]')!;
    expect(card.querySelector('.ov-missing')?.textContent).toMatch(/^—/);
    expect(card.textContent).not.toContain('Rs 0');
  });

  it('error: the card and Try again re-reads', async () => {
    let n = 0;
    const { api } = fixtureApi({
      home: () => (++n === 1 ? Promise.resolve({ ok: false, error: { kind: 'failed', code: 'INTERNAL' } } as const) : Promise.resolve(HOME_READ_RESULT)),
    });
    await show(api);
    expect(q('[data-state="error"]')).not.toBeNull();
    m.click(m.button('Try again'));
    await flush();
    expect(q('[data-sales]')).not.toBeNull();
  });
});

describe('owner view — no data yet, and a range still building', () => {
  it('cloud: no session yet → "No data from this branch yet", a state (no error card, no Try again); Sales and Leakage too', async () => {
    const none = () => Promise.resolve({ ok: false, error: { kind: 'no_data' } } as const);
    await show(fixtureApi({ home: none, sales: none, leaks: none }).api);
    expect(q('[data-state="no-data"]')?.textContent).toContain('No data from this branch yet');
    expect(q('[data-state="error"]')).toBeNull();
    expect(m.text()).not.toContain('Try again');
    // Q07-19: the freshness line says so, with no time
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('not-synced');
    expect(q('[data-fresh]')?.textContent).toBe('Not synced yet');
    for (const tab of ['sales', 'leakage']) {
      m.click(q(`[data-tab="${tab}"]`));
      await flush();
      expect(q('[data-fresh]')?.textContent, tab).toBe('Not synced yet');
      expect(q('[data-state="no-data"]'), tab).not.toBeNull();
      expect(q('[data-state="error"]'), tab).toBeNull();
    }
  });

  it('hub: a range with no built doc yet → "Preparing older days (N left)" on Sales and Leakage', async () => {
    const building = () => Promise.resolve({ ok: true, data: { building: true, left: 9 } } as const);
    await show(fixtureApi({ sales: building, leaks: building }, 'hub').api);
    for (const tab of ['sales', 'leakage']) {
      m.click(q(`[data-tab="${tab}"]`));
      await flush();
      expect(q('[data-state="building"]')?.textContent, tab).toContain('9');
      expect(q('[data-sales]'), tab).toBeNull();
    }
  });
});

const HOME_READ_RESULT: OwnerResult<OwnerHomeRead> = { ok: true, data: HOME_READ };

describe('owner view — re-read every 60 s (00 §8.7)', () => {
  it('re-reads Home while visible, not while hidden, and dims the last figures when a re-read fails', async () => {
    vi.useFakeTimers();
    let n = 0;
    let fail = false;
    const { api } = fixtureApi({
      home: () => {
        n += 1;
        return Promise.resolve(fail ? ({ ok: false, error: { kind: 'network' } } as const) : HOME_READ_RESULT);
      },
    });
    await show(api);
    expect(n).toBe(1);
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(n).toBe(2);

    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(n).toBe(2);
    vis.mockRestore();

    fail = true;
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await flush();
    expect(n).toBe(3);
    expect(q('[data-stale-banner]')).not.toBeNull();
    expect(q('.ov-home')?.classList.contains('is-stale')).toBe(true);
    expect(q('[data-sales]')?.textContent).toContain('Rs 207,640');
    expect(q('.ov-fresh--live')).toBeNull();
  });
});

describe('owner view — a rule tap lands on its evidence row (A2)', () => {
  it('E6 → Leakage, Void, line L7 marked with "You came from Needs your eye"', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-rule="E6"]'));
    await flush();
    expect(q('[data-tab="leakage"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-detail]')?.dataset.detail).toBe('void');
    const row = q('[data-ref="line:L7"]')!;
    expect(row.classList.contains('is-hl')).toBe(true);
    expect(q('[data-landed]')).not.toBeNull();
    expect(m.text()).toContain('Void value (not on the day report)');
  });

  it('E1 → the short cash shift SH1 marked', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-rule="E1"]'));
    await flush();
    expect(q('[data-ref="shift:SH1"]')?.classList.contains('is-hl')).toBe(true);
  });

  it('E6 with no ref → "Older than the newest 50 rows"', async () => {
    const rules = { rows: [{ ...HOME.rules.rows[2]!, target: { tab: 'leakage' as const, kind: 'void' as const, ref: null } }], total: 1, more: 0 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ rules })) }).api);
    m.click(q('[data-rule="E6"]'));
    await flush();
    expect(q('[data-older]')?.textContent).toContain('Older than the newest 50 rows');
  });

  it('E7 → stays on Home and marks the open bill', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-rule="E7"]'));
    await flush();
    expect(q('[data-tab="home"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-ref="bill:BL9"]')?.classList.contains('is-hl')).toBe(true);
  });
});

describe('owner view — session picker', () => {
  it('lists sessions newest first; twins say which is the 2nd; a building one is marked; picking reads it', async () => {
    const reads: (string | null)[] = [];
    await show(fixtureApi({ home: (id) => (reads.push(id), Promise.resolve(HOME_READ_RESULT)) }).api);
    m.click(q('[data-session]'));
    const rows = qa('[data-day]');
    expect(rows.map((r) => r.dataset.day)).toEqual(DAYS.map((d) => d.business_day_id));
    expect(q('[data-day="BD-5b"]')?.textContent).toContain('2nd day on this date');
    expect(q('[data-day="BD-N2"]')?.textContent).toContain('Preparing');
    expect(q('[data-day="BD-1"]')?.textContent).toContain('From an earlier hub');
    m.click(q('[data-day="BD-10"]'));
    await flush();
    expect(reads.at(-1)).toBe('BD-10');
    expect(q('[role="dialog"]')).toBeNull();
  });
});

describe('owner view — Sales and Leakage', () => {
  it('Sales: a range chip reads that range; a custom range over 31 days is refused in place', async () => {
    const { api, calls } = fixtureApi();
    await show(api);
    m.click(q('[data-tab="sales"]'));
    await flush();
    expect(calls).toContain('sales:2026-12-11..2026-12-11');
    // G-5: a row is an item or a deal; the deal shows by its name, under "Deals"
    expect(q('[data-item="Family deal"]')).not.toBeNull();
    expect(q('[data-item="Chicken burger"]')).not.toBeNull();
    m.click(q('[data-range="7"]'));
    await flush();
    expect(calls).toContain('sales:2026-12-05..2026-12-11');
    m.click(q('[data-range="custom"]'));
    const [from, to] = qa('input[type="date"]') as HTMLInputElement[];
    setInput(from!, '2026-10-01');
    setInput(to!, '2026-12-11');
    const before = calls.length;
    m.click(m.button('Show'));
    await flush();
    expect(q('[data-range-error]')).not.toBeNull();
    expect(calls.length).toBe(before);
  });

  it('Leakage: kinds in the fixed order, zero ones last as "None today", Other for unattributed', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-tab="leakage"]'));
    await flush();
    const kinds = qa('.ov-kind').map((k) => k.dataset.kind);
    expect(kinds).toEqual(['discount', 'comp', 'reopen', 'return', 'void', 'cash_short', 'waste', 'unpaid_handover', 'not_received']);
    expect(q('.ov-kind.is-zero[data-kind="unpaid_handover"]')?.textContent).toContain('Handed over unpaid');
    expect(q('.ov-kind.is-zero[data-kind="not_received"]')?.textContent).toContain('Wallet not received');
    m.click(q('button.ov-kind[data-kind="discount"]'));
    expect(q('[data-other]')).not.toBeNull();
    expect(LEAKS.kinds![0]!.unattributed_minor).toBeGreaterThan(0);
  });
});

describe('owner view — All branches (D22)', () => {
  it('total, one card per branch in order, the not-live one dimmed and marked "Not live · since" (Q07-46), open on tap', async () => {
    const opened: string[] = [];
    const names: Record<string, string> = { B1: 'Main Boulevard', B2: 'Clifton', B3: 'Riverside' };
    m.render(
      <AllBranches
        load={() => Promise.resolve({ ok: true, data: BRANCHES })}
        branchName={(id) => names[id] ?? id}
        onOpen={(id) => opened.push(id)}
      />,
    );
    await flush();
    expect(q('[data-card="all-total"]')?.textContent).toContain('Rs 1.45 million');
    expect(qa('[data-branch]').map((c) => c.dataset.branch)).toEqual(['B1', 'B2', 'B3']);
    const b2 = q('[data-branch="B2"]')!;
    expect(b2.classList.contains('is-stale')).toBe(true);
    expect(b2.querySelector('[data-not-live]')?.textContent).toBe('Not live · since 2:22 PM');
    expect(q('[data-branch="B3"]')?.textContent).toContain('Not enough history yet');
    m.click(b2);
    expect(opened).toEqual(['B2']);
  });
});

describe('owner view — Urdu and wording', () => {
  it('Urdu: the page is RTL-safe — money and times sit in LTR isolates', async () => {
    setLanguage('ur');
    await show(fixtureApi().api);
    const sales = q('[data-sales] bdi');
    expect(sales?.getAttribute('dir')).toBe('ltr');
    expect(sales?.textContent).toContain('207,640');
  });

  it('no "Z" in anything the owner reads', async () => {
    await show(fixtureApi().api);
    for (const tab of ['home', 'sales', 'leakage']) {
      m.click(q(`[data-tab="${tab}"]`));
      await flush();
      expect(m.text()).not.toMatch(/\bZ\b|Z[ -]?report|Z-\d/);
    }
    m.click(q('[data-session]'));
    expect(m.text()).not.toMatch(/\bZ\b|Z-\d/);
  });
});

function setInput(el: HTMLInputElement, value: string) {
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('[Q07-3, 07 §8] one rounding of the % vs usual, on every surface', () => {
  // compose's usual, never recomputed; −10.5 % and +10.5 % both read 11 % (half away from zero)
  const sales = 8_950_000;
  const usual = 10_000_000;
  const home = { ...HOME, money: { ...HOME.money!, sales_minor: sales }, sales_usual: { ...HOME.sales_usual, usual_minor: usual } };
  const card = { ...BRANCHES.cards[0]!, sales_minor: sales, sales_usual: { ...BRANCHES.cards[0]!.sales_usual, usual_minor: usual } };

  async function cmpOn(where: 'hub' | 'cloud'): Promise<string> {
    m.unmount();
    m = mount();
    await show(fixtureApi({ home: () => Promise.resolve({ ok: true, data: { building: false, home } }) }, where).api);
    return q('[data-card="sales"] [data-delta]')?.textContent ?? '';
  }

  it('Home (owner app), the hub page and the All-branches card show the same %', async () => {
    const app = await cmpOn('cloud');
    const hub = await cmpOn('hub');
    m.unmount();
    m = mount();
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards: [card] } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    const all = q('[data-branch="B1"] [data-delta]')?.textContent ?? '';
    expect(app).toContain('11% below');
    expect(hub).toBe(app);
    expect(all).toBe(app);
  });
});

describe('[Q07-1, 07 §8 Sales items] uncosted rows show no margin; the items card carries Food cost\'s coverage note', () => {
  async function sales(view: object) {
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: view as typeof SALES } }) }).api);
    m.click(q('[data-tab="sales"]'));
    await flush();
  }

  it('an item or a category with uncosted units shows "—" for margin, never a %', async () => {
    const items = [{ ...SALES.items![0]!, uncosted_units: 3, status: 'partial' as const }, ...SALES.items!.slice(1)];
    const categories = [{ ...SALES.categories![0]!, uncosted_units: 3, status: 'partial' as const }, ...SALES.categories!.slice(1)];
    await sales({ ...SALES, items, categories, items_coverage: null });
    const burger = q('[data-item="Chicken burger"] [data-margin]')!;
    expect(burger.textContent).toMatch(/^—/);
    expect(burger.textContent).not.toMatch(/%/);
    const c1 = q('[data-category="C1"] [data-margin]')!;
    expect(c1.textContent).toMatch(/^—/);
    expect(c1.textContent).not.toMatch(/%/);
    // a fully costed row keeps its margin
    expect(q('[data-item="Chicken biryani"] [data-margin]')?.textContent).toMatch(/^\d+%$/);
    expect(q('[data-category="C2"] [data-margin]')?.textContent).toMatch(/^\d+%$/);
  });

  it('[v0.9.6 §20] the margin follows Food cost\'s status: no_recipe with cost 0 → "— No recipe", never 100 %; only "costed" shows a %', async () => {
    const items = [{ ...SALES.items![0]!, cost_minor: 0, uncosted_units: 0, status: 'no_recipe' as const }, ...SALES.items!.slice(1)];
    const categories = [{ ...SALES.categories![0]!, cost_minor: 0, uncosted_units: 0, status: 'no_recipe' as const }, ...SALES.categories!.slice(1)];
    await sales({ ...SALES, items, categories, items_coverage: null });
    for (const sel of ['[data-item="Chicken burger"] [data-margin]', '[data-category="C1"] [data-margin]']) {
      const cell = q(sel)!;
      expect(cell.textContent, sel).toMatch(/^—/);
      expect(cell.textContent, sel).toContain('No recipe');
      expect(cell.textContent, sel).not.toContain('%');
    }
    expect(q('[data-item="Chicken biryani"] [data-margin]')?.textContent).toMatch(/^\d+%$/);
  });

  it('unreliable coverage: "Unreliable — recipes cover 82.4 % of sales" on the items card; reliable or unknown → no note', async () => {
    await sales({ ...SALES, items_coverage: { coverage_bp: 8243, unreliable: true } });
    expect(q('[data-card="items"] [data-coverage]')?.textContent).toBe('Unreliable — recipes cover 82.4 % of sales');
    m.unmount();
    m = mount();
    await sales({ ...SALES, items_coverage: { coverage_bp: 9900, unreliable: false } });
    expect(q('[data-coverage]')).toBeNull();
    m.unmount();
    m = mount();
    await sales({ ...SALES, items_coverage: null });
    expect(q('[data-coverage]')).toBeNull();
  });
});

describe('[Q07-4, 07 A2] a rule with no ref opens its kind and lands on that kind\'s section', () => {
  // v0.9.8 §22 Q07-58: in the document scroller the landing goes through window.scrollTo (aimed below the sticky
  // block); the section scrolled to is the one whose box was measured for it
  const scrolled: Element[] = [];
  beforeEach(() => {
    scrolled.length = 0;
    const measuredAll: Element[] = [];
    const real = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (!this.matches('[data-top]')) measuredAll.push(this);
      return real.call(this);
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {
      const last = measuredAll[measuredAll.length - 1];
      if (last !== undefined) scrolled.push(last);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('E4 (discounts, ref null) → the Discounts section is highlighted and scrolled to', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-rule="E4"]'));
    await flush();
    const section = q('[data-detail="discount"] [data-card="kind"]')!;
    expect(section.classList.contains('is-hl')).toBe(true);
    expect(section.hasAttribute('data-landed-section')).toBe(true);
    expect(scrolled).toContain(section);
  });

  it('E2 (to verify, ref null) → the To verify section is highlighted and scrolled to', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-rule="E2"]'));
    await flush();
    const section = q('[data-card="to-verify"]')!;
    expect(section.classList.contains('is-hl')).toBe(true);
    expect(scrolled).toContain(section);
  });

  it('a rule with a ref still marks its row (no section landing)', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-rule="E6"]'));
    await flush();
    expect(q('[data-ref="line:L7"]')?.classList.contains('is-hl')).toBe(true);
    expect(q('[data-landed-section]')).toBeNull();
  });
});

describe('[Q07-12, Q07-28, 07 §8] tab, range, picked day and open kind live in the URL hash', () => {
  const hashChange = async (hash: string) => {
    await act(async () => {
      window.location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await Promise.resolve();
    });
    await flush();
  };

  it('every choice writes the hash', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-tab="sales"]'));
    await flush();
    expect(window.location.hash).toBe('#/?tab=sales');
    m.click(q('[data-range="7"]'));
    await flush();
    expect(window.location.hash).toBe('#/?tab=sales&range=7&from=2026-12-05&to=2026-12-11');
    m.click(q('[data-tab="leakage"]'));
    await flush();
    m.click(q('button.ov-kind[data-kind="void"]'));
    await flush();
    expect(window.location.hash).toBe('#/?tab=leakage&range=7&from=2026-12-05&to=2026-12-11&kind=void');
  });

  it('a refresh (a fresh mount on the hash) restores them, the picked day included', async () => {
    window.location.hash = '#/?tab=leakage&day=BD-10&range=custom&from=2026-12-10&to=2026-12-10&kind=void';
    const { api, calls } = fixtureApi();
    await show(api);
    expect(calls).toContain('home:BD-10');
    expect(calls).toContain('leaks:2026-12-10..2026-12-10');
    expect(q('[data-tab="leakage"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-detail="void"]')).not.toBeNull();
  });

  it('Back (the hash going back) restores the earlier tab, range and kind', async () => {
    await show(fixtureApi().api);
    m.click(q('[data-tab="leakage"]'));
    await flush();
    m.click(q('button.ov-kind[data-kind="discount"]'));
    await flush();
    expect(q('[data-detail="discount"]')).not.toBeNull();
    await hashChange('#/?tab=leakage');
    expect(q('[data-detail]')).toBeNull();
    await hashChange('#/?tab=sales&range=28&from=2026-11-14&to=2026-12-11');
    expect(q('[data-tab="sales"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('[data-range="28"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('the owner app keeps its route before the state (#/dashboard/B2?tab=…)', async () => {
    window.location.hash = '#/dashboard/B2';
    await show(fixtureApi().api);
    m.click(q('[data-tab="sales"]'));
    await flush();
    expect(window.location.hash).toBe('#/dashboard/B2?tab=sales');
  });
});

describe('[Q07-5, 07 §8] two sessions on one date: Sales and Leakage show the whole date and say so', () => {
  it('Sales on Sat 5 Dec (DR-0336 + DR-0337) reads the whole date; the header names both sessions', async () => {
    window.location.hash = '#/?tab=sales&day=BD-5b';
    const { api, calls } = fixtureApi();
    await show(api);
    expect(calls).toContain('sales:2026-12-05..2026-12-05');
    expect(q('[data-session]')?.textContent).toBe('Sat 5 Dec · whole date (DR-0336 + DR-0337)');
  });

  it('Leakage too; Home on that session still names its own session', async () => {
    window.location.hash = '#/?tab=leakage&day=BD-5b';
    const { api, calls } = fixtureApi();
    await show(api);
    expect(calls).toContain('leaks:2026-12-05..2026-12-05');
    expect(q('[data-session]')?.textContent).toBe('Sat 5 Dec · whole date (DR-0336 + DR-0337)');
    m.click(q('[data-tab="home"]'));
    await flush();
    expect(q('[data-session]')?.textContent).not.toContain('whole date');
  });
});

describe('[Q07-6, 07 §8] the header chip and status strip follow the range shown, never the last picked day', () => {
  it('picked Thu 10 Dec, then 7 days: the chip says the 7 days, the strip is Live (today is open in the range)', async () => {
    window.location.hash = '#/?tab=sales&day=BD-10';
    await show(fixtureApi().api);
    m.click(q('[data-range="7"]'));
    await flush();
    expect(q('[data-session]')?.textContent).toBe('7 days · 5 Dec – 11 Dec');
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('live');
    expect(q('[data-fresh]')?.textContent).not.toContain('DR-0341');
  });

  it('28 days and a custom range name themselves; a past range is closed with its as-of, not the picked day\'s number', async () => {
    window.location.hash = '#/?tab=leakage&day=BD-10&range=28&from=2026-11-14&to=2026-12-11';
    await show(fixtureApi().api);
    expect(q('[data-session]')?.textContent).toBe('28 days · 14 Nov – 11 Dec');
    await act(async () => {
      window.location.hash = '#/?tab=leakage&day=BD-10&range=custom&from=2026-12-01&to=2026-12-03';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await Promise.resolve();
    });
    await flush();
    expect(q('[data-session]')?.textContent).toBe('1 Dec – 3 Dec');
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('closed');
    expect(q('[data-fresh]')?.textContent).toContain('2:31 PM');
    expect(q('[data-fresh]')?.textContent).not.toContain('DR-0341');
  });

  it('a drill header names its real date', async () => {
    window.location.hash = '#/?tab=leakage&range=7&from=2026-12-05&to=2026-12-11&kind=void';
    await show(fixtureApi().api);
    expect(q('[data-detail="void"] [data-card="kind"] header')?.textContent).toContain('5 Dec – 11 Dec');
    await act(async () => {
      window.location.hash = '#/?tab=leakage&day=BD-10&range=custom&from=2026-12-10&to=2026-12-10&kind=void';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await Promise.resolve();
    });
    await flush();
    expect(q('[data-detail="void"] [data-card="kind"] header')?.textContent).toContain('Thu 10 Dec');
  });
});

describe('[Q07-11, 07 §8] a figure older than 2 min without a good read dims with "As of"; leaving a drill re-reads', () => {
  it('Home not re-read for over 2 min (page hidden) → dimmed, "as of", never Live; a good read brings Live back', async () => {
    vi.useFakeTimers();
    await show(fixtureApi().api);
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('live');
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      vi.advanceTimersByTime(140_000); // past 2 min, and the next 15 s clock tick
    });
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('stale');
    expect(q('[data-fresh]')?.textContent).toContain('as of 2:31 PM');
    expect(q('.ov-home')?.classList.contains('is-stale')).toBe(true);
    vis.mockRestore();
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await flush();
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('live');
  });

  it('a Sales read older than 2 min dims with its "as of"', async () => {
    vi.useFakeTimers();
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi().api);
    expect(q('.ov-sales .is-stale')).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(140_000); // past 2 min, and the next 15 s clock tick
    });
    expect(q('.ov-sales .is-stale')).not.toBeNull();
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('stale');
  });

  it('back from a Leakage drill re-reads at once; so does going back to Home', async () => {
    const { api, calls } = fixtureApi();
    await show(api);
    m.click(q('[data-tab="leakage"]'));
    await flush();
    m.click(q('button.ov-kind[data-kind="void"]'));
    await flush();
    const leaks = calls.filter((c) => c.startsWith('leaks:')).length;
    m.click(q('button.ov-back'));
    await flush();
    expect(calls.filter((c) => c.startsWith('leaks:')).length).toBe(leaks + 1);
    const homes = calls.filter((c) => c.startsWith('home:')).length;
    m.click(q('[data-tab="home"]'));
    await flush();
    expect(calls.filter((c) => c.startsWith('home:')).length).toBe(homes + 1);
  });
});

describe('[Q07 MINOR past-day wording, "None" on past days] a past range never says "today"', () => {
  it('Leakage: a kind with nothing says "None today" only for today, "None" for any other range', async () => {
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi().api);
    expect(q('li.ov-kind.is-zero')?.textContent).toContain('None today');
    m.unmount();
    m = mount();
    window.location.hash = '#/?tab=leakage&range=custom&from=2026-12-10&to=2026-12-10';
    await show(fixtureApi().api);
    expect(q('li.ov-kind.is-zero')?.textContent).toContain('None');
    expect(q('li.ov-kind.is-zero')?.textContent).not.toContain('today');
  });

  it('Sales by hour on a past date: the legend names the date, not "Today"', async () => {
    window.location.hash = '#/?tab=sales&range=custom&from=2026-12-10&to=2026-12-10';
    await show(fixtureApi().api);
    expect(q('[data-card="by-hour"] .ov-legend')?.textContent).toContain('Thu 10 Dec');
    expect(q('[data-card="by-hour"] .ov-legend')?.textContent).not.toContain('Today');
  });
});

describe('[Q07 MINOR approver "No approver" bucket] value approved by no one shows as its own row', () => {
  it('Discounts: Rs 9,040 attributed, Rs 8,640 to Sana → "No approver" Rs 400 in the approvers list; none when all are named', async () => {
    const discount = { ...LEAKS.kinds!.find((k) => k.kind === 'discount')!, by_approver: { S3: 864_000 } };
    const view = { ...LEAKS, kinds: LEAKS.kinds!.map((k) => (k.kind === 'discount' ? discount : k)) };
    window.location.hash = '#/?tab=leakage&kind=discount';
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    const rows = qa('[data-card="people"] .ov-people:last-of-type .ov-row').map((r) => r.textContent);
    expect(rows.some((r) => r?.startsWith('No approver') && r.includes('400'))).toBe(true);
    m.unmount();
    m = mount();
    await show(fixtureApi().api);
    expect(qa('[data-card="people"] .ov-row').some((r) => r.textContent?.startsWith('No approver'))).toBe(false);
  });
});

describe('[Q07 MINOR dates on shift rows] over several dates each shift says its date', () => {
  it('7 days: "11 Dec" on each shift row; one date: no date', async () => {
    window.location.hash = '#/?tab=leakage&range=7&from=2026-12-05&to=2026-12-11';
    await show(fixtureApi().api);
    expect(qa('[data-card="cash"] .ov-shift').every((r) => r.querySelector('[data-shift-date]')?.textContent === '11 Dec')).toBe(true);
    m.unmount();
    m = mount();
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi().api);
    expect(q('[data-card="cash"] [data-shift-date]')).toBeNull();
  });
});

describe('[Q07 MINOR All-branches date chip; Q07-44] the date shown; times are each card\'s data time, never the read time', () => {
  it('"Fri 11 Dec · today" (no page-load "as of"); Yesterday names its date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const dates: string[] = [];
    m.render(
      <AllBranches
        load={(d) => (dates.push(d), Promise.resolve({ ok: true, data: d === 'today' ? BRANCHES : yesterdayOf(BRANCHES) }))}
        branchName={(id) => id}
        onOpen={() => {}}
      />,
    );
    await flush();
    expect(q('[data-all-date]')?.textContent).toBe('Fri 11 Dec · today');
    expect(q('[data-all-date]')?.textContent).not.toContain('Z');
    expect(q('[data-as-of]')).toBeNull();
    m.click(q('[data-range="yesterday"]'));
    await flush();
    expect(dates).toEqual(['today', 'yesterday']);
    expect(q('[data-all-date]')?.textContent).toBe('Thu 10 Dec');
  });
});

describe('[Q07 MINOR Urdu date LTR] in Urdu the header chip keeps dates and numbers in LTR isolates', () => {
  it('Home "آج · ⁨11 Dec⁩"; Sales on a twin date isolates the date and each DR number', async () => {
    setLanguage('ur');
    await show(fixtureApi().api);
    expect(q('[data-session]')?.textContent).toContain('⁨11 Dec⁩');
    m.click(q('[data-tab="sales"]'));
    await flush();
    await act(async () => {
      window.location.hash = '#/?tab=sales&range=custom&from=2026-12-05&to=2026-12-05';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await Promise.resolve();
    });
    await flush();
    const chip = q('[data-session]')?.textContent ?? '';
    expect(chip).toContain('⁨Sat 5 Dec⁩');
    expect(chip).toContain('⁨DR-0336⁩');
  });
});

describe('[Q07 MINOR hour axis from opening] the hour charts start at the hour the session opened', () => {
  const opened = Date.UTC(2026, 11, 11, 7, 2) - 5 * 3_600_000; // 7:02 AM hub time, first sale at 9 AM
  const sessions = [{ ...HOME.sessions[0]!, opened_at: opened }];

  it('Sales by hour: the first bar is 7 AM', async () => {
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, sessions } } }) }).api);
    expect(qa('[data-card="by-hour"] [data-hour]')[0]?.dataset['hour']).toBe('7');
  });

  it('Home sales so far: the axis starts at 7 AM', async () => {
    const h = SALES.by_hour!.hours;
    const soFar = { hours: h, usual_hours: h.map((x) => x.sales_minor), now_hour: 14 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ sessions, so_far: soFar })) }).api);
    expect(q('[data-chart="so-far"] figcaption span')?.textContent).toBe('7 AM');
  });
});

describe('[Q07 MINOR Pick dates affordance] the chip shows it opens a date form', () => {
  it('a calendar icon; aria-expanded false → true when the form opens', async () => {
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi().api);
    const chip = q<HTMLButtonElement>('[data-range="custom"]')!;
    expect(chip.querySelector('svg.pos-icon')).not.toBeNull();
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    m.click(chip);
    await flush();
    expect(q('[data-range="custom"]')?.getAttribute('aria-expanded')).toBe('true');
    expect(q('form.ov-pick')?.id).toBe(q('[data-range="custom"]')?.getAttribute('aria-controls'));
  });
});

describe('[Q07 MINOR median line] "The line is the team median": the median is a ruled line in the people list', () => {
  it('Voids, who asked: a dashed median row after the names, "team median Rs 1,400"', async () => {
    window.location.hash = '#/?tab=leakage&kind=void';
    await show(fixtureApi().api);
    const asked = q('[data-card="people"] .ov-people')!;
    const rows = [...asked.querySelectorAll('li')];
    const med = rows[rows.length - 1]!;
    expect(med.classList.contains('ov-row--median')).toBe(true);
    expect(med.textContent).toBe('team median Rs 1,400');
  });
});

describe('[Q07-9, 07 §8 Sales items] items on open bills are counted and said so', () => {
  const salesWith = (items_open_units: number | null) =>
    fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, items_open_units } } }) }).api;

  it('N > 0 → "includes 12 on open bills (not yet charged)" on the items card; 1 → singular', async () => {
    window.location.hash = '#/?tab=sales';
    await show(salesWith(12));
    expect(q('[data-card="items"] [data-open-units]')?.textContent).toBe('Includes 12 on open bills (not yet charged)');
    m.unmount();
    m = mount();
    await show(salesWith(1));
    expect(q('[data-card="items"] [data-open-units]')?.textContent).toBe('Includes 1 on open bills (not yet charged)');
  });

  it('0 or null (older doc) → no label', async () => {
    window.location.hash = '#/?tab=sales';
    await show(salesWith(0));
    expect(q('[data-open-units]')).toBeNull();
    m.unmount();
    m = mount();
    await show(salesWith(null));
    expect(q('[data-open-units]')).toBeNull();
  });
});

describe('[Q07-8, 07 §8 cash per shift] a shift row shows the sign-off state the API sends, never a derived one', () => {
  const withStates = (...states: Array<string | null>) => {
    const shifts = LEAKS.cash!.shifts.slice(0, 2).map((s, i) => ({ ...s, state: states[i] ?? null }));
    return fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view: { ...LEAKS, cash: { shifts } } } }) }).api;
  };
  const line = (id: string) => q(`[data-ref="shift:${id}"] [data-signoff]`)?.textContent;

  it('"approved" → Signed off (8 Dec −500 on branch B), never "Sign-off waiting"; "pending sign-off" → Sign-off waiting', async () => {
    window.location.hash = '#/?tab=leakage';
    await show(withStates('approved', 'pending sign-off'));
    expect(line('SH1')).toBe('Signed off');
    expect(q('[data-ref="shift:SH1"]')?.textContent).not.toContain('Sign-off waiting');
    expect(line('SH2')).toBe('Sign-off waiting');
  });

  it('"disputed" → Disputed; an unknown state shows as sent; null → no sign-off text', async () => {
    window.location.hash = '#/?tab=leakage';
    await show(withStates('disputed', 'escalated'));
    expect(line('SH1')).toBe('Disputed');
    expect(line('SH2')).toBe('escalated');
    m.unmount();
    m = mount();
    await show(withStates(null, null));
    expect(q('[data-signoff]')).toBeNull();
  });
});

describe('[Q07-16, superseded by final kit Q07-99] the void help text covers removals after the check bill was printed', () => {
  it('"Approved voids, plus items removed after the check bill was printed"', async () => {
    window.location.hash = '#/?tab=leakage&kind=void';
    await show(fixtureApi().api);
    const help = q('[data-detail="void"] [data-void-help]')?.textContent ?? '';
    expect(help).toContain('Approved voids');
    expect(help).toContain('after the check bill was printed');
    expect(help).not.toContain('before it was billed');
  });
});

describe('[Q07-21] over several dates, Leakage compares with the usual for those dates, never "a usual whole Monday"', () => {
  it('7 days: hero and drill say "vs usual for these 7 days"; one date keeps "vs a usual whole Friday"', async () => {
    window.location.hash = '#/?tab=leakage&range=7&from=2026-12-05&to=2026-12-11';
    await show(fixtureApi().api);
    expect(q('[data-card="leak-total"]')?.textContent).toContain('vs usual for these 7 days');
    expect(q('[data-card="leak-total"]')?.textContent).not.toContain('whole');
    m.click(q('button.ov-kind[data-kind="discount"]'));
    await flush();
    expect(q('[data-detail="discount"] [data-card="kind"]')?.textContent).toContain('vs usual for these 7 days');
    m.unmount();
    m = mount();
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi().api);
    expect(q('[data-card="leak-total"]')?.textContent).toContain('vs a usual whole Friday');
  });
});

describe('[Q07-41] a usual of Rs 0 is a usual, never "Not enough history yet"', () => {
  it('Leakage hero: "vs a usual whole Friday · Rs 0"', async () => {
    window.location.hash = '#/?tab=leakage';
    const view = { ...LEAKS, total_usual_minor: 0 };
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    const hero = q('[data-card="leak-total"]')?.textContent ?? '';
    expect(hero).toContain('vs a usual whole Friday · Rs 0');
    expect(hero).not.toContain('Not enough history');
  });

  it('Home leakage KPI: "vs a usual whole Friday · Rs 0"', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ leak_usual_minor: 0 })) }).api);
    const kpi = q('[data-kpi="leakage"]')?.textContent ?? '';
    expect(kpi).toContain('Rs 0');
    expect(kpi).not.toContain('Not enough history');
  });
});

describe('[Q07-25] a badge never runs into the words beside it', () => {
  it('Home hero "…% below vs a usual…"; a rule row "<title> Check · …"', async () => {
    await show(fixtureApi().api);
    expect(q('.ov-hero__cmp')?.textContent).toMatch(/(above|below) vs a usual/);
    const rule = q('button.ov-rule')!;
    const title = rule.querySelector('b')!.textContent!;
    expect(rule.querySelector('.ov-rule__t')?.textContent?.startsWith(`${title} `)).toBe(true);
  });
});

describe('[Q07-39] a long item name wraps instead of widening the page', () => {
  it('item names sit in a wrapping LTR isolate', async () => {
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi().api);
    const name = q('[data-card="items"] tbody th .ov-ltr');
    expect(name?.classList.contains('ov-wrap')).toBe(true);
  });
});

describe('[Q07-43] the Needs-your-eye badge counts every condition, not only the rows shown', () => {
  it('5 rows shown of 6 (1 more, medium): badge "1 Urgent · 5 Check", matching the 6 in the strip', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ rules: { rows: RULES, total: 6, more: 1 } })) }).api);
    expect(q('[data-card="eye"] .ov-card__h small')?.textContent).toBe('1 Urgent · 5 Check');
  });
});

describe('[Q07-33] a closed day never says "so far"', () => {
  const closed = { ...HOME.sessions[0]!, closed: true, closed_at: NOW - 60_000, z_no: 341 };

  it('Home of a closed day: "All clear" with no rules; Discounts row without "so far"', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, sessions: [closed], rules: { rows: [], total: 0, more: 0 } })) }).api);
    expect(q('[data-card="eye"]')?.textContent).toBe('All clear');
    m.unmount();
    m = mount();
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, sessions: [closed] })) }).api);
    expect(q('[data-rule="E4"]')?.textContent).not.toContain('so far');
  });

  it('Sales by hour of a closed day: "Busiest hour:", not "so far"', async () => {
    window.location.hash = '#/?tab=sales';
    const view = { ...SALES, sessions: [closed] };
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    const take = q('[data-card="by-hour"] .ov-card__p')?.textContent ?? '';
    expect(take).toContain('Busiest hour:');
    expect(take).not.toContain('so far');
  });

  it('All branches, Yesterday: the line has no "so far" and no "all live"', async () => {
    m.render(<AllBranches load={(d) => Promise.resolve({ ok: true, data: d === 'today' ? BRANCHES : yesterdayOf(BRANCHES) })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    m.click(q('[data-range="yesterday"]'));
    await flush();
    const line = q('[data-one-line]')?.textContent ?? '';
    expect(line).not.toContain('so far');
    expect(line).not.toContain('live');
  });
});

describe('[Q07-34] the average bill says what it is: net sales ÷ bills', () => {
  it('a range: "Average bill · net sales ÷ bills", never "average across days"', async () => {
    window.location.hash = '#/?tab=sales&range=7&from=2026-12-05&to=2026-12-11';
    const view = { ...SALES, money: { ...SALES.money!, average_across_days: true } };
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    const card = q('[data-card="sales-total"]')?.textContent ?? '';
    expect(card).toContain('Average bill · net sales ÷ bills');
    expect(card).not.toContain('average across days');
  });
});

describe('[Q07-35] leakage below its usual is good news, never a red pill', () => {
  it('Leakage hero and Home KPI below usual → tone good (↓ kept); sales below usual → tone bad', async () => {
    window.location.hash = '#/?tab=leakage';
    const view = { ...LEAKS, total_usual_minor: 4_600_000 };
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    const chip = q('[data-card="leak-total"] [data-delta]')!;
    expect(chip.dataset['delta']).toBe('down');
    expect(chip.dataset['tone']).toBe('good');
    m.unmount();
    m = mount();
    window.location.hash = '';
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ leak_usual_minor: 4_600_000, sales_usual: { ...HOME.sales_usual, usual_minor: 40_000_000 } })) }).api);
    expect(q('[data-kpi="leakage"] [data-delta]')?.dataset['tone']).toBe('good');
    expect(q('.ov-hero__cmp [data-delta]')?.dataset['tone']).toBe('bad');
  });
});

describe('[Q07-35] an empty waste card says so', () => {
  it('no waste by stock item → "None"', async () => {
    window.location.hash = '#/?tab=leakage&range=custom&from=2026-12-10&to=2026-12-10';
    const view = { ...LEAKS, waste: { by_reason: {}, by_item: {} } };
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    expect(q('[data-card="waste"] [data-waste-none]')?.textContent).toBe('None');
  });
});

describe('[Q07-44, 07 v0.9.4 §3.6] every "as of" and Live time is the data\'s time (as_of), never compose or page-load time', () => {
  const asOf = NOW - 7 * 60_000; // 2:24 PM; compose `now` is 2:31 PM
  it('Home: the strip and the hero pill show 2:24 PM', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ as_of: asOf })) }).api);
    expect(q('[data-fresh]')?.textContent).toContain('2:24 PM');
    expect(q('.ov-hero .ov-pill')?.textContent).toContain('2:24 PM');
    expect(m.container.textContent).not.toContain('2:31 PM');
  });
  it('a stale Home (no good read for over 2 min) keeps the data time', async () => {
    vi.useFakeTimers();
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ as_of: asOf })) }).api);
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      vi.advanceTimersByTime(140_000);
    });
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('stale');
    expect(q('[data-fresh]')?.textContent).toContain('as of 2:24 PM');
    vis.mockRestore();
  });
  it('Sales and Leakage: the strip and the Leakage pill show the read\'s as_of', async () => {
    window.location.hash = '#/?tab=leakage';
    const view = { ...LEAKS, as_of: asOf };
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    expect(q('[data-fresh]')?.textContent).toContain('2:24 PM');
    expect(m.container.textContent).not.toContain('2:31 PM');
  });
});

describe('[Q07-45, Q07-46 / v0.9.4 §3.6 E15′] Not live: since when, needs a Reset, and a sheet that explains it', () => {
  const since = NOW - 27 * 60_000; // 2:04 PM (last_push_at)
  const asOf = NOW - 29 * 60_000; // 2:02 PM (the data)
  const e15 = (state: 'hub_offline' | 'data_delayed' | 'needs_reset' | 'hub_replaced') =>
    homeOf({
      not_live: state,
      not_live_since: since,
      as_of: asOf,
      rules: { rows: [{ id: 'E15', severity: 'high', value_minor: 0, target: { tab: 'home', kind: null, ref: null }, state }, ...RULES], total: 6, more: 0 },
    });

  it('the banner: "since" is last_push_at, the figures are "as of" the data time', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(e15('hub_offline')) }).api);
    const banner = q('[data-not-live]')!.textContent ?? '';
    expect(banner).toContain('Not live · hub offline since 2:04 PM');
    expect(banner).toContain('Figures are as of 2:02 PM');
  });

  it('needs_reset: "The branch hub needs a Reset (was it restored?)" on the banner and the row', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(e15('needs_reset')) }).api);
    expect(q('[data-not-live]')?.textContent).toContain('The branch hub needs a Reset (was it restored?)');
    expect(q('[data-rule="E15"]')?.textContent).toContain('Needs a Reset');
  });

  it('[v0.9.6 Q-2] hub_replaced: "The branch hub needs a Reset (was it replaced?)" on the banner; the figures wait for a Reset', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(e15('hub_replaced')) }).api);
    const banner = q('[data-not-live]')?.textContent ?? '';
    expect(banner).toContain('The branch hub needs a Reset (was it replaced?)');
    expect(banner).toContain('resets owner sync on the hub');
    expect(q('[data-rule="E15"]')?.textContent).toContain('Needs a Reset');
  });

  it.each([
    ['hub_offline', 'switched on'],
    ['data_delayed', 'internet'],
    ['needs_reset', 'presses Reset'],
    ['hub_replaced', 'presses Reset'],
  ] as const)('%s: the E15′ row opens a sheet: what Not live means, since 2:04 PM, what to do; it stays on Home', async (state, todo) => {
    window.location.hash = '';
    await show(fixtureApi({ home: () => Promise.resolve(e15(state)) }).api);
    act(() => q<HTMLButtonElement>('[data-rule="E15"]')?.click());
    const sheet = q('[data-sheet="not-live"]')?.closest('[role="dialog"]');
    expect(sheet).toBeTruthy();
    const text = sheet?.textContent ?? '';
    expect(text).toContain('Not live');
    expect(text).toContain('Since 2:04 PM');
    expect(text).toContain('2:02 PM');
    expect(text).toContain(todo);
    expect(window.location.hash).not.toContain('tab=leakage');
    act(() => sheet?.querySelector<HTMLButtonElement>('button[data-close]')?.click());
    expect(q('[data-sheet="not-live"]')).toBeNull();
  });

  it('[Q-1, v0.9.6 §20] hub_offline lists "key may be refused … Reset … hub admin page"; the other states do not', async () => {
    for (const state of ['hub_offline', 'data_delayed'] as const) {
      m.unmount();
      m = mount();
      window.location.hash = '';
      await show(fixtureApi({ home: () => Promise.resolve(e15(state)) }).api);
      act(() => q<HTMLButtonElement>('[data-rule="E15"]')?.click());
      const text = q('[data-sheet="not-live"]')?.textContent ?? '';
      if (state === 'hub_offline') expect(text).toMatch(/key may be refused.*Reset.*hub admin page/);
      else expect(text).not.toContain('key may be refused');
    }
  });
});

describe('[Q07-42, Q07-46, Q07-18] All-branches cards: Live / Day closed from `open`, Not live since when and why, every card timed', () => {
  const b1 = BRANCHES.cards[0]!;
  const render = async (cards: typeof BRANCHES.cards) => {
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
  };
  it('an open card: "Live · 2:31 PM" (its as_of)', async () => {
    await render([b1]);
    expect(q('[data-branch="B1"] [data-card-fresh]')?.textContent).toBe('Live · 2:31 PM');
  });
  it('a closed day (open false): "Day closed · 6:44 PM", never Live; the line has no "so far" and no "all live"', async () => {
    const closeAt = NOW + (4 * 60 + 13) * 60_000; // 6:44 PM
    await render([{ ...b1, open: false, as_of: closeAt }]);
    const card = q('[data-branch="B1"]')!;
    expect(card.querySelector('[data-card-fresh]')?.textContent).toBe('Day closed · 6:44 PM');
    expect(card.textContent).not.toContain('Live');
    const line = q('[data-one-line]')?.textContent ?? '';
    expect(line).not.toContain('so far');
    expect(line).not.toContain('live');
  });
  it('a not-live card: "Not live · since 2:04 PM" (not_live_since) and why (Hub offline / Data delayed / Needs a Reset)', async () => {
    const since = NOW - 27 * 60_000;
    await render([{ ...b1, not_live: 'needs_reset', not_live_since: since, as_of: since }]);
    const card = q('[data-branch="B1"]')!;
    expect(card.querySelector('[data-not-live]')?.textContent).toBe('Not live · since 2:04 PM');
    expect(card.querySelector('[data-not-live-why]')?.textContent).toBe('Needs a Reset');
  });
  it('the total\'s hero: short figure, then the full Rs "· as of" the oldest card data time', async () => {
    await render([b1, { ...BRANCHES.cards[1]!, as_of: NOW - 9 * 60_000 }]);
    expect(q('[data-card="all-total"] .ov-hero__s')?.textContent).toContain('as of 2:22 PM');
  });
});

describe('[Q07-26, v0.9.4 §8] a picked session of a two-session date: that session alone, with no usual', () => {
  const one = homeOf({ scope: 'session', sales_usual: { ...HOME.sales_usual, usual_minor: null }, leak_usual_minor: null, so_far: HOME.so_far === null ? null : { ...HOME.so_far, usual_hours: null } });
  it('hero, one line and the leakage KPI say "No usual for one session of a two-session date", never "Not enough history"', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(one) }).api);
    expect(q('[data-cmp]')?.textContent).toContain('No usual for one session of a two-session date');
    expect(q('[data-one-line]')?.textContent).toContain('no usual for one session');
    expect(q('[data-kpi="leakage"]')?.textContent).toContain('no usual for one session');
    expect(m.text()).not.toContain('Not enough history');
    expect(q('[data-state]')?.dataset.state).not.toBe('no-history');
    expect(q('[data-usual]')).toBeNull();
  });
});

describe('[Q07-20, Q07-50, v0.9.4 §8] the Yesterday card: its own weekday, its usual with the dates it used, both reports', () => {
  const base = { business_date: '2026-12-10', weekday: 4, sessions: [{ business_day_id: 'BD-10b', z_no: 342 }, { business_day_id: 'BD-10', z_no: 341 }], sales_minor: 48_692_000, bills: 312, usual_minor: 46_000_000, baseline: { weekday: 4, dates: ['2026-12-03', '2026-11-26'], n: 2 }, leak_minor: 410_000, rules_n: 2 };
  it('"vs a usual whole Thursday" for Thu 10 Dec; the usual and its dates are listed; reports oldest first', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ yesterday: base })) }).api);
    const card = q('[data-card="yesterday"]')!;
    expect(card.querySelector('.ov-yday__cmp')?.textContent).toContain('Thursday');
    expect(card.querySelector('[data-yday-usual]')?.textContent).toContain('Rs 460,000');
    expect(card.querySelector('[data-yday-usual]')?.textContent).toContain('3 Dec');
    expect(card.querySelector('[data-yday-usual]')?.textContent).toContain('26 Nov');
    expect(card.querySelector('h2')?.textContent).toContain('DR-0341 + DR-0342');
  });
  it('a usual of Rs 0 is a usual (Q07-41); below 2 dates "Not enough history yet"', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ yesterday: { ...base, usual_minor: 0 } })) }).api);
    expect(q('[data-card="yesterday"] .ov-yday__cmp')?.textContent).toContain('Rs 0');
    expect(q('[data-card="yesterday"]')?.textContent).not.toContain('Not enough history');
    m.unmount();
    m = mount();
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ yesterday: { ...base, usual_minor: null, baseline: { weekday: 4, dates: ['2026-12-03'], n: 1 } } })) }).api);
    expect(q('[data-card="yesterday"] .ov-yday__cmp')?.textContent).toContain('Not enough history yet');
  });
});

describe('[Q07-19] All branches: a card with no session on the date says only that (no leakage, no "all clear")', () => {
  it('business_day_id null → "No day open on this date"; no eye count, no leakage', async () => {
    // v0.9.7 §21: "No day open on this date" is a pushed branch's Yesterday with no session (Today says "No days yet")
    const card = { ...BRANCHES.cards[0]!, business_day_id: null, open: false, sales_minor: null, leak_total_minor: null, rules_n: 0, as_of: null, last_push_at: NOW };
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards: [card] } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    m.click(q('[data-range="yesterday"]'));
    await flush();
    const el = q('[data-branch="B1"]')!;
    expect(el.textContent).toContain('No day open on this date');
    expect(el.textContent).not.toContain('all clear');
    expect(el.querySelector('.ov-bcard__f')).toBeNull();
  });
});

describe('[Q07-40, v0.9.4 §8] Tax by class: one row per report line, named as the desk report names it', () => {
  it('"label · rate · class" per line, so the 5% digital line and the 16% cash line of one class read apart', async () => {
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi().api);
    const rows = qa('[data-card="tax"] .ov-row:not(.ov-row--total)').map((r) => r.textContent ?? '');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('Standard · 16% · 16 % · cash');
    expect(rows[1]).toContain('Standard · 16% · 5 % · digital');
    expect(rows[2]).toContain('Drinks · 16% · 16 % · cash');
  });
});

describe('[Q07-43, v0.9.5 §19] Needs your eye: 12 rows, then "N more" expands the full list in place', () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: 'E7' as const, severity: 'medium' as const, value_minor: 100_000 + i, target: { tab: 'home' as const, kind: 'open_bills' as const, ref: `bill:X${i}` }, label: `Table ${i + 1}`, opened_at: NOW - 3_600_000, minutes: 60 }));
  it('15 conditions, all sent: 12 rows + "3 more"; tapping it shows all 15, the 15th reachable', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ rules: { rows: many(15), total: 15, more: 0 } })) }).api);
    expect(qa('[data-card="eye"] [data-rule]')).toHaveLength(12);
    const more = q<HTMLButtonElement>('[data-card="eye"] button[data-more]')!;
    expect(more.textContent).toBe('3 more');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    act(() => more.click());
    expect(qa('[data-card="eye"] [data-rule]')).toHaveLength(15);
    expect(q('[data-card="eye"] button[data-more]')).toBeNull();
    expect(qa('[data-card="eye"] [data-rule]')[14]?.textContent).toContain('Table 15');
    expect(q('[data-card="eye"] [data-beyond]')).toBeNull();
  });
  it('60 conditions, 50 sent: "48 more" opens the 50; the list ends "and 10 more" (not a button); badge = 60', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ rules: { rows: many(50), total: 60, more: 10 } })) }).api);
    expect(q('[data-card="eye"] .ov-card__h small')?.textContent).toBe('60 Check');
    const more = q<HTMLButtonElement>('[data-card="eye"] button[data-more]')!;
    expect(more.textContent).toBe('48 more');
    act(() => more.click());
    expect(qa('[data-card="eye"] [data-rule]')).toHaveLength(50);
    const beyond = q('[data-card="eye"] [data-beyond]');
    expect(beyond?.textContent).toBe('and 10 more');
    expect(beyond?.tagName).not.toBe('BUTTON');
  });
});

describe('[Q07-23, v0.9.5 §19] a weighed item counts orders, never units', () => {
  it('weighed: "2 orders" (1 → "1 order"); others keep "Sold N"', async () => {
    window.location.hash = '#/?tab=sales';
    const items = [
      { item_id: 'I1', line_kind: 'item' as const, category_id: 'C1', units: 2, sales_minor: 4_730_000, cost_minor: 1_990_000, uncosted_units: 0, status: 'costed' as const, weighed: true as const },
      { item_id: 'I2', line_kind: 'item' as const, category_id: 'C2', units: 1, sales_minor: 2_665_000, cost_minor: 1_120_000, uncosted_units: 0, status: 'costed' as const, weighed: true as const },
      { item_id: 'I3', line_kind: 'item' as const, category_id: 'C3', units: 22, sales_minor: 660_000, cost_minor: 0, uncosted_units: 22, status: 'no_recipe' as const },
    ];
    const view = { ...SALES, items };
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
    const rows = qa('[data-card="items"] tbody tr').map((r) => r.querySelector('small')?.textContent ?? '');
    expect(rows[0]).toContain('2 orders');
    expect(rows[0]).not.toContain('Sold');
    expect(rows[1]).toContain('1 order');
    expect(rows[1]).not.toContain('1 orders');
    expect(rows[2]).toContain('Sold 22');
  });
});

describe('[v0.9.5 §19 Needs a Reset scope] the banner on every view of the branch; only open-session figures dim', () => {
  const since = NOW - 27 * 60_000; // 2:04 PM
  const reset = { not_live: 'needs_reset' as const, not_live_since: since };
  it('Sales and Leakage show the Needs-a-Reset banner from their own read', async () => {
    for (const tab of ['sales', 'leakage'] as const) {
      m.unmount();
      m = mount();
      window.location.hash = `#/?tab=${tab}`;
      await show(
        fixtureApi({
          sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, ...reset } } }),
          leaks: () => Promise.resolve({ ok: true, data: { building: false, view: { ...LEAKS, ...reset } } }),
        }).api,
      );
      expect(q('[data-not-live="needs_reset"]')?.textContent, tab).toContain('The branch hub needs a Reset (was it restored?)');
    }
  });
  it('a closed past day with needs_reset: banner, figures not dimmed, strip stays "Closed"', async () => {
    const closed = { ...HOME.sessions[0]!, closed: true, closed_at: NOW - 60_000, z_no: 341 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ ...reset, open: false, sessions: [closed] })) }).api);
    expect(q('[data-not-live="needs_reset"]')).not.toBeNull();
    expect(q('.ov-home')?.classList.contains('is-stale')).toBe(false);
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('closed');
  });
  it('the open day with needs_reset: dimmed (Home, and a Leakage read that holds the open session)', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf(reset)) }).api);
    expect(q('.ov-home')?.classList.contains('is-stale')).toBe(true);
    m.unmount();
    m = mount();
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view: { ...LEAKS, ...reset } } }) }).api);
    expect(q('.ov-leakage .is-stale')).not.toBeNull();
  });
  it('a Leakage range of closed past days with needs_reset: banner, not dimmed', async () => {
    window.location.hash = '#/?tab=leakage&range=custom&from=2026-12-09&to=2026-12-10';
    const sessions = [{ ...HOME.sessions[0]!, business_day_id: 'BD-10', business_date: '2026-12-10', closed: true, closed_at: NOW - 86_400_000, z_no: 341 }];
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view: { ...LEAKS, ...reset, sessions } } }) }).api);
    expect(q('[data-not-live="needs_reset"]')).not.toBeNull();
    expect(q('.ov-leakage .is-stale')).toBeNull();
  });
  it('All branches: a closed card with needs_reset says so but is not dimmed; an open one is', async () => {
    const b1 = { ...BRANCHES.cards[0]!, ...reset, open: false };
    const b3 = { ...BRANCHES.cards[2]!, ...reset, open: true };
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards: [b1, b3] } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-branch="B1"] [data-not-live-why]')?.textContent).toBe('Needs a Reset');
    expect(q('[data-branch="B1"]')?.classList.contains('is-stale')).toBe(false);
    expect(q('[data-branch="B3"]')?.classList.contains('is-stale')).toBe(true);
  });
});

describe('[Q07-52 – Q07-55, v0.9.6 §20] the business date, never the phone\'s calendar date', () => {
  // the 11 Dec session is open past midnight: 00:30 and 01:30 on 12 Dec (local +05:00), and 23:30 on 11 Dec
  const local = (day: number, h: number, mi: number) => Date.UTC(2026, 11, day, h, mi) - 5 * 3_600_000;
  const clocks = [
    ['00:30 on 12 Dec', local(12, 0, 30)],
    ['01:30 on 12 Dec', local(12, 1, 30)],
    ['23:30 on 11 Dec', local(11, 23, 30)],
  ] as const;
  const at = (now: number) => {
    const calls: string[] = [];
    const { api } = fixtureApi({
      home: (id) => (calls.push(`home:${id ?? ''}`), Promise.resolve({ ok: true, data: { building: false, home: { ...HOME, now, as_of: now - 60_000 } } })),
      sales: (from, to) => (calls.push(`sales:${from}..${to}`), Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, now, as_of: now - 60_000 } } })),
      leaks: (from, to) => (calls.push(`leaks:${from}..${to}`), Promise.resolve({ ok: true, data: { building: false, view: { ...LEAKS, now, as_of: now - 60_000 } } })),
    });
    return { api, calls };
  };

  it.each(clocks)('%s: Home\'s chip is "Today · 11 Dec"', async (_n, now) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    await show(at(now).api);
    expect(q('[data-session]')?.textContent).toBe('Today · 11 Dec');
  });

  it.each(clocks)('%s: Sales Today / Yesterday / 7 days / 28 days read business dates; labels and the strip follow', async (_n, now) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    window.location.hash = '#/?tab=sales';
    const { api, calls } = at(now);
    await show(api);
    expect(calls.filter((c) => c.startsWith('sales:')).at(-1)).toBe('sales:2026-12-11..2026-12-11');
    expect(q('[data-session]')?.textContent).toContain('Today · 11 Dec');
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('live');

    m.click(q('[data-range="yesterday"]'));
    await flush();
    expect(calls.at(-1)).toBe('sales:2026-12-10..2026-12-10');
    expect(q('[data-session]')?.textContent).toContain('Yesterday · 10 Dec');
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('closed');

    m.click(q('[data-range="7"]'));
    await flush();
    expect(calls.at(-1)).toBe('sales:2026-12-05..2026-12-11');
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('live'); // the range holds the open session

    m.click(q('[data-range="28"]'));
    await flush();
    expect(calls.at(-1)).toBe('sales:2026-11-14..2026-12-11');
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('live');
  });

  it('a "today" link saved yesterday re-reads the business today, not its stored dates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(local(12, 1, 30));
    window.location.hash = '#/?tab=leakage&range=today&from=2026-12-12&to=2026-12-12';
    const { api, calls } = at(local(12, 1, 30));
    await show(api);
    expect(calls.filter((c) => c.startsWith('leaks:')).at(-1)).toBe('leaks:2026-12-11..2026-12-11');
    expect(q('[data-fresh]')?.dataset['fresh']).toBe('live');
  });
});

describe('[Q07-56, v0.9.6 §20] Home on a two-session date: the whole date names both reports; "this day only" only for a picked one', () => {
  const s5b = { ...HOME.sessions[0]!, business_day_id: 'BD-5b', business_date: '2026-12-05', closed: true, closed_at: NOW - 6 * 86_400_000, z_no: 337 };
  const s5a = { ...s5b, business_day_id: 'BD-5a', opened_at: s5b.opened_at - 3_600_000, closed_at: s5b.closed_at! - 3_600_000, z_no: 336 };
  it('no session picked (scope date): "Whole date: DR-0336 + DR-0337"; the strip names both; no "this day only"', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ scope: 'date', open: false, sessions: [s5b, s5a], dates: ['2026-12-05'] })) }).api);
    expect(q('[data-whole-date]')?.textContent).toBe('Whole date: DR-0336 + DR-0337');
    expect(q('[data-day2]')).toBeNull();
    expect(m.text()).not.toContain('for this day only');
    expect(q('[data-fresh]')?.textContent).toContain('DR-0336 + DR-0337');
    expect(q('[data-session]')?.textContent).toContain('whole date (DR-0336 + DR-0337)');
  });
  it('a picked session (scope session): the 2nd-day note says "for this day only"; the strip names that report', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ scope: 'session', open: false, sessions: [s5b], dates: ['2026-12-05'] })) }).api);
    expect(q('[data-day2]')?.textContent).toContain('These figures are for this day only');
    expect(q('[data-whole-date]')).toBeNull();
    expect(q('[data-fresh]')?.textContent).toContain('DR-0337');
    expect(q('[data-fresh]')?.textContent).not.toContain('DR-0336');
  });
});

describe('[Q07-57, v0.9.6 §20] an earlier hub\'s unclosed session is never "closed" or "all clear"', () => {
  it('Home: the one line and the strip say "From an earlier hub · not closed"', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, earlier_hub: ['BD-11'], not_closed_earlier_hub: ['BD-11'], rules: { rows: [], total: 0, more: 0 } })) }).api);
    const line = q('[data-one-line]')?.textContent ?? '';
    expect(line).toContain('From an earlier hub · not closed');
    expect(line).not.toMatch(/(?<!not )closed ·|all clear/);
    expect(q('[data-fresh]')?.textContent).toContain('From an earlier hub · not closed');
    expect(q('[data-fresh]')?.textContent).not.toContain('Closed');
  });
  it('All branches: an earlier-hub card never says "Day closed" or "all clear"', async () => {
    const card = { ...BRANCHES.cards[0]!, open: false, earlier_hub: true, rules_n: 0 };
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards: [card] } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    const el = q('[data-branch="B1"]')!;
    expect(el.querySelector('[data-card-fresh]')?.textContent).toContain('From an earlier hub');
    expect(el.textContent).not.toMatch(/Day closed|all clear/);
    const line = q('[data-one-line]')?.textContent ?? '';
    expect(line).not.toContain('all clear');
  });
});

describe('[Q07-58, v0.9.6 §20] a row jump scrolls the content area only; the shell, header and strip stay', () => {
  it('E4 → the scrolling content box moves to the section; nothing calls scrollIntoView (which would move the shell)', async () => {
    const calls: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      calls.push(this);
    };
    m.container.style.overflowY = 'auto';
    await show(fixtureApi().api);
    const box = m.container;
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 700, left: 0, right: 0, width: 0, height: 600, x: 0, y: 100, toJSON: () => ({}) });
    const real = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.matches('[data-card="kind"]') ? ({ top: 520, bottom: 700, left: 0, right: 0, width: 0, height: 180, x: 0, y: 520, toJSON: () => ({}) } as DOMRect) : real.call(this);
    });
    m.click(q('[data-rule="E4"]'));
    await flush();
    expect(calls).toEqual([]);
    expect(box.scrollTop).toBe(420);
  });
});

describe('[Q07-59, v0.9.6 §20] a picked day that no longer exists: "This day isn\'t available" + the newest day', () => {
  it('404 BUSINESS_DAY_NOT_FOUND on day=BD-GONE: a state (no network text, no Try again); its link opens the newest day', async () => {
    const reads: string[] = [];
    window.location.hash = '#/?day=BD-GONE';
    const { api } = fixtureApi({
      home: (id) => (reads.push(id ?? ''), Promise.resolve(id === 'BD-GONE' ? ({ ok: false, error: { kind: 'not_found' } } as const) : { ok: true, data: HOME_READ })),
    });
    await show(api);
    const card = q('[data-state="day-missing"]');
    expect(card?.textContent).toContain('This day isn’t available');
    expect(m.text()).not.toContain('couldn’t reach');
    expect(m.text()).not.toContain('Try again');
    m.click(card!.querySelector('[data-newest]'));
    await flush();
    expect(window.location.hash).not.toContain('BD-GONE');
    expect(reads.at(-1)).toBe('');
    expect(q('[data-sales]')?.textContent).toContain('Rs 207,640');
  });
});

describe('[Q07-61, v0.9.6 §20] no leakage yet: "Rs 0", never a "0.0× usual" chip', () => {
  it('Home KPI and the Leakage hero', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ leak_total_minor: 0 })) }).api);
    const kpi = q('[data-kpi="leakage"]')!;
    expect(kpi.querySelector('.ov-kpi__v')?.textContent).toBe('Rs 0');
    expect(kpi.querySelector('[data-delta]')).toBeNull();
    expect(kpi.textContent).not.toContain('×');
    m.unmount();
    m = mount();
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view: { ...LEAKS, total_minor: 0 } } }) }).api);
    const hero = q('[data-card="leak-total"]')!;
    expect(hero.textContent).toContain('Rs 0');
    expect(hero.querySelector('[data-delta]')).toBeNull();
    expect(hero.textContent).not.toContain('×');
  });
});

describe('[Q07-11, v0.9.6 §20] All branches re-reads every 60 s while visible, like Home (00 §8.7)', () => {
  it('re-reads on the minute while visible, never while hidden', async () => {
    vi.useFakeTimers();
    let n = 0;
    m.render(
      <AllBranches
        load={() => {
          n += 1;
          return Promise.resolve({ ok: true, data: BRANCHES });
        }}
        branchName={(id) => id}
        onOpen={() => {}}
      />,
    );
    await flush();
    expect(n).toBe(1);
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(n).toBe(2);
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      vi.advanceTimersByTime(180_000);
    });
    expect(n).toBe(2);
    vis.mockRestore();
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(n).toBe(3);
  });
});

describe('[Q07-19, v0.9.6 §20] a branch that has sent no day: "Not synced yet" on every tab, opened straight on it', () => {
  it('a Sales or Leakage link opened first still shows the freshness line', async () => {
    const none = () => Promise.resolve({ ok: false, error: { kind: 'no_data' } } as const);
    for (const tab of ['sales', 'leakage']) {
      m.unmount();
      m = mount();
      window.location.hash = `#/?tab=${tab}`;
      await show(fixtureApi({ home: () => new Promise(() => {}), days: () => Promise.resolve({ ok: true, data: [] }), sales: none, leaks: none }).api);
      expect(q('[data-fresh]')?.textContent, tab).toBe('Not synced yet');
    }
  });
});

describe('[Q07-25, v0.9.6 §20] Leakage: the hero chip and the kind titles never run into the words beside them', () => {
  it('"0.3× usual vs a usual…"; "Discounts 2 times" with a space (and the count on its own line)', async () => {
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi().api);
    expect(q('[data-card="leak-total"] .ov-hero__cmp')?.textContent).toMatch(/× usual vs /);
    for (const k of qa('button.ov-kind')) {
      const title = k.querySelector('.ov-kind__t b')!.textContent!;
      expect(k.querySelector('.ov-kind__t')?.textContent?.startsWith(`${title} `), title).toBe(true);
      expect(k.querySelector('.ov-kind__t .ov-kind__s')).not.toBeNull();
    }
  });
});

describe('[Q07-42, v0.9.6 §20] the All-branches line after a close: "1 day closed", never "all live"', () => {
  it('A open and live, B closed: "… so far · … · 1 day closed"', async () => {
    const [a, b] = BRANCHES.cards;
    const cards = [{ ...a!, not_live: null, not_live_since: null }, { ...b!, open: false, not_live: null, not_live_since: null }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    const line = q('[data-one-line]')!.textContent!;
    expect(line).toContain('so far');
    expect(line).toMatch(/1 day closed$/);
    expect(line).not.toContain('all live');
  });
});

describe('[Q-4, v0.9.6 §20] the so-far chart\'s "Now" caption sits under the now dot, not mid-axis', () => {
  it('opened 7 AM, now 2 PM: the caption and the dot share one x (8/17 of the width)', async () => {
    const opened = Date.UTC(2026, 11, 11, 7, 2) - 5 * 3_600_000;
    const sessions = [{ ...HOME.sessions[0]!, opened_at: opened }];
    const h = SALES.by_hour!.hours;
    const soFar = { hours: h, usual_hours: h.map((x) => x.sales_minor), now_hour: 14 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ sessions, so_far: soFar })) }).api);
    const cap = q('[data-chart="so-far"] [data-now-cap]');
    expect(cap?.textContent).toBe('Now');
    const dot = Number(q('[data-chart="so-far"] circle')?.getAttribute('cx'));
    expect(cap?.style.getPropertyValue('--at')).toBe(`${((dot / 320) * 100).toFixed(1)}%`);
    expect(cap?.style.getPropertyValue('--at')).toBe('47.1%');
  });
});

describe('[Q-8, v0.9.6 §20] Urdu: the closed-day line\'s date and the status strip\'s date sit in LTR isolates', () => {
  it('"⁨Fri 11 Dec⁩ بند ہوا": a <bdi dir="ltr"> in the line; the strip\'s date in U+2068 … U+2069', async () => {
    setLanguage('ur');
    const closed = { ...HOME.sessions[0]!, closed: true, closed_at: NOW - 60_000, z_no: 341 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, sessions: [closed] })) }).api);
    const line = q('[data-one-line]') ?? q('.ov-line');
    const iso = line?.querySelector('bdi[dir="ltr"]');
    // v0.9.7 §21 Q-8: the bdi also carries U+2068 … U+2069 in its text
    expect(iso?.textContent).toMatch(/^\u2068[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}\u2069$/);
    expect(line?.textContent).toContain(`${iso?.textContent} بند ہوا`);
    expect(q('.ov-stamp')?.textContent).toMatch(/\u2068[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}\u2069/);
    expect(q('[data-fresh="closed"]')?.textContent).toMatch(/⁨\d{1,2} [A-Z][a-z]{2}⁩/);
  });
});

describe('[Q07-19, v0.9.6 §20] a card whose hub never pushed says "Not synced yet"; one with no session on the date keeps "No day open"', () => {
  it('synced false → "Not synced yet"; synced true and no session → "No day open on this date"', async () => {
    const empty = { ...BRANCHES.cards[0]!, business_day_id: null, open: false, sales_minor: null, leak_total_minor: null, rules_n: 0, as_of: null, utc_offset_ms: null };
    // v0.9.7 §21: never pushed = last_push_at null; "No day open on this date" is a pushed branch's Yesterday
    const cards = [{ ...empty, branch_id: 'C', synced: false, last_push_at: null }, { ...empty, branch_id: 'D', synced: true, last_push_at: NOW, utc_offset_ms: 18_000_000 }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-branch="C"]')?.textContent).toContain('Not synced yet');
    expect(q('[data-branch="C"]')?.textContent).not.toContain('No day open');
    m.click(q('[data-range="yesterday"]'));
    await flush();
    expect(q('[data-branch="D"]')?.textContent).toContain('No day open on this date');
  });
});

describe('[07 v0.9.12 O-2] a branch card with backup_alert shows the backup alert; without it, none', () => {
  it('backup_alert true → "Backup over 30 h old · check the hub"; false → no line', async () => {
    const cards = [{ ...BRANCHES.cards[0]!, branch_id: 'K1', backup_alert: true }, { ...BRANCHES.cards[0]!, branch_id: 'K2', backup_alert: false }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-branch="K1"] [data-backup-alert]')?.textContent).toBe('Backup over 30 h old · check the hub');
    expect(q('[data-branch="K2"] [data-backup-alert]')).toBeNull();
  });
});

describe('[Q07-57, v0.9.6 §20] an earlier-hub card that never closed says "From an earlier hub · not closed"', () => {
  it('not_closed_earlier_hub true → "· not closed"; false → the plain earlier-hub tag', async () => {
    const base = { ...BRANCHES.cards[0]!, open: false, earlier_hub: true };
    const cards = [{ ...base, branch_id: 'E1', not_closed_earlier_hub: true }, { ...base, branch_id: 'E2', not_closed_earlier_hub: false }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-branch="E1"] [data-card-fresh]')?.textContent).toBe('From an earlier hub · not closed');
    expect(q('[data-branch="E2"] [data-card-fresh]')?.textContent).toBe('From an earlier hub');
  });
});

describe('[Q07-67, v0.9.7 §21] the Sales and Leakage strips follow the view\'s not_live, never "Live" above a Not live banner', () => {
  it('hub offline on Today: "Not live · As of …", not "Live"', async () => {
    for (const tab of ['sales', 'leakage'] as const) {
      m.unmount();
      m = mount();
      window.location.hash = `#/?tab=${tab}`;
      const view = tab === 'sales' ? { ...SALES, not_live: 'hub_offline' as const, not_live_since: NOW - 60_000 } : { ...LEAKS, not_live: 'hub_offline' as const, not_live_since: NOW - 60_000 };
      await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: view as typeof SALES } }), leaks: () => Promise.resolve({ ok: true, data: { building: false, view: view as typeof LEAKS } }) }).api);
      const strip = q('[data-fresh]');
      expect(strip?.dataset['fresh'], tab).toBe('stale');
      expect(strip?.textContent, tab).toContain('Not live');
      expect(strip?.textContent, tab).not.toMatch(/^Live/);
    }
  });
});

describe('[Q07-69, v0.9.7 §21] one banner at a time: needs a Reset / hub replaced > earlier hub > not live', () => {
  const earlier = { open: false, earlier_hub: ['BD-11'], not_closed_earlier_hub: ['BD-11'], not_live_since: NOW - 60_000 };
  it.each([
    ['needs_reset', 'not-live'],
    ['hub_replaced', 'not-live'],
    ['hub_offline', 'earlier'],
    ['data_delayed', 'earlier'],
  ] as const)('%s with an unclosed earlier-hub day → only the %s banner', async (state, shown) => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ ...earlier, not_live: state })) }).api);
    expect(qa('.ov-notlive').length + qa('[data-earlier-hub]').length).toBe(1);
    expect(q(shown === 'earlier' ? '[data-earlier-hub]' : '.ov-notlive')).not.toBeNull();
  });
});

describe('[Q07-70, v0.9.7 §21] the combined "as of": oldest open or not-live card; closed cards only when all are closed (newest close)', () => {
  const [a, b] = BRANCHES.cards;
  const hero = () => q('[data-card="all-total"] .ov-hero__s')?.textContent ?? '';
  it('A live at 2:31 PM, B closed at 11:09 AM → "as of 2:31 PM"', async () => {
    const cards = [{ ...a!, not_live: null, not_live_since: null }, { ...b!, open: false, not_live: null, not_live_since: null, as_of: NOW - 3 * 3_600_000 - 22 * 60_000 }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(hero()).toContain('as of 2:31 PM');
  });
  it('both closed (1:09 PM and 11:09 AM) → the newest close, "as of 1:09 PM"', async () => {
    const cards = [{ ...a!, open: false, as_of: NOW - 82 * 60_000 }, { ...b!, open: false, not_live: null, not_live_since: null, as_of: NOW - 202 * 60_000 }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(hero()).toContain('as of 1:09 PM');
  });
});

describe('[Q07-71, v0.9.7 §21] a card with an unclosed earlier-hub or needs-Reset day shows no comparison, like Home', () => {
  it.each([
    ['earlier hub, not closed', { earlier_hub: true, not_closed_earlier_hub: true, open: false }],
    ['needs a Reset', { not_live: 'needs_reset' as const }],
    ['hub replaced', { not_live: 'hub_replaced' as const }],
  ])('%s → "no comparison for an unclosed day", no ↑/↓ chip', async (_n, patch) => {
    const cards = [{ ...BRANCHES.cards[0]!, ...patch }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    const card = q('[data-branch="B1"]')!;
    expect(card.querySelector('[data-delta]')).toBeNull();
    expect(card.textContent).toContain('no comparison for an unclosed day');
  });
});

describe('[Q07-72, v0.9.7 §21] the hub page footer (no branch name) has no leading separator', () => {
  it('"Fri 11 Dec · as of 2:31 PM", never "· Fri 11 Dec …"', async () => {
    m.render(<OwnerView api={fixtureApi().api} branchName="" />);
    await flush();
    const stamp = q('.ov-stamp')?.textContent ?? '';
    expect(stamp).toBe('Fri 11 Dec · as of 2:31 PM');
  });
});

describe('[Q07-73, v0.9.7 §21] Rs 0 splits are hidden; "compared at the same time of day" only on a live comparison', () => {
  const cafe = { ...HOME.money!, sale_service_charge_minor: 0, order_type: { dine_in: { sales_minor: 0, bills: 0 }, takeaway: { sales_minor: 7_267_400, bills: 52 }, parking: { sales_minor: 0, bills: 0 } }, by_mode: [...HOME.money!.by_mode, { mode_name: 'Voucher', net_minor: 0 }] };
  const closed = { ...HOME.sessions[0]!, closed: true, closed_at: NOW - 60_000, z_no: 341 };
  it('a takeaway café, closed day: no Dine in / Parking / Voucher rows, no service charge, no "same time of day"', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, sessions: [closed], money: cafe })) }).api);
    expect(qa('[data-card="order-type"] [data-type]').map((li) => li.dataset['type'])).toEqual(['takeaway']);
    expect(q('[data-card="order-type"]')?.textContent).not.toContain('Dine in brought');
    expect(q('[data-card="by-mode"]')?.textContent).not.toContain('Voucher');
    expect(m.text()).not.toContain('service charge');
    expect(m.text()).toContain('Includes tax');
    expect(m.text()).not.toContain('same time of day');
  });
  it('[12 v1.6 (QA, owner 2026-12-21, D-2) R3-02] deliveries get their own Delivery row; a doc without it shows none', async () => {
    const withDl = { ...cafe, order_type: { ...cafe.order_type, delivery: { sales_minor: 154_000, bills: 2 } } };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, sessions: [closed], money: withDl })) }).api);
    expect(qa('[data-card="order-type"] [data-type]').map((li) => li.dataset['type'])).toEqual(['takeaway', 'delivery']);
    expect(q('[data-card="order-type"] [data-type="delivery"]')?.textContent).toContain('Delivery');
  });
  it('a live day keeps "compared at the same time of day"', async () => {
    await show(fixtureApi().api);
    expect(m.text()).toContain('compared at the same time of day');
  });
  it('Sales over a range: the same splits are hidden', async () => {
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, money: { ...SALES.money!, ...cafe } } } }) }).api);
    expect(qa('[data-card="order-type"] [data-type]').map((li) => li.dataset['type'])).toEqual(['takeaway']);
    expect(q('[data-card="by-mode"]')?.textContent).not.toContain('Voucher');
    expect(m.text()).not.toMatch(/and service charge Rs/);
    expect(m.text()).toContain('Includes tax');
  });
});

describe('[Q-11, v0.9.7 §21] Busiest hour: a usual of Rs 0 from 2 or more dates reads "usual Rs 0", not "—"', () => {
  it('the usual has no sales in the busiest hour (short or zero usual_hours) → "(usual Rs 0)"', async () => {
    window.location.hash = '#/?tab=sales';
    const hours = SALES.by_hour!.hours.map((h, i) => (i === 4 ? { ...h, sales_minor: 99_999_900 } : h));
    for (const usual_hours of [SALES.by_hour!.usual_hours!.slice(0, 3), SALES.by_hour!.usual_hours!.map(() => 0)]) {
      m.unmount();
      m = mount();
      const view = { ...SALES, by_hour: { ...SALES.by_hour!, hours, usual_hours } };
      await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view } }) }).api);
      expect(q('[data-card="by-hour"] .ov-card__p')?.textContent).toContain('(usual Rs 0)');
    }
  });
});

describe('[Q07-65, v0.9.7 §21] All branches: each card on its own branch\'s business date', () => {
  it('cards on different dates: the strip says so, each card names its date; Yesterday asks previous', async () => {
    const [a, b] = BRANCHES.cards;
    const differ = { ...BRANCHES, business_date: null, cards: [{ ...a!, business_date: '2026-12-11' }, { ...b!, business_date: '2026-12-12', open: false, not_live: null, not_live_since: null }] };
    const picks: string[] = [];
    m.render(<AllBranches load={(p) => (picks.push(p), Promise.resolve({ ok: true, data: differ }))} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-all-date]')?.textContent).toBe('Each branch on its own business date');
    expect(q('[data-branch="B1"] [data-card-date]')?.textContent).toBe('Fri 11 Dec');
    expect(q('[data-branch="B2"] [data-card-date]')?.textContent).toBe('Sat 12 Dec');
    m.click(q('[data-range="yesterday"]'));
    await flush();
    expect(picks).toEqual(['today', 'yesterday']);
  });
  it('cards on one date: no per-card date', async () => {
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: BRANCHES })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-card-date]')).toBeNull();
  });
});

describe('[Q07-19 / Q-12, v0.9.7 §21] a synced branch with no day yet: "No days yet · hub connected, last heard h:mm"', () => {
  it('every tab\'s freshness line, from the 404\'s last_push_at in the branch\'s zone', async () => {
    const none = () => Promise.resolve({ ok: false, error: { kind: 'no_data', heard: { at: NOW - 4 * 60_000, offset: 18_000_000 } } } as const);
    await show(fixtureApi({ home: none, sales: none, leaks: none, days: () => Promise.resolve({ ok: true, data: [] }) }).api);
    for (const tab of ['home', 'sales', 'leakage']) {
      m.click(q(`[data-tab="${tab}"]`));
      await flush();
      expect(q('[data-fresh]')?.textContent, tab).toBe('No days yet · hub connected, last heard 2:27 PM');
    }
  });
  it('never heard → "Not synced yet"', async () => {
    const none = () => Promise.resolve({ ok: false, error: { kind: 'no_data', heard: null } } as const);
    await show(fixtureApi({ home: none, sales: none, leaks: none }).api);
    expect(q('[data-fresh]')?.textContent).toBe('Not synced yet');
  });
  // v0.9.8 §22 Q07-19: the server gives a branch with no day business_date null on Today and Yesterday alike
  it('the card: no day and a push → "No days yet · …" on Today and Yesterday; no push → "Not synced yet"', async () => {
    const empty = { ...BRANCHES.cards[0]!, business_date: null, business_day_id: null, open: false, sales_minor: null, leak_total_minor: null, rules_n: 0, as_of: null };
    const cards = [{ ...empty, branch_id: 'C', synced: true, last_push_at: NOW - 4 * 60_000, utc_offset_ms: 18_000_000 }, { ...empty, branch_id: 'D', synced: false, last_push_at: null, utc_offset_ms: null }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-branch="C"] [data-no-day]')?.textContent).toBe('No days yet · hub connected, last heard 2:27 PM');
    expect(q('[data-branch="D"] [data-no-day]')?.textContent).toBe('Not synced yet');
    m.click(q('[data-range="yesterday"]'));
    await flush();
    expect(q('[data-branch="C"] [data-no-day]')?.textContent).toBe('No days yet · hub connected, last heard 2:27 PM');
  });
});

describe('[Q07-74, v0.9.8 §22] E1 wording by sign, with the absolute amount: never a sign or a double negative', () => {
  const e1 = RULES.find((r) => r.id === 'E1')!;
  it.each([
    [-199_900, 'Cash short Rs 1,999', 'کیش Rs 1,999 کم'],
    [200_000, 'Extra cash Rs 2,000', 'کیش Rs 2,000 زیادہ'],
  ])('variance %i → "%s"', async (variance, en, ur) => {
    for (const lang of ['en', 'ur'] as const) {
      m.unmount();
      m = mount();
      setLanguage(lang);
      const rule = { ...e1, variance_minor: variance, value_minor: Math.abs(variance) };
      await show(fixtureApi({ home: () => Promise.resolve(homeOf({ rules: { rows: [rule], total: 1, more: 0 } })) }).api);
      const row = q('[data-rule="E1"]')!;
      expect(row.querySelector('b')?.textContent?.replace(/[⁨⁩]/g, ''), lang).toBe(lang === 'en' ? en : ur);
      expect(row.textContent, lang).not.toMatch(/[−-]/);
    }
  });
});

describe('[Q07-82, v0.9.8 §22] a shift reason in the desk\'s words: count_again = "I may have miscounted"', () => {
  it('the label for the cash reason count_again', () => {
    expect(reasonLabel(HOME.names, 'cash', 'count_again')).toBe('I may have miscounted');
  });
});

describe('[Q07-71, v0.9.8 §22] Home shows no comparison for an unclosed earlier-hub or needs-Reset day, same as the card', () => {
  it.each([
    ['needs a Reset, open', { not_live: 'needs_reset' as const, not_live_since: NOW - 60_000 }],
    ['needs a Reset, closed', { not_live: 'needs_reset' as const, not_live_since: NOW - 60_000, open: false }],
    ['hub replaced', { not_live: 'hub_replaced' as const, not_live_since: NOW - 60_000 }],
  ])('%s → no ↑/↓ chip, no × usual, "no comparison for an unclosed day"', async (_n, patch) => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ ...patch, leak_total_minor: 300_000, leak_usual_minor: 100_000 })) }).api);
    expect(q('[data-cmp]')?.textContent).toBe('no comparison for an unclosed day');
    expect(q('.ov-home [data-delta]') ?? q('[data-kpi] [data-delta]')).toBeNull();
    expect(m.text()).not.toMatch(/× usual|above a usual|below a usual/);
  });
});

describe('[Q07-78, v0.9.8 §22] with ≥ 2 baseline dates never "first <weekday> here"; a usual of Rs 0 at an early hour is a usual', () => {
  it('a usual Rs 0 by 10:30 AM → "a usual Friday has no sales by 10:30 AM", not "no usual yet" or "first Friday here"', async () => {
    const at = { kind: 'clock' as const, label_minute: 630 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ sales_usual: { ...HOME.sales_usual, usual_minor: 0, at } })) }).api);
    expect(q('[data-cmp]')?.textContent).toBe('a usual Friday has no sales by 10:30 AM');
    expect(q('[data-one-line]')?.textContent).toContain('a usual Friday has no sales by 10:30 AM');
    expect(m.text()).not.toMatch(/first Friday here|no usual yet/);
  });
  it('a closed day whose usual whole day is Rs 0 → "a usual whole Friday has no sales"', async () => {
    const closed = { ...HOME.sessions[0]!, closed: true, closed_at: NOW - 60_000, z_no: 341 };
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, sessions: [closed], sales_usual: { ...HOME.sales_usual, usual_minor: 0, at: { kind: 'whole_day' } } })) }).api);
    expect(q('[data-cmp]')?.textContent).toBe('a usual whole Friday has no sales');
    expect(q('[data-one-line]')?.textContent).toContain('a usual whole Friday has no sales');
  });
});

describe('[Q07-81, v0.9.8 §22] a day with no sales: average bill "—", empty split cards hidden, "No sales yet"', () => {
  const zero = {
    ...SALES.money!,
    sales_minor: 0,
    bills: 0,
    bills_average_minor: 0,
    sale_tax_minor: 0,
    sale_service_charge_minor: 0,
    order_type: { dine_in: { sales_minor: 0, bills: 0 }, takeaway: { sales_minor: 0, bills: 0 }, parking: { sales_minor: 0, bills: 0 } },
    by_mode: SALES.money!.by_mode.map((x) => ({ ...x, net_minor: 0 })),
    takings: [],
    taxes: [],
  };
  it('Sales: "— no bills", no Order type / Money by how / Payments by staff / Tax cards, by-hour says "No sales yet"', async () => {
    window.location.hash = '#/?tab=sales';
    const by_hour = { ...SALES.by_hour!, hours: SALES.by_hour!.hours.map((h) => ({ ...h, sales_minor: 0 })) };
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, money: zero, by_hour } } }) }).api);
    expect(q('[data-card="sales-total"] .ov-pair')?.textContent).toContain('— no bills');
    for (const c of ['order-type', 'by-mode', 'takings', 'tax']) expect(q(`[data-card="${c}"]`), c).toBeNull();
    expect(q('[data-card="by-hour"] .ov-card__p')?.textContent).toBe('No sales yet');
  });
  it('Home: the average-bill tile says "— no bills", never 0', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ money: { ...HOME.money!, sales_minor: 0, bills: 0, bills_average_minor: 0 } })) }).api);
    expect(q('[data-kpi="average"] .ov-kpi__v')?.textContent).toBe('— no bills');
  });
});

describe('[Q07-80, v0.9.8 §22] "Now" only on a live open-day chart, with the line running to now', () => {
  const h = SALES.by_hour!.hours.slice(0, 10); // sales up to the 9 AM hour
  const soFar = { hours: h, usual_hours: SALES.by_hour!.hours.map((x) => x.sales_minor), now_hour: 14 };
  const lastX = () => Number(q('[data-chart="so-far"] .ov-chart__today')?.getAttribute('points')?.split(' ').pop()?.split(',')[0]);
  it('live: the today line ends at the now dot, after the last sale', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ so_far: soFar })) }).api);
    expect(q('[data-now-cap]')?.textContent).toBe('Now');
    expect(lastX()).toBeCloseTo(Number(q('[data-chart="so-far"] circle')?.getAttribute('cx')), 0);
  });
  it.each([
    ['not live', { not_live: 'hub_offline' as const, not_live_since: NOW - 60_000 }],
    ['needs a Reset', { not_live: 'needs_reset' as const, not_live_since: NOW - 60_000 }],
    ['earlier hub', { earlier_hub: ['BD-11'], not_closed_earlier_hub: ['BD-11'], open: false }],
    ['closed', { open: false, sessions: [{ ...HOME.sessions[0]!, closed: true, closed_at: NOW - 60_000, z_no: 341 }] }],
  ])('%s: no "Now" caption, no now dot', async (_n, patch) => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ ...patch, so_far: soFar })) }).api);
    expect(q('[data-chart="so-far"]')).not.toBeNull();
    expect(q('[data-now-cap]')).toBeNull();
    expect(q('[data-chart="so-far"] circle')).toBeNull();
  });
});

describe('[Q07-79, v0.9.8 §22] a synced branch with no day: Sales and Leakage show the same empty state as Home', () => {
  it('no days at all → "No data from this branch yet" on every tab', async () => {
    const none = () => Promise.resolve({ ok: false, error: { kind: 'no_data', heard: { at: NOW - 4 * 60_000, offset: 18_000_000 } } } as const);
    await show(fixtureApi({ home: none, sales: none, leaks: none, days: () => Promise.resolve({ ok: true, data: [] }) }).api);
    for (const tab of ['home', 'sales', 'leakage']) {
      m.click(q(`[data-tab="${tab}"]`));
      await flush();
      expect(q('.ov-page')?.textContent, tab).toContain('No data from this branch yet');
    }
  });
});

describe('[Q07-89, v0.9.8 §22] the All-branches strip on Today when every day has closed: "All days closed"', () => {
  it('A and B closed → "… · All days closed"', async () => {
    const cards = BRANCHES.cards.map((c) => ({ ...c, open: false, not_live: null, not_live_since: null }));
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    const line = q('[data-one-line]')!.textContent!;
    expect(line).toMatch(/ · All days closed$/);
    expect(line).not.toContain('so far');
  });
});

describe('[Q07-87, v0.9.8 §22] "Rs" on every money tile; "Live · h:mm" keeps its spaces inside the flex pill', () => {
  it('the card: "Total leakage Rs 23,000"; the Live words are one text run (a flex item would trim the space)', async () => {
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: BRANCHES })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-branch="B1"]')?.textContent).toContain('Total leakage Rs 23,000');
    expect(q('[data-branch="B1"] [data-card-fresh] [data-live-text]')?.textContent).toBe('Live · 2:31 PM');
  });
  it('Home tiles: leakage and average bill carry "Rs"', async () => {
    await show(fixtureApi().api);
    expect(q('[data-kpi="leakage"] .ov-kpi__v')?.textContent).toMatch(/^Rs /);
    expect(q('[data-kpi="average"] .ov-kpi__v')?.textContent).toMatch(/^Rs /);
  });
});

describe('[Q07-88, v0.9.8 §22] the chart legend: "Usual Friday (dates)" is one run, no space inside the parentheses', () => {
  it('the usual and its dates share one element (the legend is a flex row: a bare ")" would wrap alone)', async () => {
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi().api);
    expect(q('[data-card="by-hour"] [data-legend-usual]')?.textContent).toBe('Usual Friday (13, 20, 27 Nov, 4 Dec)');
  });
});

describe('[Q07-86, v0.9.8 §22] items: the item and its category never run together; no dangling separator', () => {
  it('"Chicken Karahi" then its category on its own line; "All N items" has no trailing "·"', async () => {
    window.location.hash = '#/?tab=sales';
    await show(fixtureApi().api);
    const th = q('[data-card="items"] tbody th')!;
    expect(th.querySelector('small')?.className).toBe('ov-item__cat');
    expect(th.textContent).toMatch(/^\S.*\S \S/);
    const more = q('[data-card="items"] .ov-more');
    if (more !== null) expect(more.firstElementChild?.textContent).not.toMatch(/·\s*$/);
  });
});

describe('[Q07-84, v0.9.8 §22] Urdu: a shift\'s time range is one LTR run, in order', () => {
  it('"9:00 AM–1:05 PM" sits in one isolate (two isolates in RTL text read reversed)', async () => {
    setLanguage('ur');
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi().api);
    const row = q('[data-ref="shift:SH1"] .ov-card__p')!;
    const runs = [...row.querySelectorAll('bdi')].map((b) => b.textContent!.replace(/[⁨⁩]/g, ''));
    expect(runs).toContain('9:00 AM–1:05 PM');
  });
});

describe('[Q07-83, v0.9.8 §22] the phone header never cuts the branch or the date', () => {
  it('the branch name may wrap; the chip\'s parts ("Fri 11 Dec", "DR-0341") are each one isolated, unbreakable run', async () => {
    window.location.hash = '#/?day=BD-11';
    await show(fixtureApi().api);
    expect(q('.ov-head__branch .ov-ltr')?.classList.contains('ov-wrap')).toBe(true);
    const parts = qa('[data-session] .ov-session__part').map((b) => b.textContent);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => !p!.includes(' · '))).toBe(true);
  });
});

describe('[Q07-84, v0.9.8 §22] "Rs" and its amount never split: money in Needs-your-eye rows is one unbreakable element', () => {
  it('E1 / E3 / E4 amounts sit in .ov-money', async () => {
    setLanguage('ur');
    await show(fixtureApi().api);
    for (const id of ['E1', 'E4']) {
      const money = [...q(`[data-rule="${id}"] .ov-rule__t`)!.querySelectorAll('.ov-money')].map((e) => e.textContent!.replace(/[⁨⁩]/g, ''));
      expect(money.length, id).toBeGreaterThan(0);
      expect(money.every((x) => /^Rs \d/.test(x)), id).toBe(true);
    }
  });
});

describe('[Q07-58, v0.9.8 §22] the branch header and freshness strip stay with the tabs; a row jump lands mid-view', () => {
  it('header, strip and tabs are one sticky block', async () => {
    await show(fixtureApi().api);
    const top = q('[data-top]')!;
    expect(top.querySelector('.ov-head')).not.toBeNull();
    expect(top.querySelector('[data-fresh]')).not.toBeNull();
    expect(top.querySelector('.ov-tabs')).not.toBeNull();
  });
  it('E1 → the shift row lands in the middle of the part of the box below the sticky block', async () => {
    m.container.style.overflowY = 'auto';
    await show(fixtureApi().api);
    const box = m.container;
    const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const real = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this === box) return rect(100, 600);
      if (this.matches('[data-top]')) return rect(100, 150);
      if (this.matches('[data-ref="shift:SH1"]')) return rect(520, 40);
      return real.call(this);
    });
    m.click(q('[data-rule="E1"]'));
    await flush();
    // visible part: 250…700 (450 px); the row's middle at its middle: 520 − (250 + (450 − 40) / 2) = 65
    expect(box.scrollTop).toBe(65);
  });
});

describe('[Q07-19, v0.9.8 §22] a branch with no day gets no invented date: "No days yet · …" on Today and Yesterday', () => {
  it('business_date null on both picks → "No days yet · hub connected, last heard 2:27 PM"; a named date with no day → "No day open on this date"', async () => {
    const empty = { ...BRANCHES.cards[0]!, business_date: null, business_day_id: null, open: false, sales_minor: null, leak_total_minor: null, rules_n: 0, as_of: null, synced: true, last_push_at: NOW - 4 * 60_000, utc_offset_ms: 18_000_000 };
    const named = { ...empty, branch_id: 'N', business_date: '2026-12-10' };
    const cards = [{ ...empty, branch_id: 'C' }, named];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, business_date: null, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    for (const pick of ['today', 'yesterday']) {
      m.click(q(`[data-range="${pick}"]`));
      await flush();
      expect(q('[data-branch="C"] [data-no-day]')?.textContent, pick).toBe('No days yet · hub connected, last heard 2:27 PM');
      expect(q('[data-branch="C"] [data-card-date]'), pick).toBeNull();
      expect(q('[data-branch="N"] [data-no-day]')?.textContent, pick).toBe('No day open on this date');
    }
  });
});

describe('[Q07-84, v0.9.9 §23] Urdu: "2:31 PM تک" keeps a visible space after the time isolate', () => {
  it('the footer stamp and the as-of pill join the time and "تک" with a no-break space', async () => {
    setLanguage('ur');
    await show(fixtureApi().api);
    expect(q('.ov-stamp')?.textContent).toMatch(/2:31 PM\u2069?\u00a0تک/);
  });
});

describe('[Q07-94, v0.9.9 §23] Urdu All branches: the total in Urdu words; a count stays with its words', () => {
  it('"ملین", never "million"; "9 چیزیں دیکھنی ہیں" joined by a no-break space', async () => {
    setLanguage('ur');
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: BRANCHES })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    const line = q('[data-one-line]')!.textContent!;
    expect(line).toContain('ملین');
    expect(m.text()).not.toMatch(/million/);
    expect(line).toMatch(/\d\u00a0چیزیں/);
  });
});

describe('[Q07-95, v0.9.9 §23] data delayed: one "since" time on Home and the card; the body never says the hub is offline', () => {
  // the hub keeps pushing (not accepted): not_live_since (its last push) moves; the data time (as_of) does not
  const asOf = NOW - 3 * 60_000;
  it('Home: "data delayed since" the data time; the body says the hub is on and the figures are late', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ not_live: 'data_delayed', not_live_since: NOW - 60_000, as_of: asOf })) }).api);
    const banner = q('.ov-notlive')!;
    expect(banner.querySelector('b')?.textContent).toBe('Not live · data delayed since 2:28 PM');
    expect(banner.textContent).not.toMatch(/back online|offline/);
  });
  it('the card: "Not live · since" the same data time', async () => {
    const cards = [{ ...BRANCHES.cards[0]!, not_live: 'data_delayed' as const, not_live_since: NOW, as_of: asOf }];
    m.render(<AllBranches load={() => Promise.resolve({ ok: true, data: { ...BRANCHES, cards } })} branchName={(id) => id} onOpen={() => {}} />);
    await flush();
    expect(q('[data-branch="B1"] [data-not-live]')?.textContent).toBe('Not live · since 2:28 PM');
  });
});

describe('[Q07-96, v0.9.9 §23] a closed day with no sales: "No sales on this day", never "yet"', () => {
  it('Sales by hour on a closed date with no sales', async () => {
    window.location.hash = '#/?tab=sales';
    const by_hour = { ...SALES.by_hour!, hours: SALES.by_hour!.hours.map((h) => ({ ...h, sales_minor: 0 })) };
    const sessions = SALES.sessions.map((x) => ({ ...x, closed: true, closed_at: NOW - 60_000 }));
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, sessions, by_hour } } }) }).api);
    expect(q('[data-card="by-hour"] .ov-card__p')?.textContent).toBe('No sales on this day');
  });
});

describe('[Q07-97, v0.9.9 §23] the earlier-hub note: its label says it once', () => {
  it('"From an earlier hub · not closed", no repetition', async () => {
    await show(fixtureApi({ home: () => Promise.resolve(homeOf({ open: false, earlier_hub: ['BD-11'], not_closed_earlier_hub: ['BD-11'] })) }).api);
    expect(q('[data-earlier-hub] b')?.textContent).toBe('From an earlier hub · not closed');
  });
});

describe('[final kit Q07-99, Q07-101, Q07-102, Q07-103] copy', () => {
  const open = async (hash: string) => {
    window.location.hash = hash;
    await show(fixtureApi().api);
    await flush();
  };
  it('Q07-101: the Sales help line is §4.2\'s wording (en + ur)', async () => {
    await show(fixtureApi().api);
    expect(m.text()).toMatch(/Includes tax and service charge\. Before returns, sales had tax Rs [\d,]+ and service charge Rs [\d,]+\./);
  });
  it('Q07-101 in Urdu', async () => {
    setLanguage('ur');
    await show(fixtureApi().api);
    expect(m.text()).toContain('ٹیکس اور سروس چارج شامل ہیں۔ واپسی سے پہلے، فروخت میں ٹیکس');
  });
  it('Q07-99: the void help says what it counts: approved voids, plus items removed after the check bill was printed (en + ur)', async () => {
    await open('#/?tab=leakage&kind=void');
    const help = q('[data-detail="void"]')?.textContent ?? '';
    expect(help).toContain('Approved voids, plus items removed after the check bill was printed');
    expect(help).not.toContain('before the bill was paid');
  });
  it('Q07-99 in Urdu', async () => {
    setLanguage('ur');
    await open('#/?tab=leakage&kind=void');
    expect(q('[data-detail="void"]')?.textContent).toContain('چیک بل پرنٹ ہونے کے بعد ہٹائے گئے آئٹم');
  });
  it('Q07-102: in Urdu the margin column says "ریسیپی نہیں", never English', async () => {
    setLanguage('ur');
    const items = [{ ...SALES.items![0]!, cost_minor: 0, uncosted_units: 0, status: 'no_recipe' as const }, ...SALES.items!.slice(1)];
    await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, items } } }) }).api);
    m.click(q('[data-tab="sales"]'));
    await flush();
    const cell = q('[data-item="Chicken burger"] [data-margin]')?.textContent ?? '';
    expect(cell).toContain('ریسیپی نہیں');
    expect(cell).not.toContain('No recipe');
  });
  it('Q07-103: in Urdu a single open shift is "ابھی کھلی"', async () => {
    setLanguage('ur');
    await open('#/?tab=leakage');
    expect(q('[data-ref="shift:SH3"] .ov-tag')?.textContent).toBe('ابھی کھلی');
  });
});

describe('[final kit Q07-100] a weighed void evidence row', () => {
  const weighed = () => {
    const kinds = LEAKS.kinds!.map((k) => (k.kind === 'void' ? { ...k, evidence: [{ ...k.evidence[0]!, label: 'Fried Fish (per kg) · weighed', value_minor: 375_000 }] } : k));
    return fixtureApi({ leaks: () => Promise.resolve({ ok: true, data: { building: false, view: { ...LEAKS, kinds } } }) }).api;
  };
  it('shows "Fried Fish (per kg) · weighed · 3,750", no "× N"', async () => {
    window.location.hash = '#/?tab=leakage&kind=void';
    await show(weighed());
    const row = q('[data-detail="void"] .ov-evr__h')?.textContent ?? '';
    expect(row).toContain('Fried Fish (per kg) · weighed');
    expect(row).toContain('3,750');
    expect(row).not.toMatch(/× \d/);
  });
  it('in Urdu the tag is Urdu', async () => {
    setLanguage('ur');
    window.location.hash = '#/?tab=leakage&kind=void';
    await show(weighed());
    const row = q('[data-detail="void"] .ov-evr__h')?.textContent ?? '';
    expect(row).toContain('Fried Fish (per kg)');
    expect(row).toContain('وزن سے');
    expect(row).not.toContain('weighed');
  });
});

describe('[re-check F1] no screen describes void value the old way', () => {
  const OLD_EN = /voided before the bill was paid|food voided after the bill was printed/;
  const OLD_UR = /بل کی ادائیگی سے پہلے (وائیڈ|ووئڈ)/;
  it('no en / ur string carries the old void definition', () => {
    const enAll = en as Record<string, string>;
    const urAll = ur as Record<string, string | undefined>;
    expect(Object.keys(enAll).filter((k) => OLD_EN.test(enAll[k]!))).toEqual([]);
    expect(Object.keys(urAll).filter((k) => OLD_UR.test(urAll[k] ?? ''))).toEqual([]);
  });
  it('the Total leakage card uses the void card\'s definition (en + ur)', async () => {
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi().api);
    expect(m.text()).toContain('Void value is approved voids, plus items removed after the check bill was printed');
    expect(m.text()).toContain('more than the day report’s losses');
  });
  it('the Total leakage card in Urdu', async () => {
    setLanguage('ur');
    window.location.hash = '#/?tab=leakage';
    await show(fixtureApi().api);
    expect(m.text()).toContain('ووئڈ کی مالیت منظور شدہ ووئڈ، اور چیک بل پرنٹ ہونے کے بعد ہٹائے گئے آئٹم ہیں');
  });
});

// 07 v0.9.11 §25 (QA27 #68 #69 #80 #82 #58): the day list, a date's places and the whole-date lists.
describe('[07 v0.9.11] QA28 day picker and labels', () => {
  const s0 = HOME.sessions[0]!;
  // three sessions on today's date (11 Dec): DR-0342, DR-0343 closed, the third still open
  const DAYS3 = [
    { ...DAYS[0]!, business_day_id: 'BD-11c' },
    { ...DAYS[0]!, business_day_id: 'BD-11b', z_no: 343, closed: true },
    { ...DAYS[0]!, business_day_id: 'BD-11a', z_no: 342, closed: true },
    ...DAYS.slice(1),
  ];
  const sess = (id: string, z_no: number | null) => ({ ...s0, business_day_id: id, z_no, closed: z_no !== null });
  const homeFor = (id: string | null) =>
    Promise.resolve(
      id === null
        ? homeOf({ scope: 'date', sessions: [sess('BD-11a', 342), sess('BD-11b', 343), sess('BD-11c', null)] })
        : homeOf({ scope: 'session', open: id === 'BD-11c', sessions: [sess(id, id === 'BD-11a' ? 342 : id === 'BD-11b' ? 343 : null)] }),
    );
  const api3 = () => fixtureApi({ days: () => Promise.resolve({ ok: true, data: DAYS3 }), home: homeFor });

  it('[07 v0.9.11 OV-1] the day list re-reads with Home and when the picker opens: a day that closed is no longer "live"', async () => {
    let closed = false;
    const days = vi.fn(() => Promise.resolve({ ok: true as const, data: closed ? DAYS.map((d) => (d.business_day_id === 'BD-11' ? { ...d, closed: true, z_no: 342, sales_minor: 30_000_000 } : d)) : DAYS }));
    await show(fixtureApi({ days }).api);
    const first = days.mock.calls.length;
    expect(first).toBeGreaterThanOrEqual(1);
    m.click(q('[data-session]'));
    await flush();
    expect(q('[data-day="BD-11"] .ov-live')).not.toBeNull();
    m.click(m.button('Close'));
    closed = true;
    m.click(q('[data-session]'));
    await flush();
    expect(days.mock.calls.length).toBeGreaterThan(first);
    expect(q('[data-day="BD-11"] .ov-live')).toBeNull();
    expect(q('[data-day="BD-11"]')?.textContent).toContain('DR-0342');
    expect(q('[data-day="BD-11"]')?.textContent).toContain('Rs 300,000');
  });

  it('[07 v0.9.11 OV-2] each session of a date says its own place, oldest first; Home names the first', async () => {
    window.location.hash = '#/?day=BD-11c';
    await show(api3().api);
    m.click(q('[data-session]'));
    await flush();
    expect(q('[data-day="BD-11a"]')?.textContent).not.toContain('day on this date');
    expect(q('[data-day="BD-11b"]')?.textContent).toContain('2nd day on this date');
    expect(q('[data-day="BD-11c"]')?.textContent).toContain('3rd day on this date');
    expect(q('[data-day="BD-11c"]')?.textContent).toContain('open day');
    m.click(m.button('Close'));
    expect(q('[data-day2]')?.textContent).toContain('3rd day on this date');
    expect(q('[data-day2]')?.textContent).toContain('DR-0342');
    setLanguage('ur');
    expect(ur['owner_view.picker.nth']).toBe('اس تاریخ کا {n}واں دن');
  });

  it('[07 v0.9.11 OV-3] a whole-date list names every session, the open one as "open day"', async () => {
    await show(api3().api);
    expect(q('[data-whole-date]')?.textContent).toBe('Whole date: DR-0342 + DR-0343 + open day');
    expect(q('[data-session]')?.textContent).toBe('Today · 11 Dec · whole date (DR-0342 + DR-0343 + open day)');
    m.click(q('[data-tab="sales"]'));
    await flush();
    expect(q('[data-session]')?.textContent).toBe('Today · 11 Dec · whole date (DR-0342 + DR-0343 + open day)');
  });

  it('[07 v0.9.11 OV-4] a picked session on Today keeps its number (or "open day") in the header', async () => {
    window.location.hash = '#/?day=BD-11b';
    await show(api3().api);
    expect(q('[data-session]')?.textContent).toBe('Today · 11 Dec · DR-0343');
    await act(async () => {
      window.location.hash = '#/?day=BD-11c';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await Promise.resolve();
    });
    await flush();
    expect(q('[data-session]')?.textContent).toBe('Today · 11 Dec · open day');
  });

  it('[07 v0.9.11 OV-5] a picked session of a two-session date: Sales and Leakage say they show the whole date; a one-session date keeps the day', async () => {
    window.location.hash = '#/?tab=leakage&day=BD-5a';
    const { api, calls } = fixtureApi();
    await show(api);
    expect(calls).toContain('leaks:2026-12-05..2026-12-05');
    expect(q('[data-picked-whole]')?.textContent).toBe('You picked DR-0336. Sales and Leakage show the whole date: DR-0336 + DR-0337. Home shows DR-0336 alone.');
    m.click(q('[data-tab="home"]'));
    await flush();
    expect(q('[data-picked-whole]')).toBeNull();
    await act(async () => {
      window.location.hash = '#/?tab=leakage&day=BD-10';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      await Promise.resolve();
    });
    await flush();
    expect(calls).toContain('leaks:2026-12-10..2026-12-10');
    expect(q('[data-session]')?.textContent).toBe('Yesterday · 10 Dec');
    expect(q('[data-picked-whole]')).toBeNull();
  });
});

describe("[02q X-10a, 07 §8 Sales] orders from guests' phones", () => {
  it('one line on the order type card; nothing without them or from an older doc', async () => {
    const at = async (qr: object | null | undefined) => {
      window.location.hash = '#/?tab=sales';
      await show(fixtureApi({ sales: () => Promise.resolve({ ok: true, data: { building: false, view: { ...SALES, qr } as typeof SALES } }) }).api);
      return q('[data-card="order-type"] [data-qr]')?.textContent ?? null;
    };
    expect(await at({ rounds: 12, sales_minor: 1_420_000 })).toMatch(/12 orders, Rs.14,200, tax not counted/);
    expect(q('[data-suggestions]')).toBeNull();
    m.unmount();
    m = mount();
    const [from, item] = Object.keys(SALES.names.items) as [string, string];
    await at({ rounds: 1, sales_minor: 1, suggestions: [{ from_item_id: from, item_id: item, shown: 40, units: 12, sales_minor: 144_000 }] });
    expect(q('[data-suggestions] li')?.textContent).toMatch(new RegExp(`${SALES.names.items[from]} → ${SALES.names.items[item]}: shown 40 times, 12 sold, Rs.1,440`));
    for (const none of [null, undefined]) {
      m.unmount();
      m = mount();
      expect(await at(none)).toBeNull();
    }
  });
});
