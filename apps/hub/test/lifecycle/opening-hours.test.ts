// 10 A9c (U11, HA5-17, HA6-16; v0.20 owner 2026-12-18): opening hours in whole hours, `closes` < `opens` = closes after
// midnight, `opens` = `closes` = open 24 h. Active hours = the open period capped at 18 h ending at closing;
// `maintenance_hour` = 4 if 04:00–05:00 is closed, else the first full closed hour after closing; no full closed hour
// (open 24 h) → 4, and the backup runs while the restaurant may be open.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activeHours, isOpenHour, maintenanceHour, nextClosedPeriod, roundOpeningHours } from '../../src/lifecycle/opening-hours';

describe('[10 A9c] opening hours', () => {
  it('12–3 (past midnight): open 12:00 to 03:00 next day; maintenance 4; active 12–3; next closed 03–12', () => {
    const oh = { opens: 12, closes: 3 };
    expect([11, 12, 23, 0, 2, 3, 4].map((h) => isOpenHour(oh, h))).toEqual([false, true, true, true, true, false, false]);
    expect(maintenanceHour(oh)).toEqual({ hour: 4, while_open: false });
    expect(activeHours(oh)).toEqual({ start: 12, end: 3 });
    expect(nextClosedPeriod(oh, 20)).toEqual({ from: 3, to: 12 });
    expect(nextClosedPeriod(oh, 5)).toEqual({ from: 5, to: 12 });
  });

  it('7–24 (closes at midnight, stored 7–0): maintenance 4; active 7–0 (17 h)', () => {
    const oh = { opens: 7, closes: 0 };
    expect(isOpenHour(oh, 23)).toBe(true);
    expect(isOpenHour(oh, 0)).toBe(false);
    expect(maintenanceHour(oh)).toEqual({ hour: 4, while_open: false });
    expect(activeHours(oh)).toEqual({ start: 7, end: 0 });
    expect(nextClosedPeriod(oh, 10)).toEqual({ from: 0, to: 7 });
  });

  it('24 h (opens = closes): every hour open; maintenance 4 while open; active 18 h ending at closing; no closed period', () => {
    const oh = { opens: 9, closes: 9 };
    expect(Array.from({ length: 24 }, (_, h) => isOpenHour(oh, h)).every(Boolean)).toBe(true);
    expect(maintenanceHour(oh)).toEqual({ hour: 4, while_open: true });
    expect(activeHours(oh)).toEqual({ start: 15, end: 9 });
    expect(nextClosedPeriod(oh, 10)).toBeNull();
  });

  it('04:00 open (18–6): maintenance = the first full closed hour after closing (6)', () => {
    const oh = { opens: 18, closes: 6 };
    expect(maintenanceHour(oh)).toEqual({ hour: 6, while_open: false });
  });

  it('active hours are capped at 18 h ending at closing (6–3 is 21 h open → 9–3)', () => {
    expect(activeHours({ opens: 6, closes: 3 })).toEqual({ start: 9, end: 3 });
    expect(activeHours({ opens: 9, closes: 22 })).toEqual({ start: 9, end: 22 });
  });
});

// T24: the installer page's rounding outwards and the derived values, from the case table the installer's Pascal is
// checked against too (Windows installer job), so the two implementations cannot drift apart.
const CASES = readFileSync(new URL('./opening-hours-cases.txt', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'))
  .map((line) => line.split('|').map((part) => part.trim().split(/\s+/)));

describe('[10 A9c, T24] the installer page: rounding outwards, active hours, maintenance_hour (shared case table)', () => {
  it('the table has valid and invalid rows', () => {
    expect(CASES.filter((c) => c[1]?.[0] === 'invalid').length).toBeGreaterThan(3);
    expect(CASES.filter((c) => c.length === 4).length).toBeGreaterThan(15);
  });

  for (const [input, ...rest] of CASES) {
    const [opensAt, closesAt] = input as [string, string];
    if (rest[0]?.[0] === 'invalid') {
      it(`${opensAt} – ${closesAt} is refused`, () => {
        expect(() => roundOpeningHours(opensAt, closesAt)).toThrow(/opening hours/);
      });
      continue;
    }
    const [[opens, closes], [start, end], [hour, whileOpen]] = rest.map((part) => part.map(Number)) as number[][];
    it(`${opensAt} – ${closesAt} → ${opens}–${closes}, active ${start}–${end}, maintenance ${hour}${whileOpen ? ' (while open)' : ''}`, () => {
      const oh = roundOpeningHours(opensAt, closesAt);
      expect(oh).toEqual({ opens, closes });
      expect(activeHours(oh)).toEqual({ start, end });
      expect(maintenanceHour(oh)).toEqual({ hour, while_open: whileOpen === 1 });
    });
  }
});
