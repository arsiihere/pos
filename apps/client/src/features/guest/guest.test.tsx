import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, reply, type Mounted } from '../../../test/dom';
import { guestApi } from './api';
import { GuestApp } from './GuestApp';
import { money } from './Order';
import { store } from './store';
import { blocks } from './stream';

// 02q §8.1 (plan task 17): scan, name, "Are you together?", the shared cart, a lost line, a reload.

const line = (o: object = {}) => ({ line_id: 'L1', item_id: 'I1', deal_id: null, name: 'Naan', options: [], quantity: 2, wanted_g: null, chips: [], note: null, price_minor: 8000, added_by: 'Sara', last_change: null, blocked: null, ...o });
const view = (o: object = {}) => ({ version: 5, state: 'CHOOSING', shown: 'open', tables: ['7'], ask_party_size: false, still_choosing: false, me: { member_id: 'M1', name: 'Ali' }, members: [{ member_id: 'M1', name: 'Ali', here: true }, { member_id: 'M2', name: 'Sara', here: true }], cart: { lines: [line()] }, pending: null, after_meal: null, rounds: [], calls: [], bill_asked: null, notice: null, settings: { show_status: true, show_bill: true }, ...o });
const quote = (o: object = {}) => ({ quote_hash: 'H1', lines: [{ ...line(), left: null }], totals: [{ total_minor: 928000, modes: ['Cash'] }, { total_minor: 840000, modes: ['Card', 'Wallet'] }], choosing: [], promise_ms: null, ...o });
const MENU = {
  settings: { confirm_popup: true, default_serve: 'sync', show_bill: true, shortcuts: [{ shortcut_id: 'water', kind: 'call', name_en: 'Water', name_ur: 'پانی' }, { shortcut_id: 'roti', kind: 'order', name_en: '4 roti', name_ur: '4 روٹی' }], note_chips: [{ chip_id: 'mild', en: 'Less spicy', ur: 'کم مرچ' }], repeat_category_ids: [] as string[], after_meal_item_id: null as string | null },
  payment_modes: [{ mode_id: 'cash', name: 'Cash' }, { mode_id: 'card', name: 'Card' }],
  prices: { currency: 'PKR', exponent: 2, tax_extra: true, service_charge_bp: 0 },
  categories: [{ category_id: 'C1', name: 'Bread' }],
  groups: [],
  items: [
    { item_id: 'I1', category_id: 'C1', name: 'Naan', size: null, description: null, price_minor: 4000, unit: 'piece', weighed: false, option_groups: [], order: 1, serves: null, with: [] as Array<{ item_id: string; quantity: number }>, photo: null },
    { item_id: 'I2', category_id: 'C1', name: 'Karahi', size: 'Full', description: null, price_minor: 216000, unit: 'piece', weighed: false, option_groups: ['G1'], order: 2, serves: null, with: [] as Array<{ item_id: string; quantity: number }>, photo: null },
  ],
  option_groups: [{ group_id: 'G1', name: 'Spice', min: 1, max: 1, options: [{ option_id: 'O1', name: 'Hot', is_default: false, price_minor: 0 }] }],
  deals: [],
  videos: [] as Array<{ target_id: string; sha256: string; small: boolean }>,
};
const sum = (mode_id: string | null, name: string | null, tax: number, o: object = {}) => ({ mode_id, name, rows: [{ kind: 'items', minor: 240000, rate_bp: null, modes: [], included: false }, { kind: 'tax', minor: tax, rate_bp: tax / 24, modes: [name ?? 'Cash'], included: false }], total_minor: 240000 + tax, paid_minor: 0, left_minor: 240000 + tax, returned_minor: 0, ...o });
const bill = (o: object = {}) => ({
  state: 'open',
  lines: [
    { name: 'Naan', options: [], units: 2, sale_unit: 'piece', quantity: 2, amount_minor: 8000, returned_units: 0 },
    { name: 'Mutton', options: [], units: 1, sale_unit: 'g', quantity: 1250, amount_minor: 232000, returned_units: 0 },
    { name: 'Fish', options: [], units: 1, sale_unit: 'g', quantity: null, amount_minor: null, returned_units: 0 },
  ],
  sums: [sum('cash', 'Cash', 38400), sum('card', 'Card', 12000)],
  invoices: [],
  by_name: null as Array<{ name: string | null; minor: number }> | null,
  ...o,
});
const round = { order_id: 'O1', source: 'qr', by: 'Sara', placed_at: 1_798_475_640_000, promise_ms: null, lines: [{ item_id: 'I1', name: 'Naan', quantity: 2, wanted_g: null, status: 'queued' }] };
const HEX = expect.stringMatching(/^[0-9a-f]{64}$/) as string;
const refused = (status: number, code: string, reason?: string, more: object = {}) => reply(status, { error: { code, message: code, details: { ...(reason === undefined ? {} : { reason }), ...more } } });

let dom: Mounted;
let calls: Array<{ method: string; path: string; body: any; token: string | null }>; // eslint-disable-line @typescript-eslint/no-explicit-any -- test JSON
let answers: Record<string, () => Response | Promise<Response>>;
/** the open streams, newest last */
let lines: Array<{ say(event: string, data: unknown): Promise<void>; cut(): Promise<void> }>;

beforeEach(() => {
  store.forget();
  window.localStorage.clear();
  window.scrollTo = () => undefined; // jsdom has none
  calls = [];
  lines = [];
  answers = {
    'POST /join': () => reply(200, { data: { token: 'TOK', member_id: 'M1', view: view() } }),
    'GET /me': () => reply(200, { data: { view: view() } }),
    'GET /menu': () => reply(200, { data: MENU }),
    'POST /here': () => new Response(null, { status: 204 }),
    'POST /cart': () => reply(200, { data: { cart: { version: 6, lines: [line({ quantity: 3 })] } } }),
    'POST /quote': () => reply(200, { data: quote() }),
    'POST /send': () => reply(200, { data: { state: 'pending' } }),
    'POST /undo': () => reply(200, { data: { undone: true, state: 'undone' } }),
    'POST /suggestion-shown': () => reply(200, { data: {} }),
    'POST /call': () => reply(200, { data: { first_at: 1, repeated: false } }),
    'POST /ask-bill': () => reply(200, { data: { first_at: 1, repeated: false } }),
    'GET /bill': () => reply(200, { data: { bills: [bill()], prices: { currency: 'PKR', exponent: 2 } } }),
    'GET /stream': () => {
      let c!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) });
      lines.push({
        say: async (event, data) => {
          c.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          await flush(8);
        },
        cut: async () => {
          c.close();
          await flush(8);
        },
      });
      return new Response(body, { status: 200 });
    },
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace('/g/v1', '');
    calls.push({ method: init.method!, path, body: init.body === undefined ? undefined : JSON.parse(init.body as string), token: (init.headers as Record<string, string>)['authorization'] ?? null });
    const answer = await answers[`${init.method} ${path}`]!();
    return answer;
  });
  dom = mount();
});
afterEach(() => {
  dom.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
async function open(path: string): Promise<void> {
  window.history.replaceState(null, '', path);
  dom.render(<GuestApp />);
  await flush(8);
}
const joins = () => calls.filter((c) => c.path === '/join').map((c) => c.body);
async function tap(label: string): Promise<void> {
  dom.click(dom.button(label));
  await flush(8);
}
/** the bill is asked for by a timer, not in the tap */
const read = async () => {
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  await flush(8);
};
const seated = async () => {
  store.setToken('TOK');
  await open('/q');
  await lines[0]!.say('view', view());
  await lines[0]!.say('availability', { version: 1, menu: '"a"', day_open: true, unavailable: [] });
};

describe('02q §8.1: a scan', () => {
  it('a new phone: name and party, then the table; the code leaves the address, so a reload never joins', async () => {
    await open('/q/AAAAAAAAAAA1');
    expect(joins()).toEqual([]);
    const input = dom.container.querySelector('input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Ali');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await tap('4');
    act(() => dom.container.querySelector('form')!.requestSubmit());
    await flush(8);
    expect(joins()).toEqual([{ code: 'AAAAAAAAAAA1', name: 'Ali', party_size: 4, new_token: HEX }]);
    expect(window.location.pathname).toBe('/q');
    expect(dom.text()).toContain('7');
    expect(calls.find((c) => c.path === '/stream')?.token).toBe('Bearer TOK');
  });

  it('both can be skipped', async () => {
    await open('/q/AAAAAAAAAAA1');
    act(() => dom.container.querySelector('form')!.requestSubmit());
    await flush(8);
    expect(joins()).toEqual([{ code: 'AAAAAAAAAAA1', new_token: HEX }]);
  });

  it.each([['Yes, together', true], ['No', false]])('"Are you together?" → %s', async (label, together) => {
    store.setToken('OLD');
    store.setName('Sara');
    let n = 0;
    answers['POST /join'] = () => reply(200, { data: (n += 1) === 1 ? { ask: { visit_id: 'V1', name: 'Ali', items: 3 } } : { token: 'TOK', member_id: 'M1', view: view() } });
    await open('/q/AAAAAAAAAAA1');
    expect(dom.text()).toMatch(/Ali.*is choosing here \(3 items\)\. Are you together\?/);
    await tap(label);
    expect(joins()).toEqual([{ code: 'AAAAAAAAAAA1', token: 'OLD', name: 'Sara', new_token: HEX }, { code: 'AAAAAAAAAAA1', token: 'OLD', name: 'Sara', together, asked: 'V1', new_token: HEX }]);
    expect(store.token()).toBe('TOK');
  });

  it('QA P5-18: switched off while the first page was open: the same words, and no Try again', async () => {
    answers['POST /join'] = () => refused(409, 'QR_NOT_ALLOWED', 'off');
    await open('/q/AAAAAAAAAAA1');
    act(() => dom.container.querySelector('form')!.requestSubmit());
    await flush(8);
    expect(dom.text()).toContain('Ordering from the phone is off now');
    expect(dom.buttons().some((b) => b.textContent === 'Try again')).toBe(false);
  });

  it('02q-status 29 Dec, 22:55 (5): nothing chosen yet: no "(0 items)" in the question', async () => {
    answers['POST /join'] = () => reply(200, { data: { ask: { visit_id: 'V1', name: 'Ali', items: 0 } } });
    await open('/q/AAAAAAAAAAA1');
    act(() => dom.container.querySelector('form')!.requestSubmit());
    await flush(8);
    expect(dom.text().replace(/[\u2066-\u2069]/g, '')).toContain('Ali is choosing here. Are you together?');
  });

  it('a card that does not work says so; no Wi-Fi offers another try, which goes on', async () => {
    store.setToken('OLD');
    answers['POST /join'] = () => refused(404, 'QR_CODE_INVALID');
    await open('/q/ZZZZZZZZZZZZ');
    expect(dom.text()).toContain('This card does not work');
    dom.unmount();
    dom = mount();
    answers['POST /join'] = () => Promise.reject(new TypeError('network'));
    await open('/q/AAAAAAAAAAA1');
    expect(dom.text()).toContain('No connection');
    answers['POST /join'] = () => reply(200, { data: { token: 'TOK', member_id: 'M1', view: view() } });
    await tap('Try again');
    expect(window.location.pathname).toBe('/q');
    const [, first, second] = joins();
    expect(second.new_token, 'the same phone, if only the answer was lost').toBe(first.new_token);
    expect(store.nextToken()).not.toBe(first.new_token);
  });

  it('[02q V-1a B-7; QA P2-5] No, but staff have seated them meanwhile: "Ask the order taker", no menu', async () => {
    const ask = answers['POST /join']!;
    answers['POST /join'] = () => reply(200, { data: { ask: { visit_id: 'V1', name: 'Ali', items: 3 } } });
    await open('/q/AAAAAAAAAAA1');
    dom.click([...dom.container.querySelectorAll('button')].find((b) => b.textContent === 'Open the menu'));
    await flush(8);
    answers['POST /join'] = () => refused(409, 'QR_NOT_ALLOWED', 'ask_staff');
    dom.click([...dom.container.querySelectorAll('button')].find((b) => b.textContent === 'No'));
    await flush(8);
    expect(dom.container.querySelector('[role="alert"]')?.textContent).toBe('Ask the order taker');
    expect(dom.container.textContent).not.toContain('Naan');
    answers['POST /join'] = ask;
  });

  it('[02q §3.2; QA P2-2, P2-3] paid or stopped: the menu to look at, no +, no "Our order"', async () => {
    window.localStorage.setItem('qr:token', 'TOK');
    for (const [shown, words] of [['paid', 'The bill is paid'], ['paused', 'Ordering from the phone is stopped']] as const) {
      answers['GET /me'] = () => reply(200, { data: { view: view() } });
      await open('/q');
      await lines.at(-1)!.say('view', view());
      await lines.at(-1)!.say('availability', { version: 1, menu: 'x', day_open: true, unavailable: [] });
      dom.click([...dom.container.querySelectorAll('button')].find((b) => b.textContent === 'Our order (2)'));
      expect(dom.container.textContent).toContain('Choosing at this table');
      await lines.at(-1)!.say('view', view({ version: 9, shown, cart: { lines: [] } }));
      const text = dom.container.textContent!;
      expect(text).toContain(words);
      expect(text).toContain('Naan');
      expect(text).not.toContain('Our order');
      expect(text).not.toContain('Choosing at this table');
      expect([...dom.container.querySelectorAll('button')].filter((b) => b.textContent === '+')).toEqual([]);
      // QA P3-5: what is coming to the table can still be read; since Phase 4 in "Our table", which is always there
      await lines.at(-1)!.say('view', view({ version: 10, shown, cart: { lines: [] }, rounds: [{ order_id: 'O1', source: 'qr', by: 'Ali', placed_at: 0, promise_ms: null, lines: [{ name: 'Raita', quantity: 2, wanted_g: null, status: 'cooking' }] }] }));
      const ordered = [...dom.container.querySelectorAll<HTMLElement>('.gq__tabs button')];
      expect(ordered.map((b) => b.textContent)).toEqual(['Menu', 'Our table']);
      dom.click(ordered[1]);
      expect(dom.container.querySelector('.gq__round')?.textContent).toMatch(/Raita.*Cooking/);
      for (const no of ['Choosing at this table', 'Send to kitchen', 'Nothing chosen yet']) expect(dom.container.textContent).not.toContain(no);
      dom.unmount();
      dom = mount();
    }
  });

  it('[02q V-4 – V-7; QA P2-1] staff seated others here, or gave the table away: the phone reads that, not "Thank you"', async () => {
    for (const reason of ['others_seated', 'table_taken', 'new_party']) {
      window.localStorage.setItem('qr:token', 'TOK');
      answers['GET /me'] = () => reply(200, { data: { ended: true, reason, bill_until: null } });
      await open('/q');
      expect(dom.container.textContent, reason).toContain('Someone else is at this table now. Scan again if you are still there.');
      dom.unmount();
      dom = mount();
    }
    // a party that has paid is thanked, whoever came after it (V-8a)
    answers['GET /me'] = () => reply(200, { data: { ended: true, reason: 'new_party', bill_until: 5 } });
    await open('/q');
    expect(dom.container.textContent).toContain('Thank you!');
  });

  it('a reload reads the kept token; a dead one is forgotten; an ended visit says why', async () => {
    store.setToken('TOK');
    await open('/q');
    expect([joins(), calls[0]?.path]).toEqual([[], '/me']);
    for (const [answer, words] of [
      [refused(401, 'GUEST_TOKEN_INVALID'), 'Scan the card on your table'],
      [reply(200, { data: { ended: true, reason: 'timeout', bill_until: null } }), 'You were away for a while'],
    ] as const) {
      dom.unmount();
      dom = mount();
      store.setToken('TOK');
      answers['GET /me'] = () => answer;
      await open('/q');
      expect(dom.text()).toContain(words);
    }
  });
});

describe('02q §8.1: at the table', () => {
  it('a tap on + sends one op and shows the hub’s cart; a dish that needs a choice opens its page', async () => {
    await seated();
    const plus = dom.buttons().filter((b) => b.getAttribute('aria-label')?.startsWith('Add'));
    expect(plus).toHaveLength(2);
    dom.click(plus[1]!);
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Karahi Full');
    await tap('×');
    expect(calls.some((c) => c.path === '/cart')).toBe(false);
    await tap('+');
    const sent = calls.filter((c) => c.path === '/cart');
    expect(sent.map((c) => c.body.op)).toEqual([{ kind: 'add', item_id: 'I1', options: [], deal_choices: [], chips: [], note: '' }]);
    expect(dom.text()).toContain('(3)');
  });

  it('[02q G-2, G-4] after an add one suggestion with its price; a tap adds it with where it came from; a no is a no for this visit', async () => {
    const raita = { ...MENU.items[0]!, item_id: 'I3', name: 'Raita', price_minor: 12000 };
    const salad = { ...raita, item_id: 'I4', name: 'Salad', price_minor: 9000 };
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: [{ ...MENU.items[0]!, with: [{ item_id: 'I3', quantity: 2 }, { item_id: 'I4', quantity: 1 }] }, raita, salad] } });
    answers['POST /cart'] = () => reply(200, { data: { cart: { version: 5, lines: [line()] } } });
    const offer = () => dom.container.querySelector<HTMLElement>('.gq__offer');
    const plus = () => tap('+');
    const tapIn = async (n: number) => {
      dom.click(offer()!.querySelectorAll('button')[n]!);
      await flush(8);
    };
    const shown = () => calls.filter((c) => c.path === '/suggestion-shown').map((c) => c.body);
    await seated();
    expect(offer()).toBeNull();
    await plus();
    expect(offer()?.textContent).toMatch(/2 × Raita.*with it\?.*No, thanks.*Add .*\+240/);
    expect(shown()).toEqual([{ from_item_id: 'I1', item_id: 'I3' }]);
    await tapIn(1);
    expect(calls.filter((c) => c.path === '/cart').at(-1)!.body.op).toEqual({ kind: 'add', item_id: 'I3', quantity: 2, options: [], deal_choices: [], chips: [], note: '', suggested_from: 'I1' });
    expect(offer()).toBeNull();
    // in the cart now: the next one stands; the other phone takes it meanwhile
    await lines[0]!.say('view', view({ version: 6, cart: { lines: [line(), line({ line_id: 'L3', item_id: 'I3' })] } }));
    await plus();
    expect(offer()?.textContent).toContain('Salad');
    await lines[0]!.say('view', view({ version: 7, rounds: [{ ...round, lines: [{ ...round.lines[0], item_id: 'I4' }, { ...round.lines[0], item_id: 'I3' }] }] }));
    expect(offer(), 'ordered').toBeNull();
    // refused: also after a reload, but not in the next visit
    await lines[0]!.say('view', view({ version: 8 }));
    await lines[0]!.say('availability', { version: 2, menu: '"a"', day_open: true, unavailable: [{ item_id: 'I4', why: 'sold_out' }] });
    await plus();
    expect(offer()?.textContent).toContain('Raita');
    await tapIn(0);
    await plus();
    expect(offer(), 'the other is sold out').toBeNull();
    expect([store.refused('TOK'), store.refused('NEXT')]).toEqual([['I3'], []]);
  });

  it('[02q G-4] QA J-2: one question is counted once, also when its bar comes back after a dish page or a lost line', async () => {
    const raita = { ...MENU.items[0]!, item_id: 'I3', name: 'Raita', price_minor: 12000 };
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: [{ ...MENU.items[0]!, with: [{ item_id: 'I3', quantity: 1 }] }, MENU.items[1]!, raita] } });
    const offer = () => dom.container.querySelector('.gq__offer');
    const shown = () => calls.filter((c) => c.path === '/suggestion-shown').length;
    await seated();
    await tap('+');
    expect([offer() !== null, shown()]).toEqual([true, 1]);
    dom.click(dom.buttons().find((b) => b.getAttribute('aria-label')?.startsWith('Add') && b.getAttribute('aria-label')!.includes('Karahi'))!);
    await flush(8);
    expect(offer()).toBeNull();
    await tap('×');
    expect([offer() !== null, shown()]).toEqual([true, 1]);
    vi.useFakeTimers();
    await lines[0]!.cut();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    await lines.at(-1)!.say('view', view({ version: 9 }));
    expect([offer() !== null, shown()]).toEqual([true, 1]);
  });

  it('[02q G-2, G-4] QA J-3: the menu changes while a suggestion of two stands or its page is open: still two, still a suggestion', async () => {
    const biryani = { ...MENU.items[1]!, item_id: 'I3', name: 'Biryani', size: null, price_minor: 52000 };
    let naan = 4000;
    let ask = 52000;
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: [{ ...MENU.items[0]!, price_minor: naan, with: [{ item_id: 'I3', quantity: 2 }] }, { ...biryani, price_minor: ask }] } });
    const changed = (n: number) => lines[0]!.say('availability', { version: n, menu: `"m${n}"`, day_open: true, unavailable: [] });
    const page = () => dom.container.querySelector('[role="dialog"]');
    await seated();
    await tap('+');
    ask = 53000;
    await changed(2);
    expect(dom.container.querySelector('.gq__offer')?.textContent, 'the price of now').toContain('+1,060');
    dom.click(dom.container.querySelector('.gq__take')!);
    await flush(8);
    expect(page()?.getAttribute('aria-label')).toBe('Biryani');
    await tap('Hot');
    expect(page()?.textContent).toMatch(/\(2\).*1,060/);
    naan = 4500;
    await changed(3);
    expect(page()?.textContent).toMatch(/\(2\).*1,060/);
    dom.click([...page()!.querySelectorAll('button')].find((b) => b.textContent!.includes('1,060'))!);
    await flush(8);
    expect(calls.filter((c) => c.path === '/cart').at(-1)!.body.op).toMatchObject({ item_id: 'I3', quantity: 2, suggested_from: 'I1' });
  });

  it('[02q G-3, PR-4] the dishes of the day stand first, with their price and +; the most ordered one is marked, on any of its places', async () => {
    await seated();
    expect(dom.container.querySelector('.gq__special')).toBeNull();
    await lines[0]!.say('availability', { version: 2, menu: '"a"', day_open: true, unavailable: [], special: ['I2', 'GONE'], most_ordered: 'I2' });
    const special = dom.container.querySelector('.gq__special')!;
    expect([...special.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Karahi Full']);
    expect(special.querySelector('.gq__plus')).not.toBeNull();
    expect(dom.container.querySelectorAll('.gq__tag')).toHaveLength(2);
    await lines[0]!.say('availability', { version: 3, menu: '"a"', day_open: true, unavailable: [], special: [], most_ordered: null });
    expect(dom.container.querySelector('.gq__special, .gq__tag')).toBeNull();
  });

  it('[02q PR-6] after the meal: what they had, as many as they sent last, the owner’s dish, and the bill; a dish that needs a choice opens its page', async () => {
    const tea = { ...MENU.items[0]!, item_id: 'T1', category_id: 'C9', name: 'Tea', price_minor: 10000 };
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, settings: { ...MENU.settings, repeat_category_ids: ['C1'], after_meal_item_id: 'T1' }, items: [...MENU.items, tea] } });
    await seated();
    const had = (item_id: string, name: string, quantity: number, status = 'served') => ({ item_id, name, quantity, wanted_g: null, status });
    const rounds = [{ ...round, lines: [had('I1', 'Naan', 9)] }, { ...round, order_id: 'O2', lines: [had('I1', 'Naan', 4), had('I1', 'Naan', 2, 'counter'), had('I2', 'Karahi', 1), had('I9', 'Off the menu', 1)] }];
    await lines[0]!.say('view', view({ version: 6, cart: { lines: [] }, rounds }));
    await tap('Our table');
    expect(dom.text()).not.toContain('Something more?');
    await lines[0]!.say('view', view({ version: 7, cart: { lines: [] }, rounds, after_meal: 'served' }));
    expect(dom.text()).toContain('Everything is on the table');
    const offers = () => [...dom.container.querySelectorAll<HTMLElement>('.gq__modes button')];
    expect(offers().map((b) => b.textContent)).toEqual(['6 × Naan+240', 'Karahi Full+2,160', 'Tea+100']);
    dom.click(offers()[0]);
    await flush(8);
    expect(calls.at(-1)!.body.op).toEqual({ kind: 'add', item_id: 'I1', quantity: 6, options: [], deal_choices: [], chips: [], note: '' });
    dom.click([...dom.container.querySelectorAll('button')].find((b) => b.textContent === 'Ask for the bill'));
    await read();
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Bill');
    dom.click([...dom.container.querySelectorAll('button')].find((b) => b.textContent === 'Close'));
    await lines[0]!.say('view', view({ version: 8, cart: { lines: [] }, rounds, after_meal: 'over' }));
    expect(dom.text()).toContain('Enjoy your food');
    dom.click(offers()[1]);
    await flush(8);
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Karahi Full');
    await lines[0]!.say('view', view({ version: 9, shown: 'paid', cart: { lines: [] }, rounds, after_meal: 'served' }));
    await tap('Our table');
    expect(dom.text(), 'paid: nothing is offered').not.toContain('Something more?');
    // QA P7-6: a guest who has paid is not asked to ask for the bill, nor in red
    const see = [...dom.container.querySelectorAll('button')].find((b) => b.textContent === 'See the bill')!;
    expect(see.className).toBe('gq__wide');
    expect(dom.text()).not.toMatch(/ask for (it|the bill)/i);
  });

  it('[02q PR-6] QA P7-10: a dish that is in the order, sold out or on its way keeps its row, so that no other comes under the finger; twice tapped is once added', async () => {
    const tea = { ...MENU.items[0]!, item_id: 'T1', category_id: 'C9', name: 'Tea', price_minor: 10000 };
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, settings: { ...MENU.settings, repeat_category_ids: ['C1'], after_meal_item_id: 'T1' }, items: [...MENU.items, tea] } });
    await seated();
    const rounds = [{ ...round, lines: [{ item_id: 'I1', name: 'Naan', quantity: 6, wanted_g: null, status: 'served' }] }];
    await lines[0]!.say('view', view({ version: 6, cart: { lines: [] }, rounds, after_meal: 'served' }));
    await tap('Our table');
    const rows = () => [...dom.container.querySelectorAll<HTMLButtonElement>('.gq__modes button')].map((b) => [b.textContent, b.disabled]);
    expect(rows()).toEqual([['6 × Naan+240', false], ['Tea+100', false]]);
    const adds = () => calls.filter((c) => c.path === '/cart').length;
    const before = adds();
    const first = dom.container.querySelector('.gq__modes button');
    dom.click(first);
    dom.click(first);
    await flush(8);
    expect(adds() - before).toBe(1);
    await lines[0]!.say('view', view({ version: 60, cart: { lines: [line({ quantity: 6 })] }, rounds, after_meal: 'served' }));
    expect(rows()).toEqual([['6 × Naan6 in our order', true], ['Tea+100', false]]);
    await lines[0]!.say('availability', { version: 9, menu: '"a"', day_open: true, unavailable: [{ item_id: 'T1', why: 'sold_out' }], special: [], most_ordered: null });
    expect(rows()[1]).toEqual(['TeaSold out', true]);
    await lines[0]!.say('view', view({ version: 61, cart: { lines: [] }, rounds, after_meal: 'served' }));
    expect(rows()[0], 'taken out of the order again').toEqual(['6 × Naan+240', false]);
  });

  it('[02q P-4, B-32] only the first dish of the day moves by itself, silent, if its file is small and the phone does not save data; elsewhere a tap plays it', async () => {
    const [big, small] = ['b'.repeat(64), 'c'.repeat(64)];
    const say = (n: number, special: string[]) => lines[0]!.say('availability', { version: n, menu: '"a"', day_open: true, unavailable: [], special, most_ordered: null });
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, videos: [{ target_id: 'I2', sha256: big, small: false }, { target_id: 'I1', sha256: small, small: true }] } });
    await seated();
    const films = () => [...dom.container.querySelectorAll('video')].map((v) => [v.getAttribute('src')!.slice(-3), v.hasAttribute('controls'), v.muted]);
    await say(2, ['I1', 'I2']);
    expect(films()).toEqual([['ccc', false, true]]);
    await say(3, ['I2', 'I1']);
    expect(films(), 'too big to go to every phone by itself').toEqual([]);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await say(4, ['I1']);
    expect(films(), 'reduce motion').toEqual([]);
    dom.click(dom.container.querySelector('.gq__special .gq__open'));
    await tap('▶ Watch');
    expect(films()).toEqual([['ccc', true, true]]);
    await tap('×');
    // while it cooks: the longest-cooking dish that is awaited
    const cooking = (status: string) => ({ ...round, lines: [{ ...round.lines[0], status: 'cooking' }, { ...round.lines[0], item_id: 'I2', name: 'Karahi', status }] });
    await lines[0]!.say('view', view({ version: 6, rounds: [cooking('cooking')] }));
    await tap('Our table');
    await tap('▶ Watch');
    expect(films()).toEqual([['bbb', true, true]]);
    await lines[0]!.say('view', view({ version: 7, rounds: [cooking('served')] }));
    expect(films(), 'another dish, another video').toEqual([]);
    await tap('▶ Watch');
    expect(films()).toEqual([['ccc', true, true]]);
  });

  it('[02q §3.8] who added what: closed until it is asked for, "added by", never "owes"; tax is the table’s', async () => {
    answers['GET /bill'] = () => reply(200, { data: { bills: [bill({ by_name: [{ name: 'Ali', minor: 200000 }, { name: 'Sara', minor: 30000 }, { name: null, minor: 10000 }] })], prices: { currency: 'PKR', exponent: 2 } } });
    await seated();
    await lines[0]!.say('view', view({ version: 6, rounds: [round] }));
    await tap('Our table');
    await tap('See the bill, or ask for it');
    await read();
    const names = dom.container.querySelector<HTMLDetailsElement>('.gq__names')!;
    expect(names.open).toBe(false);
    expect([...names.querySelectorAll('p')].map((p) => p.textContent!.replace(/[\u2066-\u2069]/g, ''))).toEqual(['added by Ali2,000', 'added by Sara300', 'By the order taker100', 'Dishes only. Tax and service are for the whole table.']);
  });

  it('[02q §3.12] the bill to keep comes with the token, never by an address', async () => {
    const made: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (made.push(b), 'blob:x'), revokeObjectURL: () => undefined }));
    answers['GET /bill.pdf'] = () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } });
    await seated();
    await lines[0]!.say('view', view({ version: 6, rounds: [round] }));
    await tap('Our table');
    await tap('See the bill, or ask for it');
    await read();
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    await tap('Keep the bill (PDF)');
    expect([calls.at(-1)!.path, calls.at(-1)!.token, saved, made.length]).toEqual(['/bill.pdf', 'Bearer TOK', ['bill.pdf'], 1]);
    answers['GET /bill.pdf'] = () => Promise.reject(new TypeError('network'));
    await tap('Keep the bill (PDF)');
    expect(dom.text()).toContain('No connection');
    vi.restoreAllMocks();
  });

  it('QA J-1: "No connection" under the bill to keep goes by itself once the phone is back', async () => {
    await seated();
    await lines[0]!.say('view', view({ version: 6, rounds: [round] }));
    await tap('Our table');
    await tap('See the bill, or ask for it');
    await read();
    vi.useFakeTimers();
    const stream = answers['GET /stream']!;
    answers['GET /bill.pdf'] = answers['GET /stream'] = () => Promise.reject(new TypeError('network'));
    await tap('Keep the bill (PDF)');
    await act(async () => vi.advanceTimersByTimeAsync(20_000));
    expect(dom.text(), 'it stays as long as there is none').toContain('No connection');
    answers['GET /stream'] = stream;
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    await lines.at(-1)!.say('view', view({ version: 6, rounds: [round] }));
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(dom.text()).not.toContain('No connection');
  });

  it('a lost answer is asked again with the same op_id', async () => {
    await seated();
    let n = 0;
    answers['POST /cart'] = () => ((n += 1) === 1 ? Promise.reject(new TypeError('network')) : reply(200, { data: { cart: { version: 6, lines: [line()] } } }));
    await tap('+');
    const ids = calls.filter((c) => c.path === '/cart').map((c) => c.body.op_id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it('the other phone’s change comes by the stream; the last − removes the line', async () => {
    await seated();
    await tap('Our order');
    expect(dom.text()).toMatch(/added by .?Sara/);
    await lines[0]!.say('view', view({ cart: { lines: [line({ quantity: 1, last_change: { by: 'Omar', what: 'quantity' } })] } }));
    expect(dom.text()).toMatch(/changed by .?Omar/);
    await tap('−');
    expect(calls.at(-1)!.body.op).toEqual({ kind: 'step', line_id: 'L1', by: -1 });
  });

  it('an answer that comes late does not undo a newer view', async () => {
    await seated();
    let go!: () => void;
    answers['POST /cart'] = () => new Promise((ok) => (go = () => ok(reply(200, { data: { cart: { version: 6, lines: [line({ quantity: 3 })] } } }))));
    await tap('+');
    await lines[0]!.say('view', view({ version: 7, cart: { lines: [line({ quantity: 7 })] } }));
    go();
    await flush(8);
    expect(dom.text()).toContain('(7)');
  });

  it('an old tab whose visit was left does not forget the token of the new one', async () => {
    await seated();
    store.setToken('NEWER');
    answers['GET /stream'] = () => refused(401, 'GUEST_TOKEN_INVALID');
    vi.useFakeTimers();
    await lines[0]!.cut();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(dom.text()).toContain('Scan the card on your table');
    expect(store.token()).toBe('NEWER');
  });

  it('a phone that slept through the end reads why', async () => {
    await seated();
    answers['GET /stream'] = () => refused(409, 'QR_NOT_ALLOWED', 'ended');
    answers['GET /me'] = () => reply(200, { data: { ended: true, reason: 'timeout', bill_until: null } });
    vi.useFakeTimers();
    await lines[0]!.cut();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    vi.useRealTimers();
    await flush(8);
    expect(dom.text()).toContain('You were away for a while');
  });

  it('the page is open three times: the oldest waits until somebody looks at it, and does not push the others out', async () => {
    await seated();
    vi.useFakeTimers();
    await lines[0]!.say('replaced', {});
    await lines[0]!.cut();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(lines).toHaveLength(1);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await flush(4);
    expect(lines).toHaveLength(2);
  });

  it('QA P6-13: the hub lost its power, so the line is silent and not closed: a tap without an answer says it after a few seconds; back, all is as before', async () => {
    await seated();
    vi.useFakeTimers();
    answers['POST /cart'] = () => new Promise<Response>(() => undefined) as unknown as Response;
    // the hub is still away when the phone asks for a new line
    let asked = 0;
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => (url.endsWith('/stream') && (asked += 1) === 1 ? new Promise((_, no) => init.signal!.addEventListener('abort', () => no(new Error('abort')))) : real(url, init)));
    dom.click(dom.container.querySelector<HTMLElement>('.gq__plus')!);
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(dom.text()).not.toContain('Reconnecting');
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(dom.text()).toContain('Reconnecting');
    expect(dom.container.querySelector<HTMLButtonElement>('.gq__plus')!.disabled).toBe(true);
    expect(asked).toBe(1);
    // that call hangs too: another one soon, not after 45 seconds
    await act(async () => vi.advanceTimersByTimeAsync(12_000));
    expect(asked).toBe(2);
    await lines.at(-1)!.say('view', view({ version: 9 }));
    expect(dom.text()).not.toContain('Reconnecting');
  });

  it('QA P6-13, P6-17: a tap that fails at once: when the line cannot be opened again either, + goes off at once; back, "No connection" goes by itself', async () => {
    await seated();
    vi.useFakeTimers();
    const [cart, stream] = [answers['POST /cart']!, answers['GET /stream']!];
    answers['POST /cart'] = answers['GET /stream'] = () => Promise.reject(new TypeError('network'));
    await tap('+');
    expect(dom.text()).toContain('No connection');
    expect(dom.text()).toContain('Reconnecting');
    expect((dom.button('+') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(20_000));
    expect(dom.text(), 'it stays as long as there is none').toContain('No connection');
    [answers['POST /cart'], answers['GET /stream']] = [cart, stream];
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    await lines.at(-1)!.say('view', view({ version: 9 }));
    expect(dom.text()).not.toContain('Reconnecting');
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(dom.text()).not.toContain('No connection');
  });

  it('QA P6-13: one lost answer while the hub is there: no "Reconnecting"', async () => {
    await seated();
    answers['POST /cart'] = () => Promise.reject(new TypeError('network'));
    await tap('+');
    await lines.at(-1)!.say('view', view({ version: 9 }));
    expect(dom.text()).toContain('No connection');
    expect(dom.text()).not.toContain('Reconnecting');
  });

  it('QA, Phase 6: paid while something was still in the order: the page says that it was not sent', async () => {
    await seated();
    await lines[0]!.say('view', view({ version: 6, cart: { lines: [line({ quantity: 3 })] } }));
    await lines[0]!.say('view', view({ version: 7, shown: 'paid', cart: { lines: [] } }));
    expect(dom.text()).toContain('What was still in your order was not sent.');
    await lines[0]!.say('view', view({ version: 8, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 9, shown: 'paid', cart: { lines: [] } }));
    expect(dom.text()).not.toContain('was not sent');
  });

  it('QA P6-14: a dish made again says so, in what the table ordered and in the bill, where it costs nothing', async () => {
    await seated();
    answers['GET /bill'] = () => reply(200, { data: { bills: [bill({ lines: [{ name: 'Naan', options: [], units: 2, sale_unit: 'piece', quantity: 2, amount_minor: 8000, returned_units: 0 }, { name: 'Naan', options: [], units: 1, sale_unit: 'piece', quantity: 1, amount_minor: 0, returned_units: 0, again: true }] })], prices: { currency: 'PKR', exponent: 2 } } });
    await lines[0]!.say('view', view({ version: 6, rounds: [{ ...round, lines: [{ name: 'Naan', quantity: 1, wanted_g: null, status: 'queued', again: true }] }] }));
    await tap('Our table');
    expect(dom.text()).toContain('made again');
    await tap('See the bill, or ask for it');
    await read();
    expect(dom.text()).toContain('made again, no charge');
  });

  it('QA P6-13: a slow answer on a line that speaks is no lost line', async () => {
    await seated();
    vi.useFakeTimers();
    answers['POST /cart'] = () => new Promise<Response>(() => undefined) as unknown as Response;
    dom.click(dom.container.querySelector<HTMLElement>('.gq__plus')!);
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    await lines[0]!.say('ping', {});
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(dom.text()).not.toContain('Reconnecting');
  });

  it('a line lost: "Reconnecting…", the cart is read-only, and it comes back by itself', async () => {
    await seated();
    vi.useFakeTimers();
    await lines[0]!.cut();
    expect(dom.text()).toContain('Reconnecting');
    expect((dom.button('+') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(lines).toHaveLength(2);
    await lines[1]!.say('view', view());
    expect(dom.text()).not.toContain('Reconnecting');
  });

  it('sold out while looking: the word instead of the +', async () => {
    await seated();
    await lines[0]!.say('availability', { version: 2, menu: '"a"', day_open: true, unavailable: [{ item_id: 'I1', why: 'sold_out' }] });
    expect(dom.text()).toContain('Sold out');
    expect(calls.filter((c) => c.path === '/menu')).toHaveLength(1);
    await lines[0]!.say('availability', { version: 3, menu: '"b"', day_open: true, unavailable: [] });
    expect(calls.filter((c) => c.path === '/menu')).toHaveLength(2);
  });

  it('"Still choosing?" is answered with one tap; the end of the visit stops the line', async () => {
    await seated();
    await lines[0]!.say('view', view({ still_choosing: true }));
    const before = calls.filter((c) => c.path === '/here').length;
    await tap('Yes, still choosing');
    expect(calls.filter((c) => c.path === '/here').length).toBe(before + 1);
    await lines[0]!.say('ended', { ended: true, reason: 'not_together', bill_until: null });
    expect(dom.text()).toContain('Someone else is at this table now');
    expect(lines).toHaveLength(1);
  });

  it('[02q P-2] the time of a dish: on its card and its page, none for one that is sold out, gone when the owner takes it away', async () => {
    await seated();
    expect(dom.text()).not.toContain(' min');
    await lines[0]!.say('availability', { version: 2, menu: '"a"', day_open: true, unavailable: [], minutes: { I1: 0, I2: 25 } });
    expect(dom.text()).toContain('ready now');
    expect(dom.text()).toContain('about 25 min');
    dom.click([...dom.container.querySelectorAll<HTMLButtonElement>('.gq__open')].find((x) => x.textContent?.startsWith('Karahi'))!);
    expect(dom.container.querySelector('[role="dialog"]')!.textContent).toContain('about 25 min');
    await lines[0]!.say('availability', { version: 3, menu: '"a"', day_open: true, unavailable: [{ item_id: 'I2', why: 'sold_out' }], minutes: { I1: 0, I2: 25 } });
    expect(dom.text()).not.toContain('about 25 min');
  });

  it('QA P6-10: a description is cut at its own end: its box has the direction of its words, whatever the page’s', async () => {
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: MENU.items.map((i) => ({ ...i, photo: 'ab12', description: 'Chicken on the bone' })) } });
    await seated();
    const about = dom.container.querySelector('.gq__about')!;
    expect([about.getAttribute('dir'), about.innerHTML]).toEqual(['auto', 'Chicken on the bone']);
  });

  it('QA P6-9: a phone number in a note stands as it was written, beside Urdu too', async () => {
    await seated();
    await lines[0]!.say('view', view({ version: 6, cart: { lines: [line({ note: 'کال 0300 1234567, no nuts, 2 plates' })] } }));
    await tap('Our order');
    expect(dom.container.querySelector('.gq__line i')!.textContent).toBe('کال \u20660300 1234567\u2069, no nuts, 2 plates');
  });

  it('QA P6-4: "2 karahi" with something to choose: its page says how many and what they cost, and 2 go in; the + of the same dish gives one', async () => {
    const g = { group_id: 'M', name: 'Which piece', min: 1, max: 1, options: [{ option_id: 'LEG', name: 'Leg', is_default: false, price_minor: 1000 }, { option_id: 'BREAST', name: 'Breast', is_default: false, price_minor: 1000 }] };
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: [MENU.items[0]!, { ...MENU.items[1]!, option_groups: ['M'] }], option_groups: [g], settings: { ...MENU.settings, shortcuts: [{ shortcut_id: 'A', kind: 'order', name_en: '2 karahi', name_ur: 'کڑاہی', item_id: 'I2', quantity: 2 }] } } });
    await seated();
    dom.click(dom.container.querySelector<HTMLButtonElement>('[aria-label="One tap"] button')!);
    const foot = () => dom.container.querySelector<HTMLButtonElement>('.gq__go--foot')!;
    dom.click([...dom.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent!.startsWith('Leg'))!);
    expect(foot().textContent).toBe('Add to our order (2)4,340');
    dom.click(foot());
    await flush(8);
    expect(calls.at(-1)!.body.op).toMatchObject({ kind: 'add', item_id: 'I2', quantity: 2, options: [{ option_id: 'LEG', quantity: 1 }] });
    dom.click([...dom.container.querySelectorAll<HTMLButtonElement>('.gq__plus')][1]!);
    dom.click([...dom.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent!.startsWith('Leg'))!);
    expect(foot().textContent).toBe('Add to our order2,170');
  });

  it('[02q B-2] a one-tap order: its price stands on it, it goes into the cart; one that needs a choice opens the dish; sold out: the word', async () => {
    const order = (shortcut_id: string, item_id: string, quantity: number) => ({ shortcut_id, kind: 'order', name_en: `${quantity} ${item_id}`, name_ur: 'روٹی', item_id, quantity });
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, settings: { ...MENU.settings, shortcuts: [order('A', 'I1', 4), order('B', 'I2', 1), order('C', 'GONE', 1)] } } });
    await seated();
    const quick = () => [...dom.container.querySelectorAll<HTMLButtonElement>('[aria-label="One tap"] button')];
    expect(quick().map((b) => b.textContent)).toEqual(['4 I1 +160', '1 I2 +2,160']);
    dom.click(quick()[0]!);
    await flush(8);
    expect(calls.filter((c) => c.path === '/cart').map((c) => c.body.op)).toEqual([{ kind: 'add', item_id: 'I1', quantity: 4, options: [], deal_choices: [], chips: [], note: '' }]);
    dom.click(quick()[1]!);
    expect(dom.container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Karahi Full');
    await tap('×');
    await lines[0]!.say('availability', { version: 2, menu: '"a"', day_open: true, unavailable: [{ item_id: 'I1', why: 'sold_out' }] });
    expect(quick()[0]!.disabled).toBe(true);
    expect(quick()[0]!.textContent).toContain('Sold out');
  });

  it('[02q P-3, PR-5] for how many people: on the card from the smallest size to the largest, by each size, and each one’s share', async () => {
    const size = (item_id: string, name: string, price_minor: number, serves: object | null) => ({ ...MENU.items[0]!, item_id, name: `Karahi ${name}`, size: name, price_minor, serves });
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, groups: [{ group_id: 'K', name: 'Karahi', description: null, item_ids: ['H', 'F'] }], items: [size('H', 'Half', 110000, { min: 2, max: 3 }), size('F', 'Full', 216000, { min: 4, max: 6 }), MENU.items[0]!] } });
    await seated();
    expect(dom.text()).toContain('for \u20662\u2009–\u20096\u2069 people');
    dom.click([...dom.container.querySelectorAll<HTMLButtonElement>('.gq__open')].find((x) => x.textContent?.startsWith('Karahi'))!);
    expect(dom.text()).toContain('for \u20664\u2009–\u20096\u2069 people');
    expect(dom.text()).not.toContain('each when');
    dom.click([...dom.container.querySelectorAll('.gq__opts--two button')].find((x) => x.textContent?.startsWith('Full'))!);
    expect(dom.text()).toContain('360 each when 6 share, before tax');
    dom.click([...dom.container.querySelectorAll('.gq__opts--two button')].find((x) => x.textContent?.startsWith('Half'))!);
    expect(dom.text()).toContain('367 each when 3 share');
  });

  it('Urdu: right to left, remembered on this phone', async () => {
    await seated();
    await tap('اردو');
    expect([document.documentElement.dir, store.lang()]).toEqual(['rtl', 'ur']);
    expect(dom.text()).toContain('مینو');
  });
});

describe('02q §3.4, plan task 19: Send', () => {
  const sent = () => calls.filter((c) => c.path === '/send').map((c) => c.body);
  const quotes = () => calls.filter((c) => c.path === '/quote').map((c) => c.body);
  const inCart = async () => {
    await seated();
    await tap('Our order');
    await flush(20);
  };
  const popup = async () => {
    await inCart();
    await tap('Send to kitchen');
    await flush(20);
  };
  const disabled = (label: string) => (dom.button(label) as HTMLButtonElement).disabled;

  it('the cart shows what this order costs per way of paying; the popup asks for the time too, and sends what it shows', async () => {
    await inCart();
    expect(dom.text()).toMatch(/Cash.*Rs 9,280.*Card, Wallet.*Rs 8,400/);
    answers['POST /quote'] = () => reply(200, { data: quote({ choosing: ['Sara'], promise_ms: new Date(2026, 0, 1, 20, 39).getTime() }) });
    await tap('Send to kitchen');
    await flush(20);
    expect(quotes()).toEqual([{}, { for: 'popup', serve: 'sync' }]);
    expect(dom.text()).toMatch(/Send it for Table .?7.?\?/);
    expect(dom.text()).toMatch(/Sara.? is still choosing/);
    expect(dom.text()).toMatch(/Food around .?8:39.PM/);
    expect(dom.text()).toContain('only the staff can remove an item');
    await tap('Yes, send it');
    expect(sent()).toEqual([{ send_id: expect.any(String), quote_hash: 'H1', serve: 'sync' }]);
    expect(dom.container.querySelector('[role=dialog]')).toBeNull();
    expect(dom.text(), 'a tap proves nothing').not.toContain('received');
  });

  it('"Drinks first" goes with it', async () => {
    await inCart();
    await tap('Drinks first');
    await tap('Send to kitchen');
    await flush(20);
    await tap('Yes, send it');
    expect(sent()[0].serve).toBe('immediate');
  });

  it('a lost answer: the phone says it does not know, and the same id goes again only when somebody presses', async () => {
    await popup();
    answers['POST /send'] = () => Promise.reject(new TypeError('network'));
    await tap('Yes, send it');
    expect(dom.text()).toContain('We do not know yet if it went');
    expect(sent()).toHaveLength(1);
    answers['POST /send'] = () => reply(200, { data: { state: 'pending' } });
    await tap('Yes, send it');
    expect(sent()[1]).toEqual(sent()[0]);
  });

  it('somebody changed the cart meanwhile: the popup shows the new order, with an id of its own', async () => {
    await popup();
    answers['POST /send'] = () => refused(409, 'QR_QUOTE_CHANGED', undefined, { quote: quote({ quote_hash: 'H2', totals: [{ total_minor: 1000000, modes: ['Cash'] }] }) });
    await tap('Yes, send it');
    expect(dom.text()).toContain('The order has changed');
    expect(dom.text()).toContain('Rs 10,000');
    answers['POST /send'] = () => reply(200, { data: { state: 'pending' } });
    await tap('Yes, send it');
    expect(sent()[1].quote_hash).toBe('H2');
    expect(sent()[1].send_id).not.toBe(sent()[0].send_id);
  });

  it('a change that comes by the stream: Yes is off until the total is the new one', async () => {
    await popup();
    let go!: () => void;
    answers['POST /quote'] = () => new Promise((ok) => (go = () => ok(reply(200, { data: quote({ quote_hash: 'H3' }) }))));
    await lines[0]!.say('view', view({ version: 9, cart: { lines: [line({ quantity: 5 })] } }));
    expect(disabled('Yes, send it')).toBe(true);
    await flush(20);
    go();
    await flush(8);
    expect(disabled('Yes, send it')).toBe(false);
    await tap('Yes, send it');
    expect(sent()[0].quote_hash).toBe('H3');
  });

  it('[02q S-2; QA P3-13] "Drinks first" stays until the order has gone: after the menu, after Stop; the next order starts anew', async () => {
    const chosen = () => [...dom.container.querySelectorAll('.gq__two button')].map((b) => b.getAttribute('aria-pressed'));
    await inCart();
    await tap('Drinks first');
    await tap('Menu');
    await tap('Our order');
    expect(chosen()).toEqual(['false', 'true']);
    const wait = { send_id: 'S1', by: 'Ali', remaining_ms: 5000, lines: [] };
    await lines[0]!.say('view', view({ version: 21, pending: wait, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 22 }));
    expect(chosen()).toEqual(['false', 'true']);
    await lines[0]!.say('view', view({ version: 23, pending: wait, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 24, rounds: [{ order_id: 'O1', source: 'qr', by: 'Ali', placed_at: 1, lines: [] }] }));
    expect(chosen()).toEqual(['true', 'false']);
  });

  it('[02q C-5, B-6; QA P3-7] fewer left than asked for: the cart says it too, so that the smaller total is explained', async () => {
    answers['POST /quote'] = () => reply(200, { data: quote({ lines: [{ ...line({ blocked: 'sold_out' }), left: 3 }] }) });
    await inCart();
    await flush(8);
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull();
    expect(dom.container.querySelector('.gq__line')?.textContent).toContain('Only 3 left');
  });

  it('fewer left than asked for: named, and "Leave that out" in the place of Yes', async () => {
    answers['POST /quote'] = () => reply(200, { data: quote({ lines: [{ ...line({ blocked: 'sold_out' }), left: 3 }, { ...line({ line_id: 'L2', name: 'Karahi' }), left: null }] }) });
    await popup();
    expect(dom.text()).toContain('Only 3 left');
    expect(dom.buttons().some((b) => b.textContent === 'Yes, send it')).toBe(false);
    await tap('Leave that out');
    expect(quotes().filter((q) => q.drop_refused)).toHaveLength(1);
    // the dish is back meanwhile: nothing had to go, and the phone sees it
    answers['POST /quote'] = () => reply(200, { data: quote() });
    await tap('Leave that out');
    await flush(20);
    expect(dom.text()).not.toContain('Only 3 left');
    expect(disabled('Yes, send it')).toBe(true); // QA P5-22: not within a double tap
    await act(async () => { await new Promise((r) => setTimeout(r, 650)); });
    expect(disabled('Yes, send it')).toBe(false);
  });

  it('QA P5-11: a dish comes back while the popup is open: its row says so, and the button that is another one now rests for a moment', async () => {
    answers['POST /quote'] = () => reply(200, { data: quote({ lines: [{ ...line({ blocked: 'off' }), left: null }, { ...line({ line_id: 'L2', name: 'Karahi' }), left: null }] }) });
    await popup();
    expect(disabled('Leave that out')).toBe(false);
    vi.useFakeTimers();
    answers['POST /quote'] = () => reply(200, { data: quote({ lines: [{ ...line(), left: null }, { ...line({ line_id: 'L2', name: 'Karahi' }), left: null }] }) });
    await lines[0]!.say('availability', { version: 3, menu: '"a"', day_open: true, unavailable: [{ item_id: 'I9', why: 'off' }] });
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(dom.container.querySelector('[role="dialog"] li')?.textContent).toContain('Available again');
    expect(disabled('Yes, send it')).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(disabled('Yes, send it')).toBe(false);
  });

  it('QA P5-36: the owner changes tax or service: no price moves, and the total is asked for again', async () => {
    await inCart();
    const before = quotes().length;
    await lines[0]!.say('availability', { version: 2, menu: '"b"', day_open: true, unavailable: [] });
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    expect(quotes().length).toBe(before + 1);
  });

  it('QA P5-34: the price of a line changes: its total is asked for again', async () => {
    await inCart();
    const before = quotes().length;
    await lines[0]!.say('view', view({ version: 6, cart: { lines: [line({ price_minor: 46000 })] } }));
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    expect(quotes().length).toBe(before + 1);
  });

  it('QA P5-19: also the only line can be left out', async () => {
    answers['POST /quote'] = () => reply(200, { data: quote({ totals: [], lines: [{ ...line({ blocked: 'gone' }), left: null }] }) });
    await popup();
    await tap('Leave that out');
    expect(quotes().filter((q) => q.drop_refused)).toHaveLength(1);
  });

  it('a total that could not be asked for is asked again by itself, and its message goes', async () => {
    await seated();
    vi.useFakeTimers();
    answers['POST /quote'] = () => refused(429, 'RATE_LIMITED');
    await tap('Our order');
    expect(dom.text()).toContain('Too many taps');
    answers['POST /quote'] = () => reply(200, { data: quote() });
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(dom.text()).toContain('Rs 9,280');
    expect(dom.text()).not.toContain('Too many taps');
  });

  it('the cart is emptied by the other phone while the popup is open: it closes, and stays closed for the next dish', async () => {
    await popup();
    await lines[0]!.say('view', view({ version: 8, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 9 }));
    expect(dom.container.querySelector('[role=dialog]')).toBeNull();
  });

  it('no figure from the hub: it says who knows, never nothing; dishes that are only weighed need no such word', async () => {
    answers['POST /quote'] = () => reply(200, { data: quote({ totals: [] }) });
    await inCart();
    expect(dom.text()).toContain('The order taker will tell you the total');
    answers['POST /quote'] = () => reply(200, { data: quote({ totals: [], lines: [{ ...line({ quantity: null, wanted_g: 1000, price_minor: null }), left: null }] }) });
    await tap('Send to kitchen');
    await flush(20);
    expect(dom.text()).not.toContain('The order taker will tell you the total');
  });

  it('no popup when the owner switched it off: the words and the total stand in the cart', async () => {
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, settings: { ...MENU.settings, confirm_popup: false, default_serve: 'immediate' } } });
    await inCart();
    expect(dom.text()).toContain('only the staff can remove an item');
    await tap('Send to kitchen');
    expect(sent()).toMatchObject([{ quote_hash: 'H1', serve: 'immediate' }]);
  });

  it.each([
    ['the table is with the staff', { shown: 'ask_staff' }],
    ['the kitchen is closed', {}],
  ])('%s: Send is off and no price is asked for', async (_name, o) => {
    await seated();
    await lines[0]!.say('view', view(o));
    if (Object.keys(o).length === 0) await lines[0]!.say('availability', { version: 2, menu: '"a"', day_open: false, unavailable: [] });
    await tap('Our order');
    await flush(20);
    expect(disabled('Send to kitchen')).toBe(true);
    expect(quotes()).toEqual([]);
  });

  const waiting = { send_id: 'S1', by: 'Sara', remaining_ms: 5000, lines: [{ name: 'Naan', quantity: 2, wanted_g: null }] };
  const round = { order_id: 'O1', source: 'qr', by: 'Sara', placed_at: 1, promise_ms: null, lines: [{ name: 'Naan', quantity: 2, wanted_g: null, status: 'queued' }, { name: 'Fish', quantity: 1, wanted_g: 1500, status: 'queued' }] };

  it('every phone counts down and can stop it; "Order received" only from a view that has the order (S-3)', async () => {
    await seated();
    await lines[0]!.say('view', view({ version: 6, pending: waiting, cart: { lines: [] } }));
    expect(dom.text()).toMatch(/5.*Going to the kitchen.*Sara.? sent it.*2 .?Naan/);
    await tap('Stop, take it back');
    expect(calls.at(-1)).toMatchObject({ path: '/undo', body: { send_id: 'S1' } });
    await lines[0]!.say('view', view({ version: 7 }));
    expect(dom.text()).not.toContain('received');
    await lines[0]!.say('view', view({ version: 8, pending: { ...waiting, send_id: 'S2' }, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 9, rounds: [round], cart: { lines: [] } }));
    expect(dom.text()).toContain('Order received');
    await tap('Our table');
    expect(dom.text()).toMatch(/Ordered.*Sara.*2 .?Naan.*1\.5 kg .?Fish/);
  });

  it('QA P6-15: an order that was taken back is said on every phone; one that went, or that the hub refused, is not called that', async () => {
    const said = () => dom.text().includes('Not sent. It is still in your order.');
    const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 900)); });
    await seated();
    await lines[0]!.say('view', view({ version: 6, pending: waiting, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 7 }));
    await wait();
    expect(said()).toBe(true);
    await lines[0]!.say('view', view({ version: 8, pending: { ...waiting, send_id: 'S2' }, cart: { lines: [] } }));
    expect(said()).toBe(false);
    await lines[0]!.say('view', view({ version: 9, rounds: [round], cart: { lines: [] } }));
    await wait();
    expect(said()).toBe(false);
    await lines[0]!.say('view', view({ version: 10, rounds: [round], pending: { ...waiting, send_id: 'S3' }, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 11, rounds: [round], notice: { reason: 'restart', items: [] } }));
    await wait();
    expect(said()).toBe(false);
  });

  it('QA P5-10: while it goes: the photo of a dish that is in it, the table and who, a bar that runs down, Stop below its question', async () => {
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: [MENU.items[0]!, { ...MENU.items[1]!, name: 'Fish', photo: 'ab12' }] } });
    await seated();
    await lines[0]!.say('view', view({ version: 6, pending: { ...waiting, lines: [...waiting.lines, { name: 'Fish', quantity: 1, wanted_g: null }] }, cart: { lines: [] } }));
    expect(dom.container.querySelector('.gq__going img')?.getAttribute('src')).toBe('/g/v1/media/ab12');
    expect(dom.text().replace(/[\u2066-\u2069]/g, '')).toMatch(/Table 7, Sara sent it.*Changed your mind\?.*Stop, take it back/);
    expect(dom.container.querySelector<HTMLProgressElement>('progress')?.value).toBeGreaterThan(4_000);
  });

  it('QA P5-9: the order went: the phone that stood on "Our order" shows the food; one that looks at the menu stays there', async () => {
    const pressed = () => dom.container.querySelector('.gq__tabs [aria-pressed="true"]')?.textContent;
    await seated();
    await lines[0]!.say('view', view({ version: 6, rounds: [round], cart: { lines: [] } }));
    expect(pressed()).toBe('Menu');
    await tap('Our order');
    await lines[0]!.say('view', view({ version: 7, rounds: [round], pending: { ...waiting, send_id: 'S2' }, cart: { lines: [] } }));
    await lines[0]!.say('view', view({ version: 8, rounds: [round, { ...round, order_id: 'O2' }], cart: { lines: [] } }));
    expect(pressed()).toBe('Our table');
    expect(dom.text()).toContain('Order received');
    expect(dom.text()).not.toContain('Nothing chosen yet');
  });

  it('[02q §3.9, PR-6] QA P7-8: "Our order" and "Our table" open at their top, also when the page changes by itself; the menu comes back where the guest left it', async () => {
    let y = 0;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
    vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, top: number) => void (y = top)) as typeof window.scrollTo);
    const move = (to: number) => act(async () => {
      y = to;
      window.dispatchEvent(new Event('scroll'));
    });
    await seated();
    await move(900);
    await tap('Our table');
    expect(y).toBe(0);
    await move(300);
    await tap('Menu');
    expect(y).toBe(900);
    await lines[0]!.say('view', view({ version: 6, rounds: [round] }));
    expect(y).toBe(900);
    await tap('Our order');
    expect(y).toBe(0);
    await move(250);
    await lines[0]!.say('view', view({ version: 7, rounds: [round, { ...round, order_id: 'O2' }], cart: { lines: [] } }));
    expect(dom.container.querySelector('.gq__tabs [aria-pressed="true"]')?.textContent).toBe('Our table');
    expect(y).toBe(0);
    await tap('Menu');
    expect(y).toBe(900);
    vi.restoreAllMocks();
  });

  it('[02q PR-1, PR-7; QA P3-11] a paid extra is never chosen for the guest; where one is needed he picks it himself', async () => {
    const group = (group_id: string, min: number) => ({ group_id, name: group_id, min, max: 2, options: [{ option_id: 'PAID', name: 'Cheese', is_default: true, price_minor: 5000 }, ...(min === 0 ? [{ option_id: 'FREE', name: 'Salad', is_default: true, price_minor: 0 }] : [])] });
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: [{ ...MENU.items[0]!, option_groups: ['A'] }, { ...MENU.items[1]!, option_groups: ['B'] }], option_groups: [group('A', 0), group('B', 1)] } });
    await seated();
    const plus = [...dom.container.querySelectorAll<HTMLElement>('.gq__plus')];
    dom.click(plus[0]!);
    await flush(8);
    expect(calls.at(-1)!.body.op.options).toEqual([{ option_id: 'FREE', quantity: 1 }]);
    dom.click(plus[1]!);
    expect(dom.container.querySelector('.gq__sheet [aria-pressed="true"]')).toBeNull();
    expect((dom.container.querySelector('.gq__go--foot') as HTMLButtonElement).disabled).toBe(true);
    await tap('Cheese +50');
    expect(dom.container.querySelector('.gq__go--foot')?.textContent).toContain('2,210');
    dom.click(dom.container.querySelector('.gq__go--foot')!);
    await flush(8);
    expect(calls.at(-1)!.body.op).toMatchObject({ item_id: 'I2', options: [{ option_id: 'PAID', quantity: 1 }] });
  });

  it('[QA P3-12] Stop with no connection at 0: not known yet if it went', async () => {
    await seated();
    answers['POST /undo'] = () => Promise.reject(new TypeError('offline'));
    await lines[0]!.say('view', view({ version: 6, pending: { ...waiting, remaining_ms: 0 }, cart: { lines: [] } }));
    await tap('Stop, take it back');
    expect(dom.text()).toContain('We do not know yet if it went');
  });

  it('too late to stop: it says so', async () => {
    await seated();
    answers['POST /undo'] = () => reply(200, { data: { undone: false, state: 'sent' } });
    await lines[0]!.say('view', view({ version: 6, pending: waiting, cart: { lines: [] } }));
    await tap('Stop, take it back');
    expect(dom.text()).toContain('gone to the kitchen already');
  });

  it('it did not go and somebody presses Stop: never "gone to the kitchen"', async () => {
    await seated();
    answers['POST /undo'] = () => reply(200, { data: { undone: false, state: 'not_sent' } });
    await lines[0]!.say('view', view({ version: 6, pending: waiting, cart: { lines: [] } }));
    await tap('Stop, take it back');
    expect(dom.text()).not.toContain('gone to the kitchen already');
  });

  it('an order of before is not news on a reload; one that went while the line was lost is', async () => {
    await seated();
    expect(dom.text()).not.toContain('Order received');
    vi.useFakeTimers();
    await lines[0]!.cut();
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    await lines[1]!.say('view', view({ version: 9, rounds: [round] }));
    expect(dom.text()).toContain('Order received');
    vi.useRealTimers();
    dom.unmount();
    dom = mount();
    answers['GET /me'] = () => reply(200, { data: { view: view({ rounds: [round] }) } });
    await open('/q');
    expect(dom.text()).not.toContain('Order received');
  });

  it('it did not go: which dish, or why; an ended visit says it too', async () => {
    await seated();
    await lines[0]!.say('view', view({ version: 6, notice: { kind: 'not_sent', reason: 'items', items: ['Raita'], at: 1 } }));
    expect(dom.text()).toMatch(/Not sent: .?Raita.? is finished/);
    await lines[0]!.say('view', view({ version: 7, notice: { kind: 'not_sent', reason: 'bill_paid', items: [], at: 1 } }));
    expect(dom.text()).toContain('the bill is paid');
    // QA P4-10: allowed again → "send it again", not "order with the order taker" above an open Send
    const paused = { kind: 'not_sent', reason: 'paused', items: [], at: 1 };
    await lines[0]!.say('view', view({ version: 8, shown: 'paused', notice: paused }));
    expect(dom.text()).toContain('Please order with the order taker');
    await lines[0]!.say('view', view({ version: 9, notice: paused }));
    expect(dom.text()).toContain('Not sent. Please send it again.');
    expect(dom.text()).not.toContain('Please order with the order taker');
    await lines[0]!.say('ended', { ended: true, reason: 'others_seated', bill_until: null, notice: { kind: 'not_sent', reason: 'ask_staff', items: [], at: 1 } });
    expect(dom.text()).toContain('Your order was not sent');
  });
});

it('an event cut in two by the network is read once, whole', () => {
  const got: unknown[] = [];
  const feed = blocks((event, data) => got.push([event, data]));
  feed('retry: 2000\n\nevent: vi');
  feed('ew\ndata: {"a":1}\n');
  expect(got).toEqual([]);
  feed('\nevent: ping\ndata: {}\n\n');
  expect(got).toEqual([['view', { a: 1 }], ['ping', {}]]);
});

describe('02q §3.7 M-4, §3.11: our table', () => {
  const ours = async (o: object = {}) => {
    await seated();
    await lines[0]!.say('view', view({ rounds: [round], ...o }));
    await tap('Our table');
  };

  it('QA P6-16: the row of calls slides until the answer to the tap is seen, once', async () => {
    await seated();
    const row = [...document.querySelectorAll('li')].find((x) => x.textContent!.includes('Water'))!;
    const box = row.parentElement!;
    row.getBoundingClientRect = () => ({ left: 300, right: 510 }) as DOMRect;
    box.getBoundingClientRect = () => ({ left: 0, right: 390 }) as DOMRect;
    await tap('Water');
    const calls = [{ shortcut_id: 'water', at: round.placed_at, done: false }];
    await lines[0]!.say('view', view({ version: 7, calls }));
    expect(box.scrollLeft).toBe(120);
    box.scrollLeft = 0;
    await lines[0]!.say('view', view({ version: 8, calls: [...calls] }));
    expect(box.scrollLeft).toBe(0);
  });

  it('calls: the owner’s words; one tap asks, the page says since when, and that it was seen', async () => {
    await ours();
    expect(dom.text(), 'one that orders is no call').not.toContain('4 roti');
    await tap('Water');
    expect(calls.at(-1)).toMatchObject({ path: '/call', body: { shortcut_id: 'water' }, token: 'Bearer TOK' });
    await lines[0]!.say('view', view({ version: 7, rounds: [round], calls: [{ shortcut_id: 'water', at: round.placed_at, done: false }] }));
    expect(dom.text()).toMatch(/Called at .*(AM|PM)/);
    await lines[0]!.say('view', view({ version: 8, rounds: [round], calls: [{ shortcut_id: 'water', at: round.placed_at, done: true }] }));
    expect(dom.text()).toContain('Somebody has seen it');
  });

  it('QA P4-9: "a little longer" goes by the hub’s time, also on a phone whose clock is wrong', async () => {
    const hub = Date.now() + 3_600_000;
    const dated = (ms: number) => () => new Response(JSON.stringify({ data: MENU }), { status: 200, headers: { date: new Date(ms).toUTCString() } });
    answers['GET /menu'] = dated(hub);
    await ours();
    await lines[0]!.say('view', view({ version: 8, rounds: [{ ...round, promise_ms: hub - 60_000 }] }));
    expect(dom.text()).toContain('A little longer');
    await lines[0]!.say('view', view({ version: 9, rounds: [{ ...round, promise_ms: hub + 779_000 }] }));
    expect(dom.text()).toContain('About');
    expect(dom.text()).toContain('13 min to go'); // QA P5-13: the big words too
    answers['GET /menu'] = dated(Date.now());
    await guestApi.menu('TOK'); // the page keeps what it heard last
  });

  it('how far each dish is; a dish taken off stays, struck through; the time only while it is ahead (§3.6, R5-3, R11-8)', async () => {
    const dish = (name: string, status: string | null) => ({ name, quantity: 2, wanted_g: null, status });
    const at = (promise_ms: number | null, lines: object[]) => view({ version: 8, rounds: [{ ...round, promise_ms, lines }] });
    await ours();
    await lines[0]!.say('view', at(Date.now() + 600_000, [dish('Naan', 'served'), dish('Karahi', 'cooking'), dish('Raita', 'removed')]));
    expect(dom.text()).toMatch(/About .*(AM|PM).*Naan.*Served.*Karahi.*Cooking.*Raita.*Taken off the order/);
    expect([...dom.container.querySelectorAll('s')].map((s) => s.textContent)).toEqual(['2 Raita']);
    await lines[0]!.say('view', at(Date.now() - 1000, [dish('Karahi', 'cooking')]));
    expect(dom.text()).toContain('A little longer');
    expect(dom.text()).not.toContain('About');
    await lines[0]!.say('view', at(null, [dish('Karahi', null)]));
    expect(dom.container.querySelectorAll('.gq__status'), 'the owner does not show it').toHaveLength(0);
    expect(dom.text()).not.toContain('A little longer');
    await lines[0]!.say('view', at(null, [dish('Karahi', 'removed')]));
    expect(dom.text(), 'nothing is left to pay').not.toContain('Bill');
  });

  it('a call goes before anything is ordered; the bill comes with the first order; no amount outside the bill (PR-3)', async () => {
    await ours({ rounds: [] });
    expect(dom.text()).toContain('Water');
    expect(dom.text()).not.toContain('Bill');
    await lines[0]!.say('view', view({ version: 7, rounds: [round] }));
    expect(dom.text()).toContain('Bill');
    expect(dom.text()).not.toMatch(/Rs|2,/);
  });

  it('the bill: each payment mode’s total where they differ, a dish without its weight, and the ask', async () => {
    await ours();
    await tap('See the bill, or ask for it');
    await read();
    const text = dom.text();
    expect(text).toMatch(/2 ×.*Naan.*80/);
    expect(text).toMatch(/1\.25 kg.*Mutton.*2,320/);
    // P4-2: a left-to-right box of its own turns "1 ×" round on an Urdu phone; the page's direction puts it right
    expect([...dom.container.querySelectorAll('.gq__bill h3 [dir]')].map((e) => e.textContent)).toEqual(['1.25 kg']);
    expect(text).toMatch(/Fish.*priced after weighing/);
    expect(text).toMatch(/Cash.*Rs 2,784.*Card.*Rs 2,520/);
    const card = [...dom.container.querySelectorAll<HTMLButtonElement>('.gq__modes button')].find((b) => b.textContent!.includes('Card'))!;
    dom.click(card);
    await flush(8);
    expect(calls.find((c) => c.path === '/ask-bill')?.body).toEqual({ mode_id: 'card' });
    await lines[0]!.say('view', view({ version: 9, rounds: [round], bill_asked: { mode_id: 'card', at: round.placed_at } }));
    expect(dom.text()).toMatch(/The bill is asked for: .?Card/);
    expect(dom.text(), 'the rows are those of the card').toMatch(/Tax \u20685%\u2069/);
  });

  it('P4-4: a share paid by card, the rest in cash: each tax row names its own', async () => {
    const mixed = sum('cash', 'Cash', 38400, { paid_minor: 80000 });
    mixed.rows.push({ kind: 'tax', minor: 9300, rate_bp: 500, modes: ['Card'], included: false });
    answers['GET /bill'] = () => reply(200, { data: { bills: [bill({ sums: [mixed, sum('card', 'Card', 12000)] })], prices: { currency: 'PKR', exponent: 2 } } });
    await ours();
    await tap('See the bill, or ask for it');
    await read();
    expect(dom.text()).toMatch(/Tax \u206816%\u2069 \(Cash\).*Tax \u20685%\u2069 \(Card\).?93/);
  });

  it('paid in full and opened again: with nothing left to pay there is nothing to ask for', async () => {
    const full = (id: string, name: string) => sum(id, name, 0, { paid_minor: 240000, left_minor: 0 });
    answers['GET /bill'] = () => reply(200, { data: { bills: [bill({ sums: [full('cash', 'Cash'), full('card', 'Card')] })], prices: { currency: 'PKR', exponent: 2 } } });
    await ours();
    await tap('See the bill, or ask for it');
    await read();
    expect(dom.text()).toMatch(/Naan/);
    expect(dom.container.querySelector('.gq__modes')).toBeNull();
  });

  it('QA P4-26: what comes or goes by itself moves no button: the ask stands under them, "Order received" over the page', async () => {
    await ours();
    await tap('See the bill, or ask for it');
    await read();
    // the bill's sheet stands on the bottom: the line has its place before anybody asked
    const place = dom.container.querySelector('.gq__asked')!;
    expect(place.children).toHaveLength(1);
    expect(place.firstElementChild!.getAttribute('aria-hidden')).toBe('true');
    expect(place.textContent).toContain('The bill is asked for');
    await lines[0]!.say('view', view({ version: 9, rounds: [round], bill_asked: { mode_id: 'cash', at: round.placed_at } }));
    expect(place.children).toHaveLength(2);
    const asked = [...dom.container.querySelectorAll('[role="status"]')].filter((e) => e.textContent!.includes('The bill is asked for'));
    expect(asked).toHaveLength(2);
    const modes = dom.container.querySelector('.gq__modes')!;
    const see = [...dom.container.querySelectorAll('button')].find((b) => b.textContent!.includes('See the bill'))!;
    const after = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(asked.some((e) => after(modes, e))).toBe(true);
    expect(asked.every((e) => after(see, e))).toBe(true);
    await lines[0]!.say('view', view({ version: 10, rounds: [round, { ...round, order_id: 'O2' }] }));
    expect(dom.container.querySelector('.gq__over')?.textContent).toContain('Order received');
  });

  it('the same total for all modes is one total', async () => {
    answers['GET /bill'] = () => reply(200, { data: { bills: [bill({ sums: [sum('cash', 'Cash', 0), sum('card', 'Card', 0)] })], prices: { currency: 'PKR', exponent: 2 } } });
    await ours();
    await tap('See the bill, or ask for it');
    await read();
    expect(dom.container.querySelectorAll('.gq__totals--big p')).toHaveLength(1);
    expect(dom.container.querySelector('.gq__totals--big')!.textContent).toMatch(/Total.*2,400/);
  });

  it('the owner keeps the bill off the phone: it can still be asked for, without a figure (PR-6)', async () => {
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, settings: { ...MENU.settings, show_bill: false } } });
    await ours({ settings: { show_status: true, show_bill: false } });
    await tap('Cash');
    expect(calls.at(-1)).toMatchObject({ path: '/ask-bill', body: { mode_id: 'cash' } });
    expect(calls.some((c) => c.path === '/bill')).toBe(false);
  });

  it('QA P8-6: paid, and the bill is kept off the phone: no heading over nothing', async () => {
    const headings = () => [...dom.container.querySelectorAll('h2')].map((h) => h.textContent);
    await ours({ settings: { show_status: true, show_bill: false } });
    expect(headings()).toContain('Bill');
    await lines[0]!.say('view', view({ version: 9, rounds: [round], shown: 'paid', settings: { show_status: true, show_bill: false } }));
    expect(headings()).toContain('Ordered');
    expect(headings()).not.toContain('Bill');
  });

  it('paid: the bill as it was paid, nothing more to ask', async () => {
    answers['GET /bill'] = () => reply(200, { data: { bills: [bill({ state: 'paid', sums: [sum(null, null, 38400, { paid_minor: 278400, left_minor: 0 })], invoices: ['A-0012'] })], prices: { currency: 'PKR', exponent: 2 } } });
    await ours({ shown: 'paid' });
    await tap('See the bill');
    await read();
    expect(dom.text()).toMatch(/Paid\. Thank you!.*A-0012.*2,784/);
    expect(dom.container.querySelector('.gq__modes')).toBeNull();
  });

  it('QA P4-11: the owner takes the bill off the phones: an open one closes, and no button leads to an old one', async () => {
    store.keepBill({ token: 'OLD', table: '3' });
    await ours();
    await tap('See the bill, or ask for it');
    await read();
    expect(dom.text()).toContain('2,784');
    await lines[0]!.say('view', view({ version: 7, rounds: [round], settings: { show_status: true, show_bill: false } }));
    expect(dom.text()).not.toMatch(/2,784|See the bill/);
    expect(dom.container.querySelector('.gq__old')).toBeNull();
    await lines[0]!.say('view', view({ version: 8, rounds: [round] }));
    expect(dom.container.querySelector('.gq__old')).not.toBeNull();
    dom.unmount();
    // no table on this phone: only the hub's answer says so
    dom = mount();
    store.setToken(null);
    await open('/q');
    answers['GET /bill'] = () => refused(409, 'QR_NOT_ALLOWED', 'off');
    dom.click(dom.container.querySelector('.gq__old')!);
    await read();
    expect(dom.container.querySelector('.gq__old')).toBeNull();
    expect(store.oldBills(), 'it is kept for when he shows it again').toHaveLength(1);
  });

  it('QA P4-21: an old bill leaves the page by itself when the hub shows it no more, not before (V-3)', async () => {
    const me = (bill_until: number | null) => () => reply(200, { data: { ended: true, reason: 'cleaned', bill_until } });
    const reload = async () => {
      dom.unmount();
      dom = mount();
      await open('/q');
      await flush(8);
    };
    store.setToken(null);
    store.keepBill({ token: 'OLD', table: '3', look_at: 1 });
    const until = Date.now() + 3_600_000;
    answers['GET /me'] = me(until);
    await reload();
    expect(dom.container.querySelectorAll('.gq__old'), 'its time runs on').toHaveLength(1);
    expect(store.oldBills()).toMatchObject([{ token: 'OLD', look_at: until }]);
    store.lookAgain('OLD', 1);
    answers['GET /me'] = me(Date.now() - 1_000);
    await reload();
    expect(dom.container.querySelector('.gq__old')).toBeNull();
    expect(store.oldBills()).toEqual([]);
  });

  it('QA P4-20, P4-22: a tax inside the prices is said so; an Urdu phone keeps "16%" together', async () => {
    const s = sum('cash', 'Cash', 0);
    s.rows = [{ kind: 'items', minor: 45000, rate_bp: null, modes: [], included: false }, { kind: 'tax', minor: 6500, rate_bp: 1600, modes: ['Cash'], included: true }];
    answers['GET /bill'] = () => reply(200, { data: { bills: [bill({ sums: [s] })], prices: { currency: 'PKR', exponent: 2 } } });
    await ours();
    await tap('See the bill, or ask for it');
    await read();
    expect(dom.text()).toMatch(/Tax \u206816%\u2069, already in the prices/);
  });

  it('after the visit the paid bill stays, also when the phone scans another table; it goes when the hub shows it no more (K-4)', async () => {
    await ours();
    await lines[0]!.say('ended', { ended: true, reason: 'cleaned', bill_until: 9_999_999_999_999, notice: null });
    expect(dom.text()).toMatch(/Your bill from Table .?7/);
    dom.click(dom.container.querySelector('.gq__old')!);
    await read();
    expect(calls.at(-1)).toMatchObject({ path: '/bill', token: 'Bearer TOK' });
    expect(dom.text()).toContain('Mutton');
    await tap('Close');
    answers['GET /bill'] = () => refused(409, 'QR_NOT_ALLOWED', 'ended');
    dom.click(dom.container.querySelector('.gq__old')!);
    await read();
    expect(dom.container.querySelector('.gq__old')).toBeNull();
    expect(store.oldBills()).toEqual([]);
  });

  it('[02q V-8b, K-4] QA P8-4: two tabs, two tables: an old bill keeps the name of its own table', async () => {
    // the other tab sits at table 3 by now
    store.setTable('OLD', '1');
    store.setTable('NEW', '3');
    store.setToken('OLD');
    answers['GET /me'] = () => reply(200, { data: { ended: true, reason: 'new_party', bill_until: 9_999_999_999_999, notice: null } });
    await open('/q');
    expect(dom.text()).toMatch(/Your bill from Table .?1/);
    // read once more when the phone has long forgotten where that was
    for (let n = 0; n < 20; n++) store.setTable(`T${n}`, `${n + 20}`);
    dom.unmount();
    dom = mount();
    store.setToken('OLD');
    await open('/q');
    expect(store.oldBills()).toMatchObject([{ token: 'OLD', table: '1' }]);
  });

  it('the paid bill is offered also after a reload of a visit that ended meanwhile, and after a scan elsewhere with a slow answer', async () => {
    store.setToken('OLD');
    store.setTable('OLD', '7');
    answers['GET /me'] = () => reply(200, { data: { ended: true, reason: 'cleaned', bill_until: 9_999_999_999_999, notice: null } });
    await open('/q');
    expect(dom.text()).toMatch(/Your bill from Table .?7/);
    dom.unmount();
    dom = mount();
    store.dropBill('OLD');
    store.setToken('OLD');
    answers['GET /me'] = async () => {
      await new Promise((r) => setTimeout(r, 40));
      return reply(200, { data: { view: view({ shown: 'paid' }) } });
    };
    await open('/q/AAAAAAAAAAA1');
    act(() => dom.container.querySelector('form')?.requestSubmit());
    await act(async () => { await new Promise((r) => setTimeout(r, 90)); });
    await flush(8);
    expect(dom.text()).toMatch(/Your bill from Table .?7/);
  });

  it('the day is closed: not "scan again to order"', async () => {
    await seated();
    await lines[0]!.say('ended', { ended: true, reason: 'day_closed', bill_until: null, notice: null });
    expect(dom.text()).toContain('We have closed for today');
    expect(dom.text()).not.toMatch(/scan/i);
  });

  it('a visit that ended without a paid bill leaves none', async () => {
    await ours();
    await lines[0]!.say('ended', { ended: true, reason: 'timeout', bill_until: null, notice: null });
    expect(dom.container.querySelector('.gq__old')).toBeNull();
  });
});

it('[02q PR-2, M-1; QA P3-4] an amount with paisa has both digits, a whole one has none', () => {
  expect([80_040, 57_915, 53_460, 134_000, 5].map((m) => money(m, 2))).toEqual(['800.40', '579.15', '534.60', '1,340', '0.05']);
  expect(money(1_340, 0)).toBe('1,340');
});

describe('02q §3.14, §3.15, B-13: the menu and the page of a dish', () => {
  const item = (item_id: string, o: object = {}) => ({ ...MENU.items[0]!, item_id, name: item_id, ...o });
  const withMenu = async (o: object) => {
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, ...o } });
    await seated();
  };
  const op = () => calls.filter((c) => c.path === '/cart').at(-1)?.body.op;
  const foot = () => dom.container.querySelector<HTMLButtonElement>('.gq__go--foot')!;

  it('sizes are one card with the cheapest that can be had; nothing is preselected (PR-5)', async () => {
    await withMenu({ groups: [{ group_id: 'V', name: 'Handi', description: 'In clay', item_ids: ['H', 'F', 'Q'] }], items: [item('Q', { size: 'Quarter', price_minor: 60000 }), item('H', { size: 'Half', price_minor: 115000 }), item('F', { size: 'Full', price_minor: 216000 })] });
    await lines[0]!.say('availability', { version: 2, menu: '"a"', day_open: true, unavailable: [{ item_id: 'Q', why: 'sold_out' }] });
    expect(dom.container.querySelectorAll('.gq__card')).toHaveLength(1);
    expect(dom.container.querySelector('.gq__card')?.textContent).toMatch(/Handi.*from 1,150/);
    await tap('+');
    expect(op()).toBeUndefined();
    expect(foot().disabled).toBe(true);
    expect((dom.button('QuarterSold out') as HTMLButtonElement).disabled).toBe(true);
    await tap('Full2,160');
    expect(foot().textContent).toContain('2,160');
    await tap('Less spicy');
    dom.click(foot());
    await flush(8);
    expect(op()).toEqual({ kind: 'add', item_id: 'F', options: [], deal_choices: [], chips: ['mild'], note: '' });
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each([
    [true, 500, 'each when 4 share, before tax and service'],
    [true, 0, 'each when 4 share, before tax'],
    [false, 500, 'each when 4 share, before service'],
    [false, 0, 'each when 4 share'],
  ])('QA P5-2: the share of each says what is not in it (PR-5): tax extra %s, service %s', async (tax_extra, service_charge_bp, words) => {
    await withMenu({ prices: { ...MENU.prices, tax_extra, service_charge_bp }, items: [item('K', { price_minor: 270000, serves: { min: 3, max: 4 } })] });
    dom.click(dom.container.querySelector('.gq__open')!);
    expect([...dom.container.querySelectorAll('.gq__dish p')].map((x) => x.textContent)).toContain(`675 ${words}`);
  });

  it('QA P5-3: a weighed dish is asked how much, nothing is chosen for the guest, and the cart says its price per kg (D-33, PR-1)', async () => {
    const fish = item('W', { name: 'Fish', price_minor: 320000, unit: 'g', weighed: true, option_groups: ['S'] });
    answers['POST /cart'] = () => reply(200, { data: { cart: { version: 6, lines: [line({ item_id: 'W', name: 'Fish', options: ['Masala'], quantity: null, wanted_g: 500, price_minor: null })] } } });
    await withMenu({ items: [fish], option_groups: [{ group_id: 'S', name: 'Style', min: 0, max: 1, options: [{ option_id: 'M', name: 'Masala', is_default: false, price_minor: 10000 }] }] });
    await tap('+');
    expect(op()).toBeUndefined();
    expect(dom.container.querySelector('.gq__sheet [aria-pressed="true"]')).toBeNull();
    expect(foot().disabled).toBe(true);
    await tap('½ kg');
    dom.click(foot());
    await flush(8);
    expect(op()).toMatchObject({ kind: 'add', item_id: 'W', wanted_g: 500 });
    dom.click(dom.buttons().find((b) => b.textContent?.startsWith('Our order'))!);
    expect(dom.container.querySelector('.gq__line')?.textContent).toContain('3,200 per kg + 100'); // QA P5-39: the bill takes the extra once, not per kilo
  });

  it('QA P5-4: where a paid choice must be made, the card and the button say what the dish costs at least (PR-7)', async () => {
    const cheese = { group_id: 'CH', name: 'Cheese', min: 1, max: 1, options: [{ option_id: 'TWO', name: 'Two slices', is_default: false, price_minor: 9000 }, { option_id: 'ONE', name: 'One slice', is_default: false, price_minor: 5000 }] };
    const deal = { deal_id: 'D', category_id: 'C1', name: 'Lunch', description: null, price_minor: 100000, order: 9, photo: null, parts: [{ deal_part_id: 'P1', quantity: 2, choices: [{ item_id: 'Z', extra_price_minor: 1000 }] }] };
    await withMenu({ items: [item('Z', { name: 'Zinger', price_minor: 60000, option_groups: ['CH'] }), item('N')], option_groups: [cheese], deals: [deal] });
    const card = (name: string) => [...dom.container.querySelectorAll('.gq__card')].find((x) => x.querySelector('h3')?.textContent === name)!;
    expect(card('Zinger').textContent).toContain('from 650');
    expect(card('N').textContent).not.toContain('from');
    expect(card('Lunch').textContent).toContain('from 1,120'); // 1,000 + 2 × (10 + 50)
    dom.click(card('Zinger').querySelector('.gq__plus')!);
    expect(foot().textContent).toContain('from 650');
    await tap('Two slices +90');
    expect(foot().textContent).toMatch(/[^m] ?690$/);
  });

  it('a deal: one choice per part, its extra price in the button', async () => {
    const deal = { deal_id: 'D', category_id: 'C1', name: 'Family', description: null, price_minor: 300000, order: 0, serves: null, photo: null, parts: [{ deal_part_id: 'P1', quantity: 2, choices: [{ item_id: 'I1', extra_price_minor: 0 }, { item_id: 'G', extra_price_minor: 5000 }] }, { deal_part_id: 'P2', quantity: 1, choices: [{ item_id: 'I1', extra_price_minor: 0 }] }] };
    await withMenu({ items: [MENU.items[0]!, item('G', { name: 'Garlic naan' })], deals: [deal] });
    await tap('+');
    expect(foot().disabled).toBe(true);
    await tap('Garlic naan +100');
    expect(foot().textContent).toContain('3,100');
    dom.click(foot());
    await flush(8);
    expect(op()).toMatchObject({ deal_id: 'D', deal_choices: [{ deal_part_id: 'P1', item_id: 'G', options: [] }, { deal_part_id: 'P2', item_id: 'I1', options: [] }] });
    expect(op()).not.toHaveProperty('item_id');
  });

  it('QA P5-5, P5-6: in a deal a paid choice says what it adds for all its pieces; a part says what it is, a size once', async () => {
    const cheese = { group_id: 'CH', name: 'Cheese', min: 0, max: 1, options: [{ option_id: 'ONE', name: 'One slice', is_default: false, price_minor: 5000 }] };
    const parts = [{ deal_part_id: 'P1', quantity: 1, choices: [{ item_id: 'F', extra_price_minor: 0 }] }, { deal_part_id: 'P2', quantity: 4, choices: [{ item_id: 'I1', extra_price_minor: 0 }, { item_id: 'R', extra_price_minor: 3000 }] }];
    await withMenu({ items: [item('F', { name: 'Karahi Full', size: 'Full' }), MENU.items[0]!, item('R', { name: 'Roghni Naan', option_groups: ['CH'] })], option_groups: [cheese], deals: [{ deal_id: 'D', category_id: 'C1', name: 'Family deal', description: null, price_minor: 320000, order: 0, photo: null, parts }] });
    dom.click([...dom.container.querySelectorAll('.gq__card')].find((x) => x.querySelector('h3')?.textContent === 'Family deal')!.querySelector('.gq__plus')!);
    const heads = () => [...dom.container.querySelectorAll('.gq__part > p, .gq__part > .gq__pick:first-child > p')].map((x) => x.textContent);
    expect(heads()).toEqual(['1 × Karahi Full', '4 × Choose 1']);
    await tap('Roghni Naan +120');
    expect(heads()[1]?.trim()).toBe('4 × Roghni Naan');
    expect(foot().textContent).toContain('3,320');
    await tap('One slice +200');
    expect(foot().textContent).toContain('3,520');
  });

  it('the hub says no: the page of the dish stays open and says why', async () => {
    await seated();
    answers['POST /cart'] = () => refused(409, 'QR_CART_FULL');
    dom.click(dom.container.querySelectorAll<HTMLElement>('.gq__open')[0]!);
    dom.click(foot());
    await flush(8);
    expect(dom.container.querySelector('[role="dialog"] [role="alert"]')).not.toBeNull();
  });

  it('photos come by their address, late; without one the name stands on its colour', async () => {
    await withMenu({ items: [item('A', { photo: 'ab12' }), item('B')] });
    const [a, b] = [...dom.container.querySelectorAll('.gq__card')];
    expect(a!.querySelector('img')?.getAttribute('src')).toBe('/g/v1/media/ab12');
    expect(a!.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    expect(b!.querySelector('img')).toBeNull();
  });

  it('a dead card says so before a name is asked for; a good one names its table', async () => {
    const meta = document.createElement('meta');
    meta.name = 'qr-table';
    document.head.append(meta);
    meta.content = '7';
    await open('/q/AAAAAAAAAAA1');
    expect(dom.text()).toMatch(/Table .?7.*Assalam o alaikum/);
    dom.unmount();
    dom = mount();
    meta.content = '';
    await open('/q/AAAAAAAAAAA1');
    meta.remove();
    expect(joins()).toEqual([]);
    expect(dom.text()).toContain('This card does not work');
  });

  it('[02q P-1] both looks have the same words: only the class differs', async () => {
    await seated();
    const words = dom.text();
    expect(dom.container.querySelector('.gq--plain')).toBeNull();
    dom.unmount();
    dom = mount();
    const meta = Object.assign(document.createElement('meta'), { name: 'qr-template', content: 'plain' });
    document.head.append(meta);
    await open('/q');
    await lines.at(-1)!.say('view', view());
    await lines.at(-1)!.say('availability', { version: 1, menu: '"a"', day_open: true, unavailable: [] });
    meta.remove();
    expect(dom.container.querySelector('.gq--plain')).not.toBeNull();
    expect(dom.text()).toBe(words);
  });

  it('QA P5-18: ordering is switched off: a new phone reads it at once, is not invited, and joins nothing', async () => {
    const metas = [['qr-table', '7'], ['qr-off', '1']].map(([name, content]) => Object.assign(document.createElement('meta'), { name, content }));
    document.head.append(...metas);
    await open('/q/AAAAAAAAAAA1');
    for (const m of metas) m.remove();
    expect(joins()).toEqual([]);
    expect(dom.text()).toContain('Ordering from the phone is off now. Please order with the order taker.');
    expect(dom.text()).not.toContain('Order from here');
    expect(dom.text()).not.toContain('Try again');
  });

  it('QA P5-19: the dish whose page is open leaves the menu: the page says so and waits to be closed', async () => {
    await seated();
    dom.click([...dom.container.querySelectorAll<HTMLElement>('.gq__open')].find((x) => x.textContent?.startsWith('Naan'))!);
    answers['GET /menu'] = () => reply(200, { data: { ...MENU, items: MENU.items.slice(1) } });
    await lines[0]!.say('availability', { version: 2, menu: '"b"', day_open: true, unavailable: [] });
    await flush(8);
    expect(dom.container.querySelector('[role="dialog"]')?.textContent).toMatch(/Naan.*No longer on the menu/);
    expect(foot()).toBeNull();
    await tap('Close');
    expect(dom.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('QA P5-33: another guest sends: the open dish keeps its choices and its note; who sent is named', async () => {
    await seated();
    dom.click([...dom.container.querySelectorAll<HTMLElement>('.gq__open')].find((x) => x.textContent?.startsWith('Naan'))!);
    const note = () => dom.container.querySelector<HTMLTextAreaElement>('.gq__field--note textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note(), 'no mayo please');
      note().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await lines[0]!.say('view', view({ version: 8, pending: { send_id: 'S1', by: 'Sara', remaining_ms: 5000, lines: [{ name: 'Raita', quantity: 1, wanted_g: null }] } }));
    expect(dom.container.querySelector('.gq__going')).not.toBeNull();
    expect(note().closest('[inert]')).not.toBeNull();
    await lines[0]!.say('view', view({ version: 9, rounds: [{ order_id: 'O9', source: 'qr', by: 'Sara', placed_at: 1, promise_ms: null, lines: [] }] }));
    expect(dom.container.querySelector('.gq__going')).toBeNull();
    expect(note().value).toBe('no mayo please');
    expect(note().closest('[inert]')).toBeNull();
    expect(dom.text().replace(/[\u2066-\u2069]/g, '')).toContain('Order received, Sara sent it');
  });

  it('QA P5-30: near its end the note says how many letters are left', async () => {
    await seated();
    dom.click([...dom.container.querySelectorAll<HTMLElement>('.gq__open')].find((x) => x.textContent?.startsWith('Naan'))!);
    const note = dom.container.querySelector<HTMLTextAreaElement>('.gq__field--note textarea')!;
    const type = (text: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, text);
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    type('less oil');
    expect(dom.text()).not.toContain('letters left');
    type('x'.repeat(65));
    expect(dom.text()).toContain('15 letters left');
    type('x'.repeat(80));
    expect(dom.text()).toContain('0 letters left');
  });

  it('QA P5-35: who goes on tapping at the place of a dish that went keeps it there a little longer', async () => {
    await seated();
    await tap('Our order');
    await lines[0]!.say('view', view({ version: 9, cart: { lines: [line({ line_id: 'L2', name: 'Karahi' })] } }));
    const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
    await wait();
    act(() => void dom.container.querySelector('.gq__line')!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    await wait();
    expect(dom.container.querySelectorAll('.gq__line')).toHaveLength(2);
    await wait();
    expect(dom.container.querySelectorAll('.gq__line')).toHaveLength(1);
  });

  it('a dish that goes keeps its place for a moment', async () => {
    await seated();
    await tap('Our order');
    await lines[0]!.say('view', view({ version: 9, cart: { lines: [line({ line_id: 'L2', name: 'Karahi' })] } }));
    const rows = () => [...dom.container.querySelectorAll('.gq__line')].map((r) => r.textContent);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toMatch(/Naan.*Removed/);
    await act(async () => { await new Promise((r) => setTimeout(r, 1600)); });
    expect(rows()).toHaveLength(1);
  });
});
