// 12r v0.12 §3.7a second round (QA R-25): the desk that asked hears the answer on any screen, after a reload, at her next sign-in.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../../../i18n';
import { requestClosed } from '../../../../alerts/request-closes';
import { ShellContext, type Shell } from '../../../shell/hooks';
import { createLiveBus } from '../../../shell/live';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { CLAIM_MS, doorAsks } from './door-asks';
import { DoorReturnWatch } from './DoorReturnWatch';

const SLIP = { printed: true, token_label: 'D7', to: 'rider' as const, name: 'Bilal', cash_minor: 174_000 };
type Reply = { ok: boolean; [k: string]: unknown };
/** the hub: the state of each request, and what the slip command answers */
let hub: { rows: Record<string, string>; slip: () => Reply | Promise<Reply>; printed: string[]; toasts: string[] };
let m: Mounted | null = null;

const row = (alert_id: string, state: string) => ({ alert_id, kind: 'door_payment_return', state, close_reason: null, decision: null, answerer_name: null, raised_at: 1, waiting_ms: 0, ask_in_person: false, lock: { table_code: 'D7', point_code: null, requester_name: null, device_name: null, kind_label_key: 'alert.door_payment_return.lock' } });
const shellOf = (staff: string | null): Shell =>
  ({
    me: staff === null ? null : { staff_id: staff, name: staff },
    live: createLiveBus(),
    api: {
      query: async () => ({ ok: true, data: { requests: Object.entries(hub.rows).map(([id, state]) => row(id, state)) } }),
      command: async (_: string, p: { alert_id: string }) => {
        hub.printed.push(p.alert_id);
        return hub.slip();
      },
    },
    toasts: { show: (x: { text: string }) => hub.toasts.push(x.text) },
  }) as unknown as Shell;
/** any screen of the staff app: only the shell stands */
async function screen(staff: string | null = 'SANA') {
  m?.unmount();
  m = mount();
  m.render(<ShellContext.Provider value={shellOf(staff)}><DoorReturnWatch /></ShellContext.Provider>);
  await flush(8);
}
async function reload(staff: string | null = 'SANA') {
  act(() => void window.dispatchEvent(new Event('pagehide')));
  m?.unmount();
  m = null;
  doorAsks.reload();
  await screen(staff);
}
const ask = async (alert_id = 'A1') => {
  act(() => doorAsks.add({ alert_id, staff_id: 'SANA', label: 'D7', waiting_for: [] }, { id: 'P1', title: 'Omar', customer: 'Omar' }));
  await flush(8);
};
const answer = async (state: string, id = 'A1') => {
  hub.rows[id] = state;
  act(() => requestClosed(id));
  await flush(12);
};
const told = () => [...document.querySelectorAll('[data-door-answer]')].map((x) => x.querySelector('.dl-said__t')!.textContent);
const tap = async (sel: string) => {
  act(() => document.querySelector<HTMLElement>(sel)!.click());
  await flush(8);
};
const YES = 'D7 approved. Give Bilal Rs 1,740Slip printed. He signs it';

beforeEach(() => {
  setLanguage('en');
  localStorage.clear();
  doorAsks.reload();
  hub = { rows: { A1: 'pending' }, slip: () => ({ ok: true, data: SLIP }), printed: [], toasts: [] };
});
afterEach(() => {
  m?.unmount();
  m = null;
  vi.useRealTimers();
});

describe('[12r R-25] the answer of a cash return', () => {
  it('on another screen: printed once, said until OK; the device keeps the request and the person only', async () => {
    await screen();
    await ask();
    expect(JSON.parse(localStorage.getItem(doorAsks.KEY)!)).toEqual([{ alert_id: 'A1', staff_id: 'SANA' }]);
    await answer('approved');
    expect([hub.printed, told()]).toEqual([['A1'], [YES]]);
    expect(localStorage.getItem(doorAsks.KEY)).not.toMatch(/Bilal|Omar|D7|1740/);
    await answer('approved');
    expect(hub.printed).toEqual(['A1']);
    await tap('[data-door-answer-ok]');
    expect([told(), localStorage.getItem(doorAsks.KEY)]).toEqual([[], null]);
  });

  it('a reload before the answer: heard all the same', async () => {
    await screen();
    await ask();
    await reload();
    expect(hub.printed).toEqual([]);
    await answer('approved');
    expect([hub.printed, told()]).toEqual([['A1'], [YES]]);
  });

  it('a reload while the slip prints, or before OK: asked again (the hub prints COPY), said again; after OK nothing comes back', async () => {
    await screen();
    await ask();
    hub.slip = () => new Promise<Reply>(() => {});
    await answer('approved');
    expect(told()).toEqual([]);
    hub.slip = () => ({ ok: true, data: SLIP });
    await reload();
    expect([hub.printed.length, told()]).toEqual([2, [YES]]);
    await tap('[data-door-answer-ok]');
    await reload();
    expect([hub.printed.length, told()]).toEqual([2, []]);
  });

  it('signed out when it comes: at her next sign-in; another person on that desk neither prints nor sees it', async () => {
    await screen();
    await ask();
    await reload(null);
    await answer('approved');
    expect([hub.printed, told()]).toEqual([[], []]);
    await screen('ALI');
    expect([hub.printed, told()]).toEqual([[], []]);
    await screen('SANA');
    expect([hub.printed, told()]).toEqual([['A1'], [YES]]);
    await screen('ALI');
    expect(told()).toEqual([]);
    await screen('SANA');
    expect([hub.printed, told()]).toEqual([['A1'], [YES]]);
  });

  it('answered on an earlier day (no longer in my-requests): the slip knows; a no of then is said without its order', async () => {
    await screen();
    await ask();
    hub.rows = {};
    await reload();
    expect([hub.printed, told()]).toEqual([['A1'], [YES]]);
    await tap('[data-door-answer-ok]');
    await ask('A2');
    hub.slip = () => ({ ok: false, error: { kind: 'api', status: 404, code: 'DOOR_PAYMENT_NOT_FOUND', details: {} } });
    await reload();
    expect(told()).toEqual(['A cash return you asked for is no longer open. Look in Door payments']);
  });

  it.each([
    ['rejected', 'D7: the manager said no. Give nothing back'],
    ['closed', 'D7: the request closed. Give nothing back'],
  ])('%s: nothing is printed', async (state, text) => {
    await screen();
    await ask();
    await answer(state);
    expect([hub.printed, told()]).toEqual([[], [text]]);
  });

  it('Rs 0 has no slip: no cash to give', async () => {
    await screen();
    await ask();
    hub.slip = () => ({ ok: false, error: { kind: 'api', status: 404, code: 'DOOR_PAYMENT_NOT_FOUND', details: {} } });
    await answer('approved');
    expect(told()).toEqual(['D7 approved. No cash to give']);
  });

  it('the printer is off: she reads who gets how much, and prints it from there when it is on', async () => {
    await screen();
    await ask();
    hub.slip = () => ({ ok: true, data: { ...SLIP, printed: false, to: 'customer', name: null } });
    await answer('approved');
    expect(told()).toEqual(['D7 approved. Give Omar Rs 1,740No slip was printed. Print it from here']);
    await tap('[data-door-answer-print]');
    expect(hub.toasts).toEqual(['No slip was printed. Print it from here']);
    hub.slip = () => ({ ok: true, data: SLIP });
    await tap('[data-door-answer-print]');
    expect(told()[0]).toContain('Slip printed');
    expect(document.querySelector('[data-door-answer-print]')).toBeNull();
  });

  it('the hub is away at the yes: once more at the next read, never lost', async () => {
    await screen();
    await ask();
    hub.slip = () => ({ ok: false, error: { kind: 'network' } });
    await answer('approved');
    expect(told()).toEqual([]);
    hub.slip = () => ({ ok: true, data: SLIP });
    await answer('approved');
    expect(told()).toEqual([YES]);
  });

  it('two open pages: the one that has it prints; the other waits, and takes it over only when that page is gone', async () => {
    await screen();
    await ask();
    const kept = { alert_id: 'A1', staff_id: 'SANA', tab: 'other', at: Date.now() };
    localStorage.setItem(doorAsks.KEY, JSON.stringify([kept]));
    await answer('approved');
    expect([hub.printed, told()]).toEqual([[], []]);
    localStorage.setItem(doorAsks.KEY, JSON.stringify([{ ...kept, at: Date.now() - CLAIM_MS }]));
    await answer('approved');
    expect([hub.printed, told()]).toEqual([['A1'], [YES]]);
  });
});
