import { describe, expect, it } from 'vitest';
import { carriedLabel } from '../Rail';
import { dayHeader } from './parts';

// ⚠️ 05 v1.0.72 QA14-21 (MINOR): Day 2 opened on the same date as Day 1 — the header said only "Day 8 Dec". A same-date
// day names itself by its day report number (the previous day's DR + 1); another date keeps the plain "8 Dec".
describe('[05 v1.0.72 QA14-21] dayHeader', () => {
  it('same date as the previous day → "8 Dec · DR-0002"; another date or no earlier day → "8 Dec"', () => {
    expect(dayHeader('2026-12-08', { business_date: '2026-12-08', z_no: 1 })).toBe('8 Dec · DR-0002');
    expect(dayHeader('2026-12-08', { business_date: '2026-12-07', z_no: 1 })).toBe('8 Dec');
    expect(dayHeader('2026-12-08', null)).toBe('8 Dec');
    expect(dayHeader('2026-12-08', undefined)).toBe('8 Dec');
  });
});

// ⚠️ 05 v1.0.72 QA14-21: the desk's carried group reads "From DR-0001" when its rows came from a same-date day (the hub's
// `from_dr`), never "From yesterday" then; rows from another date (or an older hub) keep "From yesterday".
describe('[05 v1.0.72 QA14-21] carriedLabel', () => {
  it('every row from_dr DR-0001 → "From DR-0001"; mixed / absent → "From yesterday"', () => {
    expect(carriedLabel([{ from_dr: 'DR-0001' }, { from_dr: 'DR-0001' }])).toBe('From DR-0001');
    expect(carriedLabel([{ from_dr: 'DR-0001' }, {}])).toBe('From yesterday');
    expect(carriedLabel([{}])).toBe('From yesterday');
  });
});
