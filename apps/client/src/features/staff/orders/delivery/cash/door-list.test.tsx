import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage, t } from '../../../../../i18n';
import { fill } from '../../../../../i18n/en';
import { withShortDate } from '../../../../../i18n/token-label';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { requestClosed } from '../../../../alerts/request-closes';
import { DeskRiders } from './DeskRiders';
import { DoorReturnWatch } from './DoorReturnWatch';
import { doorAsks } from './door-asks';
import { doorError, listed, matches, needOf, type DoorPayment } from './door-list-model';
import type { RiderCash } from './model';

// 12r v0.10 §3.7a, §6.4 #17 / #19, §6.4a, §6.7a (12r-plan 4.6; frame DoorList): Rider cash → Door payments.

const NOW = 1_797_000_000_000;
const MIN = 60_000;
let n = 0;
const pay = (o: Partial<DoorPayment> = {}): DoorPayment => ({
  door_payment_id: `P${(n += 1)}`,
  order_id: 'O7',
  trip_id: 'T1',
  token_label: 'D7 2026-12-28',
  business_date: '2026-12-28',
  recorded_at: NOW - 60 * MIN,
  rider: { staff_id: 'S_O', name: 'Owais' },
  mode_id: 'jazz',
  shown_minor: 158_000,
  seen_minor: null,
  state: 'unmatched',
  reason: 'settled',
  owed_to: null,
  owed_minor: 0,
  source: 'rider',
  order_state: 'settled',
  reference: '0398 1120 54',
  customer_name: 'Omar',
  has_photo: false,
  returned: null,
  asked_alert_id: null,
  ...o,
});

describe('[12r §3.7a] what a payment needs', () => {
  it('by its state, what is owed and its order', () => {
    const of = (o: Partial<DoorPayment>) => needOf(pay(o));
    expect([of({}), of({ state: 'not_counted' }), of({ order_state: 'came_back' }), of({ order_state: 'cancelled' })]).toEqual(['return', 'return', 'return', 'return']);
    expect([of({ state: 'live', order_state: 'delivered' }), of({ order_state: 'delivered' }), of({ order_state: 'out' }), of({ order_state: 'waiting' })]).toEqual(['settle', 'settle', 'settle', 'settle']);
    expect([of({ state: 'settled', owed_minor: 20_000 }), of({ state: 'settled' }), of({ state: 'closed' })]).toEqual(['owed', 'done', 'done']);
  });
  it('what needs somebody first; found by number (spaces do not matter), order, customer or rider', () => {
    const [done, open] = [pay({ state: 'closed' }), pay()];
    expect(listed([done, open], '').map((x) => x.door_payment_id)).toEqual([open.door_payment_id, done.door_payment_id]);
    for (const q of ['03981120', '1120-54', 'd7', 'omar', 'OWAIS', ' ']) expect(matches(open, q), q).toBe(true);
    expect(matches(open, 'hina')).toBe(false);
  });
});

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  localStorage.clear();
  doorAsks.reload();
  setLanguage('en');
});
const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const click = async (sel: string) => {
  act(() => q(sel)!.click());
  await flush(8);
};
const type = (sel: string, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(q(sel)!, value);
    q(sel)!.dispatchEvent(new Event('input', { bubbles: true }));
  });

/** the hub's words on the approved return (§6.4a) */
const SLIP = { printed: true, token_label: 'D7 2026-12-28', to: 'rider', name: 'Bilal', cash_minor: 174_000 };
function harness(o: { app?: boolean; card?: boolean; mine?: boolean; asked?: boolean; payments?: () => DoorPayment[]; riders?: RiderCash[]; command?: (type: string, p: Record<string, unknown>) => unknown; allowed?: (p: string) => boolean; prices?: Record<string, number> } = {}) {
  const commands: Array<[string, Record<string, unknown>]> = [];
  const toasts: string[] = [];
  /** her requests in the hub */
  const states = new Map(o.asked === true ? [['AL1', 'pending']] : []);
  const shell = {
    device: { token: 'tok', id: 'DV1', type: 'cashier_kiosk' },
    me: { staff_id: 'S_DESK', display_name: 'Sana' },
    live: createLiveBus(),
    online: true,
    api: {
      query: async (path: string) => {
        if (path === '/queries/my-requests')
          return { ok: true, data: { requests: o.mine === false ? [] : [...states].map(([alert_id, state]) => ({ alert_id, kind: 'door_payment_return', state, close_reason: null, decision: null, answerer_name: null, raised_at: 1, waiting_ms: 0, ask_in_person: false, lock: { table_code: 'D7 2026-12-28', point_code: null, requester_name: null, device_name: null, kind_label_key: 'alert.door_payment_return.lock' }, waiting_for: ['Imran'] })) } };
        if (path.startsWith('/queries/rider-trail')) return { ok: true, data: { orders: [{ order_id: 'O8', token_label: 'D8', state: 'settled' }, { order_id: 'O9', token_label: 'D9', state: 'delivered' }] } };
        return { ok: true, data: { riders: o.riders ?? [] } };
      },
      page: async (path: string) =>
        path.startsWith('/queries/rider-trips')
          ? { ok: true, data: { data: { today: '2026-12-30', kept: false, trips: [{ trip_id: 'T8', rider: { staff_id: 'S_O', name: 'Owais' }, business_date: '2026-12-30', dispatched_at: NOW, orders: 2 }] }, next_cursor: null } }
          : path.includes('order_id=')
            ? { ok: true, data: { data: { payments: [], order_prices: o.prices ?? {} }, next_cursor: null } }
          : { ok: true, data: { data: { payments: (o.payments ?? (() => []))() }, next_cursor: null } },
      command: async (name: string, payload: Record<string, unknown>) => {
        commands.push([name, payload]);
        const r = (o.command?.(name, payload) ?? { ok: true, data: name === 'CloseDoorPayment' ? { pending: { alert_id: 'AL1' }, to: 'rider', cash_minor: 174_000, rider_name: 'Bilal' } : { ...SLIP, changed: true } }) as { ok: boolean; data?: { pending?: { alert_id: string } } };
        if (name === 'CloseDoorPayment' && r.data?.pending !== undefined) states.set(r.data.pending.alert_id, 'pending');
        if (name === 'WithdrawRequest') states.delete(String(payload['alert_id']));
        return r;
      },
      doorPhoto: async () => null,
    },
    permissions: { allowed: o.allowed ?? (() => true) },
    config: { subscribe: () => () => {}, snapshot: () => ({ delivery: { rider_app_enabled: o.app ?? true }, billing: { payment_modes: [{ mode_id: 'cash', name: 'Cash', payment_class: 'cash', kind: 'cash', is_active: true, sort_order: 1 }, { mode_id: 'jazz', name: 'JazzCash', payment_class: 'digital', kind: 'wallet', is_active: true, sort_order: 2 }, ...(o.card === true ? [{ mode_id: 'card', name: 'Card', payment_class: 'digital', kind: 'card', is_active: true, sort_order: 3 }] : [])] } }) },
    clock: { nowMs: () => NOW, utcOffsetMs: 5 * 60 * MIN },
    toasts: { show: (x: { text: string }) => toasts.push(x.text), current: () => null, clear() {}, subscribe: () => () => {} },
    phone: false,
    portrait: false,
  } as unknown as Shell;
  const answer = async (s: string, id = 'AL1') => {
    states.set(id, s);
    act(() => requestClosed(id));
    await flush(12);
  };
  return { shell, commands, toasts, answer };
}
// ⚠️ 12r QA R-22 (§3.7a, planExtra): the refusal stays; it says what comes first
it.each([
  ['en', 'First match the payment of D12 in To verify. Then the cash goes back.'],
  ['ur', 'پہلے ”تصدیق باقی“ میں D12 کی ادائیگی ملائیں۔ پھر نقد واپس ہو گا۔'],
] as const)('[12r R-22] (%s) extra cash of an order whose wallet payment nobody has seen', (lang, text) => {
  setLanguage(lang);
  const said = doorError({ kind: 'api', status: 409, code: 'DELIVERY_STATE_CHANGED', details: { state: 'settled', reason: 'not_paid_without_it' } }, 'D12');
  setLanguage('en');
  expect(said.replace(/[\u2066-\u2069]/g, '')).toBe(text);
});

async function open(h: ReturnType<typeof harness>) {
  m = mount();
  m.render(
    <ShellContext.Provider value={h.shell}>
      <DeskRiders doorPayments />
      <DoorReturnWatch />
    </ShellContext.Provider>,
  );
  await flush(8);
  await click('[data-door-list-open]');
}
const row = (p: DoorPayment) => `[data-door-row="${p.door_payment_id}"]`;

it.each([
  ['en', "This drawer is Sana's — take cash on your own drawer, or ask for a handover", 'No answer from the hub — try again'],
  ['ur', 'یہ دراز Sana کا ہے — کیش اپنے دراز پر لیں، یا ان سے حوالے کرنے کو کہیں', null],
] as const)('[12r R-66, R-67] (%s) another person\'s drawer is named, in every window of a rider\'s cash; no answer says so', (lang, words, lost) => {
  setLanguage(lang);
  const said = doorError({ kind: 'api', status: 409, code: 'SHIFT_NOT_OPEN', details: { reason: 'drawer_of_other', staff_name: 'Sana' } });
  const none = doorError({ kind: 'network' });
  setLanguage('en');
  expect(said.replace(/[\u2066-\u2069]/g, '')).toBe(words);
  if (lost !== null) expect(none).toBe(lost);
});

describe('[12r 4.6] Door payments', () => {
  it('[SW-4] with the rider app off the row stands only while a payment still needs somebody, and offers no new one', async () => {
    let p = pay();
    const h = harness({ app: false, payments: () => [p] });
    await open(h);
    expect([q(row(p)) !== null, q('[data-door-nobody]')]).toEqual([true, null]);
    p = { ...p, state: 'closed' };
    m!.unmount();
    m = mount();
    m.render(<ShellContext.Provider value={h.shell}><DeskRiders doorPayments /></ShellContext.Provider>);
    await flush(8);
    expect(q('[data-door-list-open]')).toBeNull();
  });

  it('[R-79] "It came" stands open while the picture is on its way: read again every 15 s, the window shows it, what she typed stays', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let p = pay({ photo_due: true });
    await open(harness({ payments: () => [p] }));
    await click(`${row(p)} [data-door-act="came"]`);
    type('[data-door-ref]', '777');
    expect(q('[data-door-picture-none]')!.textContent).toBe(t('ds.pic.due'));
    p = { ...p, has_photo: true, photo_due: false };
    await act(async () => void vi.advanceTimersByTime(15_000));
    await flush(8);
    expect(q('[data-door-picture-none]')!.textContent).toBe(t('ds.pic.gone')); // asked for: this hub has no file
    expect((q('[data-door-ref]') as HTMLInputElement).value).toBe('777');
    vi.useRealTimers();
  });

  it.each(['en', 'ur'] as const)('(%s) It came → number and amount → a manager; it waits; approved with the list closed → the slip is printed and she is told', async (lang) => {
    setLanguage(lang);
    const p = pay();
    const h = harness({ payments: () => [p] });
    await open(h);
    expect(q(row(p))!.textContent).toContain('Omar');
    expect(q(row(p))!.textContent).toContain(t('dpay.why.cash'));
    await click(`${row(p)} [data-door-act="came"]`);
    expect([(q('[data-door-ref]') as HTMLInputElement).value, (q('[data-door-seen]') as HTMLInputElement).value]).toEqual(['0398 1120 54', '1580']);
    expect(document.querySelectorAll('[data-door-mode]').length).toBe(1); // never cash
    // QA R-40: a tap into the filled amount selects it; more than the order costs is said, never refused
    const box = q('[data-door-seen]') as HTMLInputElement;
    expect(q('[data-door-more]')).toBeNull();
    act(() => box.focus());
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 4]);
    type('[data-door-seen]', '1680');
    expect(q('[data-door-more]')!.textContent).toBe(fill(t('dpay.more_than'), { amount: 'Rs 100' }));
    expect(q('[data-door-ask]')!.getAttribute('aria-disabled')).toBe('false');
    type('[data-door-seen]', '1580');
    await click('[data-door-ask]');
    expect(h.commands).toEqual([['CloseDoorPayment', { target: { door_payment_id: p.door_payment_id }, mode_id: 'jazz', reference: '0398 1120 54', seen_minor: 158_000 }]]);
    expect(q('[data-door-asked="AL1"]')!.textContent).toContain('Imran');
    expect(q(row(p))).toBeNull(); // no second ask while it waits
    await click('[data-door-back]');
    await h.answer('approved');
    expect(h.commands[1]).toEqual(['PrintDoorReturnSlip', { alert_id: 'AL1' }]);
    const told = q('[data-door-answer="AL1"]')!.textContent; // v0.12: no toast that goes by itself, it stays until OK
    expect(told).toContain('1,740');
    expect(told).toContain('Bilal'); // the one the hub names, never the one who recorded it (Owais)
    expect(told).not.toContain('Owais');
    await click('[data-door-list-open]');
    expect(q('[data-door-list] [data-door-answer="AL1"]')!.textContent).toContain(t('dpay.slip.printed'));
    await click('[data-door-answer-ok]');
    expect(q('[data-door-answer]')).toBeNull();
  });

  it("the manager said whose it was: who gets it is read from the hub's row; no printer is told", async () => {
    let p = pay();
    const h = harness({ payments: () => [p], command: (name) => (name === 'CloseDoorPayment' ? { ok: true, data: { pending: { alert_id: 'AL1' }, to: null, cash_minor: 0, ask_whose: true, customer_minor: 158_000, rider_minor: 174_000 } } : { ok: true, data: { ...SLIP, printed: false, to: 'customer', name: null, cash_minor: 158_000 } }) });
    await open(h);
    await click(`${row(p)} [data-door-act="came"]`);
    await click('[data-door-ask]');
    p = { ...p, state: 'closed', returned: { at: NOW, alert_id: 'AL1', to_customer_minor: 158_000, to_rider_minor: 0 } };
    await h.answer('approved');
    expect(q('[data-door-answer]')!.textContent).toContain(`D7 · 28 Dec approved. Give Omar Rs 1,580${t('dpay.slip.none')}`);
    await click(`${row(p)} [data-door-act="slip"]`);
    expect(h.commands.at(-1)).toEqual(['PrintDoorReturnSlip', { alert_id: 'AL1' }]);
  });

  it('rejected: nothing is printed or given; Take the request back', async () => {
    const p = pay();
    const h = harness({ payments: () => [p] });
    await open(h);
    const ask = async () => {
      await click(`${row(p)} [data-door-act="came"]`);
      await click('[data-door-ask]');
    };
    await ask();
    await click('[data-door-take-back]');
    expect(h.commands.at(-1)).toEqual(['WithdrawRequest', { alert_id: 'AL1' }]);
    await ask();
    await h.answer('rejected');
    expect(q('[data-door-answer]')!.textContent).toContain('the manager said no');
    expect(h.commands.some(([c]) => c === 'PrintDoorReturnSlip')).toBe(false);
    expect(q(row(p))).not.toBeNull();
  });

  // ⚠️ 12r QA R-23: the old no beside the new yes read as two orders to Sana
  it('[R-23] asked again after a no: the old answer goes with the new ask; the answer of another payment stays', async () => {
    const [p, other] = [pay(), pay({ door_payment_id: 'P_OTHER', token_label: 'D8 2026-12-28' })];
    let n = 0;
    const h = harness({ payments: () => [p, other], command: (name) => (name === 'CloseDoorPayment' ? { ok: true, data: { pending: { alert_id: `AL${(n += 1)}` }, to: 'rider', cash_minor: 174_000, rider_name: 'Bilal' } } : { ok: true, data: SLIP }) });
    await open(h);
    const ask = async (x: DoorPayment) => {
      await click(`${row(x)} [data-door-act="came"]`);
      await click('[data-door-ask]');
    };
    const answers = () => [...document.querySelectorAll('[data-door-answer]')].map((x) => x.getAttribute('data-door-answer'));
    await ask(other);
    await h.answer('rejected', 'AL1');
    await ask(p);
    await h.answer('rejected', 'AL2');
    expect(answers()).toEqual(['AL2', 'AL1']);
    await h.answer('pending', 'AL3'); // the hub has not answered the next ask yet
    await ask(p);
    expect(answers()).toEqual(['AL1']);
    await h.answer('approved', 'AL3');
    expect(answers()).toEqual(['AL3', 'AL1']);
    expect(q('[data-door-answer="AL3"]')!.textContent).toContain('approved. Give Bilal Rs 1,740');
  });

  it('too much paid is given back without asking for the number; Rs 0 says that no cash goes', async () => {
    const p = pay({ state: 'settled', owed_minor: 20_000, owed_to: 'customer', seen_minor: 178_000, customer_name: 'Hina' });
    const h = harness({ payments: () => [p], command: (name) => (name === 'CloseDoorPayment' ? { ok: true, data: { pending: { alert_id: 'AL1' }, to: 'customer', cash_minor: 0 } } : { ok: false, error: { kind: 'api', code: 'DOOR_PAYMENT_NOT_FOUND', status: 404, details: {} } }) });
    await open(h);
    expect(q(`${row(p)} [data-door-act="give"]`)!.textContent).toBe('Give Hina Rs 200 back');
    await click(`${row(p)} [data-door-act="give"]`);
    expect(h.commands).toEqual([['CloseDoorPayment', { target: { door_payment_id: p.door_payment_id } }]]);
    await h.answer('approved');
    expect(q('[data-door-answer]')!.textContent).toContain('D7 · 28 Dec approved. No cash to give');
  });

  it('money of a rider: what he repaid on a charge that was taken off, and extra cash', async () => {
    const rider = { staff_id: 'S_O', name: 'Owais', out_since: null, out_now: 0, phone_has_trip: false, deliveries: [], came_back: [], floats: [], should_bring_minor: 0, short_today_minor: 0, receivables: [], give_back: [{ target: { receivable_id: 'R1' }, order_id: 'O5', token_label: 'D5', amount_minor: 50_000 }, { target: { extra_settlement_id: 'SE', order_id: 'O6' }, order_id: 'O6', token_label: 'D6', amount_minor: 10_000 }] } as RiderCash;
    const h = harness({ riders: [rider] });
    await open(h);
    expect(q('[data-door-own="R1"] button')!.textContent).toBe('Give Owais Rs 500 back');
    await click('[data-door-own="SE:O6"] button');
    expect(h.commands).toEqual([['CloseDoorPayment', { target: { extra_settlement_id: 'SE', order_id: 'O6' } }]]);
    expect(q('[data-door-own="SE:O6"]')).toBeNull();
    expect(q('[data-door-own="R1"]')).not.toBeNull();
  });

  it('Close with a note: a manager only', async () => {
    const p = pay();
    const h = harness({ payments: () => [p] });
    await open(h);
    await click(`${row(p)} [data-door-act="note"]`);
    expect(q('[data-door-note-save]')!.getAttribute('aria-disabled')).toBe('true');
    type('[data-door-note]', ' Test payment ');
    await click('[data-door-note-save]');
    expect(h.commands).toEqual([['ResolveDoorPayment', { door_payment_id: p.door_payment_id, note: 'Test payment' }]]);
    m!.unmount();
    await open(harness({ payments: () => [p], allowed: (x) => x !== 'close-shift-for-others' }));
    expect(q(`${row(p)} [data-door-act="note"]`)).toBeNull();
  });

  it('a payment nobody recorded: the trip, the order (not one still to settle), then what she found; a refusal is told', async () => {
    const h = harness({ command: () => ({ ok: false, error: { kind: 'api', code: 'PAYMENT_REFERENCE_DUPLICATE', status: 409, details: { identifier: 'D3 2026-12-21' } } }) });
    await open(h);
    await click('[data-door-nobody]');
    await click('[data-find-trip="T8"]');
    await click('[data-find-order="O9"]');
    expect(q('[data-door-found]')).toBeNull();
    await click('[data-find-order="O8"]');
    type('[data-door-ref]', '777');
    type('[data-door-seen]', '1580');
    await click('[data-door-ask]');
    expect(h.commands[0]![1]).toEqual({ target: { door_payment_id: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/), order_id: 'O8', trip_id: 'T8' }, mode_id: 'jazz', reference: '777', seen_minor: 158_000 });
    expect(q('[data-door-found] [role="alert"]')!.textContent).toBe('This number already counts for D3 · 21 Dec.');
  });

  it('[QA R-51] while it waits, its row has the customer and the amount she typed; an order without any payment shows the rider', async () => {
    const h = harness({ payments: () => [pay({ order_id: 'O8', state: 'settled' })] });
    await open(h);
    await click('[data-door-nobody]');
    await click('[data-find-trip="T8"]');
    await click('[data-find-order="O8"]');
    type('[data-door-ref]', '777');
    type('[data-door-seen]', '1580');
    await click('[data-door-ask]');
    expect(q('[data-door-asked="AL1"]')!.textContent).toContain('Omar');
    expect(q('[data-door-asked="AL1"] .money')!.textContent).toBe('Rs 1,580');
  });

  it.each([
    ['en', 'Rs 1,675,157 for an order of Rs 1,575. Is that right?', 'Correct it', 'Yes, that much came'],
    ['ur', 'Rs 1,575 کے آرڈر کے Rs 1,675,157۔ کیا یہ درست ہے؟', 'درست کریں', 'جی، اتنے ہی آئے'],
  ] as const)('[R-40, R-65] (%s) nobody recorded it: compared with the order; more than double is asked once, then goes to the manager', async (lang, words, fix, yes) => {
    const h = harness({ prices: { jazz: 157_500, cash: 174_000 } });
    await open(h);
    act(() => setLanguage(lang));
    await click('[data-door-nobody]');
    await click('[data-find-trip="T8"]');
    await click('[data-find-order="O8"]');
    type('[data-door-ref]', '777');
    type('[data-door-seen]', '1675');
    expect(q('[data-door-more]')!.textContent).toContain('Rs 100');
    type('[data-door-seen]', '1675157');
    await click('[data-door-ask]');
    expect(h.commands).toEqual([]);
    const sheet = q('[data-door-much-yes]')!.closest('.dlg')!;
    expect(sheet.querySelector('h2')!.textContent!.replace(/[\u2066-\u2069]/g, '')).toBe(words);
    expect([...sheet.querySelectorAll('.dlg__f button')].map((b) => b.textContent)).toEqual([fix, yes]);
    await click('[data-door-back]');
    expect((q('[data-door-seen]') as HTMLInputElement).value).toBe('1675157'); // nothing she typed is gone
    await click('[data-door-ask]');
    await click('[data-door-much-yes]');
    expect(h.commands[0]![1]).toMatchObject({ seen_minor: 167_515_700 });
  });

  it('[R-65] every tap into the amount box selects all of it, also when it has the focus', async () => {
    await open(harness({ payments: () => [pay()] }));
    await click('[data-door-act="came"]');
    const box = q('[data-door-seen]') as HTMLInputElement;
    act(() => box.focus());
    box.setSelectionRange(2, 2);
    act(() => box.click());
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, box.value.length]);
  });

  // ⚠️ 12r QA R-19 (05 DB-3)
  it('[R-19] the number typed by hand by the mode’s own rule: said under the number, not asked before it is right', async () => {
    const h = harness({ card: true });
    await open(h);
    await click('[data-door-nobody]');
    await click('[data-find-trip="T8"]');
    await click('[data-find-order="O8"]');
    await click('[data-door-mode="card"]');
    type('[data-door-ref]', '4471');
    type('[data-door-seen]', '1580');
    expect(q('[data-door-number]')!.textContent).toBe('The card code is 6 letters or digits');
    expect(q('[data-door-ask]')!.getAttribute('aria-disabled')).toBe('true');
    type('[data-door-ref]', '447100');
    expect(q('[data-door-number]')).toBeNull();
    expect(q('[data-door-ask]')!.getAttribute('aria-disabled')).toBe('false');
  });

  it('[R-26 (1)] a refused number: the refusal goes as soon as she corrects it', async () => {
    const p = pay();
    const h = harness({ payments: () => [p], command: () => ({ ok: false, error: { kind: 'api', code: 'PAYMENT_REFERENCE_DUPLICATE', status: 409, details: { identifier: 'D4' } } }) });
    await open(h);
    await click(`${row(p)} [data-door-act="came"]`);
    await click('[data-door-ask]');
    expect(q('[data-door-found] [role="alert"]')!.textContent).toBe('This number already counts for D4.');
    type('[data-door-ref]', '0398 1120 55');
    expect(q('[data-door-found] [role="alert"]')).toBeNull();
  });

  // ⚠️ 12r QA R-32: the hub answers a second ask with the open request (already_asked)
  it.each(['en', 'ur'] as const)('(%s) [R-32] asked before at another counter: it says so, waits for nothing here and never "give nothing back"', async (lang) => {
    setLanguage(lang);
    const p = pay();
    const h = harness({ payments: () => [p], command: () => ({ ok: true, data: { pending: { alert_id: 'AL-SANA' }, already_asked: true } }), mine: false });
    await open(h);
    await click(`${row(p)} [data-door-act="came"]`);
    await click('[data-door-ask]');
    await flush(8);
    expect(q('[data-door-found] [role="alert"]')!.textContent).toBe(fill(t('dpay.already'), { d: withShortDate(p.token_label) }));
    await click('[data-door-back]');
    expect(q('[data-door-asked]')).toBeNull();
    expect(q(row(p))).not.toBeNull();
    expect(h.toasts).toEqual([]);
  });

  it('[R-32] her own request, asked before the page was read again: it waits here again', async () => {
    const p = pay();
    const h = harness({ payments: () => [p], command: () => ({ ok: true, data: { pending: { alert_id: 'AL1' }, already_asked: true } }) });
    await open(h);
    await click(`${row(p)} [data-door-act="came"]`);
    await click('[data-door-ask]');
    await flush(8);
    expect(q('[data-door-asked="AL1"]')).not.toBeNull();
  });

  // ⚠️ v0.12 second round (QA R-25): the hub's row says that it waits, at every desk
  it('[R-25] a request made at another desk: hers with the names and "take back", another person\'s without; no second ask', async () => {
    const [hers, other, free] = [pay({ door_payment_id: 'P1', asked_alert_id: 'AL1' }), pay({ door_payment_id: 'P2', asked_alert_id: 'AL-ALI' }), pay({ door_payment_id: 'P3' })];
    const h = harness({ payments: () => [hers, other, free], asked: true });
    await open(h);
    expect(q('[data-door-asked="AL1"]')!.textContent).toContain('Waiting for Imran');
    expect(q('[data-door-asked="AL1"] [data-door-take-back]')).not.toBeNull();
    expect(q('[data-door-asked="AL-ALI"]')!.textContent).toContain('Waiting for a manager');
    expect(q('[data-door-asked="AL-ALI"] [data-door-take-back]')).toBeNull();
    expect([...document.querySelectorAll('[data-door-act="came"]')].length).toBe(1);
    await h.answer('approved'); // the desk that asked prints it, not this one
    expect(h.commands).toEqual([]);
  });
});
