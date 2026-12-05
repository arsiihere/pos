import { afterEach, describe, expect, it } from 'vitest';
import { NOW, MIN, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import { Banners } from './Banner';
import { readyTitle03b, title03b } from './labels-03b';
import type { AlertRow } from './store';
import { OpenCard, RowCard } from './ui';

// ⚠️ 01d v1.3.25 DN-16 (a) (GAPS DN-G26, QA D1-11): the ready toast and the inbox row read the table first — the card's
// `details.identifier` (a merged seating "T5 + T6"; never the display's `table_code`) — then the dishes, Σ
// `details.lines` quantity: "G2 · 3 dishes". The title names the table, so no table chip beside it.

const ready = (identifier: string | undefined, quantities: number[], over: Partial<AlertRow> = {}): AlertRow =>
  row({
    alert_id: 'R1',
    kind: 'ready_to_serve',
    family: 'action',
    set: 'recipient',
    lock: { kind_label_key: 'alert.ready_to_serve.lock', table_code: null, point_code: 'Pass', requester_name: null },
    card: {
      kind_label_key: 'alert.ready_to_serve.card',
      table_code: null,
      point_code: 'Pass',
      requester_name: null,
      device_name: null,
      details: { ...(identifier === undefined ? {} : { identifier }), lines: quantities.map((quantity, i) => ({ name: `Dish ${i}`, quantity, state: 'done' as const })) },
    },
    raised_at: NOW - MIN,
    ...over,
  });

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
  setLanguage('en');
});

describe('[01d v1.3.25 DN-16a] ready_to_serve reads "G2 · 3 dishes"', () => {
  it('the title: identifier, then Σ quantity; a merged seating; one dish; Urdu', () => {
    expect(title03b(ready('G2', [2, 1]))).toBe('G2 · 3 dishes');
    expect(title03b(ready('T5 + T6', [1]))).toBe('T5 + T6 · 1 dish');
    // never the display's table_code: a code "4" on the card does not change the title
    const coded = ready('G2', [3]);
    coded.card = { ...coded.card!, table_code: '4' };
    expect(title03b(coded)).toBe('G2 · 3 dishes');
    setLanguage('ur');
    expect(title03b(ready('G2', [2, 1]))).toBe('\u2068G2\u2069 · 3 ڈشیں'); // the Latin code isolated in RTL
  });

  it('no identifier, no lines, or a lock-only row → the kind title (no number made up)', () => {
    expect(readyTitle03b(ready(undefined, [2]))).toBeNull();
    expect(title03b(ready(undefined, [2]))).toBe('Ready to serve');
    expect(readyTitle03b(ready('G2', []))).toBeNull();
    expect(title03b({ ...ready('G2', [2]), card: undefined })).toBe('Ready to serve');
    expect(readyTitle03b({ ...ready('G2', [2]), kind: 'served_card' })).toBeNull();
    // a takeaway token or a parked car: dine-in only (golden day 15b keeps "Ready to serve" + "Token 12")
    const token = ready('#12 10 Nov', [1]);
    expect(readyTitle03b(token)).toBeNull();
    expect(readyTitle03b({ ...token, card: { ...token.card!, details: { ...token.card!.details, identifier: 'Token 12' }, table_code: '#12' } })).toBeNull();
    expect(readyTitle03b(ready('PARKING LEA 4471 SEDAN', [1]))).toBeNull();
  });

  it('the toast (banner) reads "G2 · 3 dishes" with no table chip', () => {
    m = mount();
    m.render(<Banners banners={[ready('G2', [2, 1])]} nowMs={NOW} lockOnly={false} counterScreens={['dine_in']} onOpen={() => {}} onOpenInbox={() => {}} />);
    const b = m.container.querySelector('.abn')!;
    expect(b.querySelector('.ac__title b')!.textContent).toBe('G2 · 3 dishes');
    expect(b.querySelector('.tcode')).toBeNull();
  });

  it('the inbox card and row read "G2 · 3 dishes" with no table chip', () => {
    m = mount();
    m.render(<OpenCard row={ready('T5 + T6', [1, 1])} nowMs={NOW} utcOffsetMs={0} onOpen={() => {}} />);
    expect(m.container.querySelector('.ac__title b')!.textContent).toBe('T5 + T6 · 2 dishes');
    expect(m.container.querySelector('.tcode')).toBeNull();
    m.unmount();
    m = mount();
    m.render(<RowCard row={{ ...ready('G2', [3]), state: 'closed', close_reason: 'done' }} utcOffsetMs={0} onOpen={() => {}} />);
    expect(m.container.querySelector('.ar__t')!.textContent).toContain('G2 · 3 dishes');
  });
});
