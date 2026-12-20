import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../test/dom';
import { NoteGrid, useNoteCount, type NoteCount } from './note-count';

// 12 v1.6 §8 desk Riders (docs/design/handoff/12/GAPS-cash.md reuse plan): the ShiftClose note pad, shared by the
// shift close (05 v1.0.41 DB-10) and the rider settle (12 #8): Rs 5,000 … Rs 10 counts, then Coins as an amount.

let m: Mounted | null = null;
let last: NoteCount | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  last = null;
});

function Probe() {
  const nc = useNoteCount();
  last = nc;
  return <NoteGrid nc={nc} coinsLabel="Coins" />;
}

describe('[12 v1.6 §8, 05 DB-10] NoteCount', () => {
  it('counts by notes and coins: +/− per row, typed digits into the picked row, backspace, up / down, reset', () => {
    m = mount();
    m.render(<Probe />);
    const nc = () => last!;
    expect(nc().total_minor).toBe(0);
    const plus = m.container.querySelectorAll<HTMLButtonElement>('button[aria-label="+"]');
    act(() => plus[0]!.click()); // one 5,000
    act(() => plus[1]!.click()); // one 1,000
    act(() => plus[1]!.click()); // two 1,000
    expect(nc().counts.slice(0, 2)).toEqual([1, 2]);
    expect(nc().total_minor).toBe(700_000);
    act(() => nc().select(3)); // the 100 row
    act(() => nc().digit(4));
    expect(nc().counts[3]).toBe(4);
    act(() => nc().down()); // the 50 row
    act(() => nc().digit(1));
    act(() => nc().digit(2));
    act(() => nc().backspace());
    expect(nc().counts[4]).toBe(1);
    act(() => nc().select(7)); // Coins, typed as rupees
    act(() => nc().digit(7));
    expect(nc().coins).toBe(7);
    expect(nc().total_minor).toBe((5000 + 2000 + 400 + 50 + 7) * 100);
    const minus = m.container.querySelectorAll<HTMLButtonElement>('button[aria-label="−"]');
    act(() => minus[0]!.click());
    act(() => minus[0]!.click()); // never below zero
    expect(nc().counts[0]).toBe(0);
    expect(nc().sel).toBe(0); // a tap in a row picks that row (the ShiftClose markup)
    act(() => nc().select(7));
    act(() => nc().up());
    expect(nc().sel).toBe(6);
    act(() => nc().reset());
    expect(nc().total_minor).toBe(0);
    expect(nc().sel).toBe(0);
  });
});
