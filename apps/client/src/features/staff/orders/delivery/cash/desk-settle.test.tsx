import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { requestClosed } from '../../../../alerts/request-closes';
import { DeskRiders } from './DeskRiders';
import { DeskScreen } from '../../../../desk/DeskScreen';
import { createFixtureDesk } from '../../../../desk/testing/desk-fake';
import type { RiderCash } from './model';

// 12 v1.6 §3.8 S-1 – S-12, §6.1 #8 SettleRider, §8 desk Riders (§11 task 11b; frames RiderReturn, RiderReturnFix,
// SettleExact, SettleShort (every short to a manager, owner 12-Q37), SettleWaiting, SettleApproved, SettleDone): a rider's
// sheet offers Settle; the settle sheet counts by notes (NoteCount) or a typed amount, says exact / short / extra, takes a
// door payment per key, asks a manager for a short and waits (the rider keeps the cash), then settles with the approval.

const NOW = 1_797_000_000_000;
const MIN = 60_000;
const faisal: RiderCash = {
  staff_id: 'S_F',
  name: 'Faisal',
  out_since: NOW - 70 * MIN,
  out_now: 0,
  phone_has_trip: false,
  deliveries: [
    { order_id: 'O3', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: null, token_label: 'D3', state: 'delivered', door_dues: [{ mode_ids: ['jazz'], due_minor: 132_000 }], area_name: 'Garden Block', paid: false, cash_due_minor: 132_000, delivered_at: NOW - 30 * MIN },
    { order_id: 'O5', trip_id: 'T1', rider_said: null, extra_minor: 0, door_payments: [], bill_id: 'B5', token_label: 'D5', state: 'delivered', door_dues: [], area_name: 'University Road', paid: true, cash_due_minor: 0, delivered_at: NOW - 20 * MIN },
  ],
  came_back: [],
  floats: [{ trip_id: 'T1', float_minor: 200_000, dispatched_at: NOW - 70 * MIN }],
  should_bring_minor: 332_000,
  short_today_minor: 0,
  receivables: [],
};

/** one 01d my-requests row (MyRequestRow) */
const row = (alert_id: string, state: string, waiting_for: string[] = []) => ({ alert_id, kind: 'rider_short', state, close_reason: null, decision: null, answerer_name: null, raised_at: 1, waiting_ms: 0, ask_in_person: false, lock: { table_code: null, point_code: null, requester_name: null, device_name: null, kind_label_key: 'alert.rider_short.lock' }, waiting_for });

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

function harness(o: { command?: (type: string, p: Record<string, unknown>) => unknown; myRequests?: () => unknown[]; allowed?: (p: string) => boolean; finalChoice?: unknown; riders?: RiderCash[]; bill?: (order_id: string) => unknown; asks?: (p: string) => boolean } = {}) {
  const live = createLiveBus();
  const commands: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const shell = {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    me: { staff_id: 'S_DESK', display_name: 'Sana' },
    live,
    online: true,
    api: {
      query: async (path: string) => {
        if (path === '/queries/my-requests') return { ok: true, data: { requests: o.myRequests?.() ?? [] } };
        // ⚠️ 05 v1.0.103 FB-12: the Final buttons' read (absent = an older hub: no choice, no fiscalize)
        if (path === '/queries/fiscal-status') return o.finalChoice === undefined ? { ok: false, error: { kind: 'api', status: 404, code: 'NOT_FOUND', details: {} } } : { ok: true, data: { final_choice: o.finalChoice } };
        // ⚠️ 05 v1.0.114 BD-5: the bill of a delivery that needs the buyer's details
        if (path.startsWith('/queries/bill?') && o.bill !== undefined) return { ok: true, data: o.bill(new URLSearchParams(path.split('?')[1]).get('order_id') ?? '') };
        return { ok: true, data: { riders: o.riders ?? [faisal] } };
      },
      command: async (type: string, payload: Record<string, unknown>) => {
        commands.push({ type, payload });
        return o.command?.(type, payload) ?? { ok: true, data: { settlement_id: payload['settlement_id'], short_minor: 0, extra_minor: 0 } };
      },
    },
    permissions: { allowed: o.allowed ?? (() => true), requiresApproval: o.asks ?? (() => false) },
    config: {
      subscribe: () => () => {},
      snapshot: () => ({
        billing: {
          jurisdiction: { rules: [{ effective_from: '2020-01-01', buyer_id: { accepted_types: [{ type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' }] } }] },
          payment_modes: [
            { mode_id: 'cash', name: 'Cash', payment_class: 'cash', kind: 'cash', is_active: true, sort_order: 1 },
            { mode_id: 'jazz', name: 'JazzCash', payment_class: 'digital', kind: 'wallet', is_active: true, sort_order: 2 },
          ],
        },
      }),
    },
    clock: { nowMs: () => NOW, utcOffsetMs: 5 * 60 * MIN },
    toasts: { show() {}, current: () => null, clear() {}, subscribe: () => () => {} },
    phone: false,
    portrait: false,
  } as unknown as Shell;
  return { shell, commands };
}

async function open(h: ReturnType<typeof harness>) {
  m = mount();
  m.render(
    <ShellContext.Provider value={h.shell}>
      <DeskRiders />
    </ShellContext.Provider>,
  );
  await flush();
  act(() => q('[data-rider-row="S_F"]')!.click());
  act(() => q('[data-settle-open]')!.click());
  await flush();
}
const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const typeAmount = (major: string) => {
  act(() => q('[data-settle-typed-toggle]')!.click());
  const input = q('[data-settle-typed]') as HTMLInputElement;
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, major);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('[12 v1.6 #8, §8] rider settle at the desk', () => {
  it('no Settle without settle-rider-cash and take-payment', async () => {
    const h = harness({ allowed: (p) => p === 'settle-rider-cash' });
    m = mount();
    m.render(
      <ShellContext.Provider value={h.shell}>
        <DeskRiders />
      </ShellContext.Provider>,
    );
    await flush();
    act(() => q('[data-rider-row="S_F"]')!.click());
    expect(q('[data-settle-open]')).toBeNull();
  });

  it('exact by notes → Settle sends #8 (every key, the float trip, the cash mode) → "Faisal is settled"', async () => {
    const h = harness();
    await open(h);
    expect(q('[data-settle]')!.textContent).toContain('3,320'); // should bring
    expect(q('[data-settle-verdict]')!.textContent).toContain('Left to count');
    const plus = document.querySelectorAll<HTMLButtonElement>('[data-settle] button[aria-label="+"]');
    act(() => plus[1]!.click()); // 1,000
    act(() => plus[1]!.click());
    act(() => plus[1]!.click());
    act(() => plus[3]!.click()); // 100 × 3
    act(() => plus[3]!.click());
    act(() => plus[3]!.click());
    const twenty = plus[5]!;
    act(() => twenty.click()); // 20
    expect(q('[data-settle-verdict]')!.textContent).toContain('Exact');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    const sent = h.commands.find((c) => c.type === 'SettleRider')!;
    expect(sent.payload).toMatchObject({ rider_staff_id: 'S_F', order_ids: ['O3', 'O5'], trip_ids: ['T1'], given_minor: 332_000, mode_id: 'cash' });
    expect(sent.payload).not.toHaveProperty('short_reason_code');
    expect(q('[data-settle-done]')!.textContent).toContain('Faisal is settled');
  });

  // ⚠️ 12 v1.6 (QA, owner D-12 2026-12-21; R3-16): no tax adapter → the settle button says Final bill, its count small;
  // ⚠️ 12 v1.6 (owner minor R3-25): action first — "Settle · Final bill", the count small ("2 orders")
  it('[D-12, R3-25] no adapter: the Settle button reads "Settle · Final bill" with "2 orders" small; an adapter keeps "Settle · 2 orders"', async () => {
    const FC = { available: true, authority: 'PRA', by_order_type: { dine_in: true, takeaway: true, parking: true, delivery: true }, override: 'allowed', no_code_mode_ids: [] };
    for (const fc of [undefined, FC]) {
      m?.unmount();
      await open(harness({ finalChoice: fc }));
      const go = q('[data-settle-go]')!;
      if (fc === undefined) {
        expect(go.querySelector('[data-final-bill]')!.textContent).toBe('Settle · Final bill');
        expect(go.querySelector('[data-final-sub]')!.textContent).toBe('2 orders');
      } else {
        expect(go.querySelector('[data-final-bill]')).toBeNull();
        expect(go.textContent).toBe('Settle · 2 orders');
      }
    }
  });

  // ⚠️ 12 v1.6 FB-D1 / 05 FB-t7: one Final with PRA / Final bill choice per settle, sent as `fiscalize`
  it('[FB-D1] the choice above Settle: default Final with PRA → fiscalize: true; Final bill → false; an older hub sends none', async () => {
    const FC = { available: true, authority: 'PRA', by_order_type: { dine_in: true, takeaway: true, parking: true, delivery: true }, override: 'allowed', no_code_mode_ids: [] };
    for (const [fc, tap, want] of [[FC, null, true], [FC, 'bill', false], [undefined, null, undefined]] as const) {
      m?.unmount();
      const h = harness({ finalChoice: fc });
      await open(h);
      if (fc === undefined) expect(q('[data-final-choice]')).toBeNull();
      else expect(q('[data-final="authority"]')!.getAttribute('aria-checked')).toBe('true');
      if (tap !== null) act(() => q(`[data-final="${tap}"]`)!.click());
      typeAmount('3320');
      act(() => q('[data-settle-go]')!.click());
      await flush();
      const sent = h.commands.find((c) => c.type === 'SettleRider')!;
      if (want === undefined) expect(sent.payload).not.toHaveProperty('fiscalize');
      else expect(sent.payload).toMatchObject({ fiscalize: want });
    }
  });

  it('paid another way at the door: the mode and its reference go in door_paid, should bring drops by that key', async () => {
    const h = harness();
    await open(h);
    act(() => q('[data-settle-row="O3"] [data-settle-fix]')!.click());
    act(() => q('[data-settle-door-mode="jazz"]')!.click());
    const ref = q('[data-settle-door-ref]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(ref, 'TX 48K291');
      ref.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(q('[data-settle-should]')!.textContent).toContain('2,000');
    typeAmount('2000');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(h.commands.find((c) => c.type === 'SettleRider')!.payload).toMatchObject({ given_minor: 200_000, door_paid: [{ order_id: 'O3', mode_id: 'jazz', reference: 'TX 48K291' }] });
  });

  it('[12-Q37] a short asks a manager with its reason; the rider keeps the cash; the answer at once; settle with the approval', async () => {
    let answered = false;
    const h = harness({
      command: (type, p) =>
        type === 'SettleRider' && p['short_approval_alert_id'] === undefined
          ? { ok: true, data: { pending: { alert_id: 'AL1' } } }
          : type === 'SettleRider'
            ? { ok: true, data: { settlement_id: p['settlement_id'], short_minor: 15_000, extra_minor: 0, receivable_id: 'R9' } }
            : { ok: true, data: {} },
      myRequests: () => [row('AL1', answered ? 'approved' : 'pending', ['Imran'])],
    });
    await open(h);
    typeAmount('3170');
    expect(q('[data-settle-verdict]')!.textContent).toContain('Short by');
    expect(q('[data-settle]')!.textContent).toContain('a manager decides');
    expect(q('[data-settle]')!.textContent).not.toMatch(/Over Rs|day limit/);
    expect(q('[data-settle-go]')!.getAttribute('aria-disabled')).toBe('true');
    act(() => q('[data-settle-reason="change_given"]')!.click());
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(h.commands.filter((c) => c.type === 'SettleRider')[0]!.payload).toMatchObject({ given_minor: 317_000, short_reason_code: 'change_given' });
    expect(q('[data-settle-waiting]')!.textContent).toContain('Give the cash back to Faisal');
    expect(q('[data-settle-waiting]')!.textContent).toContain('Imran');
    answered = true;
    act(() => requestClosed('AL1'));
    await flush();
    expect(q('[data-settle-approved]')).not.toBeNull();
    act(() => q('[data-settle-go]')!.click());
    await flush();
    const second = h.commands.filter((c) => c.type === 'SettleRider')[1]!.payload;
    expect(second).toMatchObject({ short_approval_alert_id: 'AL1', given_minor: 317_000, short_reason_code: 'change_given' });
    expect(second['attempt_id']).toBe(h.commands.filter((c) => c.type === 'SettleRider')[0]!.payload['attempt_id']);
    expect(q('[data-settle-done]')!.textContent).toContain('owes');
  });

  it('take back and count again withdraws the request and clears the count', async () => {
    const h = harness({ command: (type) => (type === 'SettleRider' ? { ok: true, data: { pending: { alert_id: 'AL2' } } } : { ok: true, data: {} }), myRequests: () => [row('AL2', 'pending', ['Imran'])] });
    await open(h);
    typeAmount('3000');
    act(() => q('[data-settle-reason="lost"]')!.click());
    act(() => q('[data-settle-go]')!.click());
    await flush();
    act(() => q('[data-settle-take-back]')!.click());
    await flush();
    expect(h.commands.some((c) => c.type === 'WithdrawRequest' && c.payload['alert_id'] === 'AL2')).toBe(true);
    expect(q('[data-settle-waiting]')).toBeNull();
    expect(q('[data-settle-verdict]')!.textContent).toContain('Left to count');
  });

  it('a refusal says why (DELIVERY_NOT_SETTLEABLE names the delivery)', async () => {
    const h = harness({ command: (type) => (type === 'SettleRider' ? { ok: false, error: { kind: 'api', code: 'DELIVERY_NOT_SETTLEABLE', status: 409, details: { order_id: 'O3', state: 'delivered', blocker: 'BUYER_ID_REQUIRED' } } } : { ok: true, data: {} }) });
    await open(h);
    typeAmount('3320');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(q('[data-settle] [role="alert"]')!.textContent).toContain('D3');
  });
});

// ⚠️ 12 v1.6 (QA, owner D-28, R3-15): a key carried from an earlier business day says "Carried" on the settle row
describe('[12 v1.6 D-28 R3-15] a carried key in the settle', () => {
  it('"D3 2026-12-21" reads "D3 · Carried · 21 Dec"; today\'s "D5" as it is; never the raw date', async () => {
    const carried: RiderCash = { ...faisal, deliveries: faisal.deliveries.map((x) => (x.order_id === 'O3' ? { ...x, token_label: 'D3 2026-12-21' } : x)) };
    await open(harness({ riders: [carried] }));
    expect(q('[data-settle-row="O3"] .dk-id')!.textContent).toBe('D3 · Carried · 21 Dec');
    expect(q('[data-settle-row="O5"] .dk-id')!.textContent).toBe('D5');
    expect(q('[data-settle]')!.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});

// ⚠️ 12 v1.6 (QA, owner 2026-12-22 01:03, R3-18): "Type amount" shows the Amount field AND puts the cursor in it, and
// the desk's type-to-search never takes a key while a sheet is open over it (QA typed 900: "900 · 0 FOUND" in the
// desk's search behind the sheet, the Amount stayed empty)
describe('[12 v1.6 R3-18] Type amount takes the typing', () => {
  /** a real tap: the button takes the focus, then the click */
  const tap = (el: HTMLElement) => act(() => (el.focus(), el.click()));
  /** a key on whatever has the focus (bubbles up to the desk's window listener) */
  const press = (key: string) => act(() => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })));

  it('tapping "Type amount" puts the focus in the Amount field', async () => {
    await open(harness());
    tap(q('[data-settle-typed-toggle]')!);
    await flush();
    expect(document.activeElement).toBe(q('[data-settle-typed]'));
  });

  it('on the desk: 9 0 0 typed with the settle sheet open never reach the desk search', async () => {
    const h = harness();
    const NOW_D = Date.UTC(2026, 11, 8, 7, 0);
    const data = createFixtureDesk({ scenario: 'normal', now: NOW_D });
    m = mount();
    m.render(
      <ShellContext.Provider value={h.shell}>
        <DeskScreen data={data} online dayOpen now={() => NOW_D} utcOffsetMs={5 * 3_600_000} drawerName="Counter 1" riders={<DeskRiders />} />
      </ShellContext.Provider>,
    );
    await flush(8);
    act(() => q('[data-rider-row="S_F"]')!.click());
    act(() => q('[data-settle-open]')!.click());
    await flush();
    // the sheet is open, the focus on one of its buttons (Count notes): digits are the sheet's, never the search's
    act(() => document.querySelector<HTMLButtonElement>('[data-settle] .bchip')!.focus());
    for (const k of ['9', '0', '0']) press(k);
    await flush(4);
    expect((q('input[data-q]') as HTMLInputElement).value).toBe('');
  });
});

// ⚠️ 12 v1.6 pre-pilot 4 (owner 2026-12-22 01:03, "note-count sheet cut off"): the settle sheet is its own wide dialog
// (staff-12-delivery-settle.css), so the shared note count fits it; the shift close's count is not touched.
describe('[12 v1.6 pre-pilot 4] the settle sheet holds the note count', () => {
  it('the settle dialog carries dl-settle-dlg, with the Count notes grid inside it', async () => {
    await open(harness());
    const dlg = q('[data-settle]')!.closest('.dlg')!;
    expect(dlg.classList.contains('dl-settle-dlg')).toBe(true);
    expect(dlg.querySelector('.dk-count')).not.toBeNull();
  });
});

// ⚠️ 05 v1.0.114 BD-5 (08e QA P9-75): a rider's delivery above the amount asks for the buyer's details at his settling, with
// the desk's own form and its Skip. It stood there refused ("above {threshold}", the raw word) with no way on.
describe('[05 v1.0.114 BD-5; QA P9-75] a delivery that needs the buyer, at the settle', () => {
  const above: RiderCash = { ...faisal, deliveries: [{ ...faisal.deliveries[0]!, blocker: 'BUYER_ID_REQUIRED' }, faisal.deliveries[1]!, { ...faisal.deliveries[0]!, order_id: 'O7', token_label: 'D7', cash_due_minor: 0, blocker: 'BUYER_ID_REQUIRED' }] };
  const waived = new Set<string>();
  const bill = (order_id: string) => ({ bill_id: null, order_id, identifier: `DELIVERY ${order_id.replace('O', 'D')}`, currency: { code: 'PKR' }, as_of_seq: 1, open_requests: [], blocks: [], buyer: { required: true, waived: waived.has(order_id), threshold_minor: 65_000 } });
  const command = (type: string, p: Record<string, unknown>) => {
    if (type === 'WaiveBuyerId') waived.add(String(p['order_id']));
    return type === 'WaiveBuyerId' ? { ok: true, data: { bill_id: 'B3', waived: true } } : undefined;
  };
  const byText = (words: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === words) as HTMLButtonElement;

  it('Settle opens the form for the first, then the next; Skip on both; the counted money stays; then it settles once', async () => {
    waived.clear();
    const h = harness({ riders: [above], bill, command });
    await open(h);
    expect(q('[data-settle-row="O3"] [data-settle-buyer]')!.textContent).toContain('Bill above Rs 650');
    expect(q('[data-settle-row="O5"] [data-settle-buyer]')).toBeNull();
    typeAmount('3320');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(h.commands.filter((c) => c.type === 'SettleRider')).toHaveLength(0);
    expect(document.body.textContent).toContain('D3');
    act(() => byText('Skip').click());
    await flush();
    expect(q('.b5-dlg .tcode')!.textContent).toContain('D7');
    act(() => byText('Skip').click());
    await flush();
    expect(h.commands.filter((c) => c.type === 'WaiveBuyerId').map((c) => c.payload)).toEqual([{ order_id: 'O3' }, { order_id: 'O7' }]);
    expect((q('[data-settle-typed]') as HTMLInputElement).value).toBe('3320');
    expect(q('[data-settle-row="O3"] [data-settle-buyer]')!.textContent).toContain('Buyer details skipped');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(h.commands.filter((c) => c.type === 'SettleRider')).toHaveLength(1);
    expect(h.commands.at(-1)!.payload).not.toHaveProperty('buyers');
  });

  it('the details typed for one go with that one only; no answer: Settle again sends the same settlement with them; the answer clears them', async () => {
    waived.clear();
    let lost = true;
    const h = harness({
      riders: [above],
      bill,
      command: (type, p) => {
        if (type !== 'SettleRider' || !lost) return command(type, p);
        lost = false;
        return { ok: false, error: { kind: 'network' } };
      },
    });
    await open(h);
    typeAmount('3320');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    const boxes = [...document.querySelectorAll<HTMLInputElement>('.b5-dlg .b5-in input')];
    const put = (el: HTMLInputElement, v: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    put(boxes[0]!, 'Test Buyer');
    act(() => byText('NTN').click());
    put(boxes[1]!, '1234567');
    act(() => byText('Use for this close').click());
    await flush();
    expect(q('.b5-dlg .tcode')!.textContent).toContain('D7');
    act(() => byText('Skip').click());
    await flush();
    expect(q('[data-settle-row="O3"] [data-settle-buyer]')!.getAttribute('data-settle-buyer')).toBe('added');
    expect(q('[data-settle-row="O7"] [data-settle-buyer]')!.getAttribute('data-settle-buyer')).toBe('waived');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    act(() => q('[data-settle-go]')!.click());
    await flush();
    const sent = h.commands.filter((c) => c.type === 'SettleRider').map((c) => c.payload);
    expect(sent).toHaveLength(2);
    expect(sent[0]!['buyers']).toEqual([{ order_id: 'O3', name: 'Test Buyer', tax_id: { type: 'NTN', value: '1234567' } }]);
    expect(sent[1]).toEqual(sent[0]); // the same settlement_id and attempt_id: the hub books it once
  });

  it('closing the form sends nothing and leaves the count; the row opens it again', async () => {
    waived.clear();
    const h = harness({ riders: [above], bill, command });
    await open(h);
    typeAmount('3320');
    act(() => q('[data-settle-row="O7"] [data-settle-buyer] button')!.click());
    await flush();
    expect(q('.b5-dlg .tcode')!.textContent).toContain('D7');
    act(() => q('.b5-dlg .dlg__x')!.click());
    await flush();
    expect(h.commands).toHaveLength(0);
    expect((q('[data-settle-typed]') as HTMLInputElement).value).toBe('3320');
  });

  it('a bill that went above meanwhile: the refusal names the amount and opens the form', async () => {
    waived.clear();
    let first = true;
    const h = harness({
      bill,
      command: (type, p) => {
        if (type !== 'SettleRider' || !first) return command(type, p);
        first = false;
        return { ok: false, error: { kind: 'api', code: 'DELIVERY_NOT_SETTLEABLE', status: 409, details: { order_id: 'O3', state: 'delivered', blocker: 'BUYER_ID_REQUIRED' } } };
      },
    });
    await open(h);
    typeAmount('3320');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(q('.b5-dlg .tcode')!.textContent).toContain('D3');
    act(() => q('.b5-dlg .dlg__x')!.click());
    await flush();
    expect(q('[data-settle]')!.textContent).not.toContain('{threshold}');
    expect(q('[data-settle]')!.textContent).toContain('Rs 650');
  });
});
