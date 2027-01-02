import type { AlertCard } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { followLateDishes, LATE_READ_MS } from './follow-late';
import { lateNow } from './kitchen-line';
import { lateDishText } from './labels';
import { fakeTimers } from './test-fakes';
import type { LiveMessage } from '../staff/shell/live';

// 03b v1.0.55 KR4-5 (QA KR-12): an open "Running late" follows its dish after the raise.
const MIN = 60_000;
const event = (event_type: string): LiveMessage => ({ kind: 'event', seq: 1, event: { event_id: 'E', event_type, schema_version: 1, payload: {} } }) as LiveMessage;

function setup(rows: Array<{ kind: string; state: string; card?: unknown }>) {
  const timers = fakeTimers();
  let listener: (m: LiveMessage) => void = () => {};
  let reads = 0;
  const off = followLateDishes({ live: { subscribe: (l) => ((listener = l), () => (listener = () => {})) }, rows: () => rows, read: () => (reads += 1), timers });
  return { timers, off, say: (t: string) => listener(event(t)), reads: () => reads };
}

describe('[03b v1.0.55 KR4-5 · QA KR-12] the open "Running late" and its dish', () => {
  it('a Start, a fire, a Done or a serve reads the inbox once (debounced); a frame of no dish does not', () => {
    const s = setup([{ kind: 'slip_warning', state: 'open', card: {} }]);
    s.say('TableLocked');
    s.timers.advance(1_000);
    expect(s.reads()).toBe(0);
    for (const t of ['ItemStarted', 'ItemStarted', 'FireDispatched', 'ItemDone', 'ItemServed']) s.say(t);
    s.timers.advance(LATE_READ_MS);
    expect(s.reads()).toBe(1);
    s.say('ItemStarted');
    s.off();
    s.timers.advance(1_000);
    expect(s.reads()).toBe(1);
  });
  it('[24 §3] a dish taken back reads it too', () => {
    const s = setup([{ kind: 'slip_warning', state: 'open', card: {} }]);
    s.say('ItemsTakenBack');
    s.timers.advance(LATE_READ_MS);
    expect(s.reads()).toBe(1);
  });
  it('no such alert open (closed, another kind, a lock view): nothing is read', () => {
    const s = setup([{ kind: 'slip_warning', state: 'closed', card: {} }, { kind: 'ready_to_serve', state: 'open', card: {} }, { kind: 'slip_warning', state: 'open' }]);
    s.say('ItemStarted');
    s.timers.advance(1_000);
    expect(s.reads()).toBe(0);
  });
  it('a dish whose new time is still ahead says its name and no minutes, then counts from it', () => {
    const row = { kind: 'slip_warning', lock: {} as never, card: { details: { item: 'Naan', station_name: 'Tandoor', minutes_late: 0, late_since_ms: 10 * MIN } } as unknown as AlertCard };
    const text = (now: number) => lateDishText(lateNow(row, now).card!.details);
    expect(text(8 * MIN)).toBe('Naan · Tandoor station');
    expect(text(17 * MIN)).toBe('Naan 7 min late · Tandoor station');
  });
});
