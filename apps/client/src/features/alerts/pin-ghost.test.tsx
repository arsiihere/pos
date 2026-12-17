import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { GHOST_RADIUS_PX, PinKeys, ghostTap } from './PinStep';

// ⚠️ 01d v1.3.9 §8.1 (owner 2026-11-28 QA-R2, BUG-13), test 126: a double-tap on Approve typed a "9"; keyboard digits
// always count. ⚠️ Changed by 01d v1.3.42 QA28-6 (QA27 #38): only THE double-tap's second tap is dropped — the first
// pointer tap within 400 ms, near where Approve was tapped; every later tap is a digit (a fast PIN lost its first digits).

let m: Mounted;
afterEach(() => {
  m.unmount();
  vi.useRealTimers();
});

const tap = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
const key = (label: string) => [...m.container.querySelectorAll('button')].find((b) => b.textContent === label)!;

describe('[01d #126] PIN pad ghost taps (BUG-13)', () => {
  it('the first pointer tap within 400 ms of opening adds no digit (the ghost); the next taps do; a keyboard digit counts at once', () => {
    vi.useFakeTimers({ toFake: ['performance', 'Date'] });
    const digits: string[] = [];
    m = mount();
    m.render(<PinKeys length={0} disabled={false} actionLabel="Approve" onDigit={(d) => digits.push(d)} onBack={() => {}} onSubmit={() => {}} error={null} guardMs={400} />);
    tap(key('9'));
    expect(digits).toEqual([]);
    m.key(m.container.querySelector('.pin__keys'), '7');
    expect(digits).toEqual(['7']);
    vi.advanceTimersByTime(100);
    // ⚠️ 01d v1.3.42 QA28-6: a second tap soon after is a typed digit (was dropped until 400 ms: QA27 #38)
    tap(key('9'));
    expect(digits).toEqual(['7', '9']);
  });

  it('[01d v1.3.42 QA28-6] a fast PIN typed as the pad opens: only a tap where Approve was is the ghost', () => {
    vi.useFakeTimers({ toFake: ['performance', 'Date'] });
    const digits: string[] = [];
    const at = (el: Element, x: number, y: number) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y })));
    m = mount();
    m.render(<PinKeys length={0} disabled={false} actionLabel="Approve" onDigit={(d) => digits.push(d)} onBack={() => {}} onSubmit={() => {}} error={null} guardMs={400} opener={{ x: 500, y: 600 }} />);
    // the first tap lands on "1", far from Approve, 50 ms after opening: a digit
    at(key('1'), 200, 300);
    at(key('2'), 300, 300);
    expect(digits).toEqual(['1', '2']);
    m.unmount();
    digits.length = 0;
    m = mount();
    m.render(<PinKeys length={0} disabled={false} actionLabel="Approve" onDigit={(d) => digits.push(d)} onBack={() => {}} onSubmit={() => {}} error={null} guardMs={400} opener={{ x: 500, y: 600 }} />);
    // a double-tap: its second tap where Approve was is dropped, the next taps count
    at(key('9'), 505, 598);
    at(key('1'), 200, 300);
    expect(digits).toEqual(['1']);
  });

  it('[01d v1.3.42 QA28-6] ghostTap: the one rule', () => {
    const opener = { x: 0, y: 0 };
    expect(ghostTap({ sinceOpenMs: 10, tapsBefore: 0, x: GHOST_RADIUS_PX, y: 0 }, 400, opener)).toBe(true);
    expect(ghostTap({ sinceOpenMs: 10, tapsBefore: 0, x: GHOST_RADIUS_PX + 1, y: 0 }, 400, opener)).toBe(false);
    expect(ghostTap({ sinceOpenMs: 10, tapsBefore: 1, x: 0, y: 0 }, 400, opener)).toBe(false);
    expect(ghostTap({ sinceOpenMs: 400, tapsBefore: 0, x: 0, y: 0 }, 400, opener)).toBe(false);
    expect(ghostTap({ sinceOpenMs: 10, tapsBefore: 0, x: 999, y: 999 }, 400, null)).toBe(true);
    expect(ghostTap({ sinceOpenMs: 10, tapsBefore: 0, x: 0, y: 0 }, 0, opener)).toBe(false);
  });

  it('without guardMs (the sign-in pad) a tap counts at once', () => {
    const digits: string[] = [];
    m = mount();
    m.render(<PinKeys length={0} disabled={false} actionLabel="Sign in" onDigit={(d) => digits.push(d)} onBack={() => {}} onSubmit={() => {}} error={null} />);
    tap(key('9'));
    expect(digits).toEqual(['9']);
  });
});
