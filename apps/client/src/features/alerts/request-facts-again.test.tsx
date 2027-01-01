import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import type { AlertView } from '@pos/events';
import { mount } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { PhoneRoute, type PhoneRouteProps } from '../desk/devices/PhoneRoute';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { RequestFactsLine } from './request-facts';
import { view } from './test-fakes';

// ⚠️ 12 v1.8 §8 H4-m15 (12r QA R-88): the first read of the cashier's note got no answer (the page let it go at the sign-in):
// the card asked never again and "Other" alone looked like the whole truth. Both ways to the card, on the screen.
afterEach(() => {
  vi.useRealTimers();
  setLanguage('en');
});

const NOTE = 'Bike puncture on the way back';
const answers = (...replies: unknown[]) => {
  const query = vi.fn((path: string) => Promise.resolve(path === '/queries/requests-to-answer' ? (replies.length > 1 ? replies.shift() : replies[0]) : { ok: false, error: { kind: 'api', status: 404, code: 'X', details: {} } }));
  return query;
};
const lost = { ok: false, error: { kind: 'network', aborted: true } };
const row = (note_now?: string) => ({ ok: true, data: { requests: [{ alert_id: 'S', kind: 'rider_short', ...(note_now === undefined ? {} : { note_now }) }] } });
const shellOf = (query: unknown, staff_id = 'M', api: object = { query }) =>
  ({ api, me: { staff_id, name: 'Hamza' }, toasts: { show: () => undefined }, clock: { now: () => 0, utcOffsetMs: 0 }, online: true, phone: true }) as unknown as Shell;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('[12r QA R-88] the note comes by itself, without opening the app again', () => {
  it('the card of the requests list and the answer sheet', async () => {
    vi.useFakeTimers();
    const m = mount();
    m.render(<ShellContext.Provider value={shellOf(answers(lost, row(NOTE)))}><RequestFactsLine alert_id="S" kind="rider_short" amount_minor={15_000} /></ShellContext.Provider>);
    await wait(0);
    expect(m.text()).not.toContain(NOTE);
    await wait(1_000);
    expect(m.text()).toContain(NOTE);
    m.unmount();
  });

  it('the approve page', async () => {
    vi.useFakeTimers();
    const v = view({ alert_id: 'S', kind: 'rider_short', state: 'open', can_answer: true, answers: ['approve', 'reject'], card: { kind_label_key: 'alert.rider_short.card', details: { amount: 15_000, reason: 'other' } } } as unknown as Partial<AlertView> & { alert_id: string });
    const p = { screen: 'approve', rows: [v], sender: {}, link: { isUp: () => true, subscribe: () => () => undefined }, meName: 'Hamza', inboxCount: 0, onNavigate: () => undefined } as unknown as PhoneRouteProps;
    const query = answers(lost, row(NOTE));
    const m = mount();
    m.render(<ShellContext.Provider value={shellOf(query)}><PhoneRoute {...p} /></ShellContext.Provider>);
    await wait(0);
    expect(m.text()).not.toContain(NOTE);
    await wait(1_000);
    expect(m.text()).toContain(NOTE);
    await wait(60_000);
    expect(query.mock.calls.filter(([x]) => x === '/queries/requests-to-answer')).toHaveLength(2);
    m.unmount();
  });

  it('the next person on the same device reads for themselves', async () => {
    vi.useFakeTimers();
    const api = { query: answers(row(), row(NOTE)) }; // the first may not answer it: the hub gives them no note
    const m = mount();
    for (const [who, sees] of [['C', false], ['M', true]] as const) {
      m.render(<ShellContext.Provider value={shellOf(null, who, api)}><RequestFactsLine alert_id="S" kind="rider_short" amount_minor={15_000} /></ShellContext.Provider>);
      await wait(0);
      expect(m.text().includes(NOTE)).toBe(sees);
    }
    m.unmount();
  });
});
