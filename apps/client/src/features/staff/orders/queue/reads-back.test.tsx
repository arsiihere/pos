import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { useDrainOnReadsBack } from './reads-back';

// ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-3 → R3-10): when the hub answers reads again after failing (the socket stayed up),
// the orders waiting to send go at once — not only at the next Send, a reconnect or a sign-in.

function Probe(p: { readsOk: boolean; pending: () => number; drain: () => Promise<void> }) {
  useDrainOnReadsBack(p.readsOk, p.pending, p.drain);
  return null;
}

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

describe('[D-3] drain the queue when the hub answers again', () => {
  it('reads down then back with orders waiting → one drain; nothing waiting or never down → none', () => {
    const drain = vi.fn(async () => {});
    let n = 2;
    m = mount();
    m.render(<Probe readsOk pending={() => n} drain={drain} />);
    expect(drain).not.toHaveBeenCalled(); // reads never went down
    m.render(<Probe readsOk={false} pending={() => n} drain={drain} />);
    expect(drain).not.toHaveBeenCalled();
    m.render(<Probe readsOk pending={() => n} drain={drain} />);
    expect(drain).toHaveBeenCalledTimes(1);
    n = 0;
    m.render(<Probe readsOk={false} pending={() => n} drain={drain} />);
    m.render(<Probe readsOk pending={() => n} drain={drain} />);
    expect(drain).toHaveBeenCalledTimes(1); // nothing waiting: no drain
  });
});
