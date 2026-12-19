import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { fakeHub, refused, result, STATUS, type Route } from '../kitchen-screens/test-hub';
import { createCustomersAdminApi } from './api';
import { BackfillApp } from './Backfill';

// 13 v1.1 §6.1 #11, §6.1a, row H-2 (00 HPA): the hub admin Backfill customers page runs BackfillCustomers to the end.

let m: Mounted;
beforeEach(() => {
  sessionStorage.clear();
  m = mount();
});
afterEach(() => {
  m.unmount();
});

const RUN = 'POST /admin/commands/backfill-customers';

function signIn() {
  sessionStorage.setItem('admin_session_token', 'S1');
  sessionStorage.setItem('admin_staff_id', 'ST1');
}
function setup(route: Route) {
  const hub = fakeHub({ [RUN]: route, 'GET /admin/queries/config-status': STATUS });
  const api = createCustomersAdminApi({ fetch: hub.fetchFn, readDeviceToken: async () => 'TOK', readDeviceId: async () => 'D1', onSignedOut: () => {} });
  m.render(<BackfillApp api={api} />);
  return hub;
}
const button = () => m.container.querySelector<HTMLButtonElement>('button.pos-btn')!;
const text = (sel: string) => m.container.querySelector(sel)?.textContent ?? null;

describe('Backfill customers admin page (13 row H-2)', () => {
  it('without an admin session → the admin sign-in, titled Backfill customers', async () => {
    setup(() => result({ created: 0, linked: 0, remaining: 0 }));
    await flush();
    expect(m.container.querySelector('.pos-appbar__title')?.textContent).toBe('Backfill customers');
  });

  it('Run calls until remaining is 0, each call a new command_id; the totals add up', async () => {
    signIn();
    const answers = [
      { created: 150, linked: 200, remaining: 300 },
      { created: 0, linked: 200, remaining: 100 },
      { created: 0, linked: 100, remaining: 0 },
    ];
    let i = 0;
    const hub = setup(() => result(answers[i++]));
    await flush();
    act(() => button().click());
    for (let k = 0; k < 6; k += 1) await flush();
    expect(hub.commands('BackfillCustomers')).toEqual([{}, {}, {}]);
    const ids = hub.calls.filter((c) => c.body?.['command_type'] === 'BackfillCustomers').map((c) => c.body?.['command_id']);
    expect(new Set(ids).size).toBe(3);
    expect(text('[data-backfill-totals]')).toBe('500 orders linked · 150 customers created · 0 left');
    expect(text('[data-backfill-done]')).toBe('All orders with a phone are linked.');
    expect(button().disabled).toBe(false);
  });

  it('a refusal stops the run and shows the error', async () => {
    signIn();
    let calls = 0;
    setup(() => {
      calls += 1;
      return calls === 1 ? result({ created: 1, linked: 200, remaining: 50 }) : refused(503, 'HUB_BUSY');
    });
    await flush();
    act(() => button().click());
    for (let k = 0; k < 6; k += 1) await flush();
    expect(calls).toBe(2);
    expect(m.container.querySelector('[role="alert"]')).not.toBeNull();
    expect(text('[data-backfill-done]')).toBeNull();
    expect(text('[data-backfill-totals]')).toBe('200 orders linked · 1 customers created · 50 left');
  });
});
