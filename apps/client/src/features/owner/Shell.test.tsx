import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCloudAdmin } from '../../api/cloud-admin';
import { setLanguage } from '../../i18n';
import { BranchNames } from './branch';
import { BranchPicker } from './BranchPicker';
import { GuardProvider } from './guard';
import { LoginView } from './login/LoginView';
import { Page, PeopleTabs, Shell } from './Shell';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  setLanguage('en');
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const api = createCloudAdmin({ onLoggedOut: () => {}, fetch: async () => new Response('{}', { status: 200 }) });

function renderShell(route = '/staff') {
  act(() =>
    root.render(
      <GuardProvider>
        <Shell route={route} userName="Arif" counts={{ branches: 3 }} onSignOut={() => {}}>
          <Page api={api} title="Staff">
            <p>body</p>
          </Page>
        </Shell>
      </GuardProvider>,
    ),
  );
}

// The side nav as text: group headings as "# name", items as "label [count]", in order.
function navOutline(nav: Element) {
  return [...nav.querySelectorAll(':scope > .pos-sidenav__group, :scope > .pos-sidenav__item')].map((el) =>
    el.classList.contains('pos-sidenav__group')
      ? `# ${el.textContent}`
      : `${el.childNodes[1]?.textContent}${el.querySelector('small') ? ` [${el.querySelector('small')?.textContent}]` : ''}`,
  );
}

function stubPhone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 760px)',
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('[01b §8] owner shell (design handoff README §9)', () => {
  it('laptop: Menu: Items, Size groups, Choice groups, Deals, Stock items (01c); Restaurant: Floors and tables, Kitchen stations, People, Branches and settings, Billing (owner decision 2026-10-30, 01c CHANGES §1); counts; foot', () => {
    renderShell();
    const nav = container.querySelector('nav.pos-sidenav')!;
    expect(navOutline(nav)).toEqual([
      '# Business', // 07 v0.9.3 §8 (A4): the first group, one entry
      'Dashboard',
      '# Menu',
      'Items',
      'Size groups',
      'Choice groups',
      'Deals',
      'Prices by order type', // 20 §5
      'Stock items',
      'Delivery prices', // ⚠️ 08 v1.4.9 E6-15
      'Stock shortage', // ⚠️ 16 v0.2 K-8
      'Money in stock', // ⚠️ 15 v0.4 O-47
      'Recipes', // ⚠️ 08b v1.0 §8.1: the Recipes page joins the Menu section
      '# Restaurant',
      'Floors and tables',
      'Kitchen stations',
      'Points',
      'People',
      'Branches and settings [3]',
      'Billing',
      'Delivery', 'Table QR', 'Rules', // ⚠️ 12 v1.4 §11 task 2b
      'Suppliers', // ⚠️ 14 v0.3 P-33
      'Tasks and forms', // 17 v0.4 C-30
      'Meal people', // ⚠️ 08c v1.1 (01a row A-1; 08 Part C §8 item 3)
    ]);
    expect(nav.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('#/staff');
    expect(nav.querySelector('a[aria-current="page"]')?.textContent).toBe('People');
    expect(nav.querySelector('.pos-sidenav__item small .pos-ltr')?.textContent).toBe('3');
    const foot = nav.querySelector('.pos-sidenav__foot')!;
    expect(foot.querySelector('.pos-sidenav__who')?.textContent).toBe('Arif');
    expect(foot.querySelector('a.pos-sidenav__item')?.getAttribute('href')).toBe('#/account/password');
    expect(foot.querySelector('a.pos-sidenav__item')?.textContent).toBe('Change password');
    // ⚠️ 01a v2.18 LS-1: Language — English / اردو sits between Change password and Sign out
    expect([...foot.querySelectorAll('[data-owner-language] [role="radio"]')].map((r) => r.textContent)).toEqual(['English', 'اردو']);
    expect(foot.querySelector('button.pos-btn--block')?.textContent).toBe('Sign out');
    expect(foot.querySelector('button.pos-btn--block svg.pos-icon')).not.toBeNull();
    expect(container.querySelector('.pos-appbar button[aria-label="Menu"]')).toBeNull();
  });

  it('laptop, Urdu: the nav texts come from the Urdu screens', () => {
    setLanguage('ur');
    renderShell();
    const nav = container.querySelector('nav.pos-sidenav')!;
    expect(navOutline(nav)).toEqual([
      '# کاروبار',
      'ڈیش بورڈ',
      '# مینیو',
      'آئٹم',
      'سائز گروپ',
      'چوائس گروپ',
      'ڈیل',
      'آرڈر کی قسم کے حساب سے قیمتیں', // 20 §5
      'اسٹاک آئٹم',
      'ڈیلیوری کی قیمتیں',
      'اسٹاک میں کمی', // ⚠️ 16 v0.2 K-8
      'اسٹاک میں رکا پیسہ', // ⚠️ 15 v0.4 O-47
      'ریسیپیاں', // ⚠️ 08b v1.0 §8.1 (draft Urdu, 08b/urdu-todo.md)
      '# ریسٹورنٹ',
      'فلور اور میزیں',
      'کچن اسٹیشن',
      'پوائنٹس',
      'لوگ',
      'برانچیں اور سیٹنگ [3]',
      'بلنگ',
      'ڈیلیوری', 'ٹیبل کیو آر', 'اصول', // ⚠️ 12 v1.4 §11 task 2b
      'سپلائر', // ⚠️ 14 v0.3 P-33
      'کام اور فارم', // 17 v0.4 C-30
      'کھانے والے لوگ', // ⚠️ 08c v1.1 §8 item 3 (draft Urdu, 08c/urdu-todo.md)
    ]);
    expect(nav.querySelector('.pos-sidenav__foot a')?.textContent).toBe('پاس ورڈ بدلیں');
  });

  // P-4 answer B: on a phone the app bar's Menu button opens the side nav as an overlay on the kit Dialog;
  // no tab bar. Change password and Sign out are reachable from it.
  it('[01a §10 #180] phone: Menu button opens the nav on Dialog (role, Escape, focus trap and return); items, foot and navigation', async () => {
    stubPhone();
    renderShell();
    expect(container.querySelector('nav.pos-sidenav')).toBeNull();
    expect(container.querySelector('nav.pos-actionbar--tabs')).toBeNull();
    const menu = container.querySelector<HTMLButtonElement>('.pos-appbar button[aria-label="Menu"]')!;
    expect(menu).not.toBeNull();

    const open = () => {
      act(() => {
        menu.focus();
        menu.click();
      });
      const dialog = container.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
      if (dialog === null) throw new Error('nav dialog missing');
      return dialog;
    };

    let dialog = open();
    const nav = dialog.querySelector('nav.pos-sidenav')!;
    expect([...nav.querySelectorAll(':scope > a.pos-sidenav__item')].map((a) => a.getAttribute('href'))).toEqual([
      '#/dashboard', // 07 v0.9.3 §8 (A4)
      '#/menu',
      '#/size-groups',
      '#/choice-groups',
      '#/deals',
      '#/type-prices', // 20 §5
      '#/stock-items',
      '#/delivery-prices', // ⚠️ 08 v1.4.9 E6-15
      '#/stock-shortage', // ⚠️ 16 v0.2 K-8
      '#/stock-money', // ⚠️ 15 v0.4 O-47
      '#/recipes', // ⚠️ 08b v1.0 §8.1
      '#/floors',
      '#/stations',
      '#/points',
      '#/staff',
      '#/branches',
      '#/billing',
      '#/delivery', // ⚠️ 12 v1.4 §11 task 2b
      '#/table-qr', // 02q §6.6
      '#/rules', // 23 §2
      '#/suppliers', // ⚠️ 14 v0.3 P-33
      '#/forms', // 17 v0.4 C-30
      '#/meal-people', // ⚠️ 08c v1.1 §8 item 3
    ]);
    expect(nav.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('#/staff');
    const foot = nav.querySelector('.pos-sidenav__foot')!;
    expect(foot.querySelector('a')?.getAttribute('href')).toBe('#/account/password');
    expect(foot.querySelector('[data-owner-language]')).not.toBeNull(); // ⚠️ 01a v2.18 LS-1: also in the drawer
    expect(foot.querySelector('button.pos-btn--block')?.textContent).toBe('Sign out');

    // Focus moves in and Tab stays inside.
    expect(dialog.contains(document.activeElement)).toBe(true);
    const focusables = [...dialog.querySelectorAll<HTMLElement>('button, [href]')];
    act(() => focusables.at(-1)!.focus());
    act(() => {
      focusables.at(-1)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    expect(document.activeElement).toBe(focusables[0]);

    // Escape closes and focus returns to the Menu button.
    act(() => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(menu);

    // A nav item closes the overlay and navigates.
    dialog = open();
    await act(async () => dialog.querySelector<HTMLAnchorElement>('a[href="#/branches"]')!.click());
    expect(window.location.hash).toBe('#/branches');
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('[owner decision 2026-10-30, 01c CHANGES §1] one People entry with tabs', () => {
  it.each(['/staff', '/staff/new', '/staff/S1', '/roles', '/roles/R1', '/teams', '/stock-counting'])(
    'People is the current nav entry on %s',
    (route) => {
      renderShell(route);
      const nav = container.querySelector('nav.pos-sidenav')!;
      const current = [...nav.querySelectorAll('a[aria-current="page"]')];
      expect(current.map((a) => a.textContent)).toEqual(['People']);
      expect(current[0]?.getAttribute('href')).toBe('#/staff');
    },
  );

  it('People is not current on other routes', () => {
    renderShell('/menu');
    const nav = container.querySelector('nav.pos-sidenav')!;
    expect(nav.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('#/menu');
  });

  it.each([
    ['staff', '#/staff'],
    ['roles', '#/roles'],
    ['teams', '#/teams'],
    ['counting', '#/stock-counting'],
  ] as const)('tabs: Staff, Roles, Teams, Stock counting link to their routes; %s is current', (current, href) => {
    act(() => root.render(<PeopleTabs current={current} />));
    const tabs = container.querySelector('nav.pos-seg.pos-peopletabs[aria-label="People"]')!;
    const links = [...tabs.querySelectorAll<HTMLAnchorElement>(':scope > a.pos-seg__opt')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Staff', '#/staff'],
      ['Roles', '#/roles'],
      ['Teams', '#/teams'],
      ['Stock counting', '#/stock-counting'],
    ]);
    expect(links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.getAttribute('href'))).toEqual([href]);
  });

  it('tabs: choosing one goes through the discard guard and navigates', async () => {
    act(() =>
      root.render(
        <GuardProvider>
          <PeopleTabs current="staff" />
        </GuardProvider>,
      ),
    );
    await act(async () => container.querySelector<HTMLAnchorElement>('a[href="#/teams"]')!.click());
    expect(window.location.hash).toBe('#/teams');
  });
});

describe('[01a S50 a, Pulse 01a-A] owner shell, sign in and picker in the Pulse layout', () => {
  it('laptop: the shell fits the screen and only the content region scrolls; brand avatar, name and "Owner app" (07 §8 A4)', () => {
    renderShell();
    const main = container.querySelector('.pos-page.pos-page--fit > .pos-shell > .pos-shell__main > main.pos-content');
    expect(main).not.toBeNull();
    expect(container.querySelector('.pos-shell > nav.pos-sidenav:not(.pos-sidenav--drawer)')).not.toBeNull();
    const brand = container.querySelector('.pos-sidenav__brand')!;
    expect(brand.querySelector('.pos-avatar')?.textContent).toBe('A');
    expect(brand.querySelector('strong')?.textContent).toBe('Arif');
    expect(brand.querySelector(':scope > div > span')?.textContent).toBe('Owner app');
    expect(container.querySelector('.pos-drawer__close')).toBeNull();
  });

  it('[01a §10 #180] phone: the Menu button reports the drawer; the close button and a scrim tap close it and focus returns to Menu', () => {
    stubPhone();
    renderShell();
    expect(container.querySelector('.pos-page--fit')).toBeNull();
    const menu = container.querySelector<HTMLButtonElement>('.pos-appbar.pos-appbar--phone > button.pos-more[aria-label="Menu"]')!;
    expect(menu.getAttribute('aria-haspopup')).toBe('dialog');
    expect(menu.getAttribute('aria-expanded')).toBe('false');

    for (const how of ['close', 'scrim'] as const) {
      act(() => {
        menu.focus();
        menu.click();
      });
      expect(menu.getAttribute('aria-expanded')).toBe('true');
      const layer = container.querySelector('.pos-drawer-layer')!;
      const dialog = layer.querySelector('[role="dialog"]')!;
      const nav = dialog.querySelector('nav.pos-sidenav.pos-sidenav--drawer')!;
      const close = nav.querySelector<HTMLButtonElement>(':scope > button.pos-more.pos-drawer__close')!;
      expect(close.getAttribute('aria-label')).toBe('Close the side menu');
      expect(document.activeElement).toBe(close);
      act(() => (how === 'close' ? close : layer.querySelector<HTMLElement>(':scope > .pos-scrim')!).click());
      expect(container.querySelector('.pos-drawer-layer')).toBeNull();
      expect(menu.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(menu);
    }
  });

  it('picker: a note under the tiles while a branch has no name, gone once names load; one link line to the menu', () => {
    const ids = ['01JBRANCHONE0000000000P0AB', '01JBRANCHTWO0000000000M6PQ'];
    const picker = (names: ReadonlyMap<string, string>) =>
      act(() =>
        root.render(
          <BranchNames.Provider value={names}>
            <BranchPicker branchIds={ids} selectedId={ids[0]!} userName="Arif" onContinue={() => {}} onSignOut={() => {}} />
          </BranchNames.Provider>,
        ),
      );
    picker(new Map());
    const note = container.querySelector('.pos-tiles--pick + .pos-note');
    expect(note?.textContent).toBe(
      'Branch names show once they are set in Branch settings. Until then the end of each branch’s ID shows.',
    );
    const line = container.querySelector('p.pos-linkline')!;
    expect(line.querySelector('span')?.textContent).toBe('Menu is the same for every branch.');
    expect(line.querySelector('a')?.getAttribute('href')).toBe('#/menu');
    expect(line.querySelector('a')?.textContent).toBe('Open the menu');
    expect(container.querySelector('.pos-callout')).toBeNull();
    expect(container.querySelector('.pos-appbar .pos-sidenav__brand strong')?.textContent).toBe('Arif');
    expect(container.querySelector('.pos-picker__go > button.pos-btn--primary')?.textContent).toBe('Continue with …P0AB');

    picker(new Map([[ids[0]!, 'Gulberg'], [ids[1]!, 'Johar Town']]));
    expect(container.querySelector('.pos-note')).toBeNull();
    expect(container.querySelector('.pos-picker__go > button.pos-btn--primary')?.textContent).toBe('Continue with Gulberg');
  });

  // ⚠️ Changed by 01a v2.18 LS-2: the sign-in page has Urdu now, so it follows the chosen language (was pinned to
  // English and LTR by 07 v0.9.8 Q07-90 while it had none; Q07-90's "never English under dir=rtl" still holds).
  it('[01a v2.18 LS-2, Q07-90] sign in with Urdu chosen: the page shows its Urdu strings, with no English / LTR pin', () => {
    setLanguage('ur');
    try {
      act(() => root.render(<LoginView api={api} onLoggedIn={() => {}} />));
      const page = container.querySelector<HTMLElement>('.pos-page')!;
      expect(page.querySelector('h1')?.textContent).toBe('ریسٹورنٹ ایک بار سیٹ کریں۔ ہر برانچ اسی پر چلے گی۔');
      expect(page.querySelector('h1 em')?.textContent).toBe('ہر برانچ اسی پر چلے گی۔');
      expect(page.hasAttribute('dir')).toBe(false);
      expect(page.hasAttribute('lang')).toBe(false);
    } finally {
      setLanguage('en');
    }
  });

  it('sign in: brand aside with the second sentence marked; the Show button sits in the 56 px affix; a large block Sign in', () => {
    act(() => root.render(<LoginView api={api} onLoggedIn={() => {}} />));
    const aside = container.querySelector('.pos-login > aside.pos-login__aside')!;
    expect(aside.querySelector('.pos-login__mark strong')?.textContent).toBe('POS');
    expect(aside.querySelector('h1')?.textContent).toBe('Set up your restaurant once. Every branch follows.');
    expect(aside.querySelector('h1 em')?.textContent).toBe('Every branch follows.');
    const show = container.querySelector<HTMLButtonElement>('.pos-input-affix > span > button.pos-btn')!;
    expect(show.textContent).toBe('Show');
    act(() => show.click());
    expect(container.querySelector<HTMLInputElement>('.pos-input-affix > input')?.type).toBe('text');
    expect(container.querySelector('button[type="submit"]')?.className).toBe('pos-btn pos-btn--primary pos-btn--lg pos-btn--block');
  });

  it('phone: a page with a back link shows back alone in its app bar (StaffFormPhone, RoleEditorPhone)', () => {
    stubPhone();
    act(() =>
      root.render(
        <GuardProvider>
          <Shell route="/roles/R1" userName="Arif" counts={{}} onSignOut={() => {}}>
            <Page api={api} title="Edit Shift lead" start={<a className="pos-btn" href="#/roles" aria-label="Back to Roles" />}>
              <p>body</p>
            </Page>
          </Shell>
        </GuardProvider>,
      ),
    );
    const bar = container.querySelector('.pos-appbar.pos-appbar--phone')!;
    expect(bar.querySelector('button[aria-label="Menu"]')).toBeNull();
    expect(bar.querySelector('a[aria-label="Back to Roles"]')).not.toBeNull();
  });
});

describe('[Q07-30, Q07-38; 07 §8] the owner sidebar sits in the owner-view layer', () => {
  it('the side nav is inside .ov-shell, so the owner layer can size its header and labels', () => {
    renderShell('/dashboard');
    const nav = container.querySelector('nav.pos-sidenav');
    expect(nav?.closest('.ov-shell')).not.toBeNull();
  });
});
