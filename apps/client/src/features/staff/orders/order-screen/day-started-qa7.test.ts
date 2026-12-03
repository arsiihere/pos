import { describe, expect, it } from 'vitest';
import { createLiveBus } from '../../shell/live';
import { createDayWatch, dayStartedHere } from './day-open';

// ⚠️ 02b v1.0.41 QA7-9 (R7-9): after Start day the takeaway screen kept "The day hasn't started" until a reload
describe('[02b v1.0.41 QA7-9 R7-9] Start day answered on this page opens the day for every screen at once', () => {
  it('the day watch turns open without the BusinessDayOpened frame', () => {
    const live = createLiveBus();
    live.frame({ type: 'catch_up', seq: 1, state: { stock: { business_day: null } } } as never);
    const w = createDayWatch(live);
    expect(w.state()).toBe('closed');
    let told = 0;
    w.subscribe(() => (told += 1));
    dayStartedHere();
    expect(w.state()).toBe('open');
    expect(told).toBe(1);
    w.dispose();
  });
});
