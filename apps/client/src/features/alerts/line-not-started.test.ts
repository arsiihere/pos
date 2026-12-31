// ⚠️ 03a v1.2.20 EF-2: the "not started" notice of a screen station's line — the card names the table and the item,
// the lock line never names the item (01d §3.12).
import type { AlertCard, AlertLock } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { alertText, lockText } from './labels';

const lock: AlertLock = { kind_label_key: 'alert.line_not_started.lock', table_code: '12', point_code: null, requester_name: null };
const card: AlertCard = {
  kind_label_key: 'alert.line_not_started.card',
  table_code: '12',
  point_code: null,
  requester_name: null,
  device_name: null,
  details: { identifier: 'T12', lines: [{ name: 'Chicken Karahi', quantity: 1, state: 'added' }] },
};
const row = { kind: 'line_not_started', family: 'action' as const, lock, card };

describe('[03a EF-2] line_not_started texts', () => {
  afterEach(() => setLanguage('en'));

  // ⚠️ 03a v1.2.21 NS-1: the card's parts are " · "-separated (a card with no station_name drops that part)
  it('card "T12 · Chicken Karahi · not started"; the lock line "T12 · Not started"; a takeaway token too', () => {
    expect(alertText(row)).toBe('T12 · Chicken Karahi · not started');
    expect(lockText(row)).toBe('T12 · Not started');
    const token = { ...row, lock: { ...lock, table_code: '#7' }, card: { ...card, table_code: '#7', details: { ...card.details, identifier: '#7' } } };
    expect(alertText(token)).toMatch(/7 · Chicken Karahi · not started$/);
  });

  it('Urdu', () => {
    setLanguage('ur');
    expect(alertText(row)).toContain('Chicken Karahi · شروع نہیں ہوا');
    expect(lockText(row)).toContain('شروع نہیں ہوا');
  });

  it('[03a EF-2] the manager notice "Tandoor: 3 lines not started · 6 min"; "T12 · Chicken Karahi · cooking long"', () => {
    const sLock: AlertLock = { kind_label_key: 'alert.station_not_started.lock', table_code: null, point_code: null, requester_name: null };
    const sCard: AlertCard = { ...sLock, kind_label_key: 'alert.station_not_started.card', device_name: null, details: { station_name: 'Tandoor', quantity: 3, minutes_late: 6 } };
    const station = { kind: 'station_not_started', family: 'action' as const, lock: sLock, card: sCard };
    expect(alertText(station)).toBe('Tandoor: 3 lines not started · 6 min');
    expect(lockText(station)).toBe('Lines not started');
    const long = { kind: 'line_cooking_long', family: 'action' as const, lock: { ...lock, kind_label_key: 'alert.line_cooking_long.lock' }, card: { ...card, kind_label_key: 'alert.line_cooking_long.card', details: { ...card.details, lines: [{ name: 'Chicken Karahi', quantity: 1, state: 'cooking' }] } } };
    expect(alertText(long)).toBe('T12 · Chicken Karahi · cooking long');
    expect(lockText(long)).toBe('T12 · Cooking long');
    setLanguage('ur');
    expect(alertText(station)).toContain('Tandoor: 3');
  });

  // ⚠️ 03a v1.2.21 NS-1 (QA19-8): one notice per cart line, naming the count, the item and the station
  it('[03a NS-1, QA19-8] "Token 1 · 3 × Garlic Naan · Tandoor · not started" / "… cooking long"; one piece has no count', () => {
    const naan: AlertCard = { ...card, table_code: '#1', details: { identifier: '#1', station_name: 'Tandoor', lines: [{ name: 'Garlic Naan', quantity: 3, state: 'added' }] } };
    const tk = { ...row, lock: { ...lock, table_code: '#1' }, card: naan };
    expect(alertText(tk)).toBe('Token 1 · 3 × Garlic Naan · Tandoor · not started');
    expect(lockText(tk)).toBe('Token 1 · Not started');
    const long = { kind: 'line_cooking_long', family: 'action' as const, lock: { ...lock, table_code: '#1', kind_label_key: 'alert.line_cooking_long.lock' }, card: { ...naan, kind_label_key: 'alert.line_cooking_long.card', details: { ...naan.details, lines: [{ name: 'Garlic Naan', quantity: 3, state: 'cooking' }] } } };
    expect(alertText(long)).toBe('Token 1 · 3 × Garlic Naan · Tandoor · cooking long');
    const one = { ...row, card: { ...card, details: { ...card.details, station_name: 'Karahi' } } };
    expect(alertText(one)).toBe('T12 · Chicken Karahi · Karahi · not started');
    setLanguage('ur');
    expect(alertText(tk)).toContain('\u20683 × Garlic Naan\u2069 · Tandoor'); // Urdu round, QA P9-50: the count and its dish in one piece
  });
});
