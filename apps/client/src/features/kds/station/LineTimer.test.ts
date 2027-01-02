import { LATE_RULE_DEFAULTS, type LineDetail } from '@pos/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHubClock } from '../../../app/hub-clock';
import type { KdsRow } from '../store';
import { mergeParts } from './parts';
import { clockText, timerOf } from './LineTimer';

// 03b v1.0.8 §3.3, #71 (K2; frame 03b-C03): waiting / cooking / late, on the hub clock only.

const D = { cook_ms: 120_000, prep_ms: 30_000 } as LineDetail;
const MIN = 60_000;
const row = (o: Partial<KdsRow>): KdsRow => ({
  order_item_id: 'A',
  order_id: 'O',
  stage: 'added',
  fired_at: null,
  started_at: null,
  mark: null,
  done_undone: false,
  done_at: null,
  detail: D,
  ...o,
});

afterEach(() => vi.useRealTimers());

describe('[03b #71] line timer', () => {
  // ⚠️ 03b v1.0.55 KR4-2, KR4-3 (changes the pins of #71 and of #133 BUG-25): late by the dish's OWN time in the menu, from
  // the orange instant (+ 25 %, at least 2 min), never by the order's plan
  it('[03b #71, KR4-3] late +N min from the orange instant, with a skewed device clock corrected by hub_time', () => {
    // the device clock is 25 minutes behind the hub; the screen must still count from the hub's time
    const HUB = Date.UTC(2026, 10, 13, 12, 0, 0);
    vi.useFakeTimers();
    vi.setSystemTime(HUB - 25 * 60_000);
    let perf = 0;
    const clock = createHubClock({ now_ms: HUB, utc_offset_ms: 18_000_000 }, () => perf);
    const cooking = row({ stage: 'cooking', fired_at: HUB - 4 * 60_000, started_at: HUB - 3 * 60_000 }); // due HUB − 1 min
    expect(timerOf(cooking, D, clock.nowMs())).toMatchObject({ kind: 'cooking', elapsed: 3 * 60_000, pct: 100 });
    perf = 59_999;
    expect(timerOf(cooking, D, clock.nowMs()).kind).toBe('cooking');
    perf = 60_000; // 2 min past its time
    expect(timerOf(cooking, D, clock.nowMs())).toEqual({ kind: 'late', why: 'cooking', minutes: 2 });
    perf = 61_000;
    expect(timerOf(cooking, D, clock.nowMs())).toEqual({ kind: 'late', why: 'cooking', minutes: 3 });
    // with the device clock the line would not be late at all — the hub clock decides
    expect(timerOf(cooking, D, Date.now()).kind).toBe('cooking');
  });

  it('[03b v1.0.55 KR4-3] Karahi 20 min: red at 25 (+5), not at the order\'s planned ready time; its own percent moves it', () => {
    const K = { cook_ms: 20 * MIN, prep_ms: 0 } as LineDetail;
    const r = row({ stage: 'cooking', fired_at: 0, started_at: 0, detail: K, planned_ready_ms: 10 * MIN });
    expect(timerOf(r, K, 25 * MIN - 1).kind).toBe('cooking');
    expect(timerOf(r, K, 25 * MIN)).toEqual({ kind: 'late', why: 'cooking', minutes: 5 });
    // ⚠️ 23 v0.2 E-11a: the percent is the dish's own and comes with its line
    const late = { ...LATE_RULE_DEFAULTS, orange_pct: 150 };
    const own = { ...K, late };
    expect(timerOf({ ...r, detail: own }, own, 25 * MIN).kind).toBe('cooking');
    expect(timerOf({ ...r, detail: own }, own, 30 * MIN)).toEqual({ kind: 'late', why: 'cooking', minutes: 10 });
    // a planned ready time far ahead does not hide it
    expect(timerOf({ ...r, planned_ready_ms: 60 * MIN }, K, 25 * MIN).kind).toBe('late');
    // no time of its own → never late (was: late by the plan, BUG-25)
    const zero = { cook_ms: 0, prep_ms: 0 } as LineDetail;
    expect(timerOf(row({ fired_at: 0, detail: zero, planned_ready_ms: MIN }), zero, 30 * MIN).kind).toBe('waiting');
  });

  it('[03b v1.0.55 KR4-3] a "Ready at once" station: "not served yet", never cooking', () => {
    const drink = { cook_ms: MIN, prep_ms: 0 } as LineDetail;
    const r = row({ stage: 'cooking', fired_at: 0, started_at: 0, detail: drink });
    expect(timerOf(r, drink, 3 * MIN, { cooked: false })).toEqual({ kind: 'late', why: 'not_served', minutes: 2 });
    expect(timerOf(r, drink, 3 * MIN - 1, { cooked: false }).kind).toBe('waiting');
  });

  it('[03b v1.0.55 KR4-2] a merged row shows its latest part\'s minutes', () => {
    const K = { cook_ms: 20 * MIN, prep_ms: 0, units: 1, options: [] as string[] } as unknown as LineDetail;
    const part = (id: string, at: number, d = K) => row({ order_item_id: id, stage: 'cooking', fired_at: at, started_at: at, detail: d });
    const both = mergeParts([part('A', 6 * MIN), part('B', 0)]);
    expect(timerOf(both, both.detail!, 27 * MIN)).toEqual({ kind: 'late', why: 'cooking', minutes: 7 });
    // each part by its own time: the one that started first is the shorter wait here
    const short = { ...K, cook_ms: 10 * MIN };
    const mixed = mergeParts([part('A', 0), part('B', 4 * MIN, short)]);
    expect(timerOf(mixed, mixed.detail!, 26 * MIN)).toEqual({ kind: 'late', why: 'cooking', minutes: 12 });
  });

  it('[03b v1.0.55 KR4-4] Start not pressed 2 min after the fire: orange "press"; with its minutes once its time is over; only where there is a Start to press', () => {
    const K = { cook_ms: 20 * MIN, prep_ms: 0, from_stock: false } as LineDetail;
    const r = row({ fired_at: 0, detail: K });
    expect(timerOf(r, K, 2 * MIN - 1).kind).toBe('waiting');
    expect(timerOf(r, K, 2 * MIN)).toEqual({ kind: 'press', elapsed: 2 * MIN, pct: 10 });
    expect(timerOf(r, K, 25 * MIN)).toEqual({ kind: 'late', why: 'press_start', minutes: 5 });
    // no Start on the card: a one-tap station, a ready-made dish
    for (const [d, rule] of [[K, { start: false }], [{ ...K, from_stock: true }, {}]] as const) {
      expect(timerOf(r, d, 2 * MIN, rule).kind).toBe('waiting');
      expect(timerOf(r, d, 25 * MIN, rule)).toEqual({ kind: 'late', why: 'cooking', minutes: 5 });
    }
    // KR4-2: one that waits for its weight is late on no screen (the hub counts it nowhere either): it says "Weigh first"
    expect(timerOf(r, { ...K, weight_pending: true }, 25 * MIN).kind).toBe('waiting');
    // a "Ready at once" station never asks for a Start
    expect(timerOf(r, K, 2 * MIN, { cooked: false }).kind).toBe('waiting');
  });

  it('[03b §3.3] cooking m:ss since started_at, waiting m:ss since fired_at, h:mm:ss from an hour, done', () => {
    expect(timerOf(row({ stage: 'cooking', started_at: 1_000, fired_at: 0 }), D, 71_000)).toMatchObject({ kind: 'cooking', elapsed: 70_000 });
    expect(timerOf(row({ fired_at: 1_000 }), D, 11_000)).toMatchObject({ kind: 'waiting', elapsed: 10_000 });
    expect(timerOf(row({ stage: 'done', started_at: 0 }), D, 10_000_000)).toEqual({ kind: 'done' });
    expect(clockText(70_000)).toBe('1:10');
    expect(clockText(3_910_000)).toBe('1:05:10');
    expect(clockText(-5)).toBe('0:00');
  });
});
