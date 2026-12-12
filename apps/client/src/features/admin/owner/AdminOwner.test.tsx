import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { HOME } from '../../owner-view/fixtures';
import { fakeHub, ok } from '../kitchen-screens/test-hub';
import { AdminOwnerApp } from './AdminOwner';
import { createHubOwnerApi } from './api';

// 07 v0.9.3 §8 (hub page /admin/owner/, G-13), §6.1; T23: the hub page shows the shared screens through
// hubOwnerApi, starts with "← Hub admin", and without `view-reports` reads nothing and says why.

let m: Mounted;

beforeEach(() => {
  sessionStorage.clear();
  m = mount();
});

afterEach(() => {
  m.unmount();
});

const opts = (fetchFn: ReturnType<typeof fakeHub>['fetchFn']) => ({ onSignedOut: () => {}, fetch: fetchFn, readDeviceToken: async () => 'DEV', readDeviceId: async () => 'D1' });

function signIn(perms: Record<string, boolean>) {
  sessionStorage.setItem('admin_session_token', 'SESSION');
  sessionStorage.setItem('admin_permissions', JSON.stringify(perms));
}

describe('[07 §8 hub page, G-13] /admin/owner/', () => {
  it('with view-reports: the back link to the hub admin, then Home from owner-home', async () => {
    signIn({ 'view-reports': true });
    const hub = fakeHub({ '/admin/queries/owner-home': ok({ ...HOME, as_of: null }), '/admin/queries/owner-days': ok({ sessions: [], names: {} }) });
    m.render(<AdminOwnerApp api={createHubOwnerApi(opts(hub.fetchFn))} />);
    await flush(8);
    const back = m.container.querySelector<HTMLAnchorElement>('a.ov-back')!;
    expect(back.getAttribute('href')).toBe('/admin') // the hub admin home is GET /admin (hub admin/routes.ts); /admin/ is a 404;
    expect(back.textContent).toContain('Hub admin');
    expect(m.container.querySelector('[data-where="hub"]')).not.toBeNull();
    expect(m.container.querySelector('[data-sales]')?.textContent).toContain('Rs 207,640');
    expect(m.text()).toContain('The owner sees these same figures on the owner app.');
  });

  it('without view-reports: says why and reads nothing', async () => {
    signIn({ 'view-reports': false });
    const hub = fakeHub({});
    m.render(<AdminOwnerApp api={createHubOwnerApi(opts(hub.fetchFn))} />);
    await flush();
    expect(m.text()).toContain('You can’t see the owner view');
    expect(m.container.querySelector('a.ov-back')?.getAttribute('href')).toBe('/admin');
    expect(hub.fetchFn).not.toHaveBeenCalled();
  });

  it('signed out: the admin sign-in', async () => {
    const hub = fakeHub({});
    m.render(<AdminOwnerApp api={createHubOwnerApi(opts(hub.fetchFn))} />);
    await flush();
    expect(m.text()).toContain('Sign in to see the owner view');
  });
});
