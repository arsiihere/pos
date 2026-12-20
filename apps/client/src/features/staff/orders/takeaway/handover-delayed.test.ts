import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDelayed, UNDO_MS } from './handover';

// 02b-TK G-16 / C2-2 generalised (12 v1.4 §8 Board, GAPS-board G-B16 client-only: "Asad goes with D16 D18 D20 · Slips
// print in 4 s · Undo"): a delayed command — sent after UNDO_MS unless undone; the page hiding or the screen closing
// sends every waiting one at once. Any item with an id.

afterEach(() => vi.useRealTimers());

const fakeDoc = () => {
  const l = new Map<string, () => void>();
  const on = (t: string, f: EventListenerOrEventListenerObject) => void l.set(t, () => (typeof f === 'function' ? f(new Event(t)) : f.handleEvent(new Event(t))));
  return { visibilityState: 'visible' as DocumentVisibilityState, addEventListener: on, removeEventListener: (t: string) => void l.delete(t), fire: (t: string) => l.get(t)?.() };
};

describe('[12 G-B16] createDelayed', () => {
  it('sends after the delay; undo drops it unsent; flush sends at once', () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const doc = fakeDoc();
    const win = fakeDoc();
    const q = createDelayed<{ id: string; rider: string }>({ send: (x) => sent.push(x.id), target: win, doc });
    q.start({ id: 'T1', rider: 'Asad' });
    q.start({ id: 'T2', rider: 'Owais' });
    expect(q.pending().map((x) => x.rider)).toEqual(['Asad', 'Owais']);
    expect(q.undo('T2')).toBe(true);
    vi.advanceTimersByTime(UNDO_MS - 1);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual(['T1']);
    expect(q.undo('T1')).toBe(false);
    q.start({ id: 'T3', rider: 'Junaid' });
    const stop = q.attach();
    doc.visibilityState = 'hidden';
    doc.fire('visibilitychange');
    expect(sent).toEqual(['T1', 'T3']);
    q.start({ id: 'T4', rider: 'Asad' });
    stop();
    expect(sent).toEqual(['T1', 'T3', 'T4']);
  });
});
