import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { t } from '../../../i18n';
import { fakeHub, ok, refused, result, STATUS, type Route } from '../kitchen-screens/test-hub';
import { createTableCardsApi } from './api';
import { TableCardsApp } from './TableCards';

// 02q R12-3, R12-4: the page that prints the cards of the tables.
let m: Mounted;
let print: ReturnType<typeof vi.fn>;
beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('admin_session_token', 'S1');
  sessionStorage.setItem('admin_staff_id', 'ST1');
  print = vi.fn();
  vi.stubGlobal('print', print);
  m = mount();
});
afterEach(() => {
  m.unmount();
  vi.unstubAllGlobals();
});

const QR = { size: 10, d: 'M4 4h1v1h-1z' };
const WIFI = { ssid: 'Guests', password: 'welcome1', qr: QR };
const table = (table_id: string, code: string | null) => ({ table_id, name: table_id, card: code === null ? null : { url: `http://10.0.0.2/q/${code}`, qr: QR } });
const data = (codes: Record<string, string | null>, o: object = {}) => ok({ door: { enabled: true }, wifi: WIFI, floors: [{ floor_id: 'F1', name: 'Ground', tables: [table('T1', codes['T1']!), table('T2', codes['T2']!)] }, { floor_id: 'F2', name: 'Rooftop', tables: [table('T3', codes['T3']!)] }], ...o });
async function setup(cards: Route, more: Record<string, Route> = {}) {
  const hub = fakeHub({ 'GET /admin/queries/table-cards': cards, 'GET /admin/queries/config-status': STATUS, ...more });
  m.render(<TableCardsApp api={createTableCardsApi({ fetch: hub.fetchFn, readDeviceToken: async () => 'TOK', readDeviceId: async () => 'D1', onSignedOut: () => {} })} />);
  await flush(12);
  return hub;
}
const press = async (label: string, i = 0) => {
  const all = [...m.container.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === label);
  await act(async () => all[i]!.click());
  await flush(12);
};
const slots = () => [...m.container.querySelectorAll<HTMLElement>('[data-table]')].map((x) => x.dataset['table']);

describe('02q R12-3: table cards', () => {
  it('makes the codes that are missing, then shows one card per table, both codes and the Wi-Fi’s words on it', async () => {
    const codes: Record<string, string | null> = { T1: 'AAA', T2: null, T3: null };
    const hub = await setup(() => data(codes), {
      'POST /admin/commands/ensure-table-qr-codes': (body) => {
        for (const id of (body!['payload'] as { table_ids: string[] }).table_ids) codes[id] = `NEW${id}`;
        return result({ made: 2 });
      },
    });
    expect(hub.commands('EnsureTableQrCodes')).toEqual([{ table_ids: ['T2', 'T3'] }]);
    expect(slots()).toEqual(['T1', 'T2', 'T3']);
    const card = m.container.querySelector('[data-table="T2"] article')!;
    expect(card.textContent).toContain('10.0.0.2/q/NEWT2');
    expect(card.textContent).toContain('welcome1');
    expect(card.querySelectorAll('svg')).toHaveLength(2);
  });

  it('QA P5-23, P5-24: a long name gets smaller letters; the Wi-Fi name and the password are named, in both languages', async () => {
    const long = 'Wedding Anniversary Family Hall upstairs 29';
    await setup(() => ok({ door: { enabled: true }, wifi: WIFI, floors: [{ floor_id: 'F1', name: 'Ground', tables: [table('G1', 'AAA'), { ...table('T9', 'BBB'), name: long }] }] }));
    const size = (id: string) => m.container.querySelector(`[data-table="${id}"] h3`)!.className;
    expect(size('G1')).toBe('');
    expect(size('T9')).toBe('tc-name--xs');
    const small = m.container.querySelector('[data-table="G1"] small')!.textContent;
    for (const word of ['Wi-Fi', 'وائی فائی', 'Guests', 'Password', 'پاس ورڈ', 'welcome1']) expect(small).toContain(word);
  });

  it('QA P5-17: the admin session ended meanwhile: the PIN is asked for at once', async () => {
    await setup(() => refused(401, 'ADMIN_SESSION_REQUIRED'), { 'GET /admin/auth/roster': () => ok({ staff: [] }) });
    expect(m.container.textContent).not.toContain(t('table_cards.help'));
    expect(m.container.textContent).toContain(t('table_cards.sign_in'));
  });

  it('all, one floor, or one card goes to the printer', async () => {
    await setup(() => data({ T1: 'A', T2: 'B', T3: 'C' }));
    await press('Print 3 cards');
    const floor = m.container.querySelector<HTMLSelectElement>('select[name="floor"]')!;
    act(() => {
      floor.value = 'F1';
      floor.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(slots()).toEqual(['T1', 'T2']);
    let seen: string[] = [];
    print.mockImplementation(() => void (seen = [...m.container.querySelectorAll<HTMLElement>('[data-table]:not(.tc-noprint)')].map((x) => x.dataset['table']!)));
    await press('Print 2 cards');
    expect(seen).toEqual(['T1', 'T2']);
    await press(t('table_cards.print_one'), 1);
    expect(seen).toEqual(['T2']);
    expect(print).toHaveBeenCalledTimes(3);
  });

  it('a new code is asked for once more, and the card shows it', async () => {
    const codes: Record<string, string | null> = { T1: 'OLD', T2: 'B', T3: 'C' };
    const hub = await setup(() => data(codes), { 'POST /admin/commands/set-table-qr-code': () => ((codes['T1'] = 'FRESH'), result({ code: 'FRESH' })) });
    await press(t('table_cards.new_code'));
    expect(hub.commands('SetTableQrCode')).toEqual([]);
    await press(t('table_cards.new_code_yes'));
    expect(hub.commands('SetTableQrCode')).toEqual([{ table_id: 'T1' }]);
    expect(m.container.querySelector('[data-table="T1"]')!.textContent).toContain('/q/FRESH');
  });

  it('no guest door: says who sets it up, makes no codes; no Wi-Fi name: only the menu code; a refusal is said', async () => {
    const hub = await setup(() => data({ T1: null, T2: null, T3: null }, { door: null, wifi: null }));
    expect(m.container.textContent).toContain(t('table_cards.no_door'));
    expect(hub.commands('EnsureTableQrCodes')).toEqual([]);
    m.unmount();
    m = mount();
    await setup(() => data({ T1: 'A', T2: 'B', T3: 'C' }, { wifi: null }));
    expect(m.container.textContent).toContain(t('table_cards.no_wifi'));
    expect(m.container.querySelectorAll('[data-table="T1"] svg')).toHaveLength(1);
    m.unmount();
    m = mount();
    await setup(() => refused(403, 'PERMISSION_DENIED'));
    expect(m.container.querySelector('[role="alert"]')?.textContent).toBeTruthy();
  });
});
