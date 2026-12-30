import { afterEach, describe, expect, it } from 'vitest';
import type { AlertView } from '@pos/events';
import type { AlertRow } from './store';
import type { RequestView } from './RequestsToAnswer';
import { setLanguage } from '../../i18n';
import { phoneRequestOf } from '../desk/data/devices-live';
import { liveFlows } from '../desk/data/flows-live';
import { requestOf } from '../desk/manager/ManagerRoute';
import { alertText, lockText, titleText } from './labels';
import { flush, mount } from '../../../test/dom';
import type { RequestNote } from '../billing/contracts';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { factsLine, factsOf, GiveBackMethod } from './request-facts';
import { view } from './test-fakes';

// 05 v1.0.106 PC-6 (02q QA P2-6): the manager's request to take back a give-back (a payment `out` typed by mistake) says so
// on every surface; the request to remove a payment `in` reads as before.

const who = { table_code: 'T4', point_code: null, requester_name: 'Sana', device_name: 'Counter 1' };
const ask = (over: { lock: string; result?: true }): AlertRow & RequestView =>
  view({
    alert_id: 'R1',
    kind: over.result === true ? 'request_result' : 'remove_payment',
    lock: { ...who, kind_label_key: over.lock },
    card: { ...who, kind_label_key: 'alert.remove_payment.card', details: { amount: 54_800, reason: 'wrong_amount', identifier: 'T4' } },
    ...(over.result === true ? { family: 'info', outcome: 'approved', by_name: 'Imran', request_label_key: over.lock } : {}),
  } as Partial<AlertView> & { alert_id: string }) as unknown as AlertRow & RequestView;
const OUT = 'alert.remove_give_back.lock';
const IN = 'alert.remove_payment.lock';
const noteOf = (direction?: 'out'): RequestNote => ({ alert_id: 'R1', kind: 'remove_payment', reason_code: 'wrong_amount', note: null, payment: { mode_id: 'cash', mode_name: 'Cash', mode_kind: 'cash', wallet: null, amount_minor: 54_800, taken_by_name: 'Sana', taken_at: 0, ...(direction === undefined ? {} : { direction }) } });
const list = async (key: string): Promise<string> => {
  const query = async (path: string) => (path.startsWith('/queries/request-note') ? { ok: true, data: noteOf(key === OUT ? 'out' : undefined) } : { ok: true, data: { requests: [{ alert_id: 'R1', kind: 'remove_payment', state: 'pending', raised_at: 1, lock: { kind_label_key: key, table_code: 'T4', requester_name: 'Sana' } }] } });
  const r = await liveFlows({ transport: { query } } as unknown as Parameters<typeof liveFlows>[0]).myRequests!();
  return r.ok ? r.data[0]!.text : 'failed';
};
const note = (direction?: 'out') => factsOf('remove_payment', noteOf(direction));

afterEach(() => setLanguage('en'));

describe('[05 v1.0.106 PC-6] "Take back a give-back"', () => {
  it('an `out`: banner and PIN page, card, phone, manager home, lock line, the cashier’s list, the answer', async () => {
    const v = ask({ lock: OUT });
    expect(titleText(v)).toBe('Take back a give-back'); // the bill, the amount and the reason stand beside it
    expect(alertText(v)).toBe('Take back a give-back · T4');
    expect(lockText(v)).toBe('T4 · Take back a give-back · Sana');
    expect(phoneRequestOf(v)).toMatchObject({ chip: 'Take back a give-back', title: 'Take back a give-back · T4', amount_minor: 54_800, reason: 'Wrong amount' });
    expect(requestOf(v)).toMatchObject({ title: 'Take back a give-back · T4', amount_minor: 54_800, reason: 'Wrong amount' });
    expect(await list(OUT)).toBe('T4 · Take back a give-back · Sana · Rs 548 · Cash');
    expect(titleText(ask({ lock: OUT, result: true }))).toBe('Take back a give-back · T4 · Rs 548 · Approved by Imran');
    expect(factsLine('remove_payment', 54_800, note('out'), () => '9:14 PM')).toBe('Cash · given back by Sana at 9:14 PM · Wrong amount');
  });

  it('an `in`: as before', async () => {
    const v = ask({ lock: IN });
    expect(titleText(v)).toBe('Remove payment');
    expect(phoneRequestOf(v)).toMatchObject({ chip: 'Remove payment', title: 'Remove payment · T4', amount_minor: 54_800 });
    expect(await list(IN)).toBe('T4 · Remove payment · Sana');
    expect(factsLine('remove_payment', 54_800, note(), () => '9:14 PM')).toBe('Cash · taken by Sana at 9:14 PM · Wrong amount');
  });

  it('the banner and the PIN page name the method beside the amount, only for an `out`', async () => {
    for (const [key, direction] of [[OUT, 'out'], [IN, undefined]] as const) {
      const row = { ...ask({ lock: key }), alert_id: `R-${key}` };
      const shell = { api: { query: async () => ({ ok: true, data: noteOf(direction) }) } } as unknown as Shell;
      const m = mount();
      m.render(<ShellContext.Provider value={shell}><p>Rs 548<GiveBackMethod row={row} /></p></ShellContext.Provider>);
      await flush();
      expect(m.text()).toBe(direction === 'out' ? 'Rs 548 · Cash' : 'Rs 548');
      m.unmount();
    }
  });

  it('Urdu has its own words', () => {
    setLanguage('ur');
    const v = ask({ lock: OUT });
    for (const text of [titleText(v), lockText(v)]) expect(text).toContain('دی ہوئی واپسی منسوخ کریں');
  });
});
