// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa3.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportDocInput } from '@pos/domain';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { ShellContext } from '../../staff/shell/hooks';
import { createManagerFixture, type ManagerFixture } from '../testing/manager-fake';
import { ClosedDays } from './ClosedDays';
import { MoneyTrail } from './MoneyTrail';
import { setLanguage } from '../../../i18n';

// ⚠️ 05 v1.0.80 QA19-2 BLOCKER: the manager's phone — Close the day and Closed days › DR — scroll to their end.
// (1) The page is the scrolling region (the shell is a fixed 100dvh box with overflow hidden): staff-05-desk-qa19.css.
// (2) Closed days › DR: the open report stays mounted while the shell re-renders — it was read again and drawn empty
//     on every new shell value (alerts, clock, online), so its list collapsed and the scroll jumped back to the top
//     every few seconds; Shifts and Wallets to verify were never reached. The e2e proof: e2e/05-desk-qa19.spec.ts.

const KIT = join(__dirname, '../../../../../../packages/ui-kit/components');
const css = readFileSync(join(KIT, 'staff-05-desk-qa19.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const STYLES = readFileSync(join(__dirname, '../styles.ts'), 'utf8');

const report = (z_no: number): ReportDocInput => ({
  kind: 'z',
  z_no,
  business_date: '2026-12-10',
  issued_at: Date.UTC(2026, 11, 10, 12, 0),
  currency_code: 'PKR',
  sales: { invoice_count: 1, gross_minor: 0, discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] }, service_charge_minor: 0, net_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0 },
  credits: { count: 0, value_minor: 0, by_reason: [] },
  net_after_credits_minor: 2_817_800,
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

let m: Mounted;
let data: ManagerFixture;
beforeEach(() => {
  m = mount();
  data = createManagerFixture();
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

describe('[05 v1.0.80 QA19-2] the phone\'s Manager tools pages scroll to their end', () => {
  it('the page under the top bar is the scrolling region (the shell itself never scrolls)', () => {
    const rule = /\.dk-root\.dk-mgr > \.dk-page \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('overflow-y: auto');
    expect(rule).toContain('overscroll-behavior: contain');
    expect(STYLES).toMatch(/^import '\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/packages\/ui-kit\/components\/staff-05-desk-qa19\.css';$/m);
  });

  it('Closed days › DR: a new shell value (alerts, clock, online) keeps the open report — never read again, never drawn empty', async () => {
    data.closedDays = async () => ({ ok: true, data: { rows: [{ business_date: '2026-12-10', z_no: 1, net_minor: 2_817_800, cash_minor: 0, card_minor: 0, diff_minor: 0, closed_by: 'Imran', print: 'printed' as const, latest: true }], next_cursor: null } }) as never;
    const asked: string[] = [];
    const api = {
      page: async (path: string) => {
        asked.push(path);
        return { ok: true, data: { data: { reports: [{ business_date: '2026-12-10', z_no: 1, staff_names: {}, print: null, report: report(1) }] }, next_cursor: null } };
      },
    };
    const config = { config: () => null, snapshot: () => ({ currency_code: 'PKR' }), subscribe: () => () => {} };
    const page = (shell: object) => (
      <ShellContext.Provider value={shell as never}>
        <ClosedDays data={data} online now={() => 0} utcOffsetMs={5 * 3_600_000} onNavigate={vi.fn()} toast={vi.fn()} />
      </ShellContext.Provider>
    );
    m.render(page({ config, api }));
    await flush(8);
    const shown = m.container.querySelector('[data-day-report-no="1"]');
    expect(shown).not.toBeNull();
    expect(asked).toHaveLength(1);
    // the shell re-renders: a new context value with the same transport
    for (let i = 0; i < 3; i++) {
      m.render(page({ config, api, online: i % 2 === 0 }));
      expect(m.container.querySelector('[data-day-report-no="1"]'), 'QA19-2: the report is never drawn empty (its list would collapse to the top)').toBe(shown);
      await flush(8);
    }
    expect(asked, 'QA19-2: read once').toHaveLength(1);
  });
});

// ⚠️ 05 v1.0.80 QA19-18 (MINOR): "Every money change today" left out Ali's Rs 350 out and Rs 1,000 in
describe('[05 v1.0.80 QA19-16] the counter\'s screen tabs stand in one place on every desk screen', () => {
  it('the slot before the tabs (context or brand) has one width on a counter at a wide window, Urdu its own', () => {
    const wide = /@media \(min-width: 1200px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(wide).toMatch(/\.pu\.staff \.top:has\(> \.tabs-top a\[href="#\/bills"\]\) > :is\(\.tk-ctx, \.brand\) \{ flex: 0 1 372px; min-width: 0;/);
    expect(wide).toMatch(/\.pu\.staff\[dir="rtl"\] \.top:has\(> \.tabs-top a\[href="#\/bills"\]\) > :is\(\.tk-ctx, \.brand\) \{ flex-basis: 458px; \}/);
  });
});

describe('[05 v1.0.80 QA19-18] the Money trail lists petty cash out and in', () => {
  const row = (id: string, kind: 'petty_out' | 'petty_in' | 'drop', amount_minor: number) => ({ id, kind, at: Date.UTC(2026, 11, 10, 12, 0), bill_id: null, bill: null, amount_minor, reason: '', asked: { name: 'Ali', device: 'Counter 2' }, approved: null });
  for (const [lang, out, inn, safe] of [
    ['en', 'Petty cash out', 'Petty cash in', 'Cash to safe'],
    ['ur', 'پیٹی کیش باہر', 'پیٹی کیش اندر', null],
  ] as const) {
    it(`each a row with its amount; By person names them (never the code) (${lang})`, async () => {
      setLanguage(lang);
      data.moneyTrail = async () => ({ ok: true as const, data: [row('PO', 'petty_out', 35_000), row('PI', 'petty_in', 100_000), row('D1', 'drop', 500_000)] });
      data.moneyFlags = async () => ({ ok: true as const, data: [] });
      m.render(<MoneyTrail data={data} online now={() => 0} utcOffsetMs={5 * 3_600_000} onNavigate={vi.fn()} toast={vi.fn()} />);
      await flush(8);
      const rows = [...m.container.querySelectorAll('.dk-main tbody tr')].map((r) => r.textContent ?? '');
      expect(rows).toHaveLength(3);
      expect(rows[0]).toContain(out);
      expect(rows[0]).toMatch(/350/);
      expect(rows[1]).toContain(inn);
      expect(rows[1]).toMatch(/1,000/);
      const side = [...m.container.querySelectorAll('.dk-side .dk-kv')].map((k) => k.textContent ?? '');
      expect(side.some((k) => k.startsWith(out) && /350/.test(k))).toBe(true);
      expect(side.some((k) => k.startsWith(inn) && /1,000/.test(k))).toBe(true);
      expect(side.join(' ')).not.toMatch(/petty_(out|in)/);
      if (safe !== null) expect(side.some((k) => k.startsWith(safe))).toBe(true);
    });
  }
});
