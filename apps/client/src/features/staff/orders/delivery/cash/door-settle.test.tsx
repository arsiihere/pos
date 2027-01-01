import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage, t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { requestClosed } from '../../../../alerts/request-closes';
import { DeskRiders } from './DeskRiders';
import type { OwnSettle } from './DoorSettle';
import { DeskScreen } from '../../../../desk/DeskScreen';
import { createFixtureDesk } from '../../../../desk/testing/desk-fake';
import type { RiderCash } from './model';
import type { SeatingLine } from '../../contracts';
import type { Resolution } from '../../../api';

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
  setLanguage('en');
});

function harness(o: { bill?: (order_id: string) => unknown; app?: boolean; photo?: () => Promise<Blob | null>; command?: (type: string, p: Record<string, unknown>) => unknown; myRequests?: () => unknown[]; allowed?: (p: string) => boolean; finalChoice?: unknown; riders?: RiderCash[] | (() => RiderCash[]); orders?: () => Array<{ order_id: string; billed: boolean; lines: SeatingLine[] }>; comp?: Resolution; buyerAbove?: number; card?: boolean } = {}) {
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
        // ⚠️ 12r QA R-09: the bill names every order of the key
        // ⚠️ 05 v1.0.114 BD-5: the bill of a delivery that needs the buyer's details
        if (path.startsWith('/queries/bill?') && o.bill !== undefined) return { ok: true, data: o.bill(new URLSearchParams(path.split('?')[1]).get('order_id') ?? '') };
        if (path.startsWith('/queries/bill?')) return { ok: true, data: { identifier: 'DELIVERY D3', currency: { code: 'PKR' }, open_requests: [], blocks: [], lines: (o.orders?.() ?? []).flatMap((x) => x.lines.map(() => ({ order_id: x.order_id }))), buyer: { required: true, threshold_minor: o.buyerAbove ?? null, waived: false }, splits: [{ state: 'open', payments: [{ mode_id: 'jazz' }] }] } };
        return { ok: true, data: { riders: typeof o.riders === 'function' ? o.riders() : (o.riders ?? [faisal]) } };
      },
      doorPhoto: o.photo ?? (async () => null), // 12r v0.10 §6.5
      command: async (type: string, payload: Record<string, unknown>) => {
        commands.push({ type, payload });
        return o.command?.(type, payload) ?? { ok: true, data: { settlement_id: payload['settlement_id'], short_minor: 0, extra_minor: 0 } };
      },
    },
    orders: { orderView: async (id: string) => ({ ok: true, data: { kind: 'order', order: (o.orders?.() ?? []).find((x) => x.order_id === id) ?? { order_id: id, billed: false, lines: [] } } }) },
    permissions: { allowed: o.allowed ?? (() => true), requiresApproval: () => false, resolution: () => o.comp ?? { grant: 'requires_approval', approver_role_ids: ['R-MGR'], scope: 'branch' } },
    config: {
      subscribe: () => () => {},
      config: () => ({ comp_reason_chips: ['Quality'], zone_undo_ms: 300_000 }),
      snapshot: () => ({
        delivery: { rider_app_enabled: o.app ?? true, charge_item: { item_id: 'IT_DELIVERY' } },
        billing: {
          jurisdiction: { rules: [{ effective_from: '2020-01-01', buyer_id: { accepted_types: [{ type: 'NTN', label: 'NTN', pattern: '^[A-Za-z0-9]{7,9}$', strip: '' }] } }] },
          payment_modes: [
            { mode_id: 'cash', name: 'Cash', payment_class: 'cash', kind: 'cash', is_active: true, sort_order: 1 },
            { mode_id: 'jazz', name: 'JazzCash', payment_class: 'digital', kind: 'wallet', is_active: true, sort_order: 2 },
            ...(o.card === true ? [{ mode_id: 'card', name: 'Card', payment_class: 'digital', kind: 'card', is_active: true, sort_order: 3 }] : []),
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

async function open(h: ReturnType<typeof harness>, onOwnSettle?: (s: OwnSettle | null) => void) {
  m = mount();
  m.render(
    <ShellContext.Provider value={h.shell}>
      <DeskRiders {...(onOwnSettle === undefined ? {} : { onOwnSettle })} />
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
    expect(q('[data-settle-done]')!.closest('.dlg')!.hasAttribute('data-held')).toBe(false); // 12r QA R-70: not the window held while she counted
  });

  it('[12r QA R-57] the desk behind hears of this settle: sent, then done; refused: taken back; no answer: it stays sent', async () => {
    const answers: Array<[unknown, unknown]> = [
      [{ ok: true, data: { settlement_id: 'X' } }, 'done'],
      [{ ok: true, data: { pending: { alert_id: 'A1' } } }, null],
      [{ ok: false, error: { kind: 'api', code: 'BILL_NOT_OPEN', details: {} } }, null],
      [{ ok: false, error: { kind: 'network' } }, 'sent'],
    ];
    for (const [answer, last] of answers) {
      const h = harness({ command: (type) => (type === 'SettleRider' ? answer : undefined) });
      const said: Array<OwnSettle | null> = [];
      await open(h, (x) => said.push(x));
      typeAmount('3320');
      act(() => q('[data-settle-go]')!.click());
      await flush();
      expect(said[0]).toEqual({ name: 'Faisal', order_ids: ['O3', 'O5'], state: 'sent' });
      expect(said.at(-1)?.state ?? null).toBe(last);
      m!.unmount();
    }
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
    act(() => q('.b5-dlg .dlg__x')!.click()); // ⚠️ 05 v1.0.114 BD-5: the form opens at once; closed, the words stand
    expect(q('[data-settle] [role="alert"]')!.textContent).toContain('D3');
  });

  it.each([
    ['en', { kind: 'api', code: 'SHIFT_NOT_OPEN', status: 409, details: { reason: 'drawer_of_other', staff_name: 'Sana' } }, "This drawer is Sana's — take cash on your own drawer, or ask for a handover"],
    ['en', { kind: 'api', code: 'SHIFT_NOT_OPEN', status: 409, details: { reason: 'no_shift' } }, 'Open your shift to take money'],
    ['ur', { kind: 'api', code: 'SHIFT_NOT_OPEN', status: 409, details: { reason: 'no_shift' } }, 'پیسے لینے کے لیے اپنی شفٹ کھولیں'],
    ['en', { kind: 'network' }, 'No answer from the hub. Nothing is lost: press Settle again when it is back.'],
    ['ur', { kind: 'network' }, 'ہب سے جواب نہیں آیا۔ کچھ ضائع نہیں ہوا: واپس آنے پر دوبارہ حساب کریں۔'],
  ] as const)('[12r R-66, R-67] (%s) a settle at another drawer, without a shift, or with no answer says so; the next tap sends the same settle', async (lang, error, words) => {
    const h = harness({ command: (type) => (type === 'SettleRider' ? { ok: false, error } : { ok: true, data: {} }) });
    await open(h);
    act(() => setLanguage(lang));
    typeAmount('3320');
    await click('[data-settle-go]');
    await flush();
    expect(q('[data-settle] [role="alert"]')!.textContent!.replace(/[\u2066-\u2069]/g, '')).toBe(words);
    await click('[data-settle-go]');
    await flush();
    const [first, second] = h.commands.filter((c) => c.type === 'SettleRider').map((c) => c.payload['settlement_id']);
    expect(second).toBe(first);
  });

  // ⚠️ 12r QA R-10 (12 v1.6 R3-22 (2)): each refusal says why, never "Something went wrong. Try again."
  it.each([
    ['held_elsewhere', 'Another counter is taking payment for this bill.', 'دوسرے کاؤنٹر پر اس بل کی ادائیگی لی جا رہی ہے۔'],
    ['void_pending', 'A void waits for the manager.', 'ووئڈ کی درخواست مینیجر کے پاس ہے۔'],
    ['comp_pending', 'A free dish waits for the manager.', 'مفت ڈش کی درخواست مینیجر کے پاس ہے۔'],
    ['weight_pending', 'A dish needs its weight.', 'ایک ڈش کا وزن ابھی نہیں لکھا گیا۔'],
    ['tax_unresolved', 'Tax is not set. Ask the owner.', 'ٹیکس سیٹ نہیں ہے۔ مالک سے کہیں۔'],
    ['BUYER_ID_REQUIRED', 'This bill is above Rs 100,000: add the buyer details or skip', '100,000'],
    ['BILL_SPLIT_INVALID', 'The split of this bill is not right. Open it at the Cash desk.', 'اس بل کی تقسیم ٹھیک نہیں۔ کیش ڈیسک پر کھولیں۔'],
    ['PAYMENT_MODE_NOT_FISCAL', "JazzCash can't be used for a tax invoice here", 'جاز کیش'], // QA P9-50: the system's own names read in Urdu
  ])('[12r R-10] %s in words, both languages', async (blocker, en, ur) => {
    for (const [lang, want] of [['en', en], ['ur', ur]] as const) {
      setLanguage(lang);
      const h = harness({ buyerAbove: 10_000_000, command: (type) => (type === 'SettleRider' ? { ok: false, error: { kind: 'api', code: 'DELIVERY_NOT_SETTLEABLE', status: 409, details: { order_id: 'O3', state: 'delivered', blocker } } } : { ok: true, data: {} }) });
      await open(h);
      typeAmount('3320');
      act(() => q('[data-settle-go]')!.click());
      await flush();
      if (blocker === 'BUYER_ID_REQUIRED') act(() => q('.b5-dlg .dlg__x')!.click()); // ⚠️ 05 v1.0.114 BD-5: the form opens at once; closed, the words stand
      const said = q('[data-settle] [role="alert"]')!.textContent!.replace(/[\u2066-\u2069\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : ''));
      expect(said).toContain('D3');
      expect(said).toContain(want);
      expect(said).not.toContain('{');
      m?.unmount();
      m = null;
    }
  });
});

// ⚠️ 12r QA R-10: the ticked mode itself is refused at the close (#8): the hub names it, the text too
it('[12r R-10] PAYMENT_MODE_NOT_FISCAL of the close names the mode, never "{mode}"', async () => {
  await open(harness({ command: (type) => (type === 'SettleRider' ? { ok: false, error: { kind: 'api', code: 'PAYMENT_MODE_NOT_FISCAL', status: 422, details: { mode_id: 'jazz', adapter_key: 'x' } } } : { ok: true, data: {} }) }));
  typeAmount('3320');
  await click('[data-settle-go]');
  await flush();
  expect(q('[data-settle] [role="alert"]')!.textContent).toContain("JazzCash can't be used");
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

// ⚠️ 12r v0.10 §3.6 RC-8, RC-9 (frames RiderBag, RiderNoBag): a Came back the rider marked is looked for at the counter
const withBag = (bag: 'waiting' | 'here' | 'missing' | null): RiderCash => ({ ...faisal, came_back: [{ order_id: 'O6', trip_id: 'T1', token_label: 'D6', area_name: 'University Road', reason: 'refused', bag, cash_due_minor: 165_000 }] });
const setInput = (el: HTMLElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = async (sel: string) => {
  act(() => q(sel)!.click());
  await flush();
};
const goOff = () => q('[data-settle-go]')!.getAttribute('aria-disabled');
const sent = (h: ReturnType<typeof harness>) => h.commands.map((c) => [c.type, c.payload] as const);

describe('[12r RC-8, RC-9] the bag question', () => {
  /** the hub's side of #18 and #3: the next Q2 shows the answer */
  const answering = (allowed?: (p: string) => boolean) => {
    let now = withBag('waiting');
    const h = harness({
      riders: () => [now],
      ...(allowed === undefined ? {} : { allowed }),
      command: (type, p) => {
        if (type === 'ConfirmBag') now = withBag(p['here'] === true ? 'here' : 'missing');
        if (type === 'MarkDeliveryDelivered') now = { ...faisal, deliveries: [...faisal.deliveries, { ...faisal.deliveries[0]!, order_id: 'O6', token_label: 'D6', cash_due_minor: 165_000 }] };
        return { ok: true, data: { changed: true } };
      },
    });
    return h;
  };

  it.each(['en', 'ur'] as const)('(%s) it stands in the settle, says who marked it, and stops the settle until it is answered; Here → #18', async (lang) => {
    const h = answering();
    await open(h);
    act(() => setLanguage(lang));
    typeAmount('3320');
    const card = q('[data-bag-row="O6"]')!;
    for (const key of ['dd.reason.refused', 'ds.bag.yes', 'ds.bag.no'] as const) expect(card.textContent).toContain(t(key));
    expect(card.textContent).toContain('Faisal');
    expect(goOff()).toBe('true');
    expect(q('[data-settle-need]')!.textContent).toBe(t('ds.need.bags'));
    await click('[data-bag="here"]');
    expect(sent(h)).toEqual([['ConfirmBag', { order_id: 'O6', trip_id: 'T1', here: true }]]);
    expect(q('[data-bag="here"]')).toBeNull();
    expect(goOff()).toBe('false');
    expect((q('[data-settle-typed]') as HTMLInputElement).value).toBe('3320'); // what she counted stays
  });

  it('No bag → delivered after all: #3 with after_came_back; the order joins the settle and its cash the total', async () => {
    const h = answering();
    await open(h);
    await click('[data-bag="none"]');
    expect(q('[data-settle-need]')!.textContent).toBe('D6 is still open');
    await click('[data-bag="after_all"]');
    expect(sent(h)).toEqual([['MarkDeliveryDelivered', { order_id: 'O6', trip_id: 'T1', after_came_back: true }]]);
    expect(q('[data-settle-row="O6"]')).not.toBeNull();
    expect(q('[data-settle-should]')!.textContent).toContain('4,970');
  });

  it('The bag is lost: a manager types what happened → #18 Not here with the note; a cashier is told to call one', async () => {
    const h = answering();
    await open(h);
    await click('[data-bag="none"]');
    expect(q('[data-bag="lost"]')!.textContent).toBe('The bag is lost'); // R-26 (3): a manager is not sent to a manager
    await click('[data-bag="lost"]');
    expect(q('[data-bag="lost_go"]')!.getAttribute('aria-disabled')).toBe('true');
    setInput(q('[data-bag-note]')!, ' The bike fell, food on the road ');
    await click('[data-bag="lost_go"]');
    expect(sent(h)).toEqual([['ConfirmBag', { order_id: 'O6', trip_id: 'T1', here: false, note: 'The bike fell, food on the road' }]]);
    expect(q('[data-bag-row="O6"]')!.textContent).toContain('Bag lost');

    m!.unmount();
    const c = answering((p) => p !== 'close-shift-for-others');
    await open(c);
    await click('[data-bag="none"]');
    expect(q('[data-bag="lost"]')!.textContent).toBe('The bag is lost: ask a manager');
    await click('[data-bag="lost"]');
    expect(q('[data-bag-note]')).toBeNull();
    expect(q('[data-bag-row="O6"]')!.textContent).toContain(t('ds.bag.manager'));
    expect(c.commands).toEqual([]);
  });

  it('a wrong tap on No bag goes back; without dispatch-delivery nothing can be answered and it says why', async () => {
    await open(answering());
    await click('[data-bag="none"]');
    await click('[data-bag="back"]');
    expect(q('[data-bag="here"]')).not.toBeNull();
    m!.unmount();
    const h = answering((p) => p !== 'dispatch-delivery');
    await open(h);
    await click('[data-bag="here"]');
    expect(h.commands).toEqual([]);
    expect(q('[data-bag-row="O6"]')!.textContent).toContain(t('ds.bag.no_right'));
  });

  it("the hub's refusal shows in the row", async () => {
    await open(harness({ riders: [withBag('waiting')], command: () => ({ ok: false, error: { kind: 'api', code: 'DELIVERY_STATE_CHANGED', status: 409, details: { state: 'waiting' } } }) }));
    await click('[data-bag="here"]');
    expect(q('[data-bag-row="O6"] [role="alert"]')!.textContent).toBe(t('errors.DELIVERY_STATE_CHANGED'));
  });

  it('a rider with nothing but the bag: the question is on his own sheet, where there is no settle', async () => {
    const h = harness({ riders: [{ ...withBag('waiting'), deliveries: [], floats: [] }] });
    m = mount();
    m.render(
      <ShellContext.Provider value={h.shell}>
        <DeskRiders />
      </ShellContext.Provider>,
    );
    await flush();
    await click('[data-rider-row="S_F"]');
    expect(q('[data-settle-open]')).toBeNull();
    await click('[data-bag="here"]');
    expect(h.commands[0]!.type).toBe('ConfirmBag');
  });

  it('a checked bag asks nothing; Change still corrects it (RC-9), and a lost one can be found', async () => {
    for (const bag of ['here', 'missing'] as const) {
      const h = harness({ riders: [withBag(bag)] });
      await open(h);
      expect(q('[data-bag="none"]')).toBeNull();
      expect(q('[data-bag="after_all"]')).toBeNull();
      await click('[data-bag="change"]');
      expect(q('[data-bag="after_all"]')).not.toBeNull();
      expect(q('[data-bag="here"]') !== null).toBe(bag === 'missing');
      m!.unmount();
    }
  });
});

describe('[12r RC-5] Delivered or Came back?', () => {
  const out = (o: Partial<RiderCash> = {}): RiderCash => ({ ...faisal, out_now: 1, deliveries: faisal.deliveries.map((x) => (x.order_id === 'O3' ? { ...x, state: 'out' as const, delivered_at: null } : x)), ...o });

  it.each(['en', 'ur'] as const)('(%s) an OUT stop is asked before the settle; Delivered → #8 alone, as it marks it itself', async (lang) => {
    const h = harness({ riders: [out()] });
    await open(h);
    act(() => setLanguage(lang));
    typeAmount('3320');
    expect(goOff()).toBe('true');
    expect(q('[data-settle-need]')!.textContent).toBe(t('ds.need.stops'));
    await click('[data-settle-row="O3"] [data-settle-stop="delivered"]');
    expect(goOff()).toBe('false');
    await click('[data-settle-go]');
    expect(h.commands.map((c) => c.type)).toEqual(['SettleRider']);
    expect(h.commands[0]!.payload).toMatchObject({ order_ids: ['O3', 'O5'], given_minor: 332_000 });
  });

  it('Came back: the reason, then Settle sends #4 first and #8 without it; a second try never marks it twice', async () => {
    let refuse = true;
    const h = harness({ riders: [out()], command: (type) => (type === 'SettleRider' && refuse ? { ok: false, error: { kind: 'network' } } : { ok: true, data: { changed: true, short_minor: 0 } }) });
    await open(h);
    await click('[data-settle-stop="came_back"]');
    expect(q('[data-settle-should]')!.textContent).toContain('2,000');
    typeAmount('2000');
    expect(q('[data-settle-need]')!.textContent).toBe(t('ds.need.stop_reason'));
    await click('[data-settle-stop-reason="customer_not_found"]');
    await click('[data-settle-go]');
    expect(h.commands.map((c) => c.type)).toEqual(['MarkDeliveryCameBack', 'SettleRider']);
    expect(h.commands[0]!.payload).toEqual({ order_id: 'O3', trip_id: 'T1', came_back_id: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/), reason: 'customer_not_found' });
    expect(h.commands[1]!.payload).toMatchObject({ order_ids: ['O5'], trip_ids: ['T1'], given_minor: 200_000 });
    refuse = false;
    await click('[data-settle-go]');
    expect(h.commands.map((c) => c.type)).toEqual(['MarkDeliveryCameBack', 'SettleRider', 'SettleRider']);
    expect(q('[data-settle-done]')!.textContent).toContain('1 order closed');
  });

  it('#4 refused: it is told, and no money moves', async () => {
    const h = harness({ riders: [out()], command: () => ({ ok: false, error: { kind: 'api', code: 'DELIVERY_STATE_CHANGED', status: 409, details: { state: 'delivered' } } }) });
    await open(h);
    await click('[data-settle-stop="came_back"]');
    await click('[data-settle-stop-reason="refused"]');
    typeAmount('2000');
    await click('[data-settle-go]');
    expect(h.commands.map((c) => c.type)).toEqual(['MarkDeliveryCameBack']);
    expect(q('[data-settle] [role="alert"]')!.textContent).toContain('D3');
  });

  it('all he had came back: the marks alone, no #8, and the sheet closes', async () => {
    const h = harness({ riders: [out({ deliveries: [{ ...faisal.deliveries[0]!, state: 'out', delivered_at: null }], floats: [] })] });
    await open(h);
    await click('[data-settle-stop="came_back"]');
    await click('[data-settle-stop-reason="refused"]');
    expect(q('[data-settle-go]')!.textContent).toBe('Save: 1 came back');
    await click('[data-settle-go]');
    expect(h.commands.map((c) => c.type)).toEqual(['MarkDeliveryCameBack']);
    expect(q('[data-settle]')).toBeNull();
  });

  it('his phone has the trip and a stop is OUT → "has not sent these yet"; his tap then answers the question by itself', async () => {
    let now = out({ phone_has_trip: true });
    const h = harness({ riders: () => [now] });
    await open(h);
    expect(q('[data-settle-phone]')!.textContent).toBe('Faisal’s phone has not sent these yet. Ask him to open the app.');
    typeAmount('3320');
    now = faisal;
    act(() => h.shell.live.frame({ type: 'delivery_board_changed', bill_keys: ['delivery:O3'] } as never));
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
    await flush();
    expect(q('[data-settle-phone]')).toBeNull();
    expect(q('[data-settle-stop]')).toBeNull();
    expect(goOff()).toBe('false');
    m!.unmount();
    await open(harness({ riders: [out()] }));
    expect(q('[data-settle-phone]')).toBeNull();
  });

  it('a cashier without dispatch-delivery can say Delivered, not Came back', async () => {
    await open(harness({ riders: [out()], allowed: (p) => p !== 'dispatch-delivery' }));
    expect((q('[data-settle-stop="came_back"]') as HTMLButtonElement).disabled).toBe(true);
    expect((q('[data-settle-stop="delivered"]') as HTMLButtonElement).disabled).toBe(false);
  });
});

// ⚠️ 12r v0.10 §3.7 DP-5, DP-9, DP-14, DP-16 (12r-plan 3.10; frames SettleDoor, DoorCheck, ExtraFor)
describe('[12r 3.10] payments taken at the door', () => {
  type Door = RiderCash['deliveries'][number]['door_payments'][number];
  const pay = (o: Partial<Door> = {}): Door => ({ door_payment_id: 'P1', trip_id: 'T1', state: 'live', mode_id: 'jazz', shown_minor: 120_000, reference: '0412', has_photo: true, ...o });
  /** D3 (cash 1,320, JazzCash 1,200) with a payment; D5 is paid; no change money */
  const rider = (o: Partial<RiderCash['deliveries'][number]> = {}, r: Partial<RiderCash> = {}): RiderCash => ({
    ...faisal,
    floats: [],
    deliveries: [{ ...faisal.deliveries[0]!, door_dues: [{ mode_ids: ['jazz'], due_minor: 120_000 }, { mode_ids: ['cash'], due_minor: 132_000 }], door_payments: [pay()], ...o }, faisal.deliveries[1]!],
    ...r,
  });
  const act_ = (what: string) => click(`[data-settle-row="O3"] [data-door-act="${what}"]`);
  const should = () => q('[data-settle-should]')!.textContent;
  const body = (h: ReturnType<typeof harness>) => h.commands.find((c) => c.type === 'SettleRider')!.payload;

  it.each(['en', 'ur'] as const)('(%s) the settle stops at "First check D3"; It is there → number and amount are filled in from the phone → Checked → #8', async (lang) => {
    const h = harness({ riders: [rider()] });
    await open(h);
    act(() => setLanguage(lang));
    expect(q('[data-settle-go]')!.textContent).toContain('D3');
    expect(goOff()).toBe('true');
    expect(q('[data-door-payment="P1"]')!.textContent).toContain('0412');
    await act_('there');
    expect([...document.querySelectorAll('[data-door-mode]')].map((x) => x.getAttribute('data-door-mode'))).toEqual(['jazz']); // never cash
    expect((q('[data-door-ref]') as HTMLInputElement).value).toBe('0412');
    expect((q('[data-door-seen]') as HTMLInputElement).value).toBe('1200');
    // QA R-40
    expect(q('[data-door-more]')).toBeNull();
    setInput(q('[data-door-seen]')!, '1300');
    expect(q('[data-door-more]')!.textContent).toContain('Rs 100');
    setInput(q('[data-door-seen]')!, '1200');
    setInput(q('[data-door-ref]')!, ' 0412 7788 ');
    await click('[data-door-checked]');
    expect(q('[data-settle-row="O3"]')!.textContent).toContain(t('ds.door.again'));
    expect(q('[data-door="ticked"]')!.textContent).toContain('0412 7788');
    expect(should()).toContain('Rs 0');
    await click('[data-settle-go]');
    expect(body(h)).toMatchObject({ order_ids: ['O3', 'O5'], given_minor: 0, door_payments_seen: ['P1'], door_paid: [{ order_id: 'O3', mode_id: 'jazz', reference: '0412 7788', door_payment_id: 'P1', seen_minor: 120_000 }] });
  });

  it('[R-65] more than double the price: Settle asks once; "Correct it" opens the check again; yes books it', async () => {
    const h = harness({ riders: [rider()] });
    await open(h);
    await act_('there');
    setInput(q('[data-door-seen]')!, '2400');
    await click('[data-door-checked]');
    await click('[data-settle-go]');
    expect(q('[data-door-much-yes]')).toBeNull(); // double is not more than double
    expect(h.commands.filter((c) => c.type === 'SettleRider')).toHaveLength(1);
    m!.unmount();
    const g = harness({ riders: [rider()] });
    await open(g);
    await act_('there');
    setInput(q('[data-door-seen]')!, '1675157');
    await click('[data-door-checked]');
    await click('[data-settle-go]');
    expect(g.commands).toEqual([]);
    expect(q('#dp-much-t')!.textContent!.replace(/[\u2066-\u2069]/g, '')).toBe('Rs 1,675,157 for an order of Rs 1,200. Is that right?');
    await click('[data-door-back]');
    setInput(q('[data-door-seen]')!, '3000');
    await click('[data-door-checked]');
    await click('[data-settle-go]');
    await click('[data-door-much-yes]');
    expect(body(g)).toMatchObject({ door_paid: [{ order_id: 'O3', seen_minor: 300_000 }] });
  });

  it('too little in the account cannot be checked, and it says by how much; without a number neither', async () => {
    await open(harness({ riders: [rider({ door_payments: [pay({ reference: null })] })] }));
    await act_('there');
    const off = () => q('[data-door-checked]')!.getAttribute('aria-disabled');
    expect(off()).toBe('true');
    setInput(q('[data-door-ref]')!, '55');
    expect(off()).toBe('false');
    setInput(q('[data-door-seen]')!, '1190');
    expect(off()).toBe('true');
    expect(q('[data-door-low]')!.textContent).toBe('Rs 10 too little');
    await click('[data-door-back]');
    expect(q('[data-door="open"]')).not.toBeNull();
  });

  // ⚠️ 12r QA R-19 (05 DB-3): the card code's rule is told where she types it, before "Checked"
  it.each([
    ['en', 'The card code is 6 letters or digits'],
    ['ur', 'کارڈ کوڈ 6 حروف یا ہندسوں کا ہوتا ہے'],
  ] as const)('(%s) [R-19] a card code that is not 6 letters or digits cannot be checked, and it says why', async (lang, words) => {
    await open(harness({ card: true, riders: [rider({ door_dues: [{ mode_ids: ['jazz', 'card'], due_minor: 120_000 }, { mode_ids: ['cash'], due_minor: 132_000 }], door_payments: [pay({ mode_id: 'card', reference: '4471' })] })] }));
    act(() => setLanguage(lang));
    await act_('there');
    const off = () => q('[data-door-checked]')!.getAttribute('aria-disabled');
    expect(q('[data-door-number]')!.textContent).toBe(words);
    expect(off()).toBe('true');
    setInput(q('[data-door-ref]')!, '');
    expect(q('[data-door-number]')).toBeNull(); // nothing typed yet is no wrong number
    setInput(q('[data-door-ref]')!, ' h94931 ');
    expect(q('[data-door-number]')).toBeNull();
    expect(off()).toBe('false');
    await click('[data-door-mode="jazz"]');
    setInput(q('[data-door-ref]')!, '55'); // a wallet number has no such rule
    expect(q('[data-door-number]')).toBeNull();
  });

  it('[R-19] typed by hand under Change: Settle waits and names the order; a refusal of the hub about the number names it too', async () => {
    const h = harness({
      card: true,
      riders: [rider({ door_dues: [{ mode_ids: ['card'], due_minor: 120_000 }, { mode_ids: ['cash'], due_minor: 132_000 }], door_payments: [] })],
      command: (type) => (type === 'SettleRider' ? { ok: false, error: { kind: 'api', code: 'PAYMENT_REFERENCE_INVALID', status: 422, details: { pattern: '^[A-Z0-9]{6}$', order_id: 'O3' } } } : { ok: true, data: {} }),
    });
    await open(h);
    await click('[data-settle-row="O3"] [data-settle-fix]');
    await click('[data-settle-door-mode="card"]');
    setInput(q('[data-settle-door-ref]')!, '4471');
    typeAmount('0');
    expect(q('[data-settle-need]')!.textContent).toBe('D3: The card code is 6 letters or digits');
    expect(goOff()).toBe('true');
    setInput(q('[data-settle-door-ref]')!, '447100');
    expect(goOff()).toBe('false');
    await click('[data-settle-go]');
    expect(q('[data-settle] [role="alert"]')!.textContent).toBe('D3: The card code is 6 letters or digits');
    setInput(q('[data-settle-door-ref]')!, '447101');
    expect(q('[data-settle] [role="alert"]')).toBeNull(); // R-26 (1): corrected, so the old refusal goes
  });

  it('Not there → he brings the cash price; Check again takes it back', async () => {
    const h = harness({ riders: [rider()] });
    await open(h);
    await act_('not_there');
    expect(q('[data-door-not-there]')!.textContent).toBe('JazzCash was not there: Faisal brings cash');
    expect(should()).toContain('1,320');
    await click('[data-door-again]');
    expect(q('[data-door-act="there"]')).not.toBeNull();
    await act_('not_there');
    typeAmount('1320');
    await click('[data-settle-go]');
    expect(body(h)).toMatchObject({ given_minor: 132_000, door_payments_seen: ['P1'] });
    expect(body(h)).not.toHaveProperty('door_paid');
  });

  it('Check later leaves it out; one still OUT is marked Delivered (#3) first, once', async () => {
    let refuse = true;
    const h = harness({ riders: [rider({ state: 'out', delivered_at: null }, { floats: faisal.floats })], command: (type) => (type === 'SettleRider' && refuse ? { ok: false, error: { kind: 'network' } } : { ok: true, data: { short_minor: 0 } }) });
    await open(h);
    expect(q('[data-door]')).toBeNull(); // first: delivered or came back
    await click('[data-settle-stop="delivered"]');
    await act_('later');
    typeAmount('2000');
    await click('[data-settle-go]');
    refuse = false;
    await click('[data-settle-go]');
    expect(h.commands.map((c) => c.type)).toEqual(['MarkDeliveryDelivered', 'SettleRider', 'SettleRider']);
    expect(h.commands[0]!.payload).toEqual({ order_id: 'O3', trip_id: 'T1' });
    expect(body(h)).toMatchObject({ order_ids: ['O5'], given_minor: 200_000 });
  });

  it('an earlier trip of a rider who said nothing: "Did Faisal take cash for D3?"; No → ticked; Yes → his cash', async () => {
    const h = harness({ riders: [rider({ door_payments: [pay({ trip_id: 'T0', state: 'unmatched' })] })] });
    await open(h);
    const ask = async () => {
      await act_('there');
      await click('[data-door-checked]');
    };
    await ask();
    expect(q('[data-door-cash]')!.textContent).toContain('Did Faisal take cash for D3?');
    expect(goOff()).toBe('true');
    await click('[data-door-cash-yes]');
    expect(should()).toContain('1,320');
    // ⚠️ 12r QA R-20: she found it and he has the cash too: the customer may have paid twice; "was not there" is wrong
    expect(q('[data-settle-row="O3"]')!.textContent).toContain('Faisal has the cash. The earlier JazzCash Rs 1,200 stays in Door payments');
    expect(q('[data-door-not-there]')).toBeNull();
    await click('[data-door-again]');
    await ask();
    await click('[data-door-cash-no]');
    expect(q('[data-door-cash]')).toBeNull();
    await click('[data-settle-go]');
    expect(body(h)).toMatchObject({ door_paid: [{ order_id: 'O3', door_payment_id: 'P1', rider_took_cash: false }] });
  });

  it('he said cash: the earlier payment only says that it stays; no second one is typed beside it', async () => {
    await open(harness({ riders: [rider({ rider_said: 'cash', door_payments: [pay({ trip_id: 'T0', state: 'unmatched' })] })] }));
    expect(q('[data-door-stays="P1"]')!.textContent).toContain('Faisal said cash');
    expect(q('[data-door-act]')).toBeNull();
    expect(should()).toContain('1,320');
    await click('[data-settle-row="O3"] [data-settle-fix]');
    expect(q('[data-settle-door-mode]')).toBeNull();
  });

  it.each([['en', 'Picture not sent yet'], ['ur', 'تصویر ابھی نہیں پہنچی']] as const)('(%s) [R-58] PH-2: his phone still has to send the picture: said on the row and at the check, never "no picture"', async (lang, words) => {
    setLanguage(lang);
    await open(harness({ riders: [rider({ door_payments: [pay({ reference: null, has_photo: false, photo_due: true })] })] }));
    expect(q('[data-door-payment="P1"]')!.textContent).toContain(words);
    expect(q('[data-door-payment="P1"]')!.textContent).not.toContain(fill(t('ds.door.none'), { mode: 'JazzCash' }));
    expect(q('[data-door-act="picture"]')).toBeNull();
    await act_('there');
    expect(q('[data-door-picture-none]')!.textContent).toBe(words);
  });

  it('[R-79] the picture comes while the check stands open: the window shows it, what she typed stays', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const url = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const due = pay({ reference: null, has_photo: false, photo_due: true });
    const o = { riders: [rider({ door_payments: [due] })], photo: async () => new Blob(['x']) };
    await open(harness(o));
    await act_('there');
    setInput(q('[data-door-ref]')!, '55');
    expect(q('[data-door-picture-none]')).not.toBeNull();
    o.riders = [rider({ door_payments: [{ ...due, has_photo: true, photo_due: false }] })];
    await act(async () => void vi.advanceTimersByTime(15_000));
    await flush(8);
    expect(q('[data-door-check] [data-door-picture]')).not.toBeNull();
    expect((q('[data-door-ref]') as HTMLInputElement).value).toBe('55');
    url.mockRestore();
    vi.useRealTimers();
  });

  it('the picture is read with the session; one that is gone says so', async () => {
    const make = URL.createObjectURL;
    const drop = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:pic';
    URL.revokeObjectURL = () => {};
    try {
      for (const [blob, sel] of [[new Blob(['x']), '[data-door-picture]'], [null, '[data-door-picture-none]']] as const) {
        const h = harness({ riders: [rider()] });
        const asked: string[] = [];
        Object.assign(h.shell.api, { doorPhoto: async (id: string) => (asked.push(id), blob) });
        await open(h);
        await act_('picture');
        await flush();
        expect(asked).toEqual(['P1']);
        expect(q(sel)).not.toBeNull();
        if (blob === null) expect(q(sel)!.textContent).toBe('Picture not available');
        await click('[data-door-back]');
        expect(q('[data-settle]')).not.toBeNull();
        m!.unmount();
      }
    } finally {
      URL.createObjectURL = make;
      URL.revokeObjectURL = drop;
    }
  });

  it('more than is due: which order is it for? A came-back one, a ticked one or "I don\'t know"; then the settle', async () => {
    const back = { order_id: 'O9', trip_id: 'T1', token_label: 'D9', area_name: 'Old Town', reason: 'refused', bag: 'here' as const, cash_due_minor: 174_000 };
    const h = harness({ riders: [rider({}, { came_back: [back] })] });
    await open(h);
    await act_('there');
    await click('[data-door-checked]');
    typeAmount('1740');
    await click('[data-settle-go]');
    expect(h.commands).toEqual([]);
    expect(q('[role="dialog"]')!.textContent).toContain('Which order is this Rs 1,740 for?');
    expect([...document.querySelectorAll('[data-extra]')].map((x) => x.getAttribute('data-extra'))).toEqual(['O9', 'O3', 'unknown']);
    await click('[data-extra="unknown"]');
    await click('[data-extra-save]');
    expect(q('[data-settle-extra-for]')!.textContent).toContain('no order named');
    await click('[data-settle-extra-change]');
    await click('[data-extra="O9"]');
    await click('[data-extra-save]');
    expect(q('[data-settle-extra-for]')!.textContent).toContain('Extra Rs 1,740 is for D9');
    await click('[data-settle-go]');
    expect(body(h)).toMatchObject({ given_minor: 174_000, extra_for: [{ order_id: 'O9', amount_minor: 174_000 }] });
  });

  it('He has no cash: a short of all of it, with a reason, to a manager', async () => {
    const h = harness({ command: () => ({ ok: true, data: { pending: { alert_id: 'AL1' } } }) });
    await open(h);
    expect(goOff()).toBe('true');
    await click('[data-settle-no-cash]');
    expect(q('[data-settle-verdict]')!.textContent).toContain('Short by');
    await click('[data-settle-reason="lost"]');
    await click('[data-settle-go]');
    expect(body(h)).toMatchObject({ given_minor: 0, short_reason_code: 'lost' });
  });

  it('refused as changed: what is new is shown, what she typed stays; a used number and an old card code are told', async () => {
    let now = rider({ door_payments: [] });
    let reply: unknown = { ok: false, error: { kind: 'api', code: 'DELIVERY_NOT_SETTLEABLE', status: 409, details: { order_id: 'O3', state: 'delivered', blocker: 'door_payment_changed' } } };
    const h = harness({ riders: () => [now], command: () => reply });
    await open(h);
    typeAmount('1320');
    now = rider();
    await click('[data-settle-go]');
    await flush();
    expect(q('[data-settle] [role="alert"]')!.textContent).toContain(t('errors.door_payment_changed'));
    expect(q('[data-door="open"]')).not.toBeNull();
    expect((q('[data-settle-typed]') as HTMLInputElement).value).toBe('1320');
    typeAmount('0');
    await act_('there');
    await click('[data-door-checked]');
    reply = { ok: false, error: { kind: 'api', code: 'DELIVERY_NOT_SETTLEABLE', status: 409, details: { order_id: 'O3', state: 'delivered', blocker: 'door_payment_invalid', reason: 'duplicate_reference' } } };
    await click('[data-settle-go]');
    expect(q('[data-settle] [role="alert"]')!.textContent).toContain(t('ds.err.duplicate_reference'));
    reply = { ok: true, data: { short_minor: 0, card_code_used_before: ['O3'] } };
    await click('[data-settle-go]');
    expect(q('[data-settle-card-used]')!.textContent).toContain('D3');
  });

  it("the rider's own sheet lists what is not checked yet, with its age", async () => {
    const h = harness({ riders: [rider()] });
    m = mount();
    m.render(
      <ShellContext.Provider value={h.shell}>
        <DeskRiders />
      </ShellContext.Provider>,
    );
    await flush();
    await click('[data-rider-row="S_F"]');
    expect(q('[data-rd-door="P1"]')!.textContent).toMatch(/^Not checked yet: JazzCash Rs 1,200, since /);
  });
});

// ⚠️ 12r QA R-09 (12 v1.10 §8 "Refused items", CH-5, 12-Q34, test 58): the customer took the order, but not one dish of it.
// D48 = 1 Handi, D49 = 2 Handi, Rs 1,740 each: one of D49 refused and approved, Kashif brings 1,740 + 1,740.
describe('[12r R-09] Refused an item in the settle', () => {
  type Pending = NonNullable<SeatingLine['pending_comp']>;
  const lineOf = (order_item_id: string, over: Partial<SeatingLine>): SeatingLine =>
    ({ order_item_id, item_id: 'I_HANDI', name: 'QA Handi', line_kind: 'item', parent_order_item_id: null, quantity: 1, units: 1, live_units: 1, comped_units: 0, sale_unit: 'piece', return_of: null, served_from_zone_id: null, weight: null, billed_minor: 174_000, refundable_minor: 174_000, pending_comp: null, ...over }) as unknown as SeatingLine;
  const base = faisal.deliveries[0]!;
  function world(o: { state?: 'out' | 'delivered'; door?: boolean; comp?: Resolution; answer?: (type: string) => unknown; elsewhere?: boolean } = {}) {
    const w = { state: o.state ?? ('delivered' as 'out' | 'delivered'), pending: null as Pending | null, comped: 0 };
    const due = () => 348_000 - w.comped * 174_000;
    const wallet = () => 315_000 - w.comped * 157_500;
    let requests: unknown[] = [];
    const h = harness({
      myRequests: () => requests as never,
      ...(o.comp === undefined ? {} : { comp: o.comp }),
      riders: () => [
        {
          ...faisal,
          floats: [],
          deliveries: [
            { ...base, order_id: 'O48', token_label: 'D48', cash_due_minor: 174_000, door_dues: [{ mode_ids: ['jazz'], due_minor: 157_500 }] },
            { ...base, order_id: 'O49', token_label: 'D49', state: w.state, cash_due_minor: due(), door_dues: [{ mode_ids: ['jazz'], due_minor: wallet() }], door_payments: o.door === true ? [{ door_payment_id: 'DP1', trip_id: 'T1', state: 'live', mode_id: 'jazz', shown_minor: 315_000, reference: 'JC1', has_photo: false }] : [] },
          ],
        },
      ],
      orders: () => [
        { order_id: 'O49', billed: false, lines: [lineOf('L49', { quantity: 2, units: 2, live_units: 2, comped_units: w.comped, pending_comp: w.pending }), lineOf('LCH', { item_id: 'IT_DELIVERY', name: 'Delivery charge' })] },
        { order_id: 'O49B', billed: false, lines: [lineOf('LADD', { name: 'Naan' })] },
      ],
      command: (type, p) => {
        const own = o.answer?.(type);
        if (own !== undefined) return own;
        if (type === 'MarkDeliveryDelivered') w.state = 'delivered';
        if (type === 'CompLine') {
          w.pending = { alert_id: 'AC1', units: 1, value_minor: 174_000 } as Pending;
          return { ok: true, data: { pending: true, alert_id: 'AC1', value_minor: 174_000 } };
        }
        if (type === 'SettleRider' && w.pending !== null) return { ok: false, error: { kind: 'api', code: 'DELIVERY_NOT_SETTLEABLE', status: 409, details: { order_id: 'O49', state: 'delivered', blocker: 'comp_pending' } } };
        return { ok: true, data: { settlement_id: p['settlement_id'], short_minor: 0, extra_minor: 0 } };
      },
    });
    const answer = async (yes: boolean) => {
      w.pending = null;
      if (yes) w.comped = 1;
      if (o.elsewhere !== true) requests = [{ ...row('AC1', yes ? 'approved' : 'rejected'), kind: 'comp' }];
      act(() => requestClosed('AC1'));
      await flush(8);
    };
    /** another counter asks */
    const askElsewhere = () => (w.pending = { alert_id: 'AC1', units: 1, value_minor: 174_000 } as Pending);
    return { h, answer, askElsewhere };
  }
  const refuse = async () => {
    await click('[data-settle-row="O49"] [data-settle-fix]');
    await click('[data-settle-row="O49"] [data-settle-refused]');
    await click('[data-refused-item="L49"]');
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.chips .chip')][0]!.click());
    act(() => document.querySelector<HTMLButtonElement>('.dlg__f .btn--primary, .dlg .btn--primary')!.click());
    await flush(8);
  };
  const should = () => q('[data-settle-should]')!.textContent;

  it('lists the dishes of the whole order, never the delivery charge; the manager says yes → 1,740 + 1,740, settled with short 0', async () => {
    const { h, answer } = world();
    await open(h);
    expect(should()).toContain('5,220');
    typeAmount('3480');
    await click('[data-settle-row="O49"] [data-settle-fix]');
    await click('[data-settle-row="O49"] [data-settle-refused]');
    expect([...document.querySelectorAll('[data-refused-item]')].map((x) => x.getAttribute('data-refused-item'))).toEqual(['L49', 'LADD']);
    expect(q('[data-refused="O49"]')!.textContent).toContain(t('ds.ref.q'));
    expect(q('[data-refused="O49"]')!.textContent).toContain(t('dc.came_back')); // the whole order refused is another thing
    await click('[data-settle-row="O49"] [data-settle-fix]');
    await refuse();
    expect(h.commands.find((c) => c.type === 'CompLine')!.payload).toMatchObject({ order_item_id: 'L49', units: 1 });
    expect(q('[data-settle-row="O49"] [data-alert="AC1"]')).not.toBeNull(); // the order says so, Change open or not
    expect((q('[data-settle-typed]') as HTMLInputElement).value).toBe('3480'); // what she counted stays
    await answer(true);
    expect(q('[data-alert="AC1"]')).toBeNull();
    expect(should()).toContain('3,480');
    expect(q('[data-settle-verdict]')!.textContent).toContain(t('ds.exact'));
    await click('[data-settle-go]');
    expect(h.commands.find((c) => c.type === 'SettleRider')!.payload).toMatchObject({ order_ids: ['O48', 'O49'], given_minor: 348_000 });
    expect(h.commands.find((c) => c.type === 'SettleRider')!.payload).not.toHaveProperty('short_reason_code');
    expect(q('[data-settle-done]')).not.toBeNull();
  });

  it.each(['en', 'ur'] as const)('(%s) the request is open and she settles: refused in words, the count stays', async (lang) => {
    const { h } = world();
    await open(h);
    act(() => setLanguage(lang));
    await refuse();
    typeAmount('5220');
    await click('[data-settle-go]');
    const said = q('[data-settle] [role="alert"]')!.textContent!;
    expect(said).toContain('D49');
    expect(said).toContain(t('errors.comp_pending'));
    expect(said).not.toContain(t('errors.UNKNOWN'));
    expect((q('[data-settle-typed]') as HTMLInputElement).value).toBe('5220');
  });

  it('the manager says no: the card goes, the price stays, the dish can be asked again', async () => {
    const { h, answer } = world();
    await open(h);
    await refuse();
    await answer(false);
    expect(q('[data-alert="AC1"]')).toBeNull();
    expect(should()).toContain('5,220');
    await click('[data-settle-row="O49"] [data-settle-refused]');
    expect(q('[data-refused-item="L49"]')).not.toBeNull();
  });

  // ⚠️ 12r QA R-27: what stands there says what is true now
  it.each([true, false])('[R-27] Settle was refused while it waited, then the manager answers (yes: %s): that line goes, and a no is told at the order', async (yes) => {
    const { h, answer } = world();
    await open(h);
    await refuse();
    typeAmount('5220');
    await click('[data-settle-go]');
    expect(q('[data-settle] [role="alert"]')!.textContent).toContain(t('errors.comp_pending'));
    await answer(yes);
    expect(document.querySelector('[data-settle]')!.textContent).not.toContain(t('errors.comp_pending'));
    expect(q('[data-settle-row="O49"] [data-refused-no]')?.textContent).toBe(yes ? undefined : t('pass.manager_rejected'));
    if (yes) return;
    await click('[data-settle-row="O49"] [data-settle-refused]');
    await click('[data-refused-item="L49"]');
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.chips .chip')][0]!.click());
    act(() => document.querySelector<HTMLButtonElement>('.dlg__f .btn--primary, .dlg .btn--primary')!.click());
    await flush(8);
    expect(q('[data-refused-no]')).toBeNull(); // asked again
  });

  it('[R-27] asked on another counter while this settle is open: after the refusal the request shows, and the line goes with its answer', async () => {
    const { h, answer, askElsewhere } = world({ elsewhere: true });
    await open(h);
    askElsewhere();
    typeAmount('5220');
    await click('[data-settle-go]');
    await flush(8);
    expect(q('[data-settle-row="O49"] [data-alert="AC1"]')).not.toBeNull();
    await answer(false);
    expect(document.querySelector('[data-settle]')!.textContent).not.toContain(t('errors.comp_pending'));
    expect(q('[data-refused-no]')).toBeNull(); // not her request: only that nothing waits
  });

  // ⚠️ 12r QA R-84: the same for a payment typed by hand in the row
  it.each([false, true])('[R-84] a payment typed by hand, then a free dish: the amount the screen filled in goes, the number stays; what she typed herself stays (typed: %s)', async (typed) => {
    const { h, answer } = world();
    await open(h);
    await click('[data-settle-row="O49"] [data-settle-fix]');
    await click('[data-settle-door-mode="jazz"]');
    const seen = () => q('[data-settle-door-seen]') as HTMLInputElement;
    expect(seen().value).toBe('3150');
    setInput(q('[data-settle-door-ref]')!, 'QA3102');
    if (typed) for (const x of ['', '3150']) setInput(seen(), x);
    await click('[data-settle-row="O49"] [data-settle-refused]');
    await click('[data-refused-item="L49"]');
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.chips .chip')][0]!.click());
    act(() => document.querySelector<HTMLButtonElement>('.dlg__f .btn--primary, .dlg .btn--primary')!.click());
    await flush(8);
    await answer(true);
    if (q('[data-settle-door-seen]') === null) await click('[data-settle-row="O49"] [data-settle-fix]');
    expect((q('[data-settle-door-ref]') as HTMLInputElement).value).toBe('QA3102');
    expect(seen().value).toBe(typed ? '3150' : '');
    typeAmount('1740');
    const settled = () => h.commands.filter((c) => c.type === 'SettleRider');
    if (!typed) {
      await click('[data-settle-go]');
      expect(settled()).toEqual([]);
      expect(document.querySelector('[data-settle]')!.textContent).toContain(t('ds.need.door_amount'));
      setInput(seen(), '1575');
    }
    await click('[data-settle-go]');
    expect(settled().at(-1)!.payload['door_paid']).toEqual([{ order_id: 'O49', mode_id: 'jazz', reference: 'QA3102', seen_minor: typed ? 315_000 : 157_500 }]);
  });

  it('paid by JazzCash, 3,150 on his phone: after the yes the account must show 1,575 only', async () => {
    const { h, answer } = world({ door: true });
    await open(h);
    await refuse();
    await answer(true);
    await click('[data-settle-row="O49"] [data-door-act="there"]');
    expect((q('[data-door-seen]') as HTMLInputElement).value).toBe(''); // DP-5, second round (R-27): not his old 3,150
    expect(q('[data-door-low]')).toBeNull(); // nothing typed is not "too little"
    expect(q('[data-door-checked]')!.getAttribute('aria-disabled')).toBe('true');
    setInput(q('[data-door-seen]')!, '1575');
    expect(q('[data-door-low]')).toBeNull();
    await click('[data-door-checked]');
    expect(should()).toContain('1,740');
    typeAmount('1740');
    await click('[data-settle-go]');
    expect(h.commands.find((c) => c.type === 'SettleRider')!.payload).toMatchObject({ given_minor: 174_000, door_paid: [{ order_id: 'O49', door_payment_id: 'DP1', seen_minor: 157_500 }] });
  });

  it('still OUT: first Delivered; then her Delivered goes to the hub (#3) before the dishes show', async () => {
    const { h } = world({ state: 'out' });
    await open(h);
    await click('[data-settle-row="O49"] [data-settle-fix]');
    expect(q('[data-settle-refused]')).toBeNull();
    expect(q('[data-settle-refused-first]')!.textContent).toBe(t('ds.ref.first'));
    await click('[data-settle-row="O49"] [data-settle-stop="delivered"]');
    expect(h.commands).toEqual([]);
    await click('[data-settle-row="O49"] [data-settle-refused]');
    await flush(8);
    expect(h.commands).toEqual([{ type: 'MarkDeliveryDelivered', payload: { order_id: 'O49', trip_id: 'T1' } }]);
    expect(q('[data-refused-item="L49"]')).not.toBeNull();
  });

  it('#3 refused: said in words, no dishes; not offered on a paid order or without the right to give a dish free', async () => {
    const { h } = world({ state: 'out', answer: (type) => (type === 'MarkDeliveryDelivered' ? { ok: false, error: { kind: 'api', code: 'DELIVERY_STATE_CHANGED', status: 409, details: {} } } : undefined) });
    await open(h);
    await click('[data-settle-row="O49"] [data-settle-stop="delivered"]');
    await click('[data-settle-row="O49"] [data-settle-fix]');
    await click('[data-settle-row="O49"] [data-settle-refused]');
    expect(q('[data-settle] [role="alert"]')!.textContent).toContain('D49');
    expect(q('[data-refused-item]')).toBeNull();
    m?.unmount();
    await open(world({ comp: { grant: 'not_granted' } }).h);
    await click('[data-settle-row="O49"] [data-settle-fix]');
    expect(q('[data-settle-refused]')).toBeNull();
    m?.unmount();
    await open(harness());
    await click('[data-settle-row="O5"] [data-settle-fix]');
    expect(q('[data-settle-refused]')).toBeNull();
  });
});

describe('[12r v0.12 SW-3, SW-4] the rider app off', () => {
  const pay = { door_payment_id: 'DP1', trip_id: 'T1', state: 'live' as const, mode_id: 'jazz', shown_minor: 132_000, reference: 'R1', has_photo: false };
  const change = (p: Partial<RiderCash['deliveries'][number]>): RiderCash => ({ ...faisal, deliveries: faisal.deliveries.map((d) => (d.order_id === 'O3' ? { ...d, ...p } : d)) });
  const back = (bag: 'here' | 'waiting' | null) => ({ order_id: 'O6', trip_id: 'T1', token_label: 'D6', area_name: 'University Road', reason: 'refused', bag, cash_due_minor: 100_000 });
  const out = { ...faisal, deliveries: faisal.deliveries.map((d) => ({ ...d, state: 'out' as const })) };

  it('the settle asks nothing about the stops and offers nothing new; #8 is sent as before the rider app', async () => {
    const h = harness({ app: false, riders: [{ ...out, came_back: [back('here')] }] });
    await open(h);
    expect(document.body.textContent).toContain('Still marked out. Settling marks it delivered.');
    act(() => q('[data-settle-fix="O3"]')?.click());
    expect(q('[data-refused], [data-stop], [data-bag], [data-door-ask], [data-no-cash]')).toBeNull();
  });

  it.each([
    ['a payment at the door', change({ door_payments: [pay] })],
    ['extra cash named for an order', change({ extra_minor: 5_000 })],
    ['a bag nobody answered', { ...faisal, came_back: [back('waiting')] }],
  ])('%s is still open: the settle that knows it, and it stays when that is done', async (_, r) => {
    let now: RiderCash = r;
    /** the settle as it opens, and after Q2 says that nothing is open any more */
    const seen = async (app: boolean, first: RiderCash) => {
      now = first;
      const h = harness({ app, riders: () => [now] });
      await open(h);
      const before = q('.dl-settle-dlg')!.innerHTML;
      now = faisal;
      await act(async () => h.shell.live.frame({ type: 'delivery_board_changed', bill_keys: ['delivery:O3'] } as never));
      await flush();
      const after = q('.dl-settle-dlg')!.innerHTML;
      m!.unmount();
      return [before, after];
    };
    const off = await seen(false, r);
    expect(off).toEqual(await seen(true, r));
    expect(off[1]).not.toBe((await seen(false, faisal))[1]);
  });

  it('his sheet: an answered bag is one plain line without Change; a waiting one is still asked', async () => {
    const h = harness({ app: false, riders: [{ ...faisal, came_back: [back('here')] }] });
    m = mount();
    m.render(<ShellContext.Provider value={h.shell}><DeskRiders /></ShellContext.Provider>);
    await flush();
    act(() => q('[data-rider-row="S_F"]')!.click());
    expect(q('[data-rd-back="O6"]')!.textContent).toBe('D6University RoadCame back');
    m.unmount();
    m = mount();
    m.render(<ShellContext.Provider value={harness({ app: false, riders: [{ ...faisal, came_back: [back('waiting')] }] }).shell}><DeskRiders /></ShellContext.Provider>);
    await flush();
    act(() => q('[data-rider-row="S_F"]')!.click());
    expect(q('[data-bag="here"]')).not.toBeNull();
  });
});

// ⚠️ 05 v1.0.114 BD-5 (08e QA P9-75): a rider's delivery above the amount asks for the buyer's details at his settling, with
// the desk's own form and its Skip. With the rider app on: the same cases as `desk-settle.test.tsx`, and what only this settle has.
describe('[05 v1.0.114 BD-5; 12r v0.12 §8.1] a delivery that needs the buyer, at the settle with door payments', () => {
  const above: RiderCash = { ...faisal, deliveries: [{ ...faisal.deliveries[0]!, blocker: 'BUYER_ID_REQUIRED' }, faisal.deliveries[1]!, { ...faisal.deliveries[0]!, order_id: 'O7', token_label: 'D7', cash_due_minor: 0, blocker: 'BUYER_ID_REQUIRED' }] };
  const waived = new Set<string>();
  const bill = (order_id: string) => ({ bill_id: null, order_id, identifier: `DELIVERY ${order_id.replace('O', 'D')}`, currency: { code: 'PKR' }, as_of_seq: 1, open_requests: [], blocks: [], splits: [], buyer: { required: true, waived: waived.has(order_id), threshold_minor: 65_000 } });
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

  it('one that came back is not asked; the form comes before the stop is marked at the hub', async () => {
    waived.clear();
    const [d3, , d7] = above.deliveries;
    const h = harness({ riders: [{ ...above, deliveries: [{ ...d3!, state: 'out' }, { ...d7!, state: 'out' }] }], bill, command });
    await open(h);
    act(() => q('[data-settle-row="O3"] [data-settle-stop="delivered"]')!.click());
    act(() => q('[data-settle-row="O7"] [data-settle-stop="came_back"]')!.click());
    act(() => q('[data-settle-row="O7"] [data-settle-stop-reason="refused"]')!.click());
    expect(q('[data-settle-row="O7"] [data-settle-buyer]')).toBeNull();
    typeAmount('3320');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(q('.b5-dlg .tcode')!.textContent).toContain('D3');
    expect(h.commands).toHaveLength(0);
    act(() => byText('Skip').click());
    await flush();
    expect(q('.b5-dlg')).toBeNull();
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(h.commands.map((c) => c.type)).toEqual(['WaiveBuyerId', 'MarkDeliveryCameBack', 'SettleRider']);
  });

  it('a bill that cannot be read: nothing is sent, the count stays, and it says so', async () => {
    const h = harness({ riders: [above], bill: () => ({}) });
    await open(h);
    typeAmount('3320');
    act(() => q('[data-settle-go]')!.click());
    await flush();
    expect(h.commands).toHaveLength(0);
    expect(q('[data-settle] [role="alert"]')!.textContent).toBe(t('ds.err.no_answer'));
    expect((q('[data-settle-typed]') as HTMLInputElement).value).toBe('3320');
  });
});
