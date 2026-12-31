import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { RiderRefused, type RiderNative, type RiderState, type RiderStop } from './native';
import { RiderApp } from './RiderApp';
import { EN, UR } from './strings';

// 12r §8.1: what the browser test (e2e/12r-rider.spec.ts) does not reach. The whole trip and every picture are there.

const STOP: RiderStop = { order_id: 'O12', token_label: 'D12', state: 'out', customer_name: 'Omar', phone: '03001234567', address_text: 'Tower 2', area_name: 'Lake View', paid: false, sent_again: false, dues: [{ mode_id: 'C', label: 'Cash', kind: 'cash', due_minor: 284_000 }] };
const base = (stops: RiderStop[], over: Partial<RiderState> = {}): RiderState => ({
  version: { name: '1', code: 1, update: 'none' }, permissions: { notifications: true, battery: true, exact_alarms: true, location: false }, tracking: { on: false, told: false, recording: false }, language: 'en', network: 'wifi', hub: null, paired: true, pairing: { code: null, error: null },
  people: [], session: { staff_id: 'A', name: 'Owais', signed_in: true, rules_read: true }, trips: stops.length === 0 ? [] : [{ trip_id: 'T', staff_id: 'A', dispatched_at: 1, float_minor: 0, stops }], queue: [], photos: [], notices: [], ...over,
});

let m: Mounted;
let listener: (s: RiderState) => void;
const native = {
  state: vi.fn(), onState: vi.fn(), deliver: vi.fn(), cameBack: vi.fn(), undo: vi.fn(), closeNotice: vi.fn(), call: vi.fn(), installUpdate: vi.fn(), signOut: vi.fn(), openSetting: vi.fn(), understoodLocation: vi.fn(), showCrash: vi.fn(), setLanguage: vi.fn(),
  setHub: vi.fn(), pair: vi.fn(), signIn: vi.fn(), takePhoto: vi.fn(), pickPhoto: vi.fn(), dropPhoto: vi.fn(), understoodRules: vi.fn(),
} satisfies Record<keyof RiderNative, unknown>;

async function show(s: RiderState, now = 0): Promise<void> {
  native.state.mockResolvedValue(s);
  m.render(<RiderApp native={native as unknown as RiderNative} now={() => now} firstRun={{ done: () => true, close: () => undefined }} />);
  await act(async () => undefined);
}
const press = async (label: string) => {
  m.click(m.button(label));
  await act(async () => undefined);
};
const type = (el: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const at = () => m.container.querySelector('.rd')?.getAttribute('data-screen');

beforeEach(() => {
  vi.resetAllMocks();
  native.onState.mockImplementation((l: (s: RiderState) => void) => {
    listener = l;
    return () => undefined;
  });
  native.deliver.mockResolvedValue('C1');
  m = mount();
});
afterEach(() => m.unmount());

describe('[12r QA R-75] a page that has just opened', () => {
  it('takes no finger for 400 ms, every page anew; new data on the same page does not count', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const fresh = () => m.container.querySelector('.rd')!.hasAttribute('data-fresh');
      await show(base([STOP]));
      act(() => void vi.advanceTimersByTime(400));
      expect(fresh()).toBe(false);
      await press('D12');
      expect([at(), fresh()]).toEqual(['stop', true]);
      act(() => void vi.advanceTimersByTime(399));
      expect(fresh()).toBe(true);
      act(() => void vi.advanceTimersByTime(1));
      expect(fresh()).toBe(false);
      act(() => listener(base([{ ...STOP }])));
      expect(fresh()).toBe(false);
      await press(EN.could_not);
      expect([at(), fresh()]).toEqual(['why', true]);
      act(() => void window.riderBack!()); // the phone's own back button is not held
      expect(at()).toBe('stop');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('[12r RT-4, QA R-63] the back button of the phone', () => {
  const back = () => {
    let r: boolean | undefined;
    act(() => void (r = window.riderBack!()));
    return r;
  };
  const wallet: RiderStop = { ...STOP, dues: [...STOP.dues, { mode_id: 'J', label: 'JazzCash', kind: 'wallet', due_minor: 257_000 }] };

  it('[QA P9-50] in Urdu the ways to pay the system named read in Urdu, a name of the owner stays as typed', async () => {
    const dues = [...STOP.dues.filter((d) => d.kind !== 'cash'), { mode_id: 'C', label: 'Cash', kind: 'cash', due_minor: 270_000 }, { mode_id: 'J', label: 'JazzCash', kind: 'wallet', due_minor: 257_000 }, { mode_id: 'N', label: 'NayaPay', kind: 'wallet', due_minor: 257_000 }];
    await show(base([{ ...STOP, dues }], { language: 'ur' }));
    await press('D12');
    await press(UR.delivered);
    expect([...m.container.querySelectorAll('[data-mode] bdi')].map((x) => x.textContent)).toEqual(['کیش', 'جاز کیش', 'NayaPay']);
  });

  it('one page back; the number and the reason he typed stay; from the list it leaves the app', async () => {
    await show(base([wallet]));
    await press('D12');
    await press(EN.delivered);
    await press('JazzCash');
    type(m.container.querySelector<HTMLInputElement>('#number')!, 'QA1940');
    expect([back(), at()]).toEqual([true, 'paid']);
    await press('JazzCash');
    expect(m.container.querySelector<HTMLInputElement>('#number')!.value).toBe('QA1940');
    expect([back(), at(), back(), at()]).toEqual([true, 'paid', true, 'stop']);
    await press(EN.could_not);
    await press(EN.reason_other);
    type(m.container.querySelector<HTMLInputElement>('#note')!, 'gate shut');
    expect([back(), at()]).toEqual([true, 'stop']);
    await press(EN.could_not);
    expect(m.container.querySelector<HTMLInputElement>('#note')!.value).toBe('gate shut');
    expect([back(), at(), back(), at(), back()]).toEqual([true, 'stop', true, 'list', false]);
  });

  it('while a tap is being saved it does nothing', async () => {
    let saved: (id: string) => void = () => undefined;
    native.deliver.mockReturnValue(new Promise<string>((r) => (saved = r)));
    await show(base([STOP]));
    await press('D12');
    await press(EN.delivered);
    await press(EN.cash_yes);
    expect([back(), at()]).toEqual([true, 'cash']);
    await act(async () => saved('C1'));
    expect([at(), back()]).toEqual(['list', false]);
  });

  it('[QA R-64] signed out himself: "Who is riding?", nothing of his money, no way back to it; the next rider finds nothing typed', async () => {
    const people = [{ staff_id: 'A', name: 'Owais' }, { staff_id: 'B', name: 'Kashif' }];
    const done: RiderStop = { ...STOP, state: 'delivered', said: 'cash' };
    await show(base([done], { people }));
    expect(at()).toBe('finished');
    act(() => listener(base([done], { people, session: null })));
    expect([at(), back()]).toEqual(['pin', false]);
    expect(m.text()).toContain(EN.pin_title);
    expect(m.text()).not.toContain('2,840');
    expect([...m.container.querySelectorAll('button')].map((b) => b.textContent)).not.toContain(EN.back);
    act(() => listener(base([done], { people, session: { staff_id: 'B', name: 'Kashif', signed_in: true, rules_read: true } })));
    expect(at()).toBe('no_trip');
  });
});

describe('[12r SW-2, QA R-89] the owner has switched the rider app off', () => {
  it.each([['en', 'The rider app is off. The owner turns it on in the owner app, under Delivery.'], ['ur', 'رائیڈر ایپ بند ہے۔']] as const)('the PIN page says so (%s), not "It did not work"', async (language, words) => {
    native.signIn.mockResolvedValue({ result: 'refused', code: 'RIDER_APP_OFF' });
    await show(base([], { language, people: [{ staff_id: 'A', name: 'Owais' }], session: null }));
    for (const d of ['1', '2', '3', '4']) await press(d);
    m.click(m.container.querySelector('.rd-ok')!);
    await act(async () => undefined);
    expect(native.signIn).toHaveBeenCalledTimes(1);
    expect(m.text()).toContain(words);
  });
});

describe('[12r §8.1] one stop', () => {
  it('a paid order asks nothing about money', async () => {
    await show(base([{ ...STOP, paid: true, dues: [] }]));
    await press('D12');
    expect(m.text()).toContain(EN.nothing);
    await press(EN.delivered);
    expect(native.deliver).toHaveBeenCalledWith({ order_id: 'O12' });
    expect(at()).toBe('list');
  });

  it('[DP-3] "He had already paid" only on an order that was sent again', async () => {
    await show(base([STOP]));
    await press('D12');
    await press(EN.delivered);
    expect(at()).toBe('cash'); // the only answer there is
    expect(m.text()).not.toContain(EN.cash_no);
    act(() => listener(base([{ ...STOP, sent_again: true }])));
    await press(EN.cash_no);
    expect(m.text()).toContain('Sent again');
    await press(EN.paid_already);
    expect(native.deliver).toHaveBeenCalledWith({ order_id: 'O12', already_paid: true });
  });

  it('[DP-3, DP-4] JazzCash: its own price, number and picture; each may be left out', async () => {
    const jc = { ...STOP, dues: [...STOP.dues, { mode_id: 'JC', label: 'JazzCash', kind: 'wallet', due_minor: 158_000 }] };
    await show(base([jc]));
    await press('D12');
    await press(EN.delivered);
    expect(at()).toBe('paid');
    expect(m.text()).not.toContain(EN.paid_already);
    await press('JazzCash');
    expect(m.container.querySelector('.dl-hand .money')?.textContent).toBe('Rs 1,580');
    type(m.container.querySelector<HTMLInputElement>('#number')!, ' 0412 77 ');
    native.takePhoto.mockRejectedValueOnce(new RiderRefused('no_camera'));
    await press(EN.num_take);
    expect(m.container.querySelector('[role="alert"]')?.textContent).toBe(EN.err_no_camera);
    native.takePhoto.mockResolvedValue('P1');
    await press(EN.num_take);
    expect(native.takePhoto).toHaveBeenLastCalledWith({ order_id: 'O12', mode_id: 'JC', reference: '0412 77' });
    act(() => listener(base([jc], { photos: [{ photo_id: 'P1', order_id: 'O12', mode_id: 'JC', reference: '0412 77', at: 0, ready: true }] })));
    await press(EN.num_save);
    expect(native.deliver).toHaveBeenCalledWith({ order_id: 'O12', mode_id: 'JC', reference: '0412 77', photo_id: 'P1' });
  });

  it('[§8.2] the app was killed behind the camera: the same screen again, with the number and the picture', async () => {
    const jc = { ...STOP, dues: [...STOP.dues, { mode_id: 'JC', label: 'JazzCash', kind: 'wallet', due_minor: 158_000 }] };
    await show(base([jc], { photos: [{ photo_id: 'P1', order_id: 'O12', mode_id: 'JC', reference: '0412', at: 0, ready: false }] }));
    expect(at()).toBe('number');
    expect(m.container.querySelector<HTMLInputElement>('#number')!.value).toBe('0412');
    expect(m.text()).toContain(EN.num_no_pic);
    act(() => listener(base([jc], { photos: [{ photo_id: 'P1', order_id: 'O12', mode_id: 'JC', reference: '0412', at: 0, ready: true }] })));
    native.dropPhoto.mockResolvedValue(undefined);
    await press(EN.num_remove);
    expect(native.dropPhoto).toHaveBeenCalledWith('P1');
  });

  it('[RA-6] a tap that was not written never looks saved', async () => {
    native.deliver.mockRejectedValue(new RiderRefused('not_saved'));
    await show(base([STOP]));
    await press('D12');
    await press(EN.delivered);
    await press(EN.cash_yes);
    expect(at()).toBe('cash');
    expect(m.container.querySelector('[role="alert"]')?.textContent).toBe(EN.err_not_saved);
  });

  it('[RT-3] after 12 hours the details are gone; it can still be marked, not called', async () => {
    await show(base([{ ...STOP, customer_name: null, phone: null, address_text: null, area_name: null }]));
    await press('D12');
    expect(m.text()).toContain(EN.no_details);
    expect((m.button(EN.call) as HTMLButtonElement).disabled).toBe(true);
    expect((m.button(EN.delivered) as HTMLButtonElement).disabled).toBe(false);
  });
});

// ⚠️ 12r QA R-24 (v0.12 §3.7a, §6.6): his check that the cash the counter gave back really reached him
describe('[12r R-24] cash given back to him', () => {
  const day = 86_400_000;
  const noon = new Date(2026, 11, 30, 12).getTime();
  const back = (o: Partial<NonNullable<RiderState['returned']>[number]> = {}) => ({ token_label: 'D26', cash_minor: 174_000, at: noon - 3_600_000, by_name: 'Sana', ...o });
  const lines = () => [...m.container.querySelectorAll('[data-returned]')].map((x) => x.textContent);

  it.each([
    ['en', 'D26: Rs 1,740 was returned to you today by Sana', 'D7 · 28 Dec: Rs 1,740 was returned to you on 29 Dec by Sana'],
    ['ur', 'D26: Sana نے آج آپ کو Rs 1,740 واپس کیے', 'D7 · 28 دسمبر: Sana نے 29 دسمبر کو آپ کو Rs 1,740 واپس کیے'],
  ] as const)('(%s) without a trip, today and on an earlier day; after 7 days nothing', async (language, today, earlier) => {
    await show(base([], { language, returned: [back(), back({ token_label: 'D7 2026-12-28', at: noon - day }), back({ token_label: 'D1', at: noon - 7 * day - 1 })] }), noon);
    expect(at()).toBe('no_trip');
    expect(lines()).toEqual([today, earlier]);
  });

  it('the day is the hub’s: a phone whose own clock is a month wrong says the same', async () => {
    await show(base([], { hub_ms: noon, returned: [back(), back({ token_label: 'D1', at: noon - 7 * day - 1 })] }), noon + 30 * day);
    expect(lines()).toEqual(['D26: Rs 1,740 was returned to you today by Sana']);
  });

  it('under his orders, on the road and when the trip is done; an older app sends none', async () => {
    await show(base([STOP], { returned: [back()] }), noon);
    expect(at()).toBe('list');
    expect(m.container.querySelector('[data-order="O12"]')!.compareDocumentPosition(m.container.querySelector('[data-returned]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    act(() => listener(base([{ ...STOP, state: 'delivered', said: 'cash' }], { returned: [back()] })));
    expect(at()).toBe('finished');
    expect(lines()).toHaveLength(1);
    act(() => listener(base([STOP])));
    expect(lines()).toEqual([]);
  });
});

describe('[12r RS-4 - RS-6] taps that did not go', () => {
  it('a tap that cannot be sent says so in the list and does not hold the sign-out', async () => {
    native.signOut.mockResolvedValue({ result: 'done' });
    await show(base([{ ...STOP, state: 'delivered_here', said: 'cash' }], { queue: [{ command_id: 'C', staff_id: 'A', order_id: 'O12', trip_id: 'T', undo_ms: 0, stuck: true }] }));
    expect(m.text()).toContain(EN.row_stuck);
    await press(EN.sign_out);
    expect(at()).toBe('finished');
  });

  it('[RS-3, RS-5; QA R-95] sign out with a tap still here: it goes by itself; with the sign-in ended it waits for his PIN, and the page leads there', async () => {
    native.signOut.mockResolvedValue({ result: 'unsent' });
    const waiting = base([{ ...STOP, state: 'delivered_here', said: 'cash' }], { queue: [{ command_id: 'C', staff_id: 'A', order_id: 'O12', trip_id: 'T', undo_ms: 0, stuck: false }] });
    await show(waiting);
    await press(EN.sign_out);
    expect(at()).toBe('sign_out');
    expect(m.text()).toContain(EN.out_help);
    act(() => listener({ ...waiting, session: { ...waiting.session!, signed_in: false } }));
    expect(at()).toBe('sign_out');
    expect(m.text()).not.toContain(EN.out_help);
    await press(EN.pin_send_one.replace('{n}', '1'));
    expect(at()).toBe('pin');
  });

  it('[§3.9] a refused payment names the mode and the amount, and what to do', async () => {
    await show(base([], { notices: [{ id: 5, kind: 'refused', tap: { token_label: 'D12', what: 'door', amount_minor: 158_000, mode: 'JazzCash' }, at: 0, code: 'DELIVERY_STATE_CHANGED', state: 'delivered' }] }));
    expect(m.text()).toContain('D12: the counter must look at this');
    expect(m.text()).toContain('You tapped JazzCash Rs 1,580 at');
    expect(m.text()).toContain(EN.read_door_p);
  });

  it('[12r v0.12 SW-2, QA R-89] refused because the rider app is off: it says so, and that the tap was not used', async () => {
    await show(base([], { notices: [{ id: 7, kind: 'refused', tap: { token_label: 'D61', what: 'cash', amount_minor: 158_000 }, at: 0, code: 'RIDER_APP_OFF', state: null }] }));
    expect(m.text()).toContain('D61: the counter must look at this');
    expect(m.text()).toContain(EN.pin_app_off);
    expect(m.text()).toContain('Your tap was not used.');
  });

  // ⚠️ 12r QA R-13: a tap on an order the counter sent out again (with him or with another rider)
  it.each([
    ['en', 'D60: the counter sent it out again'],
    ['ur', 'D60: کاؤنٹر نے یہ آرڈر دوبارہ بھیج دیا ہے'],
  ] as const)('(%s) the order went out again: says that, not "On the road"', async (language, title) => {
    await show(base([], { language, notices: [{ id: 6, kind: 'refused', tap: { token_label: 'D60', what: 'cash', amount_minor: 158_000 }, at: 0, code: 'DELIVERY_STATE_CHANGED', state: 'out' }] }));
    expect(document.querySelector('h1')!.textContent).toBe(title);
  });

  it('the card of a rider who left: his name, labels and amounts; closed by OK', async () => {
    await show(base([], { notices: [{ id: 4, kind: 'not_sent', rider: 'Kashif', taps: [{ token_label: 'D11', what: 'cash', amount_minor: 158_000 }, { token_label: 'D12', what: 'came_back' }] }] }));
    expect(m.text()).toContain('2 taps were never sent');
    expect(m.text()).toContain('Kashif');
    expect(m.text()).toContain('Rs 1,580');
    await press(EN.read_ok);
    expect(native.closeNotice).toHaveBeenCalledWith(4);
  });
});

it('[12r §3.11] the strip "no restaurant Wi-Fi" is there only while his taps wait on the phone', async () => {
  await show(base([STOP], { network: 'none' }));
  expect(m.text()).toContain(EN.no_signal);
  act(() => listener(base([STOP], { network: 'relay' })));
  expect(m.text()).not.toContain(EN.no_signal);
});

describe('[12r GT-6, GT-7] the location', () => {
  const tracking = (told: boolean, location: boolean) => ({ tracking: { on: true, told, recording: false }, permissions: { notifications: true, battery: true, exact_alarms: true, location } });

  it('"I understand", then Android asks; it is not asked for a permission that is there', async () => {
    native.understoodLocation.mockResolvedValue(undefined);
    native.openSetting.mockResolvedValue(undefined);
    await show(base([STOP], tracking(false, true)));
    expect(m.text()).toContain(EN.loc_title);
    await press(EN.rules_ok);
    expect(native.understoodLocation).toHaveBeenCalledOnce();
    expect(native.openSetting).not.toHaveBeenCalled();
    act(() => listener(base([STOP], tracking(false, false))));
    await press(EN.rules_ok);
    expect(native.openSetting).toHaveBeenCalledWith('location');
  });

  it('off: a line on the list that opens the setting; the stop opens as before', async () => {
    native.openSetting.mockResolvedValue(undefined);
    await show(base([STOP], tracking(true, false)));
    await press(EN.loc_off);
    expect(native.openSetting).toHaveBeenCalledWith('location');
    await press('D12');
    expect(at()).toBe('stop');
    act(() => listener(base([STOP], tracking(true, true))));
    await press(EN.back);
    expect(m.text()).not.toContain(EN.loc_off);
  });
});

it('the last crash: only a long press on the version opens it', async () => {
  await show(base([]));
  vi.useFakeTimers();
  try {
    const version = m.container.querySelector('.rd-ver')!;
    const send = (type: string) => act(() => void version.dispatchEvent(new MouseEvent(type, { bubbles: true })));
    send('pointerdown');
    vi.advanceTimersByTime(900);
    send('pointerup');
    vi.advanceTimersByTime(5_000);
    expect(native.showCrash).not.toHaveBeenCalled();
    send('pointerdown');
    vi.advanceTimersByTime(1_000);
    expect(native.showCrash).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('[12r §7] an app update is offered on No trip', async () => {
  await show(base([], { version: { name: '1', code: 1, update: 'ready' } }));
  await press(EN.update);
  expect(native.installUpdate).toHaveBeenCalledOnce();
});

// 12r QA R-81: Capacitor empties its lists of listeners when a page starts to load. On a slow start that comes after the page
// has asked for `state`: taps and answers work, but no event comes any more.
describe('[12r §8.2, RA-3; QA R-81] the app no longer tells the page of changes', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('nothing heard for 20 s: it asks again, listens anew, and shows what the app has', async () => {
    await show(base([]));
    const [listened, asked] = [native.onState.mock.calls.length, native.state.mock.calls.length];
    native.state.mockResolvedValue(base([], { language: 'ur' }));
    await act(async () => vi.advanceTimersByTimeAsync(19_000));
    expect(native.state.mock.calls.length).toBe(asked);
    await act(async () => vi.advanceTimersByTimeAsync(2_000));
    expect([native.onState.mock.calls.length, native.state.mock.calls.length]).toEqual([listened + 1, asked + 1]);
    expect(document.documentElement.lang).toBe('ur');
  });

  it('the app comes back on the screen: at once', async () => {
    await show(base([]));
    native.state.mockResolvedValue(base([], { language: 'ur' }));
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(document.documentElement.lang).toBe('ur');
  });

  it('an event that comes while it asks is newer than the answer', async () => {
    await show(base([]));
    let answer: (s: RiderState) => void = () => undefined;
    native.state.mockReturnValue(new Promise((r) => (answer = r)));
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    await act(async () => listener(base([], { language: 'ur' })));
    await act(async () => answer(base([])));
    expect(document.documentElement.lang).toBe('ur');
  });
});
