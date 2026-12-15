import { describe, expect, it } from 'vitest';
import { MAX_AT_ONCE, MOTION_MS, motionOf } from './motion';

// ⚠️ 03b v1.0.45 KR3-8: who animates — a change between two views, at most 3 at once, each for its own length; the
// first view and a catch-up animate nothing. The CSS (pass-r3.css) has no loop (css-r3.test.ts).

const card = (key: string, ready = false, late: string | null = null) => ({ key, ready, late });

describe('[03b v1.0.45 KR3-8] motionOf', () => {
  it('the first view animates nothing; a new key fades for 0.3 s', () => {
    const m = motionOf();
    expect(m.step([card('A')], 0).size).toBe(0);
    expect([...m.step([card('A'), card('B')], 10)]).toEqual([['B', 'new']]);
    expect(m.step([card('A'), card('B')], 10 + MOTION_MS.new).size).toBe(0);
  });

  it('becomes late → late (1 s); becomes ready → ready (1.2 s); staying so animates nothing again', () => {
    const m = motionOf();
    m.step([card('A'), card('B')], 0);
    const s = m.step([card('A', false, 'order'), card('B', true)], 100);
    expect(s.get('A')).toBe('late');
    expect(s.get('B')).toBe('ready');
    expect(m.step([card('A', false, 'order'), card('B', true)], 100 + MOTION_MS.late).has('A')).toBe(false);
    expect(m.step([card('A', false, 'order'), card('B', true)], 100 + MOTION_MS.ready).size).toBe(0);
  });

  it('at most 3 at once: a 4th change only changes colour', () => {
    const m = motionOf();
    m.step([card('A'), card('B'), card('C'), card('D')], 0);
    const s = m.step([card('A', true), card('B', true), card('C', true), card('D', true)], 5);
    expect(s.size).toBe(MAX_AT_ONCE);
    expect(s.has('D')).toBe(false);
  });

  it('a catch-up (reset) is a first view again', () => {
    const m = motionOf();
    m.step([card('A')], 0);
    m.reset();
    expect(m.step([card('A', true), card('Z')], 5).size).toBe(0);
  });
});
