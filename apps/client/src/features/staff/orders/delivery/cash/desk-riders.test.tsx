import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { DeskRiders } from './DeskRiders';
import type { RiderCash } from './model';

// 12 v1.5 §8 desk Riders (§11 task 11b; frames RiderReturn, DebtRepay): the rail's Riders section from Q2, a rider's
// sheet (his keys, came back, change money, should bring, old shorts), Repay (#9) and Write off (#10, manager).

const NOW = 1_797_000_000_000;
const MIN = 60_000;
const faisal: RiderCash = {
  staff_id: 'S_F',
  name: 'Faisal',
  out_since: NOW - 70 * MIN,
  out_now: 0,
  phone_has_trip: false,
  deliveries: [
    { order_id: 'O3', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: 'B3', token_label: 'D3', state: 'delivered', door_dues: [], area_name: 'Garden Block', paid: false, cash_due_minor: 132_000, delivered_at: NOW - 30 * MIN },
    { order_id: 'O5', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: 'B5', token_label: 'D5', state: 'delivered', door_dues: [], area_name: 'University Road', paid: true, cash_due_minor: 0, delivered_at: NOW - 20 * MIN },
  ],
  came_back: [{ order_id: 'O6', trip_id: 'T1', token_label: 'D6', area_name: 'University Road', reason: 'refused', bag: 'here', cash_due_minor: 165_000 }],
  floats: [{ trip_id: 'T1', float_minor: 200_000, dispatched_at: NOW - 70 * MIN }],
  should_bring_minor: 332_000,
  short_today_minor: 0,
  receivables: [{ receivable_id: 'R1', open_minor: 15_000, business_date: '2026-12-08' }],
};
const owais: RiderCash = { ...faisal, staff_id: 'S_O', name: 'Owais', out_now: 2, came_back: [], receivables: [], should_bring_minor: 552_000 };

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  vi.useRealTimers();
});

function harness(o: { riders?: RiderCash[]; allowed?: (p: string) => boolean; command?: (type: string, p: unknown) => unknown; me?: string; app?: boolean } = {}) {
  const live = createLiveBus();
  const queries: string[] = [];
  const commands: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const toasts: Array<{ text: string; tone?: string }> = [];
  const shell = {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    me: { staff_id: o.me ?? 'S_DESK', display_name: 'Sana' },
    live,
    api: {
      query: async (path: string) => {
        queries.push(path);
        return { ok: true, data: { riders: o.riders ?? [faisal, owais] } };
      },
      command: async (type: string, payload: Record<string, unknown>) => {
        commands.push({ type, payload });
        return o.command?.(type, payload) ?? { ok: true, data: { receivable_id: 'R1', open_minor: 0 } };
      },
    },
    permissions: { allowed: o.allowed ?? (() => true) },
    config: { subscribe: () => () => {}, snapshot: () => ({ delivery: { rider_app_enabled: o.app === true }, billing: { payment_modes: [{ mode_id: 'cash', name: 'Cash', payment_class: 'cash', kind: 'cash', is_active: true, sort_order: 1 }, { mode_id: 'jazz', name: 'JazzCash', payment_class: 'digital', kind: 'wallet', is_active: true, sort_order: 2 }] } }) },
    clock: { nowMs: () => NOW, utcOffsetMs: 5 * 60 * MIN },
    toasts: { show: (x: (typeof toasts)[number]) => toasts.push(x), current: () => null, clear() {}, subscribe: () => () => {} },
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, live, queries, commands, toasts };
}

async function render(h: ReturnType<typeof harness>) {
  m = mount();
  m.render(
    <ShellContext.Provider value={h.shell}>
      <DeskRiders />
    </ShellContext.Provider>,
  );
  await flush();
  return m;
}
const q = (sel: string) => document.querySelector<HTMLElement>(sel);

describe('[12 v1.5 §8 desk Riders] the rail section', () => {
  it('reads Q2; one row per rider: orders, is back / out since, should bring, owes', async () => {
    const h = harness();
    await render(h);
    expect(h.queries).toEqual(['/queries/rider-cash']);
    const f = q('[data-rider-row="S_F"]')!;
    expect(f.textContent).toContain('Faisal');
    expect(f.textContent).toContain('3 orders');
    expect(f.textContent).toContain('is back');
    expect(f.textContent).toContain('3,320');
    expect(f.textContent).toContain('owes');
    expect(q('[data-rider-row="S_O"]')!.textContent).toContain('Out since');
  });

  it('no rider: nothing (no empty section)', async () => {
    await render(harness({ riders: [] }));
    expect(m!.container.textContent).toBe('');
  });

  it('reads Q2 again on delivery_board_changed and a reconnect', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = harness();
    await render(h);
    act(() => h.live.frame({ type: 'delivery_board_changed', bill_keys: ['delivery:O3'] }));
    await act(async () => void vi.advanceTimersByTime(300));
    await flush();
    expect(h.queries.length).toBe(2);
  });
});

describe('[12 v1.5 §8, 12 v1.4 #9 / #10] the rider sheet', () => {
  it('his keys (Paid or the cash), came back, change money, should bring and the old short', async () => {
    const h = harness();
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    const sheet = q('[data-rider-sheet="S_F"]')!;
    expect(sheet.textContent).toContain('D3');
    expect(sheet.textContent).toContain('1,320');
    expect(sheet.querySelector('[data-rd="O5"]')!.textContent).toContain('Paid');
    expect(sheet.querySelector('[data-rd-back="O6"]')!.textContent).toContain('Came back');
    expect(sheet.textContent).toContain('Change money given at');
    expect(sheet.textContent).toContain('Should bring');
    expect(sheet.querySelector('[data-receivable="R1"]')!.textContent).toContain('8 Dec');
  });

  // ⚠️ 12 v1.6 (owner D-17 → R3-09 (2)): today's short says what became of it, so it does not read as a second debt
  it('[D-17] "Short today Rs 120 · owed" / "· written off" / "· loss"; without the outcome just "Short today Rs 120"', async () => {
    const cases: Array<[RiderCash['short_today_outcome'], string]> = [['owed', 'Short today Rs 120 · owed'], ['written_off', 'Short today Rs 120 · written off'], ['loss', 'Short today Rs 120 · loss'], [undefined, 'Short today Rs 120']];
    for (const [outcome, text] of cases) {
      const h = harness({ riders: [{ ...faisal, short_today_minor: 12_000, ...(outcome === undefined ? {} : { short_today_outcome: outcome }) }] });
      await render(h);
      m!.click(q('[data-rider-row="S_F"]'));
      const line = q('[data-rider-sheet="S_F"] [data-short-today]')!;
      expect([...line.children].map((c) => c.textContent!.trim()).join(' ')).toBe(text); // label, amount, outcome
      m!.unmount();
      m = null;
    }
  });

  it('Repay: amount ≤ what is open, cash only, #9 with a new repayment id; then reads Q2 again', async () => {
    const h = harness();
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    m!.click(q('[data-receivable="R1"] [data-repay]'));
    const input = q('[data-repay-amount]') as HTMLInputElement;
    expect(input.value).toBe('150');
    expect([...document.querySelectorAll('[data-repay-mode]')].map((e) => (e as HTMLElement).dataset['repayMode'])).toEqual(['cash']);
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, '200');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(q('[data-repay-go]')!.getAttribute('aria-disabled')).toBe('true');
    expect(document.body.textContent).toContain('more than he owes');
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, '100');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    m!.click(q('[data-repay-go]'));
    await flush();
    expect(h.commands).toEqual([{ type: 'RepayRiderShort', payload: { repayment_id: expect.stringMatching(/^[0-9A-Z]{26}$/), receivable_id: 'R1', amount_minor: 10_000, mode_id: 'cash' } }]);
    expect(h.toasts.at(-1)).toMatchObject({ tone: 'ok' });
    expect(h.queries.length).toBe(2);
  });

  it('[12r R-67] no answer to a repay: it may be booked, so nothing can change and the next tap sends the same one', async () => {
    let answers = 0;
    const h = harness({ command: () => ((answers += 1) === 1 ? { ok: false, error: { kind: 'network' } } : undefined) });
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    m!.click(q('[data-receivable="R1"] [data-repay]'));
    m!.click(q('[data-repay-go]'));
    await flush();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('No answer from the hub — try again');
    expect((q('[data-repay-amount]') as HTMLInputElement).disabled).toBe(true);
    m!.click(q('[data-repay-go]'));
    await flush();
    expect(h.commands).toHaveLength(2);
    expect(h.commands[1]).toEqual(h.commands[0]);
  });

  it.each([true, false])('[12r R-65, R-66; v0.12 SW-3] a tap selects the amount and a refusal names the drawer only with the rider app on (%s)', async (app) => {
    const h = harness({ app, command: () => ({ ok: false, error: { kind: 'api', status: 409, code: 'SHIFT_NOT_OPEN', details: { reason: 'drawer_of_other', staff_name: 'Ali' } } }) });
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    m!.click(q('[data-receivable="R1"] [data-repay]'));
    const amount = q('[data-repay-amount]') as HTMLInputElement;
    const select = vi.spyOn(amount, 'select');
    m!.click(amount);
    expect(select.mock.calls.length > 0).toBe(app);
    m!.click(q('[data-repay-go]'));
    await flush();
    expect(document.querySelector('[role="alert"]')!.textContent!.includes('Ali')).toBe(app);
  });

  it('Write off: only with close-shift-for-others; a reason, Other needs a note; #10', async () => {
    const h = harness();
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    m!.click(q('[data-receivable="R1"] [data-write-off]'));
    expect(q('[data-wo-go]')!.getAttribute('aria-disabled')).toBe('true');
    m!.click(q('[data-wo-reason="other"]'));
    expect(q('[data-wo-go]')!.getAttribute('aria-disabled')).toBe('true');
    const note = q('[data-wo-note]') as HTMLInputElement;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(note, 'paid by his brother');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    m!.click(q('[data-wo-go]'));
    await flush();
    expect(h.commands).toEqual([{ type: 'WriteOffRiderShort', payload: { write_off_id: expect.stringMatching(/^[0-9A-Z]{26}$/), receivable_id: 'R1', amount_minor: 15_000, reason_code: 'other', note: 'paid by his brother' } }]);
  });

  // ⚠️ 12 v1.6 (QA R3-09 (4)): a refused amount keeps its number on the button ("Write off Rs 9,999"), never "Write off Rs 0"
  it('[R3-09 (4)] the Write off button names the typed amount even when it is more than he owes (greyed)', async () => {
    const h = harness();
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    m!.click(q('[data-receivable="R1"] [data-write-off]'));
    const amount = q('[data-wo-amount]') as HTMLInputElement;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(amount, '9999');
      amount.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(q('[data-wo-go]')!.textContent).toContain('9,999');
    expect(q('[data-wo-go]')!.textContent).not.toContain('Rs 0');
    expect(q('[data-wo-go]')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('no Write off without close-shift-for-others, nor on one\'s own short; no Repay without settle-rider-cash', async () => {
    const h = harness({ allowed: (p) => p === 'settle-rider-cash' });
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    expect(q('[data-receivable="R1"] [data-write-off]')).toBeNull();
    expect(q('[data-receivable="R1"] [data-repay]')).not.toBeNull();
    m!.unmount();
    const own = harness({ me: 'S_F' });
    await render(own);
    m!.click(q('[data-rider-row="S_F"]'));
    expect(q('[data-receivable="R1"] [data-write-off]')).toBeNull();
    expect(q('[data-receivable="R1"] [data-repay]')).toBeNull();
  });

  it('a hub refusal shows its text and keeps the sheet', async () => {
    const h = harness({ command: () => ({ ok: false, error: { kind: 'api', status: 409, code: 'RIDER_RECEIVABLE_EXCEEDED', details: {} } }) });
    await render(h);
    m!.click(q('[data-rider-row="S_F"]'));
    m!.click(q('[data-receivable="R1"] [data-repay]'));
    m!.click(q('[data-repay-go]'));
    await flush();
    expect(document.body.textContent).toContain('more than the rider owes');
    expect(q('[data-repay-amount]')).not.toBeNull();
  });
});

// ⚠️ 12 v1.6 (QA, owner D-28, R3-15): a key carried from an earlier business day says "Carried" in the rider sheet
describe('[12 v1.6 D-28 R3-15] a carried key in the rider sheet', () => {
  it('"D3 2026-12-21" and the came-back "D6 2026-12-21" read "… · Carried · 21 Dec"; today\'s "D5" as it is', async () => {
    const carried: RiderCash = {
      ...faisal,
      deliveries: faisal.deliveries.map((x) => (x.order_id === 'O3' ? { ...x, token_label: 'D3 2026-12-21' } : x)),
      came_back: [{ ...faisal.came_back[0]!, token_label: 'D6 2026-12-21' }],
    };
    await render(harness({ riders: [carried] }));
    m!.click(q('[data-rider-row="S_F"]'));
    const sheet = q('[data-rider-sheet="S_F"]')!;
    expect(sheet.querySelector('[data-rd="O3"] .dk-id')!.textContent).toBe('D3 · Carried · 21 Dec');
    expect(sheet.querySelector('[data-rd="O5"] .dk-id')!.textContent).toBe('D5');
    expect(sheet.querySelector('[data-rd-back="O6"] .dk-id')!.textContent).toBe('D6 · Carried · 21 Dec');
  });
});
