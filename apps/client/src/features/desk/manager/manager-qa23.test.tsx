import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import { screenOfPath } from '../../staff/shell/screens';
import { TopBar, type TopBarProps } from '../../staff/tables/TopBar';
import { afterDayStart } from './ManagerRoute';

// ⚠️ 05 v1.0.86 QA23-11: on a Manager tools sub-page (Money trail, Today so far, Close the day, …) the top of the screen
// goes home: the "Manager tools" block is a link to Manager tools, and the Manager tools tab is the selected tab on every
// sub-page. A Start day seen while Close the day is on screen goes to Manager tools (never "Close the day · 12 Dec").

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

function props(over: Partial<TopBarProps> = {}): TopBarProps {
  return {
    phone: false,
    portrait: false,
    brandName: 'Arif Chatkhara',
    deviceLine: 'Gulberg · Phone',
    bind: null,
    floors: null,
    live: <span className="live">Live</span>,
    clock: '8:15 PM',
    person: { name: 'Imran' },
    requests: null,
    inbox: 0,
    title: 'Manager tools',
    phoneSub: 'Live',
    onNavigate: () => {},
    onSignOut: () => {},
    ...over,
  };
}

describe('[05 v1.0.86 QA23-11] Manager tools from the top of a sub-page', () => {
  it('the context block is a link to Manager tools on a sub-page; a plain block on Manager tools itself', () => {
    m = mount();
    m.render(<TopBar {...props({ context: { label: 'Manager tools', token: null, name: null, sub: 'Day 12 Dec · open', screen: 'manager', home: '/manager' } })} />);
    const link = m.container.querySelector<HTMLAnchorElement>('a.tk-ctx');
    expect(link?.getAttribute('href')).toBe('#/manager');
    expect(link?.textContent).toContain('Manager tools');
    m.render(<TopBar {...props({ context: { label: 'Manager tools', token: null, name: null, sub: '', screen: 'manager' } })} />);
    expect(m.container.querySelector('a.tk-ctx')).toBeNull();
    expect(m.container.querySelector('div.tk-ctx')).not.toBeNull();
  });

  it('every Manager tools page is the Manager tools tab', () => {
    for (const p of ['/manager', '/reports', '/day-close', '/days', '/trail', '/to-verify', '/audit', '/devices']) expect(screenOfPath(p), p).toBe('manager');
  });

  it('a Start day on Close the day → Manager tools; on any other page, it stays', () => {
    const go = vi.fn();
    afterDayStart('day-close', go);
    expect(go.mock.calls).toEqual([['/manager']]);
    for (const s of ['home', 'today', 'trail', 'days', 'to-verify', undefined]) afterDayStart(s, go);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
