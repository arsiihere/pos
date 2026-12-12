import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import { MeTab } from '../tables/PhoneTabs';
import { TopBar, type TopBarProps } from '../tables/TopBar';

// ⚠️ 02b v1.0.62 DN-B86 (QA25T-14): ONE language picker (LanguagePick) in the person menu and on the phone layout's Me
// page (the 600 dp portrait tablet has no person menu); the phone header's avatar is a real button that opens Me.

let m: Mounted;
afterEach(() => m?.unmount());

function props(over: Partial<TopBarProps> = {}): TopBarProps {
  return {
    phone: false,
    portrait: false,
    brandName: 'Main',
    deviceLine: 'Main · Tablet',
    bind: null,
    floors: null,
    live: <span className="live">Live</span>,
    clock: '8:15 PM',
    person: { name: 'Bilal' },
    requests: null,
    inbox: 0,
    title: 'Tables',
    phoneSub: 'Live',
    onNavigate: () => {},
    onSignOut: () => {},
    ...over,
  };
}

describe('[02b v1.0.62 DN-B86, QA25T-14] the language switch and the phone avatar', () => {
  it('the Me page shows Language — English / اردو as radios, the current one checked; a pick calls onPick', () => {
    const pick = vi.fn();
    m = mount();
    m.render(<MeTab name="Bilal" onSignOut={() => {}} language={{ current: 'en', onPick: pick }} />);
    const group = m.container.querySelector('[data-me-language][role="radiogroup"]')!;
    expect(group.getAttribute('aria-label')).toBe('Language');
    const radios = [...group.querySelectorAll<HTMLElement>('.lang-pick [role="radio"]')];
    expect(radios.map((r) => [r.textContent, r.getAttribute('aria-checked'), r.getAttribute('lang')])).toEqual([
      ['English', 'true', 'en'],
      ['اردو', 'false', 'ur'],
    ]);
    m.click(radios[1]!);
    expect(pick).toHaveBeenCalledWith('ur');
  });

  it('the person menu draws the same picker (menu item radios)', () => {
    m = mount();
    m.render(<TopBar {...props({ menu: { language: { current: 'ur', onPick: () => {} } } })} />);
    m.click(m.container.querySelector('header.top button.me'));
    const radios = [...document.querySelectorAll<HTMLElement>('[role="menu"] .lang-pick [role="menuitemradio"]')];
    expect(radios.map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([
      ['English', 'false'],
      ['اردو', 'true'],
    ]);
  });

  it('the phone header avatar is a button named for Me; a tap opens #/me', () => {
    const go = vi.fn();
    m = mount();
    m.render(<TopBar {...props({ phone: true, onNavigate: go })} />);
    const avatar = m.container.querySelector<HTMLButtonElement>('header.ph-top button.ph-me')!;
    expect(avatar.tagName).toBe('BUTTON');
    expect(avatar.getAttribute('aria-label')).toBe('Me · Bilal');
    expect(avatar.textContent).toBe('B');
    m.click(avatar);
    expect(go).toHaveBeenCalledWith('/me');
  });

  it('the header chip is named for the person (the name may hide on a narrow header); Back keeps its name too', () => {
    m = mount();
    m.render(<TopBar {...props({ context: { label: 'Table T7', token: null, name: null, sub: null, screen: 'dine_in', code: 'T7', back_to: { route: '/tables', label: 'Floor' } } })} />);
    const chip = m.container.querySelector<HTMLButtonElement>('header.top button.me')!;
    expect(chip.getAttribute('aria-label')).toBe('Bilal');
    expect(chip.querySelector('.me__n')?.textContent).toBe('Bilal');
    const back = m.container.querySelector<HTMLButtonElement>('header.top button.tk-back')!;
    expect(back.getAttribute('aria-label')).toBe('Floor');
    expect(back.querySelector('.tk-back__l')?.textContent).toBe('Floor');
  });
});
