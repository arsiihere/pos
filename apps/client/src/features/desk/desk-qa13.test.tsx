import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { DeskScreen } from './DeskScreen';
import { createFixtureDesk } from './testing/desk-fake';
import { createFlowsFixture } from './testing/flows-fake';

// ⚠️ 05 v1.0.71 (QA round 13, docs/reviews/00-qa13.md "Lead rulings (binding)", desk lane): the desk's QA13 rules.

const NOW = Date.UTC(2026, 11, 8, 7, 0);
let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
let clock = NOW;
async function desk() {
  clock = NOW;
  const data = createFixtureDesk({ scenario: 'normal', now: NOW });
  m = mount();
  m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
  await flush(8);
  return data;
}
const ids = () => $$('.dk-row .dk-id').map((x) => x.textContent ?? '');
async function openRow(id: string) {
  m!.click($$('.dk-row').find((r) => r.querySelector('.dk-id')?.textContent === id));
  await flush(8);
  clock += 2_000; // past the 600 ms key lock (D-6)
}
async function typeSearch(text: string) {
  const input = $('input[data-q]') as HTMLInputElement;
  act(() => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(4);
  return input;
}
/** the open bill's row on the rail (the selected one) */
const openId = () => $('.dk-row.is-sel .dk-id')?.textContent ?? $('.dk-row[aria-current] .dk-id')?.textContent ?? '';

describe('[05 v1.0.71 QA13-10 MAJOR] Enter opens the exact match even while another bill is open', () => {
  it('a bill open, an exact table search + Enter → that bill opens (the open one\'s hold ends as with any switch)', async () => {
    await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    await openRow(first);
    expect(openId()).toBe(first);
    const input = await typeSearch(second);
    m!.key(input, 'Enter');
    await flush(10);
    expect(openId()).toBe(second);
  });

  it('the open never ends in silence: a bill read that fails says "Could not open T… · check the connection"', async () => {
    const data = await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    await openRow(first);
    const real = data.bill.bind(data);
    data.bill = async (ref) => (JSON.stringify(ref).length > 0 ? { ok: false, error: { kind: 'network' } } : real(ref)) as Awaited<ReturnType<typeof real>>;
    const input = await typeSearch(second);
    m!.key(input, 'Enter');
    await flush(10);
    expect(document.body.textContent).toContain(`Could not open ${second} · check the connection and press Enter again`);
  });

  it('…also with Cash picked on the open bill', async () => {
    await desk();
    const [first, second] = ids().filter((x) => /^T\d+$/.test(x)) as [string, string];
    await openRow(first);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })));
    await flush(6);
    const input = await typeSearch(second);
    m!.key(input, 'Enter');
    await flush(10);
    expect(openId()).toBe(second);
  });
});

describe('[05 v1.0.71 QA13-7 / QA13-12 MAJOR] one check-bill print state: the desk\'s Check bill always prints or says why; its line follows a late print', () => {
  it('a tap says "Check bill sent to Counter printer"; a refusal says why (never nothing)', async () => {
    const data = await desk();
    const [first] = ids().filter((x) => /^T\d+$/.test(x)) as [string];
    await openRow(first);
    m!.click($('[data-check-bill]'));
    await flush(8);
    expect(document.body.textContent).toContain('Check bill sent to Counter printer');
    data.printCheckBill = async () => ({ ok: false, error: { kind: 'api', status: 409, code: 'BILL_NOT_OPEN', details: { state: 'closed' } } }) as never;
    m!.click($('[data-check-bill]'));
    await flush(8);
    expect(document.body.textContent).not.toContain('Check bill sent to Counter printer');
    expect(document.body.textContent).toContain('This bill is already closed');
  });

  it('printed from another device with the printer off: "Not printed · Counter printer"; the printer comes back → "Check bill printed" with no frame', async () => {
    const data = await desk();
    const [first] = ids().filter((x) => /^T\d+$/.test(x)) as [string];
    let acked = false;
    const real = data.bill.bind(data);
    data.bill = (async (ref: Parameters<typeof real>[0]) => {
      const r = await real(ref);
      if (!r.ok) return r;
      const job = { job_id: 'J-TAB', doc_kind: 'check', state: acked ? 'printed' : 'failed', printer_name: 'Counter printer', last_error: null };
      return { ok: true, data: { ...r.data, prints: [job, ...r.data.prints], check_printed_at: acked ? NOW + 60_000 : null, check_old: false } };
    }) as typeof data.bill;
    await openRow(first);
    expect($('[data-check-print]')?.textContent).toBe('Not printed · Counter printer');
    acked = true;
    await new Promise((r) => setTimeout(r, 2_300));
    await flush(8);
    expect($('[data-check-print]')?.getAttribute('data-check-print')).toBe('printed');
  });
});

describe('[05 v1.0.71 QA13-19a NIT] a closed bill never reads "open N min" in the search results', () => {
  it('a paid bill found by its table reads "Paid · Cash · <time>", never "open 11 min" / "at the counter"', async () => {
    const data = createFlowsFixture({ scenario: 'normal', now: NOW });
    const paidAt = NOW - 11 * 60_000;
    data.billsToday = (async () => ({
      ok: true,
      data: {
        data: [{ bill_id: 'B_P9', seating_id: null, order_id: null, state: 'paid', identifier: 'T9', order_type: 'dine_in', table_name: '9', token: null, plate: null, customer_first_name: null, phone_last4: null, opened_at: paidAt - 30 * 60_000, closed_at: paidAt, total_minor: 100_000, paid_minor: 100_000, net_minor: 100_000, methods: [{ mode_id: 'cash', name: 'Cash', amount_minor: 100_000 }], invoices: [{ invoice_id: 'I9', invoice_ref: 'QAS000009', fiscal_number: null, split_no: 1, paid_at: paidAt }], taken_by_name: 'Sana', reopen_count: 0, reprint_count: 0, returned_minor: 0 }],
        next_cursor: null,
      },
    })) as never;
    clock = NOW;
    m = mount();
    m.render(<DeskScreen data={data} flows={data} online dayOpen now={() => clock} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(8);
    await typeSearch('T9');
    await flush(8);
    const row = $$('.dk-row').find((r) => (r.textContent ?? '').includes('T9') && (r.textContent ?? '').includes('Paid'));
    expect(row).toBeTruthy();
    expect(row!.textContent).not.toMatch(/open\s*11|11\s*min|counter/i);
  });
});

describe('[05 v1.0.71 QA13-18 MINOR] searching a credit-note number finds its give-back; the To pay badge counts give-backs', () => {
  const gb = { return_id: 'RET1', bill_id: 'B_T1', identifier: 'T1', order_type: 'dine_in', invoice_id: 'I1', invoice_ref: 'QAS000003', credit_invoice_id: 'C1', credit_invoice_ref: 'QAC000001', refund_minor: 201_000, returned_at: NOW - 60_000, requester_name: 'Sana', approver_name: 'Imran' };
  async function withGiveBack() {
    const data = createFixtureDesk({ scenario: 'normal', now: NOW });
    const real = data.openBills.bind(data);
    data.openBills = async () => {
      const r = await real();
      return r.ok ? { ok: true, data: { ...r.data, give_backs: [gb] } } : r;
    };
    clock = NOW;
    m = mount();
    m.render(<DeskScreen data={data} online dayOpen now={() => clock} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
    await flush(8);
    return data;
  }
  it('"QAC000001" → "1 found", never "Nothing matches"; the give-back row is listed', async () => {
    await withGiveBack();
    await typeSearch('QAC000001');
    await flush(6);
    expect($('[data-give-back="RET1"]')).toBeTruthy();
    expect(document.body.textContent).toContain('1 found');
    expect(document.body.textContent).not.toContain('Nothing matches');
  });
  it('the To pay badge counts the waiting give-back (bills + 1)', async () => {
    const before = await (async () => {
      const data = createFixtureDesk({ scenario: 'normal', now: NOW });
      m = mount();
      m.render(<DeskScreen data={data} online dayOpen now={() => NOW} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" />);
      await flush(8);
      const n = Number($('.dk-seg button .tk-chip')!.textContent);
      m.unmount();
      return n;
    })();
    await withGiveBack();
    expect(Number($('.dk-seg button .tk-chip')!.textContent)).toBe(before + 1);
  });
});
