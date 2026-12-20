// 10 T21 (A15a–A15d): the quietState table. First failing rule wins: (1) idle < 30 → recent_activity; (2) no business
// day open → ok; (3) local_hour ≠ maintenance_hour → day_open; (4) open orders or shifts → open_items; (5) ok.
import { describe, expect, it } from 'vitest';
import { idleAtLeast, quietState, type QuietFacts } from '../../src/lifecycle/quiet';

const MIN = 60_000;
const NOW = 1_761_000_000_000;

const facts = (o: Partial<QuietFacts> = {}): QuietFacts => ({
  last_person_event_at: NOW - 45 * MIN,
  business_day_open: true,
  open_orders: 0,
  open_shifts: 0,
  local_hour: 4,
  maintenance_hour: 4,
  ...o,
});

describe('[10 T21, A15b] quietState', () => {
  it.each<[string, Partial<QuietFacts>, { ok: boolean; reason: string; idle_minutes: number }]>([
    ['idle 29 min → recent_activity (rule 1 before every other)', { last_person_event_at: NOW - 29 * MIN - 59_000, business_day_open: false }, { ok: false, reason: 'recent_activity', idle_minutes: 29 }],
    ['idle exactly 30 min, no day open → ok', { last_person_event_at: NOW - 30 * MIN, business_day_open: false, open_orders: 3, local_hour: 13 }, { ok: true, reason: 'ok', idle_minutes: 30 }],
    ['no day open, carried orders parked overnight → ok', { business_day_open: false, open_orders: 5, open_shifts: 1, local_hour: 22 }, { ok: true, reason: 'ok', idle_minutes: 45 }],
    ['day open outside maintenance hour → day_open', { local_hour: 15 }, { ok: false, reason: 'day_open', idle_minutes: 45 }],
    ['day open in maintenance hour with open orders → open_items', { open_orders: 1 }, { ok: false, reason: 'open_items', idle_minutes: 45 }],
    ['day open in maintenance hour with an open shift → open_items', { open_shifts: 1 }, { ok: false, reason: 'open_items', idle_minutes: 45 }],
    ['day open in maintenance hour, nothing open → ok', {}, { ok: true, reason: 'ok', idle_minutes: 45 }],
  ])('%s', (_name, o, expected) => {
    expect(quietState(NOW, facts(o))).toEqual(expected);
  });

  it('no person event ever → idle since the epoch: quiet by rule 1', () => {
    expect(quietState(NOW, facts({ last_person_event_at: null, business_day_open: false }))).toMatchObject({ ok: true, reason: 'ok' });
  });

  it('[A15d] "idle n" = idle_minutes ≥ n', () => {
    const q = quietState(NOW, facts({ last_person_event_at: NOW - 60 * MIN }));
    expect(idleAtLeast(q, 60)).toBe(true);
    expect(idleAtLeast(q, 61)).toBe(false);
  });
});
