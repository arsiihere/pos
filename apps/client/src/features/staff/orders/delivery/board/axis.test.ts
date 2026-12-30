import { describe, expect, it } from 'vitest';
import { axisTicks, axisWindow, HOME_PX, laneTrack, pctOf, spreadStops, STOP_PX, type AxisWindow } from './axis';

// 12 v1.5 §8 Board, DR-2 (trip stops, back_by): the rider-lane time axis of the canvas (Board_1920_en, Board_1280_en,
// BoardRoad_800_en, Board_1920_ur). One window for every lane: now − 65 min … now + 45 min, quarter-hour ticks, the tick
// nearest now replaced by the now label, stops at their promise spread apart when closer than a gap, home at back-by.

const OFF = 5 * 3_600_000; // Asia/Karachi
const local = (h: number, m: number) => Date.UTC(2026, 11, 20, h, m) - OFF;
const NOW = local(13, 30);
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('[12 v1.5 §8 Board, DR-2] rider-lane time axis — window and ticks', () => {
  it('the window is now − 65 … now + 45 min; time → % clamps to 0 … 100', () => {
    const w = axisWindow(NOW);
    expect(w).toEqual({ start: NOW - 65 * 60_000, end: NOW + 45 * 60_000 });
    close(pctOf(w, NOW), 59.09090909090909);
    close(pctOf(w, local(12, 34)), 8.181818181818182);
    expect(pctOf(w, local(11, 0))).toBe(0);
    expect(pctOf(w, local(15, 0))).toBe(100);
  });

  it('[12r QA R-38] the leaving time goes under a stop or the home mark that stands on it, else it stays', () => {
    const lane = (promised: number) => ({ out_at: NOW - 20 * 60_000, back_by: NOW + 30 * 60_000, behind: false, stops: [{ order_id: 'O', token_label: 'D1', promised_at: promised, late: false, done: false }] });
    const w = axisWindow(NOW);
    expect(laneTrack(lane(NOW - 15 * 60_000), w, NOW, 'wide', 620).leg!.low).toBe(true);
    expect(laneTrack(lane(NOW + 10 * 60_000), w, NOW, 'wide', 620).leg).not.toHaveProperty('low');
  });

  it('[12r QA R-38] orders stand beside each other: the tick of a delivered one and a carried date take more room', () => {
    const w = axisWindow(NOW);
    const stop = (token_label: string, done: boolean) => ({ order_id: token_label, token_label, promised_at: NOW + 5 * 60_000, late: false, done });
    const at = (stops: ReturnType<typeof stop>[], px: number) => laneTrack({ out_at: NOW - 20 * 60_000, back_by: NOW + 30 * 60_000, behind: false, stops }, w, NOW, 'wide', px);
    const px = (t: ReturnType<typeof at>, i: number) => (t.stops[i]!.pct / 100) * 900;
    const t = at([stop('D240', true), stop('D241', false), stop('D242', false)], 900);
    expect(px(t, 1) - px(t, 0)).toBeGreaterThanOrEqual(96); // "✓ D240" is 92 px wide
    expect(px(t, 2) - px(t, 1)).toBeCloseTo(85.5); // the ordinary distance
    const late = at([stop('D240 2026-12-30', false), stop('D241', false)], 900); // "D240 · Carried · 30 Dec"
    expect(px(late, 1) - px(late, 0)).toBeGreaterThan(250);
    expect(at([stop('D240 2026-12-30', false), stop('D241 2026-12-30', false)], 560).onAxis).toBe(false); // no room: in the row
  });

  it('[12r QA R-38] a narrow track leaves out quarters until no label lies over another', () => {
    const w = axisWindow(NOW);
    for (const px of [280, 520]) {
      const at = axisTicks(w, NOW, OFF, px).map((x) => ({ px: (x.pct / 100) * px, half: x.now === true ? 38 : 31 })).sort((a, b) => a.px - b.px);
      expect(at.length).toBeGreaterThan(2);
      for (let i = 1; i < at.length; i++) expect(at[i]!.px - at[i]!.half).toBeGreaterThanOrEqual(at[i - 1]!.px + at[i - 1]!.half);
    }
  });

  it('quarter hours inside the window in local time; the one within 7.5 min of now gives way to the now label', () => {
    const ticks = axisTicks(axisWindow(NOW), NOW, OFF);
    expect(ticks.filter((x) => !x.now).map((x) => x.ms)).toEqual([local(12, 30), local(12, 45), local(13, 0), local(13, 15), local(13, 45), local(14, 0)]);
    close(ticks[0]!.pct, 4.545454545454546);
    const now = ticks.find((x) => x.now)!;
    expect(now.ms).toBe(NOW);
    close(now.pct, 59.09090909090909);
  });

  it('now between quarters: both neighbours stay unless within 7.5 min', () => {
    const at = local(13, 37);
    const labels = axisTicks(axisWindow(at), at, OFF)
      .filter((x) => !x.now)
      .map((x) => x.ms);
    expect(labels).not.toContain(local(13, 30)); // 7 min away: gives way
    expect(labels).toContain(local(13, 45)); // 8 min away: stays
  });
});

describe('[12 v1.5 §8 Board] stops never overlap: closer than the gap → spread around their mean', () => {
  it('far apart → at their own places', () => {
    expect(spreadStops([10, 40, 70], 9.5)).toEqual([10, 40, 70]);
  });
  it('two close stops are spread symmetrically (canvas: 25.25 / 34.75 wide, 23.5 / 36.5 compact around 30)', () => {
    const wide = spreadStops([29, 31], 9.5);
    close(wide[0]!, 25.25);
    close(wide[1]!, 34.75);
    const compact = spreadStops([29, 31], 13);
    close(compact[0]!, 23.5);
    close(compact[1]!, 36.5);
  });
  it('a chain merges into one group; the group stays inside 0 … 100', () => {
    const s = spreadStops([95, 96, 97], 9.5);
    expect(s[2]).toBeLessThanOrEqual(100);
    close(s[1]! - s[0]!, 9.5);
    close(s[2]! - s[1]!, 9.5);
    const left = spreadStops([0, 1], 13);
    expect(left[0]).toBe(0);
    close(left[1]!, 13);
  });
  it('dispatch order is kept even when a later stop is promised earlier', () => {
    const s = spreadStops([60, 40], 9.5);
    expect(s[1]! - s[0]!).toBeGreaterThanOrEqual(9.5 - 1e-9);
  });
});

describe('[12 v1.5 §8 Board, DR-2] one lane on the axis', () => {
  const w: AxisWindow = axisWindow(NOW);
  const stop = (id: string, promised_at: number, late = false, done = false) => ({ order_id: id, token_label: id, promised_at, late, done });

  it('out: bar and leg from the dispatch to back-by; home at max(back-by, last stop + 8 %)', () => {
    const tr = laneTrack({ out_at: local(13, 5), back_by: local(13, 46), behind: false, stops: [stop('D10', local(13, 17), true)] }, w, NOW, 'wide');
    close(tr.bar!.from, 36.36363636363637);
    close(tr.bar!.width, 37.27272727272726);
    expect(tr.bar!.over).toBe(false);
    close(tr.leg!.pct, 36.36363636363637);
    expect(tr.leg!.ms).toBe(local(13, 5));
    close(tr.home!, 36.36363636363637 + 37.27272727272726);
    expect(tr.stops.map((s) => s.order_id)).toEqual(['D10']);
  });

  it('home moves right of a late last stop (wide 8 %, compact 11.5 %)', () => {
    const lane = { out_at: local(13, 5), back_by: local(13, 30), behind: false, stops: [stop('D13', local(13, 40))] };
    const wide = laneTrack(lane, w, NOW, 'wide');
    close(wide.home!, wide.stops[0]!.pct + 8);
    const compact = laneTrack(lane, w, NOW, 'compact');
    close(compact.home!, compact.stops[0]!.pct + 11.5);
  });

  it('behind back-by: the bar runs to now, marked over, home at now', () => {
    const tr = laneTrack({ out_at: local(12, 34), back_by: local(13, 16), behind: true, stops: [stop('D8', local(12, 58), true), stop('D9', local(13, 2), true)] }, w, NOW, 'wide');
    close(tr.bar!.from, 8.181818181818182);
    close(tr.bar!.width, 50.909090909090914);
    expect(tr.bar!.over).toBe(true);
    close(tr.home!, 59.09090909090909);
  });

  it('no dispatch time (round-1 hub) → no axis track: the stops stay in the row', () => {
    expect(laneTrack({ out_at: null, back_by: null, behind: false, stops: [stop('D1', NOW)] }, w, NOW, 'wide')).toEqual({ onAxis: false, bar: null, leg: null, home: null, stops: [] });
  });
});

describe('[12 v1.5 §8 Board] stops stay one tap each on a narrow track (e2e 12-delivery-b on the 1280 tablet)', () => {
  const w: AxisWindow = axisWindow(NOW);
  const stop = (id: string, promised_at: number) => ({ order_id: id, token_label: id, promised_at, late: false, done: false });
  const lane = { out_at: local(13, 0), back_by: local(13, 50), behind: false, stops: [stop('D3', local(13, 40)), stop('D4', local(13, 41))] };

  it('the gap is at least a stop button wide in pixels: a 400 px track needs more than 13 %', () => {
    const tr = laneTrack(lane, w, NOW, 'compact', 400);
    const gapPx = ((tr.stops[1]!.pct - tr.stops[0]!.pct) / 100) * 400;
    expect(gapPx).toBeGreaterThanOrEqual(STOP_PX.compact);
    const homePx = ((tr.home! - tr.stops[1]!.pct) / 100) * 400;
    expect(homePx).toBeGreaterThanOrEqual(STOP_PX.compact / 2 + HOME_PX / 2);
  });

  it('a wide track keeps the canvas gaps', () => {
    const tr = laneTrack(lane, w, NOW, 'wide', 1400);
    close(tr.stops[1]!.pct - tr.stops[0]!.pct, 9.5);
  });

  it('too many stops for the track → no axis: the lane keeps its stops in the row', () => {
    const many = { ...lane, stops: Array.from({ length: 8 }, (_, i) => stop(`D${i}`, local(13, 40))) };
    expect(laneTrack(many, w, NOW, 'compact', 400).onAxis).toBe(false);
  });
});

// 12 delivery QA ui (owner QA round 2, bug 41): a promise past now + 45 min was clamped back into the window and the
// stops before it were pushed left (D14 due 10:58 drawn at ~10:37). The window reaches the latest stop / back-by.
describe('[12 v1.6 §8 Board; QA bug 41] the window reaches the latest stop', () => {
  it('a later stop or back-by stretches the end to it plus 15 min, rounded up to a quarter; earlier ones keep +45', () => {
    expect(axisWindow(NOW, NOW + 20 * 60_000)).toEqual({ start: NOW - 65 * 60_000, end: NOW + 45 * 60_000 });
    expect(axisWindow(NOW, local(14, 28))).toEqual({ start: NOW - 65 * 60_000, end: local(14, 45) });
  });

  it('stops then sit at their own promise: D14 at 10:58 is drawn at 10:58, not pushed left', () => {
    const now = local(10, 25);
    const stops = [
      { order_id: 'D14', token_label: 'D14', promised_at: local(10, 58), late: false, done: false },
      { order_id: 'D15', token_label: 'D15', promised_at: local(11, 20), late: false, done: false },
    ];
    const back_by = local(11, 30);
    const w = axisWindow(now, back_by);
    const t = laneTrack({ out_at: local(10, 20), back_by, behind: false, stops }, w, now, 'wide');
    close(t.stops[0]!.pct, pctOf(w, local(10, 58)));
    close(t.stops[1]!.pct, pctOf(w, local(11, 20)));
  });
});
