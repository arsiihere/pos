import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { RiderRefused, type RiderNative, type RiderState, type RiderStop } from './native';
import { RiderApp } from './RiderApp';
import { EN } from './strings';

// 12r §8.1: what the browser test (e2e/12r-rider.spec.ts) does not reach. The whole trip and every picture are there.

const STOP: RiderStop = { order_id: 'O12', token_label: 'D12', state: 'out', customer_name: 'Omar', phone: '03001234567', address_text: 'Tower 2', area_name: 'Lake View', paid: false, sent_again: false, dues: [{ mode_id: 'C', label: 'Cash', kind: 'cash', due_minor: 284_000 }] };
const base = (stops: RiderStop[], over: Partial<RiderState> = {}): RiderState => ({
  version: { name: '1', code: 1, update: 'none' }, permissions: { notifications: true, battery: true, exact_alarms: true, location: false }, tracking: { on: false, told: false, recording: false }, language: 'en', network: 'wifi', hub: null, paired: true, pairing: { code: null, error: null },
  people: [], session: { staff_id: 'A', name: 'Owais', signed_in: true }, trips: stops.length === 0 ? [] : [{ trip_id: 'T', staff_id: 'A', dispatched_at: 1, float_minor: 0, stops }], queue: [], notices: [], ...over,
});

let m: Mounted;
let listener: (s: RiderState) => void;
const native = {
  state: vi.fn(), onState: vi.fn(), deliver: vi.fn(), cameBack: vi.fn(), undo: vi.fn(), closeNotice: vi.fn(), call: vi.fn(), installUpdate: vi.fn(), signOut: vi.fn(), openSetting: vi.fn(), understoodLocation: vi.fn(), setLanguage: vi.fn(),
  setHub: vi.fn(), pair: vi.fn(), signIn: vi.fn(), takePhoto: vi.fn(), pickPhoto: vi.fn(),
} satisfies Record<keyof RiderNative, unknown>;

async function show(s: RiderState): Promise<void> {
  native.state.mockResolvedValue(s);
  m.render(<RiderApp native={native as unknown as RiderNative} now={() => 0} firstRun={{ done: () => true, close: () => undefined }} />);
  await act(async () => undefined);
}
const press = async (label: string) => {
  m.click(m.button(label));
  await act(async () => undefined);
};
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
    await press(EN.cash_no);
    expect(m.text()).not.toContain(EN.tell_already);
    act(() => listener(base([{ ...STOP, sent_again: true }])));
    await press(EN.tell_already);
    expect(native.deliver).toHaveBeenCalledWith({ order_id: 'O12', already_paid: true });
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

describe('[12r RS-4 - RS-6] taps that did not go', () => {
  it('a tap that cannot be sent says so in the list and does not hold the sign-out', async () => {
    native.signOut.mockResolvedValue({ result: 'done' });
    await show(base([{ ...STOP, state: 'delivered_here', said: 'cash' }], { queue: [{ command_id: 'C', staff_id: 'A', order_id: 'O12', trip_id: 'T', undo_ms: 0, stuck: true }] }));
    expect(m.text()).toContain(EN.row_stuck);
    await press(EN.sign_out);
    expect(at()).toBe('finished');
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

it('[12r §7] an app update is offered on No trip', async () => {
  await show(base([], { version: { name: '1', code: 1, update: 'ready' } }));
  await press(EN.update);
  expect(native.installUpdate).toHaveBeenCalledOnce();
});
