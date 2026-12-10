import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { DeskScreen, RECEIPT_CONFIRM_MS } from './DeskScreen';
import type { FixtureScenario } from './testing/desk-fake';
import { createFlowsFixture, type FlowsFixtureDesk } from './testing/flows-fake';
import { PaidRow } from './flows/Paid';
import { DOC_CHECK_MS } from '../print/follow';
import type { DeskTodayRow } from './data/types';

// ⚠️ 05 v1.0.81 QA21-5 (docs/reviews/00-qa21.md, lead ruling): printers unreachable — the done screen said "printing",
// jumped to the next bill after ~3 s and only said "Not printed" a minute later; a wallet payment closed in seconds;
// the Paid rows carried no mark. Now: no printer's word within RECEIPT_CONFIRM_MS → "Not printed" and the screen
// stays; a Paid row keeps "Not printed" until a copy prints. Each test failed before the fix.

const NOW = Date.UTC(2026, 11, 10, 9, 4);
const PKT = 5 * 3_600_000;

let m: Mounted;
let clock = NOW;
beforeEach(() => {
  m = mount();
  clock = NOW;
});
afterEach(() => {
  m.unmount();
  setLanguage('en');
  vi.useRealTimers();
});

async function desk(scenario: FixtureScenario, tweak: (d: FlowsFixtureDesk) => void = () => undefined): Promise<FlowsFixtureDesk> {
  const data = createFlowsFixture({ scenario, now: clock, flows: 'none' });
  tweak(data);
  m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={PKT} drawerName="Counter 1" />);
  await flush(8);
  return data;
}
const $ = (sel: string) => m.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];
const txt = (sel: string) => $(sel)?.textContent ?? '';
const press = async (key: string) => {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));
  await flush(6);
};
const open = async (id: string) => {
  m.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(6);
  clock += 700;
};
const tick = async (ms: number) => {
  for (let i = 0; i < ms / 500; i += 1) {
    clock += 500;
    await act(async () => void vi.advanceTimersByTime(500));
  }
  await flush(4);
};
const fake = () => vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout', 'clearInterval', 'clearTimeout'] });

describe('[05 v1.0.81 QA21-5] a receipt no printer confirms: "Not printed" on the done screen, and it stays', () => {
  it('cash exact, printer silent: "Receipt printing" at first, "Not printed" by RECEIPT_CONFIRM_MS, never on to the next bill', async () => {
    fake();
    await desk('print_silent');
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]!);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    expect(txt('.dk-facts')).toContain('Receipt printing');
    await tick(RECEIPT_CONFIRM_MS + 500);
    expect($('.dk-done')).not.toBeNull();
    expect(txt('.dk-facts')).toContain('Not printed');
    await tick(10_000);
    expect($('.dk-done')).not.toBeNull(); // stays: no jump to the next bill
    expect(txt('.dk-facts')).toContain('Not printed');
  });

  it('a wallet payment (Easypaisa): the same — Not printed, the screen stays', async () => {
    fake();
    await desk('print_silent');
    await open('T7');
    await press('-');
    for (const k of 'TID7041') await press(k);
    await press('Enter');
    await flush(10);
    expect(txt('.dk-done__hero')).toContain('Easypaisa');
    await tick(RECEIPT_CONFIRM_MS + 10_000);
    expect($('.dk-done')).not.toBeNull();
    expect(txt('.dk-facts')).toContain('Not printed');
  });

  it('a printer that answers: Printed, then on to the next bill at 3 s (unchanged)', async () => {
    fake();
    await desk('normal');
    await open('T7');
    await press('/');
    m.click($$('.tk-notes button')[0]!);
    await flush(4);
    m.click($('.dk-paid'));
    await flush(12);
    await tick(4_000);
    expect($('.dk-done')).toBeNull();
  });
});

const row = (not_printed: boolean): DeskTodayRow =>
  ({
    bill_id: 'b1',
    seating_id: null,
    order_id: 'o1',
    state: 'paid',
    identifier: 'T7',
    order_type: 'dine_in',
    table_name: 'T7',
    token: null,
    plate: null,
    customer_first_name: null,
    phone_last4: null,
    opened_at: NOW,
    closed_at: NOW,
    total_minor: 60_000,
    paid_minor: 60_000,
    methods: [{ mode_id: 'cash', name: 'Cash', amount_minor: 60_000 }],
    invoices: [{ invoice_id: 'I1', invoice_ref: 'QAS000021', fiscal_number: null, split_no: 1, ...(not_printed ? { receipt_not_printed: true as const } : {}) }],
    taken_by_name: 'Sana',
    reopen_count: 0,
    reprint_count: 0,
    returned_minor: 0,
  }) as DeskTodayRow;

describe('[05 v1.0.81 QA21-5] the Paid row keeps "Not printed" until a copy prints', () => {
  it('a row whose receipt never printed carries the mark; a printed one does not', () => {
    m.render(<PaidRow r={row(true)} sel={false} reopened={false} clock={() => '2:04 PM'} onPick={() => undefined} />);
    expect($('[data-not-printed="QAS000021"]')?.textContent).toBe('Not printed');
    m.render(<PaidRow r={row(false)} sel={false} reopened={false} clock={() => '2:04 PM'} onPick={() => undefined} />);
    expect($('[data-not-printed]')).toBeNull();
  });

  it('Paid · my shift is read again while a row says Not printed: a late print clears the mark', async () => {
    fake();
    let printed = false;
    await desk('normal', (d) => {
      d.billsToday = async () => ({ ok: true, data: { data: [row(!printed)], next_cursor: null } });
    });
    m.click($$('.dk-seg button')[1]!);
    await flush(8);
    expect($('[data-not-printed="QAS000021"]')).not.toBeNull();
    printed = true;
    await tick(DOC_CHECK_MS + 500);
    expect($('[data-not-printed]')).toBeNull();
  });
});
