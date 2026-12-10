import { describe, expect, it } from 'vitest';
import { createLiveBus } from '../../shell/live';
import { createDayWatch } from './day-open';

// ⚠️ QA19-1 (BLOCKER): staff signed in before Start day; the order panel opened after it (Takeaway, Start order) kept
// "The day hasn't started" — its day watch read the sign-in catch-up `stock` part (business_day null), and the
// BusinessDayOpened frame had passed before the panel mounted.
const dayFrame = (seq: number, event_type: 'BusinessDayOpened' | 'BusinessDayClosed') =>
  ({ type: 'event', seq, event: { event_id: `E${seq}`, event_type, schema_version: 2, payload: {} } }) as never;

describe('[QA19-1] a day watch created after the day frame reads the day as it is now', () => {
  it('opened after the sign-in catch-up: a panel mounted later reads open', () => {
    const live = createLiveBus();
    live.frame({ type: 'catch_up', as_of_seq: 10, state: { stock: { business_day: null, business_day_started_at: null, items: {} } } } as never);
    live.frame(dayFrame(11, 'BusinessDayOpened'));
    const w = createDayWatch(live);
    expect(w.state()).toBe('open');
    w.dispose();
  });
  it('closed after the catch-up: a panel mounted later reads closed', () => {
    const live = createLiveBus();
    live.frame({ type: 'catch_up', as_of_seq: 10, state: { stock: { business_day: { opened_at: 1, closed_at: null }, business_day_started_at: 1, items: {} } } } as never);
    live.frame(dayFrame(11, 'BusinessDayClosed'));
    expect(createDayWatch(live).state()).toBe('closed');
  });
  it('a later catch-up wins over frames before it; forget drops them', () => {
    const live = createLiveBus();
    live.frame({ type: 'catch_up', as_of_seq: 10, state: { stock: { business_day: null, business_day_started_at: null, items: {} } } } as never);
    live.frame(dayFrame(11, 'BusinessDayOpened'));
    live.frame({ type: 'catch_up', as_of_seq: 12, state: { stock: { business_day: null, business_day_started_at: null, items: {} } } } as never);
    expect(createDayWatch(live).state()).toBe('closed');
    live.frame(dayFrame(13, 'BusinessDayOpened'));
    live.forget();
    expect(createDayWatch(live).state()).toBe('unknown');
  });
});
