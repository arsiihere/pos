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

// ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 12): the Pass is told when a counter line ARRIVES — a counter row not in the last
// view, on a card already shown or on a new one; never on the first view or after a catch-up; each row counted once.
describe('[03b v1.0.48 KQ28-6] counter lines arriving', () => {
  const withCounter = (key: string, counterRows: string[]) => ({ ...card(key), counterRows });
  it('counts each new counter row once, on a new card or an old one; the first view and a reset count none', () => {
    const m = motionOf();
    m.step([withCounter('A', ['A1'])], 0);
    expect(m.takeCounterArrived(), 'first view').toBe(0);
    m.step([withCounter('A', ['A1', 'A2']), withCounter('B', ['B1'])], 10);
    expect(m.takeCounterArrived(), 'A2 on an old card, B1 on a new one').toBe(2);
    m.step([withCounter('A', ['A1', 'A2']), withCounter('B', ['B1'])], 20);
    expect(m.takeCounterArrived(), 'nothing new').toBe(0);
    m.step([withCounter('A', ['A1']), withCounter('B', ['B1'])], 30);
    expect(m.takeCounterArrived(), 'a row leaving is no arrival').toBe(0);
    m.reset();
    m.step([withCounter('C', ['C1'])], 40);
    expect(m.takeCounterArrived(), 'after a catch-up: a first view').toBe(0);
  });
});
