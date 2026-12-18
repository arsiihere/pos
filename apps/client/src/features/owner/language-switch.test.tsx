import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCloudAdmin } from '../../api/cloud-admin';
import { initLanguage, setLanguage } from '../../i18n';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { App } from './App';
import { GuardProvider } from './guard';
import { Page, Shell } from './Shell';

// ⚠️ 01a v2.18 LS-1, LS-2 (owner 2026-12-15): the owner app's English / اردو switch — in the menu (the side nav's
// foot; the drawer on a phone) and on the sign-in page; 02b QK-3's picker and chooseLanguage, `pos-lang` per device,
// applied at once (no reload, no sign-out). A stored choice wins over the device language (S49).

let container: HTMLDivElement;
let root: Root;

function resetLanguage(): void {
  localStorage.removeItem('pos-lang');
  setLanguage('en');
  document.documentElement.setAttribute('lang', 'en');
  document.documentElement.setAttribute('dir', 'ltr');
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.removeItem('owner_branch_id');
  resetLanguage();
  window.location.hash = '';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  sessionStorage.clear();
  resetLanguage();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const LOGIN = {
  access_token: 'A1',
  access_expires_at: 1,
  refresh_token: 'R1',
  refresh_expires_at: 2,
  user: { user_id: 'U1', display_name: 'Owner', tenant_id: 'T1', allowed_branch_ids: ['B1', 'B2'] },
};

function cloud() {
  const fetchFn = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) =>
    url === '/v1/auth/login' ? json(200, { data: LOGIN }) : json(500, { error: { code: 'INTERNAL_ERROR', message: 'x', details: {}, request_id: 'R' } }),
  );
  return createCloudAdmin({ fetch: fetchFn, onLoggedOut: () => {} });
}

function typeInto(input: HTMLInputElement | null, text: string): void {
  if (!input) throw new Error('input missing');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function signIn(): Promise<void> {
  typeInto(container.querySelector<HTMLInputElement>('input[type="email"]'), 'o@example.com');
  typeInto(container.querySelector<HTMLInputElement>('input[type="password"]'), 'password1');
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

function picker(scope: ParentNode): { group: Element; radios: HTMLElement[] } {
  const group = scope.querySelector('[data-owner-language][role="radiogroup"]');
  if (group === null) throw new Error('no language picker');
  return { group, radios: [...group.querySelectorAll<HTMLElement>('.lang-pick [role="radio"]')] };
}

const pick = (radios: HTMLElement[], lang: 'en' | 'ur') => act(() => radios.find((r) => r.getAttribute('lang') === lang)!.click());

describe('[01a v2.18 LS-1] the owner app menu: Language — English / اردو', () => {
  it('the side nav foot shows the picker (current checked) between Change password and Sign out; a pick applies at once and is stored', async () => {
    act(() => root.render(<App api={cloud()} />));
    await signIn();
    expect(window.location.hash).toBe('#/dashboard');
    const foot = container.querySelector('nav.pos-sidenav')!;
    const { group, radios } = picker(foot);
    expect(group.getAttribute('aria-label')).toBe('Language');
    expect(radios.map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([
      ['English', 'true'],
      ['اردو', 'false'],
    ]);
    // order in the foot: Change password, Language, Sign out
    const order = [...foot.querySelectorAll('a[href="#/account/password"], [data-owner-language], button.pos-btn--block')].map((el) =>
      el.hasAttribute('data-owner-language') ? 'language' : el.tagName === 'A' ? 'password' : 'signout',
    );
    expect(order).toEqual(['password', 'language', 'signout']);

    pick(radios, 'ur');
    expect(document.documentElement.getAttribute('lang')).toBe('ur');
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    expect(localStorage.getItem('pos-lang')).toBe('ur');
    // the app redraws in Urdu now: same route, still signed in (no reload, no sign-out)
    expect(window.location.hash).toBe('#/dashboard');
    expect(container.querySelector('input[type="password"]')).toBeNull();
    const nav = container.querySelector('nav.pos-sidenav')!;
    expect(nav.textContent).toContain(ur['owner_view.nav.dashboard']);
    expect(nav.textContent).toContain(ur['owner.sign_out']);
    const again = picker(nav);
    expect(again.group.getAttribute('aria-label')).toBe(ur['shell.me.language']);
    expect(again.radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true']);

    pick(again.radios, 'en');
    expect(document.documentElement.getAttribute('dir')).toBe('ltr');
    expect(localStorage.getItem('pos-lang')).toBe('en');
    expect(container.querySelector('nav.pos-sidenav')!.textContent).toContain(en['owner.sign_out']);
  });

  it('phone: the menu drawer shows the same picker', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    act(() =>
      root.render(
        <GuardProvider>
          <Shell route="/staff" userName="Arif" onSignOut={() => {}}>
            <Page api={cloud()} title="Staff">
              <p>body</p>
            </Page>
          </Shell>
        </GuardProvider>,
      ),
    );
    expect(container.querySelector('[data-owner-language]')).toBeNull(); // drawer closed
    act(() => container.querySelector<HTMLButtonElement>('.pos-appbar--phone > button.pos-more[aria-label="Menu"]')?.click());
    const drawer = container.querySelector('.pos-drawer-layer [role="dialog"]')!;
    const { radios } = picker(drawer);
    expect(radios.map((r) => r.textContent)).toEqual(['English', 'اردو']);
    pick(radios, 'ur');
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    expect(localStorage.getItem('pos-lang')).toBe('ur');
  });
});

describe('[01a v2.18 LS-2] the sign-in page: Language — English / اردو', () => {
  it('the picker is on the sign-in page; a pick shows the page in Urdu under dir=rtl and is stored; signing in keeps it', async () => {
    act(() => root.render(<App api={cloud()} />));
    const { radios } = picker(container.querySelector('main.pos-login__main')!);
    expect(radios.map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([
      ['English', 'true'],
      ['اردو', 'false'],
    ]);
    pick(radios, 'ur');
    expect(localStorage.getItem('pos-lang')).toBe('ur');
    expect(document.documentElement.getAttribute('dir')).toBe('rtl');
    // Q07-90's English / LTR pin is gone: the page follows the chosen language
    const page = container.querySelector('.pos-page')!;
    expect(page.getAttribute('dir')).not.toBe('ltr');
    expect(page.getAttribute('lang')).not.toBe('en');
    expect(container.querySelector('h2')?.textContent).toBe(ur['owner.login.title']);
    // email stays LTR
    expect(container.querySelector('input[type="email"]')?.classList.contains('pos-ltr')).toBe(true);
    await signIn();
    expect(window.location.hash).toBe('#/dashboard');
    expect(document.documentElement.getAttribute('lang')).toBe('ur');
  });

  it('reload: a stored ur opens the sign-in page in Urdu even on an English device; with nothing stored the device decides', () => {
    localStorage.setItem('pos-lang', 'ur');
    initLanguage({ search: '', storage: localStorage, navigatorLanguage: 'en-US' });
    act(() => root.render(<App api={cloud()} />));
    expect(container.querySelector('h2')?.textContent).toBe(ur['owner.login.title']);
    expect(picker(container).radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    act(() => root.unmount());
    localStorage.removeItem('pos-lang');
    initLanguage({ search: '', storage: localStorage, navigatorLanguage: 'ur-PK' });
    root = createRoot(container);
    act(() => root.render(<App api={cloud()} />));
    expect(container.querySelector('h2')?.textContent).toBe(ur['owner.login.title']);
  });

  it('every string the sign-in page shows has Urdu (never English text under dir=rtl, Q07-90)', () => {
    const keys = (Object.keys(en) as Array<keyof typeof en>).filter((k) => k.startsWith('owner.login.'));
    expect(keys.length).toBeGreaterThan(10);
    const missing = [...keys, 'errors.LOGIN_INVALID' as const].filter((k) => (ur as Partial<Record<string, string>>)[k] === undefined);
    expect(missing).toEqual([]);
  });
});
